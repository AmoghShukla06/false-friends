// P1-2: cross-language schema regression detection (--diff-schema old new).
// Verifies the 4-machine product walk predicates, every diff category on a whole
// schema fixture, live native replay of regression witnesses, cut-off walks
// returning undecided (never "no regression"), hostile inputs, and CLI output.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { diffPatternPair, diffSchemas, schemaDiffExitCode, DIFF_PREDICATES } from '../src/diff-schema.js';
import { compareFour } from '../src/compare.js';
import { Alphabet, Machine, setsOf, buildMachine } from '../src/machine.js';
import { parse } from '../src/parse.js';
import { python, javascript } from '../src/dialects.js';
import { runNativeOne } from '../tools/native-check.mjs';
import { LIVE, VERSION } from './support/python.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const runCli = (...args) => spawnSync(process.execPath, ['src/cli.js', ...args], {
  cwd: ROOT, encoding: 'utf8', timeout: 20000,
});

test('diff-schema predicates identify all four categories on hand-built machines', () => {
  const py = python(VERSION);
  const js = javascript();
  const asts = [
    parse('^[0-9]+(?![\\s\\S])', py).ast,
    parse('^[0-9]+(?![\\s\\S])', js).ast,
    parse('^\\d+$', py).ast,
    parse('^\\d+$', js).ast,
  ];
  const alphabet = new Alphabet(asts.flatMap((a, i) => setsOf(a, i % 2 === 0 ? py : js)));
  const machines = asts.map((a, i) => buildMachine(Machine, a, i % 2 === 0 ? py : js, alphabet));
  const reg = compareFour(machines, DIFF_PREDICATES.newDisagreement);
  assert.equal(reg.verdict, 'found');
  assert.deepEqual(reg.bits, [false, false, true, false]);

  const pair = diffPatternPair('^[0-9]+(?![\\s\\S])', '^\\d+$', { python: VERSION });
  assert.equal(pair.status, 'changed');
  assert.ok(pair.categories.includes('newDisagreement'));
  assert.ok(pair.categories.includes('pythonChanged'));
  assert.ok(!pair.categories.includes('resolvedDisagreement'));
  assert.equal(pair.suggestedFix, '^[0-9]+(?![\\s\\S])');

  const resolved = diffPatternPair('^\\d+$', '^[0-9]+(?![\\s\\S])', { python: VERSION });
  assert.ok(resolved.categories.includes('resolvedDisagreement'));
  assert.ok(!resolved.categories.includes('newDisagreement'));

  const bothChanged = diffPatternPair('^a(?![\\s\\S])', '^b(?![\\s\\S])', { python: VERSION });
  assert.deepEqual(bothChanged.categories.sort(), ['javascriptChanged', 'pythonChanged']);
  assert.equal(bothChanged.findings.pythonChanged.witness, 'a');
  assert.equal(bothChanged.findings.javascriptChanged.witness, 'a');
});

test('diffSchemas classifies every category and replays regression witnesses natively', async (t) => {
  const oldSchema = JSON.stringify({
    type: 'object',
    properties: {
      sameRule: { pattern: '^[a-z]+(?![\\s\\S])' },
      regressed: { pattern: '^[0-9]+(?![\\s\\S])' },
      fixed: { pattern: '^\\d+$' },
      shifted: { pattern: '^a(?![\\s\\S])' },
      dropped: { pattern: '^old(?![\\s\\S])' },
    },
  });
  const newSchema = JSON.stringify({
    type: 'object',
    properties: {
      sameRule: { pattern: '^[a-z]+(?![\\s\\S])' },
      regressed: { pattern: '^\\d+$' },
      fixed: { pattern: '^[0-9]+(?![\\s\\S])' },
      shifted: { pattern: '^b(?![\\s\\S])' },
      added: { pattern: '^new(?![\\s\\S])' },
    },
  });
  const report = diffSchemas(oldSchema, newSchema, { python: VERSION });
  assert.equal(report.summary.unchanged, 1);
  assert.equal(report.summary.newDisagreement, 1);
  assert.equal(report.summary.resolvedDisagreement, 1);
  assert.equal(report.summary.pythonChanged, 3);
  assert.equal(report.summary.javascriptChanged, 1);
  assert.equal(report.summary.added, 1);
  assert.equal(report.summary.removed, 1);
  assert.equal(schemaDiffExitCode(report), 1);

  if (!LIVE) return t.skip('live Python required');
  for (const entry of report.entries.filter((e) => e.findings?.newDisagreement)) {
    const f = entry.findings.newDisagreement;
    const [po, jo, pn, jn] = await Promise.all([
      runNativeOne('python', entry.before, { python: VERSION }, [f.witness]),
      runNativeOne('javascript', entry.before, {}, [f.witness]),
      runNativeOne('python', entry.after, { python: VERSION }, [f.witness]),
      runNativeOne('javascript', entry.after, {}, [f.witness]),
    ]);
    assert.equal(po.results[0], f.old.python, 'old Python');
    assert.equal(jo.results[0], f.old.javascript, 'old JS');
    assert.equal(pn.results[0], f.new.python, 'new Python');
    assert.equal(jn.results[0], f.new.javascript, 'new JS');
  }
});

