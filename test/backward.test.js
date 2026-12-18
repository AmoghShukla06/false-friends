// Tests 4, 8 and 9. The oracle for a particular string is always a native engine.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/analyze.js';
import { parse } from '../src/parse.js';
import { python, javascript } from '../src/dialects.js';
import { Backward, hasLook } from '../src/backward.js';
import { Alphabet, Machine, setsOf } from '../src/machine.js';
import { DIFFERENT, SAME } from './answer-key.js';
import { python as installed, stopPython, VERSION } from './support/python.js';
import { allStrings, SMALL_WORLD_CHARS } from './support/text.js';

after(stopPython);
const raw = String.raw;
const look = [
  '(?=a)a', '(?!)', '(?=)', 'a(?!b)', '(?=a|)b', 'a(?=^a)', 'a(?=a$)',
  '(?=(?!a)b)b', '(?!a(?!b))a', '(?:(?=a)a?)*b', '^(?!(?:a|0)*$).*',
  raw`(?=\b)\w+`, raw`(?=\B)`, raw`(?=a(?=\d))a`, raw`(?=(?:a?)*$)a`,
  raw`a(?![.\n])`, raw`(?=^\d+$)(?!.*0)`, raw`^(?!.*\d)`, raw`(?=$)\n`,
  raw`^(?=.*[A-Z])(?=.*\d).{8,}$`, raw`(?=(?:\w|$)+)\b`, raw`(?!(?=\s))`,
];

function machines(pattern, dialect) {
  const { ast } = parse(pattern, dialect);
  const alphabet = new Alphabet(setsOf(ast, dialect));
  const types = hasLook(ast) ? [Backward] : [Backward, Machine];
  return types.map(Type => new Type(ast, dialect, alphabet));
}

async function oracle(pattern, texts) {
  const regex = new RegExp(pattern, 'u');
  const js = texts.map(s => regex.test(s));
  const engine = await installed();
  const py = engine ? (await engine.check(pattern, texts)).results : null;
  for (const [dialect, expected] of [[javascript(), js], [python(VERSION), py]]) {
    if (!expected) continue;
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

test('nested assertions and nullable loops on every small input', async () => {
  const texts = allStrings(SMALL_WORLD_CHARS, 3);
  for (const pattern of look) {
    const { js, py } = await oracle(pattern, texts);
    const answer = analyze(pattern, { python: VERSION, verdictOnly: true });
    assert.ok(['same', 'different'].includes(answer.verdict), pattern);
    if (py) {
      const split = texts.find((_, i) => js[i] !== py[i]);
      if (split !== undefined) {
        assert.equal(answer.verdict, 'different', pattern);
        assert.ok([...answer.witness].length <= [...split].length);
      }
    }
  }
});

test('long inputs built from matches, witnesses and mutations', async () => {
  const rows = DIFFERENT.filter(r => !r.versions || r.versions.includes(VERSION));
  let seed = 391;
  const pick = n => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n;
  for (const pattern of new Set([...rows.map(r => r.pattern), ...SAME, ...look])) {
    // Avoid asking a native backtracking engine to run a nested unbounded
    // repeat on unbounded failing input. Those cases are covered above.
    if (/\)[*+]/.test(pattern)) continue;
    const samples = new Set();
    const seeds = rows.find(r => r.pattern === pattern)?.strings.map(s => s.text) ?? ['a0'];
    for (const start of seeds) {
      const unit = start || 'a';
      for (let n = 4; n <= 40; n += 3) {
        const text = Array.from(unit.repeat(n)).slice(0, n);
        samples.add(text.join(''));
        text[pick(n)] = SMALL_WORLD_CHARS[pick(8)];
        samples.add(text.join(''));
        samples.add('A'.repeat(n - 1) + '0');
      }
    }
    await oracle(pattern, [...samples]);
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
  assert.equal(analyze('(?=(?<=a)b)').verdict, 'not-supported');
});

test('both directions agree on every eligible answer-key pattern', () => {
  for (const pattern of [...SAME, ...DIFFERENT.map(r => r.pattern)]) {
    if (hasLook(parse(pattern, javascript()).ast) || pattern.includes('{20}')) continue;
    const result = analyze(pattern, { python: VERSION, verdictOnly: true });
    assert.deepEqual(result.methods, ['forward', 'backward'], pattern);
  }
});
