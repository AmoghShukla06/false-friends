// Test 20: two texts of one rule. A Python text and a JavaScript text are compared with the same
// proof as one pattern (src/pair.js). The Home Assistant entity-id rule, written once in Python for
// the backend and once in TypeScript for the frontend, is the real case: each side accepts a
// string the other rejects, and both strings are checked in the real engines.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { analyzePair } from '../src/pair.js';
import { analyze } from '../src/analyze.js';
import { astralInterior } from '../src/interior.js';
import { showString } from '../src/format.js';
import { VERSION, NOTICE, LIVE, python, stopPython } from './support/python.js';
import { DIFFERENT, SAME, WONT_LOAD } from './answer-key.js';

const raw = String.raw;
after(stopPython);

// homeassistant/core.py at 8b4af9a7 (VALID_ENTITY_ID, used with .match) and the frontend's
// src/common/entity/valid_entity_id.ts at 0d515e23 (a literal with no flags, used with .test).
export const HOME_ASSISTANT = {
  python: raw`^(?!.+__)(?!_)[\da-z_]+(?<!_)\.(?!_)[\da-z_]+(?<!_)\Z`,
  javascript: raw`^(\w+)\.(\w+)$`,
  options: { mode: 'match', legacy: true },
};

test(NOTICE, () => {});

test('Home Assistant: the frontend accepts "A.0", the backend accepts an Arabic-Indic zero', async () => {
  const { python: py, javascript: js, options } = HOME_ASSISTANT;
  const result = analyzePair(py, js, { python: VERSION, ...options });
  assert.equal(result.verdict, 'different');
  assert.equal(result.witness, 'A.0');
  assert.equal(result.matchedBy, 'javascript');
  assert.deepEqual(result.otherWay, { witness: String.fromCodePoint(0x660) + '.0', matchedBy: 'python' });
  // The real engines, on both strings and on an ordinary id both accept.
  assert.equal(new RegExp(js).test('A.0'), true);
  assert.equal(new RegExp(js).test(result.otherWay.witness), false);
  if (!LIVE) return;
  const reply = await (await python()).check(py, ['A.0', result.otherWay.witness, 'light.kitchen'], { mode: 'match' });
  assert.deepEqual(reply.results, [false, true, true]);
});

test('a pair of texts that mean the same is SAME, proved', () => {
  const cases = [
    [raw`^[0-9]+\Z`, raw`^[0-9]+$`],
    [raw`^(?P<year>[0-9]{4})-[0-9]{2}\Z`, raw`^(?<year>[0-9]{4})-[0-9]{2}$`],
  ];
  for (const [py, js] of cases) {
    const result = analyzePair(py, js, { python: '3.15' });
    const why = result.reason ?? result.feature ?? '';
    assert.equal(result.verdict, 'same', `${showString(py)} / ${showString(js)}: ${why}`);
  }
});

test('one text given to both sides gets the single-pattern verdict and shortest length', () => {
  for (const row of [...DIFFERENT, ...SAME.map((pattern) => ({ pattern }))]) {
    if (row.versions && !row.versions.includes(VERSION)) continue;
    const one = analyze(row.pattern, { python: VERSION, verdictOnly: true });
    const two = analyzePair(row.pattern, row.pattern, { python: VERSION });
    const name = showString(row.pattern);
    assert.equal(two.verdict, one.verdict, name);
    if (one.verdict === 'different') {
      assert.equal([...two.witness].length, [...one.witness].length, name);
      assert.equal(two.matchedBy, one.matchedBy, name);
    }
  }
});

test('each text is read only by its own language', () => {
  // (?P<n>) and \Z are Python syntax, (?<n>) is JavaScript syntax: each loads where it is read.
  assert.equal(analyzePair(raw`(?P<n>a)\Z`, raw`(?<n>a)$`, { python: VERSION }).verdict, 'same');
  for (const row of WONT_LOAD.filter((r) => !r.versions)) {
    const asPython = analyzePair(row.pattern, 'a', { python: VERSION });
    const asJavaScript = analyzePair('a', row.pattern, { python: VERSION });
    assert.equal(asPython.verdict === 'wont-load', !row.python, `as Python: ${showString(row.pattern)}`);
    assert.equal(asJavaScript.verdict === 'wont-load', !row.javascript, `as JavaScript: ${showString(row.pattern)}`);
  }
});

test('--js on the command line: verdict, exit codes, and what it refuses to combine with', () => {
  const run = (...args) => spawnSync(process.execPath, ['src/cli.js', '--no-live', '--python', VERSION, ...args],
    { cwd: new URL('../', import.meta.url), encoding: 'utf8' });
  const { python: py, javascript: js } = HOME_ASSISTANT;
  const ha = run('--mode', 'match', '--no-u', '--js', js, py);
  assert.equal(ha.status, 1, ha.stderr);
  assert.match(ha.stdout, /^for Python {5}\^\(\?!\.\+__\)/m);
  assert.match(ha.stdout, /^for JavaScript \^\(\\w\+\)/m);
  assert.match(ha.stdout, /^shortest {7}"A\.0"$/m);
  assert.match(ha.stdout, /^other way {6}"\\u0660\.0" {2}U\+0660 {2}\(Python \d\.\d+ only\)$/m);
  assert.equal(run('--js', raw`^[0-9]+$`, raw`^[0-9]+\Z`).status, 0);
  assert.equal(run('--js', '(', 'a').status, 1); // only Python loads it
  assert.equal(JSON.parse(run('--json', '--js', 'b', 'a').stdout).pair, true);
  for (const extra of [['--runtimes'], ['--versions'], ['--tests', 'out'], ['--fix-candidate', 'a']]) {
    const refused = run(...extra, '--js', 'a', 'a');
    assert.equal(refused.status, 3, extra.join(' '));
    assert.match(refused.stderr, /--js compares two texts/);
  }
  assert.equal(run('--schema', 'docs/examples/broken.schema.json', '--js', 'a').status, 3);
});

