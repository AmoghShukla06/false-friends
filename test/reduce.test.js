// P0-4: automatic counterexample reduction. Verifies the greedy reducer unwraps
// groups, deletes tokens and deletes characters while keeping a contradiction alive
// in the real engines, and shrinks long sabotaged comment-tokenizer examples.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenizeRegex, candidateReductions, reduceCounterexample } from '../src/reduce.js';
import { brokenVerdict } from '../src/sabotage.js';
import { runNativeCheck, structuredStrings } from '../tools/native-check.mjs';
import { LIVE, VERSION } from './support/python.js';

test('tokenizeRegex keeps escapes, classes, groups and comments with escaped ) intact', () => {
  const tokens = tokenizeRegex('^(?#\\)(b|)(?:ab)[a\\]b]{1,2}');
  assert.deepEqual(
    tokens.map((t) => [t.kind, t.text]),
    [
      ['char', '^'],
      ['group', '(?#\\)(b|)'],
      ['group', '(?:ab)'],
      ['class', '[a\\]b]'],
      ['quant', '{1,2}'],
    ],
  );
  const cands = candidateReductions('(?:ab)cd');
  assert.ok(cands.includes('abcd'), 'unwraps non-capturing group first');
  assert.ok(cands.includes('(?:ab)c'), 'deletes trailing token');
  assert.ok(cands.every((c) => c.length < '(?:ab)cd'.length), 'every candidate is strictly shorter');
});

test('reduceCounterexample shrinks a long comment-tokenizer contradiction under sabotage', async (t) => {
  const py = '^(?#\\)(b|)1234567890abcdef)';
  const pyFull = '^(?#\\)(b|)prefix_middle_1234567890';
  const jsFull = '^b?prefix_middle_1234567890';
  assert.ok(py && pyFull && jsFull);
  if (!LIVE) return t.skip('live Python required');
  const first = await runNativeCheck(pyFull, jsFull, { python: VERSION });
  assert.equal(first.status, 'disagree', 'original pair splits real engines');
  assert.equal(brokenVerdict(pyFull, { python: VERSION, js: jsFull }, 'comment-tokenizer').verdict, 'same');

  const reduction = await reduceCounterexample(pyFull, jsFull, async (candPy, candJs) => {
    const broken = brokenVerdict(candPy, { python: VERSION, js: candJs }, 'comment-tokenizer');
    if (broken.verdict !== 'same') return false;
    const strings = structuredStrings([candPy, candJs]).slice(0, 64);
    const native = await runNativeCheck(candPy, candJs, { python: VERSION, strings });
    return native.status === 'disagree' && native.witness !== undefined
      ? { witness: native.witness }
      : false;
  }, { maxSteps: 80, witness: first.witness });

  assert.ok(reduction.reducedLength < reduction.originalLength,
    `expected reduction: ${JSON.stringify(reduction)}`);
  assert.ok(reduction.removedShare >= 0.5,
    `expected >= 50% removed: ${JSON.stringify(reduction)}`);
  const finalBroken = brokenVerdict(reduction.reduced,
    { python: VERSION, js: reduction.reducedJs }, 'comment-tokenizer');
  assert.equal(finalBroken.verdict, 'same', 'reduced pair still fools sabotaged model');
  const finalNative = await runNativeCheck(reduction.reduced, reduction.reducedJs,
    { python: VERSION, strings: [reduction.witness] });
  assert.equal(finalNative.status, 'disagree', 'reduced witness still splits real engines');
  t.diagnostic(`reduced (${reduction.originalLength} -> ${reduction.reducedLength}, `
    + `${Math.round(reduction.removedShare * 100)}% removed): ${reduction.reduced} vs ${reduction.reducedJs} `
    + `witness=${JSON.stringify(reduction.witness)}`);
});

test('reduceCounterexample shrinks a single-pattern digit sabotage keeping native split', async (t) => {
  const longPat = '^(?:abc)?\\d+(?![\\s\\S])';
  if (!LIVE) return t.skip('live Python required');
  const first = await runNativeCheck(longPat, longPat, { python: VERSION });
  assert.equal(first.status, 'disagree');
  const reduction = await reduceCounterexample(longPat, longPat, async (cand) => {
    const broken = brokenVerdict(cand, { python: VERSION }, 'digit');
    if (broken.verdict !== 'same') return false;
    const strings = structuredStrings([cand]).slice(0, 48);
    if (!strings.includes(String.fromCodePoint(0x0660))) strings.push(String.fromCodePoint(0x0660));
    const native = await runNativeCheck(cand, cand, { python: VERSION, strings });
    return native.status === 'disagree' && native.witness !== undefined
      ? { witness: native.witness }
      : false;
  }, { maxSteps: 60, witness: first.witness });

  assert.ok(reduction.reducedLength < reduction.originalLength, JSON.stringify(reduction));
  assert.ok(reduction.reduced.length <= 8, JSON.stringify(reduction));
  const check = await runNativeCheck(reduction.reduced, reduction.reduced,
    { python: VERSION, strings: [reduction.witness] });
  assert.equal(check.status, 'disagree');
  t.diagnostic(`reduced (${reduction.originalLength} -> ${reduction.reducedLength}): `
    + `${reduction.reduced} witness=${JSON.stringify(reduction.witness)}`);
});
