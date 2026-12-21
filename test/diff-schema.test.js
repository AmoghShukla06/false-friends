// Cross-language schema regression detection (--diff-schema old new).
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
import { diffPatterns, diffPatternPair, diffSchemas, schemaDiffExitCode, DIFF_PREDICATES } from '../src/diff-schema.js';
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

    // Non-string pattern is a structural problem: exits 3, never 0.
    const ns = runCli('--python', VERSION, '--no-live', '--diff-schema', nonStr, nonStr);
    assert.equal(ns.status, 3, ns.stdout + ns.stderr);
    assert.match(ns.stdout, /INVALID/);
    assert.match(ns.stdout, /not a string/);

    const bad = runCli('--diff-schema', oldClean);
    assert.equal(bad.status, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('unified exit-code contract for --diff-schema load status and structural problems', () => {
  const bs = '\\';
  const dir = mkdtempSync(join(tmpdir(), 'ff-diff-contract-'));
  try {
    const put = (name, obj) => {
      const p = join(dir, name);
      writeFileSync(p, JSON.stringify(obj));
      return p;
    };
    const empty = put('empty.json', {});
    const oldFoo = put('old-foo.json', { properties: { id: { pattern: 'foo' } } });
    const oldPyOnly = put('old-py.json', { properties: { id: { pattern: `${bs}Afoo` } } });
    const rows = [
      ['foo -> pattern: 3', oldFoo, put('c1.json', { properties: { id: { pattern: 3 } } }), 3],
      ['foo -> \\Afoo\\Z', oldFoo, put('c2.json', { properties: { id: { pattern: `${bs}Afoo${bs}Z` } } }), 1],
      ['foo -> (', oldFoo, put('c3.json', { properties: { id: { pattern: '(' } } }), 3],
      ['absent -> \\Afoo\\Z', empty, put('c4.json', { properties: { id: { pattern: `${bs}Afoo${bs}Z` } } }), 1],
      ['absent -> patternProperties: 3', empty, put('c5.json', { patternProperties: 3 }), 3],
      ['switched side (\\Afoo -> \\p{L})', oldPyOnly, put('c6.json', { properties: { id: { pattern: `${bs}p{L}` } } }),
        1],
      ['same one-side (\\Afoo -> \\Abar)', oldPyOnly,
        put('c7.json', { properties: { id: { pattern: `${bs}Abar` } } }), 2],
      ['resolved load (\\Afoo -> foo)', oldPyOnly, oldFoo, 0],
    ];
    for (const [label, a, b, expected] of rows) {
      const r = runCli('--python', VERSION, '--no-live', '--diff-schema', a, b);
      assert.equal(r.status, expected, `${label}: got ${r.status}\n${r.stdout}${r.stderr}`);
    }
    const sameOneJson = JSON.parse(
      runCli('--python', VERSION, '--no-live', '--json', '--diff-schema', oldPyOnly,
        put('c7b.json', { properties: { id: { pattern: `${bs}Abar` } } })).stdout,
    );
    assert.match(sameOneJson.entries[0].reason, /still fails to load in JavaScript; not compared/);
    const resolvedJson = JSON.parse(
      runCli('--python', VERSION, '--no-live', '--json', '--diff-schema', oldPyOnly, oldFoo).stdout,
    );
    assert.equal(resolvedJson.entries[0].loadStatus, 'resolved-load');
    assert.equal(resolvedJson.entries[0].status, 'resolved');
    assert.equal(resolvedJson.summary.loadFixed, 1);
    const resolvedText = runCli('--python', VERSION, '--no-live', '--diff-schema', oldPyOnly, oldFoo).stdout;
    assert.match(resolvedText, /summary +now loads in both 1/);

    // Now loads in both engines, but they disagree: a regression, with its witness and a fix, never "resolved".
    const digits = put('c8.json', { properties: { id: { pattern: `^${bs}d+$` } } });
    const loadFixed = runCli('--python', VERSION, '--no-live', '--diff-schema', oldPyOnly, digits);
    assert.equal(loadFixed.status, 1, loadFixed.stdout);
    assert.match(loadFixed.stdout, /REGRESSION/);
    assert.match(loadFixed.stdout, /witness: "\\u0660"/);
    assert.match(loadFixed.stdout, /but they disagree on it/);
    assert.match(loadFixed.stdout, /portable: /);
    assert.doesNotMatch(loadFixed.stdout, /resolved:/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('schemaDiffExitCode enforces exact precedence: live 4 > 1 > error 4 > 3 > 2 > 0', () => {
  const base = { summary: { undecided: 0, notSupported: 0 }, problems: [], entries: [] };
  const liveBad = { categories: ['newDisagreement'], live: { agrees: false } };
  const reg = { categories: ['newDisagreement'] };
  const err = { status: 'error' };
  const prob = { path: '/pattern', message: 'bad' };
  const unsup = { status: 'not-supported' };
  assert.equal(schemaDiffExitCode({ ...base, entries: [liveBad, reg] }), 4);
  assert.equal(schemaDiffExitCode({ ...base, problems: [prob], entries: [reg, err, unsup] }), 1);
  assert.equal(schemaDiffExitCode({ ...base, problems: [prob], entries: [err, unsup] }), 4);
  assert.equal(schemaDiffExitCode({ ...base, problems: [prob], entries: [unsup] }), 3);
  assert.equal(schemaDiffExitCode({ ...base, summary: { undecided: 1, notSupported: 0 }, entries: [unsup] }), 2);
  assert.equal(schemaDiffExitCode({ ...base, entries: [{ status: 'resolved', loadStatus: 'resolved-load' }] }), 0);
});

test('diffPatterns shares one code path with diffPatternPair for the Regression Lab', () => {
  const before = '^[0-9]{4}-(0[1-9]|1[0-2])-01(?![\\s\\S])';
  const after = '^\\d{4}-(0[1-9]|1[0-2])-01$';
  const res = diffPatterns(before, after, { python: VERSION });
  assert.deepEqual(res, diffPatternPair(before, after, { python: VERSION }));
  assert.ok(res.categories.includes('newDisagreement'));
  assert.equal(res.findings.newDisagreement.witness, '000' + String.fromCodePoint(0x0660) + '-01-01');
  assert.equal(res.suggestedFix, before);
});

test('a rewrite that keeps the meaning in both languages reports no repair and no regression', () => {
  // ^\d+$ disagrees between the languages before and after, on exactly the same strings.
  const d = diffPatternPair('^\\d+$', '^(?:\\d)+$', { python: '3.14' });
  assert.equal(d.status, 'equivalent', JSON.stringify(d.categories));
  assert.deepEqual(d.categories, []);
});

test('a repair is reported only when a disagreement goes away', () => {
  const d = diffPatternPair('^\\d+$', '^[0-9]+$', { python: '3.14' });
  assert.ok(d.categories.includes('resolvedDisagreement'));
  assert.ok(d.categories.includes('pythonChanged'));
  // The old string split the languages; after the edit both reject it.
  const f = d.findings.resolvedDisagreement;
  assert.notEqual(f.old.python, f.old.javascript);
  assert.equal(f.new.python, f.new.javascript);
});

// A real SchemaStore edit: commit 5857071898099235af50efb62a14605414e370cf changed
// src/schemas/json/linutil-tabs.json /properties/directories/items/pattern from [^ ] to \S.
const linutil = (pattern) => JSON.stringify({
  type: 'object', properties: { directories: { type: 'array', items: { type: 'string', pattern } } },
});
const LINUTIL_REPAIR = '[^\\t-\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]';

test('linutil-tabs 5857071: the diff finds the new disagreement at U+001C, and a tab both languages dropped', () => {
  const report = diffSchemas(linutil('[^ ]'), linutil('\\S'), { python: '3.14' });
  const entry = report.entries.find((e) => e.path === '/properties/directories/items/pattern');
  assert.deepEqual(entry.categories, ['newDisagreement', 'pythonChanged', 'javascriptChanged']);
  assert.deepEqual(entry.findings.newDisagreement.witness, '\u001c');
  assert.deepEqual(entry.findings.newDisagreement.old, { python: true, javascript: true });
  assert.deepEqual(entry.findings.newDisagreement.new, { python: false, javascript: true });
  // The tab: both languages stopped matching it together, a policy change and not a regression.
  assert.equal(entry.findings.pythonChanged.witness, '\t');
  assert.equal(schemaDiffExitCode(report), 1);
});

test('linutil-tabs 5857071: a plausible repair is refused at U+00A0; the emitted one passes both proofs', async () => {
  const { judgeCandidate } = await import('../src/candidate.js');
  const tried = judgeCandidate('\\S', '[^\\t-\\r ]', { python: '3.14' });
  assert.equal(tried.ok, false);
  assert.equal(tried.failed, 'unchanged', 'the languages agree on it; JavaScript\'s meaning changed');
  assert.match(tried.reason, /"\\u00a0" would match now and did not before/);
  assert.equal(tried.suggested, LINUTIL_REPAIR);
  assert.equal(judgeCandidate('\\S', LINUTIL_REPAIR, { python: '3.14' }).ok, true);
  // Diffing the old rule against the repair: ordinary changes, but no new disagreement.
  const repaired = diffPatternPair('[^ ]', LINUTIL_REPAIR, { python: '3.14' });
  assert.deepEqual(repaired.categories, ['pythonChanged', 'javascriptChanged']);
});
