// Test 18: the benchmark against hand-written tests (tools/benchmark.mjs) is honest. The stored
// numbers add up, no hand list ever finds a difference in a pattern proved SAME, and with
// Python 3.14 installed the whole benchmark is run again in the real engines and must match.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findPythons } from '../src/engines.js';
import { asciiJson } from '../src/format.js';
import { benchmark, LISTS, naiveLint } from '../tools/benchmark.mjs';

const root = new URL('../', import.meta.url);
const stored = JSON.parse(readFileSync(new URL('docs/benchmark.json', root), 'utf8'));
const census = JSON.parse(readFileSync(new URL('docs/census.json', root), 'utf8'));
const readme = readFileSync(new URL('README.md', root), 'utf8');

test('benchmark: the stored numbers add up and match the census', () => {
  assert.equal(stored.different, census.verdicts.different);
  assert.equal(stored.same, census.verdicts.same);
  assert.equal(stored.census.commit, census.commit);
  assert.deepEqual(Object.keys(stored.lists), Object.keys(LISTS));
  for (const [name, list] of Object.entries(stored.lists)) {
    assert.equal(list.strings, LISTS[name].length, name);
    assert.equal(list.caught + list.missed, stored.different, name);
    assert.equal(list.flagged, 0, `${name} found a difference in a pattern proved SAME`);
  }
  assert.equal(stored.lists.ordinary.caught, 0);
});

test('benchmark: the README quotes the stored numbers', () => {
  for (const list of Object.values(stored.lists)) {
    const row = new RegExp(`\\| ${list.strings} strings?\\b[^|]*\\| ${list.caught.toLocaleString('en')} of 1,085 \\|`);
    assert.match(readme, row, `README row for ${list.strings} strings, ${list.caught} caught`);
  }
});

test('benchmark: the naive linter row is quoted, false alarms included', () => {
  const { caught, falseAlarms } = stored.linter;
  assert.equal(caught + stored.linter.missed, stored.different);
  const row = `| ${caught.toLocaleString('en')} of 1,085 | ${falseAlarms} of ${stored.same} (false alarms) |`;
  assert.ok(readme.includes(row), `README linter row: ${row}`);
});

test('benchmark: run again in the real engines, it gives the stored numbers', (t) => {
  const install = process.env.FALSE_FRIENDS_RECORDED === '1' ? undefined : findPythons(census.python).next().value;
  if (!install) return t.skip(`Python ${census.python} is not installed`);
  assert.equal(asciiJson(benchmark(install), 2) + '\n', readFileSync(new URL('docs/benchmark.json', root), 'utf8'));
});

test('benchmark: the naive linter reads classes and escapes as a quick script would', () => {
  const cases = [['^a$', true], ['[$]', false], [String.raw`\d`, true], ['[.]', false], [String.raw`a\.b`, false],
    ['[]$]', false], ['[^]$]', false], ['x', false], [String.raw`[\w]`, true]];
  for (const [pattern, flagged] of cases) assert.equal(naiveLint(pattern), flagged, pattern);
});
