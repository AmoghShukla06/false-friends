// The SchemaStore history study: how its log and events are read, and the record
// in docs/history.json, re-derived here without Git or a SchemaStore checkout.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { readLog, eventsOf, findingOfLoad } from '../tools/history.mjs';
import { diffPatternPair } from '../src/diff-schema.js';
import { analyze } from '../src/analyze.js';
import { SCHEMASTORE_COMMIT } from './support/real-patterns.js';
import { distinctCases, controlProbes, selectCase } from '../examples/history-cases.mjs';
import { replay } from '../examples/case-replay.mjs';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPythons } from '../src/engines.js';

const RECORD = new URL('../docs/history.json', import.meta.url);
const history = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : null;
const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C = 'c'.repeat(40);
const Z = '0'.repeat(40);

test('readLog reads commits and raw changes, oldest first, and keeps only JSON files', () => {
  const text = [
    'C 1111 2015-01-02',
    '',
    `:000000 100644 ${Z} ${A} A\tsrc/schemas/json/one.json`,
    `:000000 100644 ${Z} ${B} A\tsrc/schemas/json/notes.txt`,
    'C 2222 2016-03-04',
    `:100644 100644 ${A} ${C} M\tsrc/schemas/json/one.json`,
  ].join('\n');
  const { changes, commits } = readLog(text);
  assert.equal(commits, 2);
  assert.deepEqual(changes.map((c) => [c.commit, c.date, c.status, c.file]),
    [['1111', '2015-01-02', 'A', 'one.json'], ['2222', '2016-03-04', 'M', 'one.json']]);
  assert.equal(changes[1].oldBlob, A);
  assert.equal(changes[1].newBlob, C);
});

test('eventsOf finds edited regexes and regexes new to a file, and skips unreadable versions', () => {
  const maps = new Map([
    [A, new Map([['/p/pattern', '^\\d+$']])],
    [B, new Map([['/p/pattern', '^[0-9]+$'], ['/q/pattern', '^\\d+$']])],
    [C, null],
  ]);
  const changes = [
    { commit: '1', date: '2015-01-01', status: 'A', oldBlob: Z, newBlob: A, file: 'f.json' },
    { commit: '2', date: '2016-01-01', status: 'M', oldBlob: A, newBlob: B, file: 'f.json' },
    { commit: '3', date: '2017-01-01', status: 'M', oldBlob: B, newBlob: C, file: 'f.json' },
    { commit: '4', date: '2018-01-01', status: 'D', oldBlob: B, newBlob: Z, file: 'f.json' },
  ];
  const { files, edits, births } = eventsOf(changes, maps);
  assert.deepEqual(files, { added: 1, modified: 2, deleted: 1, unreadable: 1 });
  assert.deepEqual(edits.map((e) => [e.commit, e.path, e.before, e.after]),
    [['2', '/p/pattern', '^\\d+$', '^[0-9]+$']]);
  // '^\d+$' moved to /q in commit 2: not new to the file, so not a birth.
  assert.deepEqual(births.map((b) => [b.commit, b.pattern, b.byEdit]),
    [['1', '^\\d+$', false], ['2', '^[0-9]+$', true]]);
});

test('the history record reads the census commit and adds up', { skip: !history && 'no docs/history.json' }, () => {
  assert.equal(history.schemastore, SCHEMASTORE_COMMIT);
  assert.ok(history.commits > 4000, `${history.commits} commits`);
  const { live, edits } = history;
  assert.equal(live.strings, live.agreed + live.contradicted + live.unchecked);
  assert.equal(live.contradicted, 0, JSON.stringify(live.contradictions).slice(0, 300));
  assert.equal(history.regressions.length, edits.newDisagreement);
  assert.equal(history.repairs.length, edits.resolvedDisagreement);
  assert.ok(edits.equivalent + edits.changed <= edits.total);
  assert.ok(history.blame.traced <= history.blame.falseFriends);
});

const rows = history ? [...history.regressions, ...history.repairs] : [];
for (const [k, row] of rows.entries()) {
  const kind = k < (history?.regressions.length ?? 0) ? 'regression' : 'repair';
  const category = kind === 'regression' ? 'newDisagreement' : 'resolvedDisagreement';
  test(`history ${kind} ${row.commit.slice(0, 8)} ${row.file}${row.path}: re-derived, same string`, () => {
    const diff = diffPatternPair(row.before, row.after, { python: history.python });
    assert.ok(diff.categories.includes(category), `${diff.status}: ${diff.categories.join(', ')}`);
    const f = diff.findings[category] ?? findingOfLoad(diff);
    assert.equal(f.witness, row.witness);
    assert.deepEqual([f.old, f.new], [row.old, row.new]);
    assert.notEqual(row.live, false, 'contradicted live when recorded');
  });
}

const turns = history
  ? [...history.broke.map((r) => ['same', 'different', r]), ...history.fixed.map((r) => ['different', 'same', r])]
  : [];
