// Test 12: Python upgrades. For each step from one Python version to the next,
// the tool says whether a pattern's meaning changes, with the shortest string
// that changes (src/versions.js). Both are checked against what real Python
// 3.12, 3.13, 3.14 and 3.15 answer on every character an upgrade adds to \d, \w
// or \s, and on the exact strings the tool shows, recorded by test/record.js.
// The installed Python is also run live, and its recording must still match it.
//
//   SAME       the two real Pythons agree on every one of those strings
//   DIFFERENT  the shortest string is among them, and the two real Pythons
//              split on it the way the tool says

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compareVersions, acrossVersions, versionsOldestFirst } from '../src/versions.js';
import { showString } from '../src/format.js';
import { VERSION, LIVE, python, stopPython } from './support/python.js';
import { decodeBits } from './support/text.js';
import { UPGRADE_PATTERNS, upgradeStrings } from './support/upgrade-cases.js';

after(stopPython);

const VERSIONS = versionsOldestFirst();
const STRINGS = upgradeStrings();
const INDEX = new Map(STRINGS.map((text, k) => [text, k]));

function load(version) {
  return JSON.parse(readFileSync(new URL(`./recorded/upgrades-${version}.json`, import.meta.url), 'utf8'));
}
const RECORDED = Object.fromEntries(VERSIONS.map((version) => [version, load(version)]));
// Real answers on the exact strings the tool shows, recorded by the same script.
const SHOWN = Object.fromEntries(VERSIONS.map((version) => [version,
  JSON.parse(readFileSync(new URL(`./recorded/upgrade-strings-${version}.json`, import.meta.url), 'utf8'))]));
function realOn(version, pattern, text) {
  const i = INDEX.get(text);
  if (i !== undefined) return answers(version, pattern)[i];
  const answer = SHOWN[version][pattern]?.[text];
  const missing = `${showString(pattern)}: no real Python ${version} answer recorded for ${showString(text)}`;
  assert.ok(typeof answer === 'boolean', `${missing}: run node test/record.js`);
  return answer;
}
const answers = (version, pattern) => {
  const missing = `no recorded Python ${version} answers for ${showString(pattern)}`;
  assert.ok(RECORDED[version][pattern], `${missing}: run node test/record.js`);
  return decodeBits(RECORDED[version][pattern], STRINGS.length);
};

test(`${STRINGS.length} upgrade strings: every recording is from a full run`, () => {
  for (const version of VERSIONS) {
    assert.deepEqual(Object.keys(RECORDED[version]).sort(), [...UPGRADE_PATTERNS].sort(), `upgrades-${version}.json`);
  }
});

const LIVE_CHECK = `live Python ${VERSION} still gives its recorded answers on the upgrade strings`;
test(LIVE_CHECK, { skip: !LIVE && 'no Python installed' }, async () => {
  const py = await python();
  for (const pattern of UPGRADE_PATTERNS) {
    const live = (await py.check(pattern, STRINGS)).results;
    assert.deepEqual(live, answers(VERSION, pattern), `Python ${VERSION}, ${showString(pattern)}`);
    const shown = Object.keys(SHOWN[VERSION][pattern] ?? {});
    if (!shown.length) continue;
    assert.deepEqual((await py.check(pattern, shown)).results, shown.map((t) => SHOWN[VERSION][pattern][t]));
  }
});

for (let k = 0; k + 1 < VERSIONS.length; k++) {
  const [from, to] = [VERSIONS[k], VERSIONS[k + 1]];
  test(`Python ${from} to ${to}: every verdict agrees with both real Pythons`, () => {
    const tally = { same: 0, different: 0 };
    for (const pattern of UPGRADE_PATTERNS) {
      const outcome = compareVersions(pattern, from, to);
      const a = answers(from, pattern);
      const b = answers(to, pattern);
      if (outcome.verdict === 'same') {
        const split = STRINGS.findIndex((_, i) => a[i] !== b[i]);
        const where = `real Python ${from} and ${to} split on ${showString(STRINGS[split] ?? '')}`;
        assert.equal(split, -1, `SAME, but ${where}: ${showString(pattern)}`);
      } else if (outcome.verdict === 'different') {
        const [x, y] = [realOn(from, pattern, outcome.witness), realOn(to, pattern, outcome.witness)];
        const [shown, witness] = [showString(pattern), showString(outcome.witness)];
        assert.notEqual(x, y, `${shown}: real Python ${from} and ${to} agree on ${witness}`);
        assert.equal(outcome.matchedBy === to, y, `${shown}: the wrong version matches ${witness}`);
      } else {
        // Only the one pattern over 4,096 characters is expected to stop.
        const about = `${showString(pattern)}: ${outcome.verdict} ${outcome.reason ?? ''}`;
        assert.equal(outcome.verdict, 'undecided', about);
        assert.ok(pattern.length > 4096, `${showString(pattern)} stopped: ${outcome.reason}`);
        continue;
      }
      tally[outcome.verdict]++;
    }
    // Both answers must actually occur, or this test proves nothing.
    assert.ok(tally.same > 0 && tally.different > 0, JSON.stringify(tally));
  });
}

test('every version answer is the same as asking for that version alone', async () => {
  const { analyze } = await import('../src/analyze.js');
  for (const pattern of [String.raw`^\d+$`, String.raw`\s`, 'a$']) {
    const report = acrossVersions(pattern);
    assert.deepEqual(report.versions.map((v) => v.python), VERSIONS);
    for (const v of report.versions) {
      const alone = analyze(pattern, { python: v.python, verdictOnly: true });
      assert.equal(v.verdict, alone.verdict);
      assert.equal(v.witness, alone.witness);
    }
  }
});

test('the shortest string that changes is the shortest: a one-character pattern changes on one character', () => {
  const report = acrossVersions(String.raw`\w`);
  for (const change of report.changes) {
    assert.equal(change.verdict, 'different');
    assert.equal(Array.from(change.witness).length, 1);
  }
});
