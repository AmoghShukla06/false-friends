// Test 3: the small world. Thousands of small patterns, each run on all 585 strings
// of length 0 to 3 over 8 characters chosen to expose every known difference.
// The tool's machines must give each real engine's own answer on every string,
// and the tool may never call a pattern SAME if the engines split on any of them.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../src/parse.js';
import { python as pythonDialect, javascript as javascriptDialect } from '../src/dialects.js';
import { Alphabet, Machine, setsOf } from '../src/machine.js';
import { matcher } from '../src/backward.js';
import { analyze } from '../src/analyze.js';
import { showString } from '../src/format.js';
import { VERSION, NOTICE, LIVE, python, stopPython, recorded } from './support/python.js';
import { allStrings, decodeBits, SMALL_WORLD_CHARS } from './support/text.js';
import { smallWorldPatterns, randomPatterns } from './support/patterns.js';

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

test('machines agree with both real engines on every small-world string', async (t) => {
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
  t.diagnostic(`${patterns.length} patterns x ${STRINGS.length} strings = ${checked} cells, 0 disagreements`);
  assert.ok(patterns.length > 1000, `${patterns.length} patterns`);
  assert.ok(checked > 500000);
});

test('full run: extra random patterns agree with both real engines on 585 strings', async (t) => {
  if (process.env.FALSE_FRIENDS_FULL !== '1') return t.skip('set FALSE_FRIENDS_FULL=1 for extra random patterns');
  if (!LIVE) return t.skip('live Python required for unrecorded random patterns');
  const py = await python();
  const pyDialect = pythonDialect(VERSION);
  const jsDialect = javascriptDialect();
  let checkedPatterns = 0;
  let checkedCells = 0;
  for (const pattern of randomPatterns(1500, 20261219)) {
    let regex;
    try {
      regex = new RegExp(pattern, 'u');
    } catch {
      continue;
    }
    let pm;
    let jm;
    try {
      pm = machineFor(pattern, pyDialect);
      jm = machineFor(pattern, jsDialect);
    } catch {
      continue;
    }
    const pyReal = await py.check(pattern, STRINGS);
    if (!pyReal.loads) continue;
    STRINGS.forEach((s, k) => {
      const where = `${showString(pattern)} on ${showString(s)}`;
      if (pm.matches(s) !== pyReal.results[k]) assert.fail(`Python ${VERSION}: ${where}`);
      if (jm.matches(s) !== regex.test(s)) assert.fail(`JavaScript: ${where}`);
    });
    checkedPatterns++;
    checkedCells += STRINGS.length;
  }
  const summary = `${checkedPatterns} random patterns x ${STRINGS.length} strings = ${checkedCells} cells`;
  t.diagnostic(`${summary}, 0 disagreements`);
  assert.ok(checkedPatterns > 100, `${checkedPatterns} patterns`);
});

test('the tool never says SAME when the real engines split on a small-world string', async () => {
  let same = 0;
  for (const pattern of smallWorldPatterns()) {
    const result = analyze(pattern, { python: VERSION, verdictOnly: true });
    // A lookbehind longer than one character is read left to right only, and says so.
    const methods = result.oneWay === 'lookbehind' ? ['forward'] : ['forward', 'backward'];
    assert.deepEqual(result.methods, methods, pattern);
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

test('interior sweep: ordered token pairs agree with V8 under u, um and legacy', (t) => {
  const tokens = [
    'a', '\\b', '\\B', '\\w', '\\W', '.', '^', '$',
    '(?=a)', '(?!a)', '(?=.)', '(?!.)', '(?<=a)', '(?<!a)', '(?<=.)', '(?<!.)',
    '(?=\\B)', '(?!\\b)', '(?=\\b)', '(?!\\B)', '(?=\\W)', '(?!\\W)',
    '(?=^)', '(?=$)', '(?!$)', '(?=\\w)', '(?!\\w)',
    '[\\s\\S]', '(?![\\s\\S])', '(?<![\\s\\S])',
    '(?:a?)', '(?:\\b)*', '(?:\\B)+', 'a*', '.*', '',
  ];
  const strings = allStrings(['a', String.fromCodePoint(0x1f600), ' ', '\n', '\r'], 4);
  const modes = [['u', {}, 'u'], ['um', { multiline: true }, 'um'], ['legacy', { legacy: true }, '']];
  let comparisons = 0;
  let excluded = 0;
  for (const [label, opts, flags] of modes) {
    const dialect = javascriptDialect(opts);
    for (const t1 of tokens) {
      for (const t2 of tokens) {
        const pattern = t1 + t2;
        let regex;
        try {
          regex = new RegExp(pattern, flags);
        } catch {
          excluded++;
          continue;
        }
        let ast;
        try {
          ast = parse(pattern, dialect).ast;
        } catch {
          excluded++;
          continue;
        }
        const match = matcher(ast, dialect, new Alphabet(setsOf(ast, dialect)));
        for (const s of strings) {
          comparisons++;
          const want = regex.test(s);
          const got = match.matches(s);
          if (got !== want) {
            assert.fail(`[${label}] ${showString(pattern)} on ${showString(s)}: got ${got}, want ${want}`);
          }
        }
      }
    }
  }
  t.diagnostic(`comparisons=${comparisons} excluded=${excluded} mismatches=0`);
  assert.ok(comparisons > 2_000_000, `${comparisons} comparisons`);
});