test('\\p{...} in JavaScript: each set is the running engine\'s, and Python 3.15 matches it exactly', () => {
  // Python 3.15 and Node 24 share Unicode 17.0: \d is \p{Nd} and \w is [\p{L}\p{N}_].
  const unicode17 = process.versions.unicode === '17.0';
  for (const [py, js] of [[raw`^\d+\Z`, raw`^\p{Nd}+$`], [raw`^\w+\Z`, raw`^[\p{L}\p{N}_]+$`]]) {
    const result = analyzePair(py, js, { python: '3.15' });
    if (unicode17) assert.equal(result.verdict, 'same', js);
    assert.ok(result.notes.some((note) => /\\p\{\.\.\.\} sets were read from this engine/.test(note)));
  }
  // Python 3.14 has Unicode 16.0: ten digits are new in 17.0, and the first is U+11DE0.
  const older = analyzePair(raw`^\d+\Z`, raw`^\p{Nd}+$`, { python: '3.14' });
  if (unicode17) assert.equal(older.witness, String.fromCodePoint(0x11de0));
  assert.equal(analyzePair(raw`^\W\Z`, raw`^\P{L}$`, { python: '3.15' }).witness, '0');
  assert.equal(analyzePair('a', raw`\p{Foo}`, { python: VERSION }).verdict, 'wont-load');
  const folded = analyzePair('a', raw`\p{Lu}`, { python: VERSION, ignoreCase: true });
  assert.equal(folded.verdict, 'not-supported');
  assert.equal(folded.feature, 'Unicode property escapes with ignore case');
});

test('M4: live CLI pair check runs the JavaScript pattern on the JavaScript side', () => {
  const r = spawnSync(process.execPath, ['src/cli.js', '--python', VERSION, '--js', 'a', 'b'], {
    cwd: new URL('../', import.meta.url), encoding: 'utf8',
  });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^DIFFERENT\b/m);
});

const bs = '\\';
const astralPy = `[${bs}U00010000-${bs}U0010ffff]`;
const astralJs = `[${bs}u{10000}-${bs}u{10ffff}]`;
const interiorLabel = astralInterior ? 'astralInterior=true' : 'astralInterior=false';

test(`contradictory dollar lookaheads at astral interior (${interiorLabel})`, () => {
  const contradict = '(?=$)(?!$)';
  assert.equal(analyzePair('(?!)a', contradict, { python: VERSION }).verdict, 'same');
  assert.equal(analyze(contradict, { python: VERSION }).verdict, 'same');
  const variants = [
    ['(?=$)(?!$)', 'cat'],
    ['(?!$)(?=$)', 'cat'],
    ['(?=(?:$))(?!$)', 'cat'],
    ['(?=$)(?!$)', 'rain'],
    ['(?=$)(?!$)', 'test'],
    ['(?=$)(?!$)', 'abc123'],
    ['(?=$)(?!$)', 'hi'],
  ];
  for (const [dead, suffix] of variants) {
    const js = `${dead}|${astralJs}(?!${suffix})`;
    const pair = analyzePair(astralPy, js, { python: VERSION });
    assert.equal(pair.verdict, 'different', js);
    assert.equal(pair.matchedBy, 'python', js);
    assert.equal(Array.from(pair.witness).length, 1 + suffix.length, js);
    assert.ok(pair.witness.endsWith(suffix), js);
  }
  const catJs = `(?=$)(?!$)|${astralJs}(?!cat)`;
  const argsList = [
    ['src/cli.js', '--python', VERSION, '--no-live', '--js', catJs, astralPy],
    ...(LIVE ? [['src/cli.js', '--python', VERSION, '--js', catJs, astralPy]] : []),
  ];
  for (const args of argsList) {
    const r = spawnSync(process.execPath, args, { cwd: new URL('../', import.meta.url), encoding: 'utf8' });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /^DIFFERENT\b/m);
    assert.match(r.stdout, /Python \d\.\d+ matches, JavaScript does not/);
  }
});

test('D1: Python comment with escaped ) differs from JS across all supported Pythons', () => {
  for (const version of ['3.12', '3.13', '3.14', '3.15']) {
    const pair = analyzePair(raw`^(?#\)(b|)1234`, raw`^b?1234`, { python: version });
    assert.equal(pair.verdict, 'different', `Python ${version}`);
    assert.equal(pair.witness, 'b1234', `Python ${version}`);
    assert.equal(pair.matchedBy, 'javascript', `Python ${version}`);
  }
});