for (const [from, to, row] of turns) {
  test(`history: ${row.commit.slice(0, 8)} ${row.file} turned ${from.toUpperCase()} into ${to.toUpperCase()}`, () => {
    const before = analyze(row.before, { python: history.python, explain: false, fix: false });
    const after = analyze(row.after, { python: history.python, explain: false, fix: false });
    assert.deepEqual([before.verdict, after.verdict], [from, to]);
    const different = from === 'different' ? before : after;
    assert.equal(different.witness, row.witness);
    assert.equal(different.matchedBy, row.matchedBy);
    assert.equal(row.live, true, 'replayed live in Node and Python when recorded');
  });
}

test('historical case selection retains every source location and both directions of disagreement', () => {
  const selected = distinctCases();
  assert.equal(selected.length, 162);
  assert.equal(selected.filter(row => row.old !== null).length, 151);
  assert.equal(selected.reduce((sum, row) => sum + row.locations.length, 0), 273);
  assert.equal(selectCase(selected, 'dart-build').new.javascript, false);
  assert.equal(selectCase(selected, 'linutil-tabs').new.javascript, true);
  assert.ok(controlProbes('x').includes(''));
  assert.ok(controlProbes('x').length <= 128);
});

const exampleRoot = fileURLToPath(new URL('../examples/', import.meta.url));
test('historical exports run outside the checkout and fail on corrupt or constant repairs', () => {
  const directory = mkdtempSync(join(tmpdir(), 'ff-history-test-'));
  try {
    const run = spawnSync(process.execPath, [join(exampleRoot, 'run-case.mjs'), '--id', 'dart-build',
      '--out', directory, '--json'], { encoding: 'utf8', timeout: 30000 });
    assert.ok([0, 2].includes(run.status), run.stderr);
    const payload = JSON.parse(readFileSync(join(directory, 'cases.json'), 'utf8'));
    assert.equal(replay(payload), 2);
    const path = join(directory, 'cases.json');
    function execute() {
      return spawnSync(process.execPath, [join(directory, 'case-replay.mjs'), path],
        { cwd: directory, encoding: 'utf8', timeout: 10000 }).status;
    }
    assert.equal(execute(), 0);
    const python = process.env.FALSE_FRIENDS_RECORDED === '1' ? null : findPythons('3.14').next().value;
    const py = () => spawnSync(python.command, [...python.args, '-O', join(directory, 'case-replay.py'), path],
      { cwd: directory, encoding: 'utf8', timeout: 10000 }).status;
    if (python) assert.equal(py(), 0);
    for (const change of [
      data => { data.cases[0].repair = '(?!)'; },
      data => { data.cases[0].repair = ''; },
      data => { data.cases[0].inputs[0].expected = !data.cases[0].inputs[0].expected; },
      data => { data.cases[0].inputs.pop(); },
      data => { data.cases.push(data.cases[0]); },
      data => { data.cases = []; },
    ]) {
      const changed = structuredClone(payload);
      change(changed);
      writeFileSync(path, JSON.stringify(changed));
      assert.notEqual(execute(), 0);
      if (python) assert.notEqual(py(), 0);
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test('published balanced historical replay preserves the source pairs and both outcomes', () => {
  const result = JSON.parse(readFileSync(new URL('../docs/historical-replay.json', import.meta.url), 'utf8'));
  assert.equal(result.historyRevision, history.schemastore);
  assert.deepEqual(result.summary.counts, { 'load-transition': 11, verified: 151 });
  const cases = distinctCases();
  assert.equal(result.rows.length, cases.length);
  const verified = result.rows.filter(row => row.status === 'verified');
  for (const row of result.rows) {
    assert.deepEqual(row.locations, cases[row.id - 1].locations);
    if (row.status === 'verified') {
      assert.equal(row.before, cases[row.id - 1].before);
      assert.equal(row.after, cases[row.id - 1].after);
      assert.equal(row.inputs[0].text, cases[row.id - 1].witness);
      assert.deepEqual(row.proof, { agree: 'same', unchanged: 'same' });
      assert.ok(Object.values(row.native).every(value => value === 'pass'));
    }
  }
  assert.equal(new Set(result.rows.map(row => row.id)).size, 162);
  assert.equal(replay({ version: 1, python: '3.14', flags: 'u', cases: verified }), 302);
  assert.deepEqual(result.summary.strategies.twoStep, { pass: 132, fail: 19 });
});

const replayPython = process.env.FALSE_FRIENDS_RECORDED === '1' ? null : findPythons('3.14').next().value;
test('published balanced historical replay checks every exported input in real Python', {
  skip: replayPython ? false : 'requires local Python 3.14',
}, () => {
  const source = JSON.parse(readFileSync(new URL('../docs/historical-replay.json', import.meta.url), 'utf8'));
  const directory = mkdtempSync(join(tmpdir(), 'ff-history-all-'));
  try {
    const path = join(directory, 'cases.json');
    const cases = source.rows.filter(row => row.status === 'verified');
    writeFileSync(path, JSON.stringify({ version: 1, python: '3.14', flags: 'u', cases }));
    const run = spawnSync(replayPython.command, [...replayPython.args, '-O', join(exampleRoot, 'case-replay.py'), path],
      { cwd: directory, encoding: 'utf8', timeout: 35000 });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /Python passed 302 inputs/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
