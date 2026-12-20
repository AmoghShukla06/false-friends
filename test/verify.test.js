// Supporting suite: checks tools/verify.mjs without running the test suite inside itself.
// Covers section coverage via --list, zero-check failure, TAP parsing, replay parsing,
// README break-it table parsing, and JSON/table total agreement.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SECTIONS,
  checkSectionCoverage,
  sectionOk,
  parseTap,
  parseReplayOutput,
  parseBreakItTable,
  buildReport,
  formatReport,
  canRecord,
  scorecardFromReport,
} from '../tools/verify.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const VERIFY = join(ROOT, 'tools', 'verify.mjs');

test('verify --list puts every test file in exactly one section and names no missing file', () => {
  const disk = readdirSync(join(ROOT, 'test')).filter((f) => f.endsWith('.test.js')).sort();
  const coverage = checkSectionCoverage(SECTIONS, disk);
  assert.deepEqual(coverage, { missing: [], duplicates: [], unknown: [] });
  const run = spawnSync(process.execPath, [VERIFY, '--list'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /^precision\s+/m);
  assert.match(run.stdout, /^extra\s+/m);
});

test('a section with zero checks fails the report', () => {
  const empty = { name: 'empty', checks: 0, passed: 0, failed: 0, skipped: 0, durationMs: 12, firstFailure: null };
  assert.equal(sectionOk(empty), false);
  const passing = { name: 'good', checks: 3, passed: 3, failed: 0, skipped: 0, durationMs: 50, firstFailure: null };
  const report = buildReport([passing, empty], { node: 'v24.0.0', recorded: true, commit: 'abc1234', dirty: false });
  assert.equal(report.ok, false);
  const text = formatReport(report);
  assert.match(text, /zero checks collected/);
  assert.match(text, /^RESULT: FAILED$/m);
  assert.match(text, /^Not covered here:/m);
});

test('TAP parser handles pass, fail, skip and todo lines', () => {
  const tap = [
    'TAP version 13',
    'ok 1 - passes cleanly',
    'not ok 2 - breaks here',
    'ok 3 - skipped check # SKIP no Python installed',
    'ok 4 - pending check # TODO not written yet',
    '# tests 4',
    '# pass 1',
    '# fail 1',
    '# cancelled 0',
    '# skipped 1',
    '# todo 1',
    '# duration_ms 42.5',
  ].join('\n');
  const parsed = parseTap(tap, 1);
  assert.equal(parsed.checks, 4);
  assert.equal(parsed.passed, 1);
  assert.equal(parsed.failed, 1);
  assert.equal(parsed.skipped, 1);
  assert.equal(parsed.todo, 1);
  assert.equal(parsed.durationMs, 42.5);
  assert.equal(parsed.firstFailure, 'breaks here');
  assert.deepEqual(parsed.skippedItems, [{
    name: 'skipped check',
    reason: 'no Python installed',
    howToRun: 'install Python 3.12-3.15 and unset FALSE_FRIENDS_RECORDED',
  }]);
  const pySkip = parseTap('ok 1 - needs py # SKIP Python 3.15 not installed\n', 0);
  assert.equal(pySkip.skippedItems[0].howToRun, 'needs Python 3.15: py -3.15');
  const rep = buildReport([{
    name: 's', checks: 1, passed: 0, failed: 0, skipped: 1, durationMs: 1,
    skippedItems: pySkip.skippedItems,
  }], { node: 'v24.15.0', pythons: [] });
  assert.match(
    formatReport(rep),
    /Skipped:\n  - needs py: Python 3\.15 not installed \(needs Python 3\.15: py -3\.15\)/,
  );

  // Fallback when summary lines are missing.
  const bare = [
    'ok 1 - one',
    'ok 2 - two # SKIP missing',
    'ok 3 - three # TODO later',
    'not ok 4 - boom',
  ].join('\n');
  const bareParsed = parseTap(bare, 1);
  assert.equal(bareParsed.checks, 4);
  assert.equal(bareParsed.passed, 1);
  assert.equal(bareParsed.failed, 1);
  assert.equal(bareParsed.skipped, 1);
  assert.equal(bareParsed.todo, 1);
  assert.equal(bareParsed.firstFailure, 'boom');
});

test('JSON report totals match the ASCII table and stay plain ASCII', () => {
  const sections = [
    { name: 'alpha', checks: 10, passed: 9, failed: 0, skipped: 1, durationMs: 1200, firstFailure: null },
    { name: 'beta', checks: 5, passed: 5, failed: 0, skipped: 0, durationMs: 800, firstFailure: null },
  ];
  const report = buildReport(sections, { node: 'v24.15.0', pythons: ['3.14.11'], commit: 'deadbee', dirty: false });
  assert.equal(report.ok, true);
  assert.deepEqual(report.totals, { checks: 15, passed: 14, failed: 0, skipped: 1, durationMs: 2000 });
  const roundTrip = JSON.parse(JSON.stringify(report));
  const text = formatReport(roundTrip);
  assert.doesNotMatch(text, /[^\x20-\x7e\n]/);
  assert.match(text, /^total\s+15\s+14\s+0\s+1\s+2\.0s$/m);
  assert.match(text, /^RESULT: ok$/m);
});

test('replay output parser counts matched, disagreed and missing cells', () => {
  const ok = parseReplayOutput('15 of 15 cells matched, 0 disagreed, 0 not run\n', 0);
  assert.deepEqual(ok, { checks: 15, passed: 15, failed: 0, skipped: 0, firstFailure: null });
  const missing = parseReplayOutput(
    'SKIP  Python 3.12: not installed\n3 of 15 cells matched, 0 disagreed, 12 not run\n',
    2,
  );
  assert.deepEqual(missing, { checks: 15, passed: 3, failed: 0, skipped: 12, firstFailure: null });
  const bad = parseReplayOutput('FAIL  JavaScript on case 1\n2 of 3 cells matched, 1 disagreed, 0 not run\n', 1);
  assert.equal(bad.failed, 1);
  assert.match(bad.firstFailure, /JavaScript on case 1/);
});

test('break-it table parser handles single-quoted arguments and escaped pipes', () => {
  const sample = [
    '## Try to break it',
    '',
    '| Try this | What happens | Exit |',
    '|---|---|---|',
    "| `node src/cli.js --python 3.14 --no-live '('` | `WON'T LOAD` | 3 |",
    "| `node src/cli.js --python 3.14 --no-live '(a\\|a)*b'` | \"SAME\" | 0 |",
    '',
    '## Next',
  ].join('\n');
  const rows = parseBreakItTable(sample);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].args, ['--python', '3.14', '--no-live', '(']);
  assert.equal(rows[0].verdict, "WON'T LOAD");
  assert.equal(rows[0].exit, 3);
  assert.deepEqual(rows[1].args, ['--python', '3.14', '--no-live', '(a|a)*b']);
  assert.equal(rows[1].verdict, 'SAME');
  assert.equal(rows[1].exit, 0);
});

