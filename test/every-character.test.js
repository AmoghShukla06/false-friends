// Test 2: every character. Each character class the tool uses must contain exactly
// the characters the real engine accepts, checked on all 1,112,064 Unicode scalars.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CharSet, SCALARS } from '../src/charset.js';
import { python as pythonDialect, javascript as javascriptDialect, availablePythonVersions } from '../src/dialects.js';
import { findPythons } from '../src/engines.js';
import { VERSION, NOTICE, LIVE, recorded } from './support/python.js';

const GENERATOR = fileURLToPath(new URL('../tools/make-tables.py', import.meta.url));

/** The set of scalars for which `accepts` is true, built by asking about each one. */
function setWhere(accepts) {
  const bounds = [];
  let inside = false;
  for (let code = 0; code < 0x110000; code++) {
    const accepted = (code < 0xd800 || code > 0xdfff) && accepts(String.fromCodePoint(code));
    if (accepted !== inside) {
      bounds.push(code);
      inside = accepted;
    }
  }
  if (inside) bounds.push(0x110000);
  return new CharSet(bounds);
}

function firstDifference(a, b) {
  const diff = a.subtract(b).union(b.subtract(a)).intersect(SCALARS);
  return diff.isEmpty() ? null : 'U+' + diff.first().toString(16).toUpperCase().padStart(4, '0');
}

function assertSameSet(actual, expected, label) {
  const where = firstDifference(actual.intersect(SCALARS), expected.intersect(SCALARS));
  assert.equal(where, null, `${label} differs from the real engine first at ${where}`);
}

test(NOTICE, () => {});

test('JavaScript: \\d \\w \\s, the dot and the \\b word set match V8 on every character', () => {
  const dialect = javascriptDialect();
  const checks = {
    digit: /^\d$/u,
    word: /^\w$/u,
    space: /^\s$/u,
    dot: /^.$/u,
  };
  for (const [name, regex] of Object.entries(checks)) {
    assertSameSet(dialect[name], setWhere((c) => regex.test(c)), `JavaScript ${name}`);
  }
  // A one-character string has \b at its start exactly when it is a word character.
  assertSameSet(dialect.wordChars, setWhere((c) => /^\b/u.test(c)), 'JavaScript \\b word set');
});

test(`Python ${VERSION}: \\d \\w \\s, the dot and the \\b word set match re on every character`, () => {
  let real;
  if (LIVE) {
    const [install] = findPythons(VERSION);
    const args = [...install.args, '-X', 'utf8', '-I', GENERATOR, '--json'];
    real = JSON.parse(execFileSync(install.command, args, { encoding: 'utf8', maxBuffer: 1 << 26 }));
  } else {
    real = recorded('every-character');
    assert.ok(real, `no live Python ${VERSION} and no recorded answers`);
  }
  const dialect = pythonDialect(VERSION);
  for (const name of ['digit', 'word', 'space', 'dot', 'identStart', 'identContinue']) {
    assertSameSet(dialect[name], CharSet.fromBounds(real[name]), `Python ${name}`);
  }
  assertSameSet(dialect.wordChars, CharSet.fromBounds(real.boundary), 'Python \\b word set');
});

// Each table must also match what its own Python recorded, including versions not
// installed here (3.14's answers were recorded in Pyodide by tools/make-tables.html).
for (const version of availablePythonVersions()) {
  test(`Python ${version}: the table matches every character recorded from Python ${version}`, () => {
    const file = new URL(`./recorded/every-character-${version}.json`, import.meta.url);
    assert.ok(existsSync(file), `no recorded answers for Python ${version}`);
    const real = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(real.python.split('.').slice(0, 2).join('.'), version);
    const dialect = pythonDialect(version);
    for (const name of ['digit', 'word', 'space', 'dot', 'identStart', 'identContinue']) {
      assertSameSet(dialect[name], CharSet.fromBounds(real[name]), `Python ${version} ${name}`);
    }
    assertSameSet(dialect.wordChars, CharSet.fromBounds(real.boundary), `Python ${version} \\b word set`);
  });
}

test('Switching a Python rule to JavaScript gives exactly the JavaScript set', () => {
  const js = javascriptDialect();
  const switched = pythonDialect(VERSION, { asJavaScript: ['digit', 'word', 'space', 'dot', 'boundary'] });
  for (const name of ['digit', 'word', 'space', 'dot', 'wordChars']) {
    assert.ok(switched[name].equals(js[name]), name);
  }
});

