// Test 13: every runtime at once (src/runtimes.js). For each pattern, the walk
// lists every pattern of yes and no answers across JavaScript and Python 3.12 to
// 3.15, with the shortest string for each, and picks the fewest of those strings
// that tell every differing pair of runtimes apart.
//
//   - Every string shown gets exactly the claimed answer from each real runtime:
//     JavaScript live, each Python live when installed, otherwise as recorded
//     from that real Python by test/record.js.
//   - The fewest-inputs choice equals a brute-force search over every subset.
//   - Each pair's "differ" agrees with the pairwise verdict for that pair.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runtimeMap, runtimeList, fewestTests, pairBits } from '../src/runtimes.js';
import { analyze } from '../src/analyze.js';
import { compareVersions } from '../src/versions.js';
import { JavaScriptEngine } from '../src/engines.js';
import { showString } from '../src/format.js';
import { VERSION, LIVE, python, stopPython } from './support/python.js';
import { RUNTIME_PATTERNS } from './support/upgrade-cases.js';
import { REAL_PATTERNS } from './support/real-patterns.js';

const javascript = new JavaScriptEngine();
after(async () => {
  javascript.stop();
  await stopPython();
});

const RUNTIMES = runtimeList();
const PYTHONS = RUNTIMES.slice(1).map((r) => r.id);
const recording = (v) => JSON.parse(readFileSync(new URL(`./recorded/runtimes-${v}.json`, import.meta.url), 'utf8'));
const RECORDED = Object.fromEntries(PYTHONS.map((v) => [v, recording(v)]));
const MAPS = new Map(RUNTIME_PATTERNS.map((pattern) => [pattern, runtimeMap(pattern)]));
const raw = String.raw;

const EVERY_WALK = `${RUNTIME_PATTERNS.length} patterns: every walk finishes or names its limit, `
  + 'and none contradicts the pairwise comparison';
test(EVERY_WALK, () => {
  for (const [pattern, map] of MAPS) {
    if (map.status === 'undecided') {
      assert.ok(pattern.length > 4096, `${showString(pattern)} stopped: ${map.reason}`);
      continue;
    }
    assert.equal(map.status, 'complete', `${showString(pattern)}: ${map.status} ${map.reason ?? ''}`);
    assert.equal(map.fewest, true);
  }
});

test('every string shown gets the claimed answer from all five real runtimes', async () => {
  const py = LIVE ? await python() : null;
  let cells = 0;
  for (const [pattern, map] of MAPS) {
    if (!map.behaviours.length) continue;
    const texts = map.behaviours.map((b) => b.witness);
    const js = (await javascript.check(pattern, texts)).results;
    const live = py ? (await py.check(pattern, texts)).results : null;
    map.behaviours.forEach((b, i) => {
      const where = `${showString(pattern)} on ${showString(b.witness)}`;
      assert.equal(js[i], b.answers[0], `JavaScript, ${where}`);
      PYTHONS.forEach((version, k) => {
        const recorded = RECORDED[version][pattern]?.[b.witness];
        const missing = `no real Python ${version} answer recorded for ${where}`;
        assert.equal(typeof recorded, 'boolean', `${missing}: run node test/record.js`);
        assert.equal(recorded, b.answers[k + 1], `Python ${version} (recorded), ${where}`);
        if (live && version === VERSION) assert.equal(live[i], b.answers[k + 1], `Python ${version} (live), ${where}`);
      });
      cells += RUNTIMES.length;
    });
  }
  assert.ok(cells > 1000, `${cells} cells`);
});

test('the fewest inputs equal a brute-force search over every subset', () => {
  for (const [pattern, map] of MAPS) {
    const count = RUNTIMES.length;
    const bits = map.behaviours.map((b) => pairBits(count, b.answers));
    const goal = bits.reduce((x, y) => x | y, 0);
    let best = goal === 0 ? 0 : Infinity;
    for (let subset = 1; subset < 1 << bits.length; subset++) {
      let covered = 0;
      let size = 0;
      bits.forEach((b, i) => {
        if (subset & (1 << i)) {
          covered |= b;
          size++;
        }
      });
      if (covered === goal) best = Math.min(best, size);
    }
    assert.equal(map.tests.length, best, showString(pattern));
    const covered = map.tests.reduce((x, i) => x | bits[i], 0);
    assert.equal(covered, goal, `${showString(pattern)}: the chosen tests miss a pair`);
  }
});

test('each pair of runtimes differs exactly when the pairwise comparison says so', () => {
  for (const pattern of [raw`^\d+$`, raw`^\w+$`, raw`\B`, raw`^[0-9]+$`, raw`a$`, raw`(?=\w)\D`]) {
    const map = MAPS.get(pattern);
    for (const pair of map.pairs) {
      const [a, b] = [RUNTIMES[pair.a].id, RUNTIMES[pair.b].id];
      const verdict = a === 'javascript'
        ? analyze(pattern, { python: b, verdictOnly: true }).verdict
        : compareVersions(pattern, a, b).verdict;
      assert.equal(pair.differ, verdict === 'different', `${showString(pattern)}: ${a} against ${b}`);
    }
  }
});

test('real schema rules: pubspec needs 2 inputs for 4 behaviours, codecov needs 4 for 5', () => {
  const rule = (file, path) => REAL_PATTERNS.find((r) => r.file.includes(file) && r.path.includes(path)).pattern;
  const pubspec = runtimeMap(rule('pubspec', 'versionConstraint/oneOf/2'));
  assert.deepEqual(pubspec.tests.map((i) => pubspec.behaviours[i].answers.map(Number).join('')), ['00011', '10001']);
  const codecov = runtimeMap(raw`^[\w\-.]+$`);
  assert.equal(codecov.tests.length, 4);
  const rows = codecov.tests.map((i) => codecov.behaviours[i].answers.map(Number).join(''));
  assert.deepEqual(rows, ['00001', '00011', '00111', '01111']);
});

test('fewestTests: order of runtimes and duplicate runtimes do not change the answer', () => {
  const answers = [[0, 0, 0, 1, 1], [1, 0, 0, 0, 1], [0, 1, 1, 1, 1], [1, 1, 1, 1, 1]].map((a) => a.map(Boolean));
  const behaviours = answers.map((a, k) => ({ answers: a, witness: 'x'.repeat(k + 1) }));
  const size = fewestTests(5, behaviours).length;
  const order = [4, 2, 0, 3, 1];
  const permuted = behaviours.map((b) => ({ ...b, answers: order.map((k) => b.answers[k]) }));
  assert.equal(fewestTests(5, permuted).length, size);
  const duplicated = behaviours.map((b) => ({ ...b, answers: [...b.answers, b.answers[4]] }));
  assert.equal(fewestTests(6, duplicated).length, size);
  assert.deepEqual(fewestTests(5, [{ answers: answers[3], witness: 'a' }]), []);
});

test('refusals and limits: no grid is guessed', () => {
  assert.equal(runtimeMap('(').status, 'wont-load');
  assert.equal(runtimeMap(raw`(?<=\bab)c`).status, 'not-supported');
  assert.equal(runtimeMap('(?<=ab)c').status, 'complete');
  const cut = runtimeMap(raw`(?:a|b)*a(?:a|b){12}$`, { limits: { states: 50 } });
  assert.equal(cut.status, 'partial');
  assert.equal(cut.fewest, false);
  assert.ok(cut.pairs.some((p) => p.differ === null || p.differ === true));
});