test('verify --record refuses a dirty or uncommitted tree', () => {
  assert.equal(canRecord({ commit: 'abc1234', dirty: true }), false);
  assert.equal(canRecord({ commit: null, dirty: false }), false);
  assert.equal(canRecord({ commit: 'abc1234', dirty: false }), true);
  const card = scorecardFromReport(
    buildReport(
      SECTIONS.map((s) => ({ name: s.name, checks: 1, passed: 1, failed: 0, skipped: 0, durationMs: 100 })),
      { node: 'v24.15.0', pythons: ['3.14.11'], commit: 'abc1234', dirty: false, full: false },
    ),
    SECTIONS,
  );
  assert.equal(card.totalTests, SECTIONS.length);
  assert.equal(card.commit, 'abc1234');
});

test('README test counts and verify time match docs/scorecard.json when present', (t) => {
  const path = join(ROOT, 'docs', 'scorecard.json');
  if (!existsSync(path)) return t.skip('docs/scorecard.json not recorded yet');
  if (process.env.FALSE_FRIENDS_RECORDING === '1') return t.skip('verify --record is writing the scorecard now');
  const card = JSON.parse(readFileSync(path, 'utf8'));
  const disk = readdirSync(join(ROOT, 'test')).filter((f) => f.endsWith('.test.js'));
  assert.equal(card.testFiles, disk.length, 'scorecard test file count differs from --list');
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  assert.ok(readme.includes(`${card.totalTests} tests`), `README missing "${card.totalTests} tests"`);
  assert.ok(readme.includes(`${card.numberedTests} numbered tests`), `README missing "${card.numberedTests} numbered"`);
  const timeText = `took ${card.durationSeconds.toFixed(1)} s`;
  assert.ok(readme.includes(timeText), `README missing "${timeText}"`);
  // The quick-start table rounds the same number to the nearest 10 s.
  const about = `About ${Math.round(card.durationSeconds / 10) * 10} s live`;
  assert.ok(readme.includes(about), `README quick-start row should say "${about}"`);
});

test('every BUILD_LOG row gives the time of its own commit (where git has that commit)', (t) => {
  const log = readFileSync(join(ROOT, 'docs', 'BUILD_LOG.md'), 'utf8');
  const rows = [...log.matchAll(/^\| `([0-9a-f]{7})` \| (\d{4}-\d\d-\d\d \d\d:\d\d) \|/gm)];
  assert.ok(rows.length > 0, 'no rows found');
  let checked = 0;
  for (const [, hash, logged] of rows) {
    const git = spawnSync('git', ['log', '-1', '--format=%ad', '--date=format:%Y-%m-%d %H:%M', hash],
      { cwd: ROOT, encoding: 'utf8', env: { ...process.env, TZ: 'Asia/Kolkata' } });
    if (git.status !== 0 || !git.stdout.trim()) continue; // a shallow clone may not have it
    assert.equal(logged, git.stdout.trim(), `BUILD_LOG time for ${hash}`);
    checked++;
  }
  if (checked === 0) t.skip('git history is not available here');
});