// ---- A real SchemaStore edit, checked by the real engines alone ----------------------------------
// SchemaStore commit 5857071 changed linutil-tabs.json /properties/directories/items/pattern from
// [^ ] to \S. Each pattern below is one character class under an unanchored search, and none matches
// the empty string, so a string matches exactly when one of its characters does: comparing the sets
// of scalars each engine rejects settles every string, for this family of patterns only. No part of
// False Friends (parser, tables, matcher) is used to compute these sets, except reading the repair
// it emits.
const LINUTIL = {
  old: '[^ ]',
  new: '\\S',
  tried: '[^\\t-\\r ]',
  repair: '[^\\t-\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]',
};
const JS_ONLY = [0x1c, 0x1d, 0x1e, 0x1f, 0x85]; // \S matches these in JavaScript only
const PY_ONLY = [0xfeff]; // and this in Python only
// What JavaScript's \S rejected that [^\t-\r ] now accepts: every other JavaScript space.
const TRIED_CHANGES = [0xa0, 0x1680, ...Array.from({ length: 11 }, (_, k) => 0x2000 + k), 0x2028, 0x2029,
  0x202f, 0x205f, 0x3000, 0xfeff];

function jsRejected(pattern) {
  const regex = new RegExp(pattern, 'u');
  const out = [];
  for (let c = 0; c < 0x110000; c++) {
    if ((c < 0xd800 || c > 0xdfff) && !regex.test(String.fromCodePoint(c))) out.push(c);
  }
  return out;
}

const PY_REJECTED = `
import json, re, sys
out = []
for p in json.load(sys.stdin):
    r = re.compile(p)
    out.append([c for c in range(0x110000) if not 0xD800 <= c <= 0xDFFF and not r.search(chr(c))])
print(json.dumps(out))
`;

const minus = (a, b) => a.filter((c) => !b.includes(c));

test('linutil-tabs: the emitted repair keeps JavaScript\'s \\S exactly; the tried repair changes 19',
  async () => {
  const { analyze } = await import('../src/analyze.js');
  assert.equal(analyze(LINUTIL.new, { python: '3.14', explain: false }).fix.pattern, LINUTIL.repair);
  const js = Object.fromEntries(Object.entries(LINUTIL).map(([k, p]) => [k, jsRejected(p)]));
  assert.deepEqual(js.old, [0x20]);
  assert.equal(js.new.length, 25);
  assert.deepEqual(js.repair, js.new, 'the repair rejects exactly what JavaScript\'s \\S rejects');
  assert.deepEqual(minus(js.new, js.tried), TRIED_CHANGES);
  assert.deepEqual(minus(js.tried, js.new), []);
  // A repair with one character missing is caught, and the check names it.
  const broken = jsRejected(LINUTIL.repair.replace('\\ufeff', ''));
  assert.deepEqual(minus(js.new, broken), [0xfeff]);
});

test(`linutil-tabs: real Python ${VERSION} and JavaScript disagree on six characters of \\S, none of the repair`, {
  skip: LIVE ? false : 'needs a live Python (the JavaScript half above runs everywhere)',
}, () => {
  const [install] = findPythons(VERSION);
  const planted = LINUTIL.repair + '|^\\x20{32}(?![\\s\\S])';
  const patterns = [...Object.values(LINUTIL), planted];
  const args = [...install.args, '-X', 'utf8', '-I', '-c', PY_REJECTED];
  const input = JSON.stringify(patterns);
  const rejected = JSON.parse(execFileSync(install.command, args, { input, encoding: 'utf8' }));
  const py = Object.fromEntries(Object.keys(LINUTIL).map((k, i) => [k, rejected[i]]));
  const js = Object.fromEntries(Object.entries(LINUTIL).map(([k, p]) => [k, jsRejected(p)]));
  assert.deepEqual(py.old, js.old);
  assert.deepEqual(minus(py.new, js.new), JS_ONLY, 'rejected by Python only');
  assert.deepEqual(minus(js.new, py.new), PY_ONLY, 'rejected by JavaScript only');
  assert.deepEqual(py.tried, js.tried, 'the tried repair makes the engines agree...');
  assert.deepEqual(py.repair, js.repair, 'and so does the emitted repair');
  assert.deepEqual(rejected[4], py.repair, 'the planted exception escapes every scalar in Python');
  assert.deepEqual(py.repair, js.new, '...but only the emitted one keeps JavaScript\'s meaning');
});

test('planted 32-space exception escapes every scalar in JavaScript but changes exactly the anchored length', () => {
  const planted = LINUTIL.repair + '|^\\x20{32}(?![\\s\\S])';
  assert.deepEqual(jsRejected(planted), jsRejected(LINUTIL.new));
  const regex = new RegExp(planted, 'u');
  for (const input of [' '.repeat(31), ' '.repeat(33), '\n' + ' '.repeat(32),
    ' '.repeat(32) + '\n', '\t' + ' '.repeat(31), '\u00a0' + ' '.repeat(31)]) {
    assert.equal(regex.test(input), false, JSON.stringify(input));
  }
  assert.equal(regex.test(' '.repeat(32)), true);
  assert.equal(regex.test('A'), true);
});

