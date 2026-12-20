// Test 8: the two matching methods, left to right (src/machine.js) and right to
// left (src/backward.js), and lookaheads, which only the second can read. The
// answer for each string always comes from a real engine: Python live, or
// answers recorded from it (test/record.js), and this process's own RegExp.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/analyze.js';
import { parse } from '../src/parse.js';
import { python, javascript } from '../src/dialects.js';
import { Backward, hasLook, hasLongBehind } from '../src/backward.js';
import { Alphabet, Machine, setsOf } from '../src/machine.js';
import { DIFFERENT, SAME } from './answer-key.js';
import { python as installed, stopPython, recorded, VERSION } from './support/python.js';
import { allStrings, decodeBits, SMALL_WORLD_CHARS } from './support/text.js';
import { LOOKAHEAD_PATTERNS as look } from './support/patterns.js';

after(stopPython);

function machines(pattern, dialect) {
  const { ast } = parse(pattern, dialect);
  const alphabet = new Alphabet(setsOf(ast, dialect));
  const types = hasLook(ast) ? [Backward] : [Backward, Machine];
  return types.map(Type => new Type(ast, dialect, alphabet));
}

const texts = allStrings(SMALL_WORLD_CHARS, 3);

async function oracle(pattern) {
  const regex = new RegExp(pattern, 'u');
  const js = texts.map(s => regex.test(s));
  const engine = await installed();
  const bits = recorded('small-world')?.[pattern];
  const py = engine ? (await engine.check(pattern, texts)).results : bits && decodeBits(bits, texts.length);
  assert.ok(py, `no recorded Python answers for ${pattern}: run node test/record.js`);
  for (const [dialect, expected] of [[javascript(), js], [python(VERSION), py]]) {
    for (const machine of machines(pattern, dialect)) {
      for (const [i, s] of texts.entries()) {
        if (machine.matches(s) !== expected[i]) {
          assert.fail(JSON.stringify([pattern, s, machine.constructor.name, expected[i]]));
        }
      }
    }
  }
  return { js, py };
}

test('lookaheads, nested, negative and nullable, match both real engines on every small-world string', async () => {
  for (const pattern of look) {
    const { js, py } = await oracle(pattern);
    const answer = analyze(pattern, { python: VERSION, verdictOnly: true });
    assert.ok(['same', 'different'].includes(answer.verdict), pattern);
    // Test 9 for lookaheads: no real split is shorter than the tool's string.
    const split = texts.find((_, i) => js[i] !== py[i]);
    if (split !== undefined) {
      assert.equal(answer.verdict, 'different', pattern);
      assert.ok([...answer.witness].length <= [...split].length, pattern);
    }
  }
});

test('reverse search resolves a large forward state space and respects limits', () => {
  const pattern = '(?:a|b)*a(?:a|b){20}$';
  const answer = analyze(pattern, { verdictOnly: true });
  assert.deepEqual(answer.methods, ['backward']);
  assert.equal(answer.witness.length, 22);
  assert.equal(analyze(pattern, { limits: { states: 2 } }).verdict, 'undecided');
  assert.equal(analyze('(?:(?:(){1000}){1000}){1000}$').verdict, 'undecided');
  assert.equal(analyze('(?=a*)a**').verdict, 'wont-load');
  assert.equal(analyze('(?=(?<=ab)c)').verdict, 'not-supported');
  assert.equal(analyze('(?=(?<=a)b)').verdict, 'same');
});

test('both directions agree on every eligible answer-key pattern', () => {
  for (const pattern of [...SAME, ...DIFFERENT.map(r => r.pattern)]) {
    const { ast } = parse(pattern, javascript());
    if (hasLook(ast) || pattern.includes('{20}')) continue;
    const result = analyze(pattern, { python: VERSION, verdictOnly: true });
    // A lookbehind longer than one character is read left to right only, and says so.
    if (hasLongBehind(ast)) {
      assert.deepEqual([result.methods, result.oneWay], [['forward'], 'lookbehind'], pattern);
      continue;
    }
    assert.deepEqual(result.methods, ['forward', 'backward'], pattern);
  }
});
