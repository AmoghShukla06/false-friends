// What changed between Python versions, as recorded from the real ones
// (3.12.10, 3.13.17, 3.14.11, 3.15.3 by test/record.js). The tool models the
// differences with two rules in src/dialects.js, emptyNonBoundaryFails and lowerZ,
// plus one character table per version. This test checks that nothing else changed:
// if a new Python changed anything more, these recordings would show it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PYTHON_VERSIONS } from '../src/dialects.js';

const VERSIONS = ['3.12', '3.13', '3.14', '3.15'];

function load(name, version) {
  return JSON.parse(readFileSync(new URL(`./recorded/${name}-${version}.json`, import.meta.url), 'utf8'));
}

/** Every recorded pattern with its recorded behaviour, as one comparable string. */
function behaviour(version) {
  const answers = new Map();
  for (const [pattern, bits] of Object.entries(load('small-world', version))) answers.set(`small-world ${pattern}`, JSON.stringify(bits));
  for (const [pattern, answer] of Object.entries(load('reading', version))) answers.set(`reading ${pattern}`, JSON.stringify(answer));
  for (const [pattern, bits] of Object.entries(load('long-strings', version))) answers.set(`long-strings ${pattern}`, JSON.stringify(bits));
  return answers;
}

function differences(a, b) {
  const one = behaviour(a);
  const two = behaviour(b);
  assert.deepEqual([...one.keys()], [...two.keys()], 'both versions recorded the same patterns');
  return [...one.keys()].filter((key) => one.get(key) !== two.get(key));
}

const rulesOf = (version) => JSON.stringify(PYTHON_VERSIONS[version]);

test('the recordings cover every Python version with a table, for the same 6,143 patterns', () => {
  const sizes = VERSIONS.map((version) => behaviour(version).size);
  assert.deepEqual(sizes, VERSIONS.map(() => 6143));
});

for (const [a, b] of [['3.12', '3.13'], ['3.14', '3.15']]) {
  test(`Python ${a} and ${b} behave identically on every recorded pattern, as their rules say`, () => {
    assert.equal(rulesOf(a), rulesOf(b));
    assert.deepEqual(differences(a, b), []);
  });
}

test('Python 3.13 and 3.14 differ only on patterns using \\B or \\z, the two rules that changed', () => {
  assert.notEqual(rulesOf('3.13'), rulesOf('3.14'));
  const changed = differences('3.13', '3.14');
  assert.ok(changed.length > 0, 'the change is visible in the recordings');
  const unexplained = changed.filter((key) => !/\\B|\\z/.test(key));
  assert.deepEqual(unexplained, []);
});
