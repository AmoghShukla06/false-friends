// Test 3: the small world. Thousands of small patterns, each run on all 585 strings
// of length 0 to 3 over 8 characters chosen to expose every known difference.
// The tool's machines must give each real engine's own answer on every string,
// and the tool may never call a pattern SAME if the engines split on any of them.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/parse.js';
import { python as pythonDialect, javascript as javascriptDialect } from '../src/dialects.js';
import { Alphabet, Machine, setsOf } from '../src/machine.js';
import { analyze } from '../src/analyze.js';
import { showString } from '../src/format.js';
import { VERSION, NOTICE, python, stopPython, recorded } from './support/python.js';
import { allStrings, decodeBits, SMALL_WORLD_CHARS } from './support/text.js';
import { smallWorldPatterns } from './support/patterns.js';

after(stopPython);

const STRINGS = allStrings(SMALL_WORLD_CHARS, 3);

// Python's answers, fetched once per pattern and shared by both tests below.
const pythonAnswers = new Map();
async function pythonResults(pattern) {
  if (!pythonAnswers.has(pattern)) {
    const py = await python();
    const record = py ? null : recorded('small-world');
    if (!py) assert.ok(record, 'no live Python and no recorded answers');
    const answers = py ? (await py.check(pattern, STRINGS)).results : decodeBits(record[pattern], STRINGS.length);
    pythonAnswers.set(pattern, answers);
  }
  return pythonAnswers.get(pattern);
}

function machineFor(pattern, dialect) {
  const { ast } = parse(pattern, dialect);
  return new Machine(ast, dialect, new Alphabet(setsOf(ast, dialect)));
}

test(NOTICE, () => {});

test('the small world has 585 strings', () => {
  assert.equal(STRINGS.length, 585);
});

test('a shortest witness survives exhaustive comparison with shorter strings', async () => {
  let checked = 0;
  for (const pattern of smallWorldPatterns()) {
    const result = analyze(pattern, { python: VERSION, verdictOnly: true });
    if (result.verdict !== 'different') continue;
    const py = await pythonResults(pattern);
    const js = new RegExp(pattern, 'u');
    const length = Array.from(result.witness).length;
    for (const [i, text] of STRINGS.entries()) {
      if (Array.from(text).length >= length) continue;
      assert.equal(js.test(text), py[i], pattern);
      checked++;
    }
  }
  assert.ok(checked > 0);
});

test('machines agree with both real engines on every small-world string', async () => {
  const pyDialect = pythonDialect(VERSION);
  const jsDialect = javascriptDialect();
  const patterns = smallWorldPatterns();
  let checked = 0;
  for (const pattern of patterns) {
    const pm = machineFor(pattern, pyDialect);
    const jm = machineFor(pattern, jsDialect);
    const regex = new RegExp(pattern, 'u');
    const pyReal = await pythonResults(pattern);
    STRINGS.forEach((s, k) => {
      const where = `${showString(pattern)} on ${showString(s)}`;
      if (pm.matches(s) !== pyReal[k]) assert.fail(`Python ${VERSION}: ${where} should be ${pyReal[k]}`);
      if (jm.matches(s) !== regex.test(s)) assert.fail(`JavaScript: ${where} should be ${regex.test(s)}`);
    });
    checked += STRINGS.length;
  }
  assert.ok(patterns.length > 1000, `${patterns.length} patterns`);
  assert.ok(checked > 500000);
});

test('the tool never says SAME when the real engines split on a small-world string', async () => {
  let same = 0;
  for (const pattern of smallWorldPatterns()) {
    const result = analyze(pattern, { python: VERSION, verdictOnly: true });
    assert.deepEqual(result.methods, ['forward', 'backward'], pattern);
    const py = await pythonResults(pattern);
    const js = new RegExp(pattern, 'u');
    const first = STRINGS.find((text, k) => js.test(text) !== py[k]);
    if (first !== undefined) {
      assert.equal(result.verdict, 'different', pattern);
      assert.ok(Array.from(result.witness).length <= Array.from(first).length, pattern);
    }
    if (result.verdict !== 'same') continue;
    same++;
    const pyReal = await pythonResults(pattern);
    const regex = new RegExp(pattern, 'u');
    const split = STRINGS.find((s, k) => regex.test(s) !== pyReal[k]);
    const why = `${showString(pattern)} was called SAME but the engines split on ${showString(split ?? '')}`;
    assert.equal(split, undefined, why);
  }
  assert.ok(same > 100, `${same} patterns called SAME`);
});