test('diff-schema returns undecided on budget cut-off, never clean exit 0', () => {
  const pair = diffPatternPair('^(a|b)*c$', '^(a|b)*d$', { python: VERSION, limits: { states: 2 } });
  assert.equal(pair.status, 'undecided');
  const report = diffSchemas(
    JSON.stringify({ pattern: '^(a|b)*c$' }),
    JSON.stringify({ pattern: '^(a|b)*d$' }),
    { python: VERSION, limits: { states: 2 } },
  );
  assert.equal(report.summary.undecided, 1);
  assert.equal(schemaDiffExitCode(report), 2);
});

test('diff-schema handles hostile schemas and CLI modes cleanly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ff-diff-'));
  try {
    const oldClean = join(dir, 'old-clean.json');
    const newClean = join(dir, 'new-clean.json');
    const newReg = join(dir, 'new-reg.json');
    const dupKey = join(dir, 'dup.json');
    const refLoop = join(dir, 'ref.json');
    const nonStr = join(dir, 'nonstr.json');
    writeFileSync(oldClean, JSON.stringify({ properties: { id: { pattern: '^[0-9]+(?![\\s\\S])' } } }));
    writeFileSync(newClean, JSON.stringify({ properties: { id: { pattern: '^[0-9]+(?![\\s\\S])' } } }));
    writeFileSync(newReg, JSON.stringify({ properties: { id: { pattern: '^\\d+$' } } }));
    writeFileSync(dupKey, '{"pattern":"a","pattern":"b"}');
    writeFileSync(refLoop, JSON.stringify({ $ref: '#', pattern: '^a(?![\\s\\S])' }));
    writeFileSync(nonStr, JSON.stringify({ pattern: 123 }));

    const clean = runCli('--python', VERSION, '--no-live', '--diff-schema', oldClean, newClean);
    assert.equal(clean.status, 0, clean.stdout + clean.stderr);
    assert.match(clean.stdout, /unchanged 1/);

    const reg = runCli('--python', VERSION, '--no-live', '--json', '--diff-schema', oldClean, newReg);
    assert.equal(reg.status, 1, reg.stdout + reg.stderr);
    const parsed = JSON.parse(reg.stdout);
    assert.equal(parsed.summary.newDisagreement, 1);
    assert.ok(parsed.entries[0].suggestedFix);

    const dup = runCli('--python', VERSION, '--no-live', '--diff-schema', dupKey, newClean);
    assert.equal(dup.status, 3, dup.stdout + dup.stderr);

    const loop = runCli('--python', VERSION, '--no-live', '--diff-schema', refLoop, refLoop);
    assert.equal(loop.status, 0, loop.stdout + loop.stderr);

    const ns = runCli('--python', VERSION, '--no-live', '--diff-schema', nonStr, nonStr);
    assert.equal(ns.status, 0, ns.stdout + ns.stderr);
    assert.match(ns.stdout, /not a string/);

    const bad = runCli('--diff-schema', oldClean);
    assert.equal(bad.status, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