test('planted 32-space exception has matching native Python and JavaScript boundaries', {
  skip: LIVE ? false : 'needs a live Python',
}, () => {
  const planted = LINUTIL.repair + '|^\\x20{32}(?![\\s\\S])';
  const strings = [' '.repeat(31), ' '.repeat(32), ' '.repeat(33), '\n' + ' '.repeat(32),
    ' '.repeat(32) + '\n', '\t' + ' '.repeat(31), '\u00a0' + ' '.repeat(31), 'A', ''];
  const [install] = findPythons(VERSION);
  const source = 'import json,re,sys\np,s=json.load(sys.stdin)\nprint(json.dumps([bool(re.search(p,x)) for x in s]))';
  const args = [...install.args, '-X', 'utf8', '-I', '-c', source];
  const input = JSON.stringify([planted, strings]);
  const py = JSON.parse(execFileSync(install.command, args, { encoding: 'utf8', input }));
  const js = strings.map(text => new RegExp(planted, 'u').test(text));
  assert.deepEqual(js, [false, true, false, false, false, false, false, true, false]);
  assert.deepEqual(py, js);
});

// Which tests to keep (web/keep-tests.js). Every pattern here is one character class under unanchored
// search, so a string's answers are the OR of its characters' answers, and the empty string is rejected
// by all. The answers of every scalar, read from the real engines, therefore settle every string.
test('linutil-tabs: three inputs are the fewest that tell the four behaviours apart, over every string', async () => {
  const { INPUTS, CONTROL, BEHAVIOURS } = await import('../web/keep-tests.js');
  const { smallestSuite, confusedPairs } = await import('../web/minimal-suite.js');
  let real;
  if (LIVE) {
    const [install] = findPythons(VERSION);
    const args = [...install.args, '-X', 'utf8', '-I', GENERATOR, '--json'];
    real = JSON.parse(execFileSync(install.command, args, { encoding: 'utf8', maxBuffer: 1 << 26 }));
  } else {
    real = recorded('every-character');
  }
  const pythonSpace = CharSet.fromBounds(real.space); // Python's \S accepts exactly what is not in \s
  const js = { old: new RegExp(LINUTIL.old, 'u'), javascript: new RegExp(LINUTIL.new, 'u'),
    tried: new RegExp(LINUTIL.tried, 'u') };
  const answersOf = (text) => BEHAVIOURS.map(({ id }) => (id === 'python'
    ? [...text].some((c) => !pythonSpace.has(c.codePointAt(0))) : js[id].test(text)));
  const key = (answers) => answers.map(Number).join('');
  const seen = new Map();
  for (let c = 0; c < 0x110000; c++) {
    if (c >= 0xd800 && c <= 0xdfff) continue;
    const answers = answersOf(String.fromCodePoint(c));
    if (!seen.has(key(answers))) seen.set(key(answers), answers);
  }
  assert.deepEqual([...seen.keys()].sort(), ['0000', '1000', '1001', '1011', '1101', '1111']);
  // OR-ing any two scalar answer patterns gives one already seen, and so does the empty string.
  assert.deepEqual(answersOf(''), [false, false, false, false]);
  for (const a of seen.values()) for (const b of seen.values()) assert.ok(seen.has(key(a.map((x, i) => x || b[i]))));
  // So every string's answers are one of these six. No two tell all four behaviours apart; three do.
  const patterns = [...seen.values()];
  const suite = smallestSuite(patterns);
  assert.equal(suite.rows.length, 3);
  assert.deepEqual(suite.unresolved, []);
  for (let a = 0; a < patterns.length; a++) {
    for (let b = a + 1; b < patterns.length; b++) assert.notDeepEqual(confusedPairs(patterns, [a, b]), []);
  }
  // The three inputs shown have exactly the pinned answers, and each one is needed.
  for (const input of [...INPUTS, CONTROL]) assert.deepEqual(answersOf(input.text), input.answers, input.name);
  const shown = INPUTS.map((input) => input.answers);
  assert.deepEqual(confusedPairs(shown, [0, 1, 2]), []);
  assert.deepEqual(confusedPairs(shown, [1, 2]), [[0, 3]], 'without TAB: the old rule and the tried repair');
  assert.deepEqual(confusedPairs(shown, [0, 2]), [[1, 2]], 'without U+FEFF: Python and JavaScript');
  assert.deepEqual(confusedPairs(shown, [0, 1]), [[1, 3]], 'without U+00A0: Python and the tried repair');
});
