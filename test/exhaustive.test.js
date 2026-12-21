// Exhaustive check over the stated finite domain (exhaustive-v1).
// Verifies the recorded docs/exhaustive.json counts and zero failures, and runs
// a seeded live slice of 200 patterns on the newest installed Python.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  generateGrammarPatterns, domainStrings, runVersion, GRAMMAR_VERSION, MAX_LENGTH, MUST_REFUSE,
} from '../tools/exhaustive.mjs';
import { findPythons } from '../src/engines.js';
import { LIVE } from './support/python.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

test('exhaustive-v1 recorded file has zero failures and meets comparison target', () => {
  const rec = JSON.parse(readFileSync(join(ROOT, 'docs', 'exhaustive.json'), 'utf8'));
  assert.equal(rec.grammarVersion, GRAMMAR_VERSION);
  assert.equal(rec.maxLength, MAX_LENGTH);
  assert.equal(rec.stringCount, domainStrings().length);
  assert.deepEqual(rec.mustRefuse, MUST_REFUSE);
  assert.equal(rec.failureCount, 0);
  assert.deepEqual(rec.failures, []);
  let sum = 0;
  for (const [ver, row] of Object.entries(rec.perVersion)) {
    assert.ok(!row.skipped, `Python ${ver} was skipped`);
    assert.equal(row.failures.length, 0, ver);
    assert.ok(row.comparisons >= 1000000, `${ver}: ${row.comparisons} < 1,000,000`);
    sum += row.comparisons;
  }
  assert.equal(rec.totalComparisons, sum);
});

test('exhaustive-v1 live slice: 200 seeded patterns agree with newest installed Python', async (t) => {
  if (!LIVE) return t.skip('no live Python installed');
  const installed = ['3.15', '3.14', '3.13', '3.12'].filter((v) => findPythons(v).next().value);
  if (!installed.length) return t.skip('no live Python installed');
  const newest = installed[0];
  const patterns = generateGrammarPatterns(200, 20261221);
  const strings = domainStrings();
  const res = await runVersion(newest, patterns, strings);
  assert.deepEqual(res.failures, [], JSON.stringify(res.failures));
  assert.ok(res.comparisons > 100000, `comparisons=${res.comparisons}`);
  t.diagnostic(`Python ${newest}: ${res.comparisons.toLocaleString('en')} comparisons, 0 failures (${res.seconds} s)`);
});
