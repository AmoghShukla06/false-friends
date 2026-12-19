// Test 1: the answer key. Every verdict is right, every string has the expected
// length and direction, and the real engines confirm both the key and the tool.
// It runs for every Python version with a table: JavaScript is always live, and
// Python is live for the installed version.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/analyze.js';
import { JavaScriptEngine } from '../src/engines.js';
import { checkLive } from '../src/live.js';
import { showString } from '../src/format.js';
import { availablePythonVersions } from '../src/dialects.js';
import { VERSION, NOTICE, python, stopPython } from './support/python.js';
import { DIFFERENT, SAME, BOTH_MATCH, WONT_LOAD, NOT_SUPPORTED } from './answer-key.js';

const javascript = new JavaScriptEngine();
after(async () => {
  javascript.stop();
  await stopPython();
});

// Python is live only for the version the tests found installed.
async function engines(version) {
  return { javascript, python: version === VERSION ? await python() : null };
}

/** Run the tool and the live check; a disagreement with a real engine fails here. */
async function run(pattern, version) {
  const result = await checkLive(analyze(pattern, { python: version }), await engines(version));
  assert.notEqual(result.verdict, 'error', result.error);
  return result;
}

/** Every string the tool shows, with the language that matches it. */
function shown(result) {
  const list = [{ text: result.witness, only: result.matchedBy }];
  for (const cause of (result.causes ?? []).slice(1)) {
    const only = cause.python ? 'python' : 'javascript';
    if (cause.python !== cause.javascript) list.push({ text: cause.witness, only });
  }
  if (result.otherWay) list.push({ text: result.otherWay.witness, only: result.otherWay.matchedBy });
  return list;
}

const length = (s) => Array.from(s).length;

test(NOTICE, () => {});

test('live replay checks each displayed witness and rejects a conflicting answer', async () => {
  const result = analyze('^\\d+$', { python: VERSION });
  const native = await engines(VERSION);
  const verified = await checkLive(result, native);
  assert.equal(verified.verdict, 'different');
  assert.deepEqual(verified.live.strings.map((row) => row.text), [String.fromCodePoint(0x660), '0\n']);
  for (const row of verified.live.strings) {
    assert.equal(row.javascript, false);
    if (native.python) assert.equal(row.python, true);
  }
  // Flip the prediction, keeping the real engines intact.
  const wrong = await checkLive({ ...result, matchedBy: 'javascript' }, native);
  assert.equal(wrong.verdict, 'error');
  assert.match(wrong.error, /disagrees with a real engine/);
});

for (const version of availablePythonVersions()) {
  for (const row of DIFFERENT) {
    if (row.versions && !row.versions.includes(version)) continue;
    test(`Python ${version}, DIFFERENT: ${row.name ?? showString(row.pattern)}`, async () => {
      // The key itself must be right: check each listed string in the real engines.
      const { python: py } = await engines(version);
      const strings = row.strings.map((s) => s.text);
      const jsReply = await javascript.check(row.pattern, strings);
      const pyReply = py ? await py.check(row.pattern, strings) : null;
      row.strings.forEach((s, k) => {
        assert.equal(jsReply.results[k], s.only === 'javascript', `JavaScript on ${showString(s.text)}`);
        if (pyReply) assert.equal(pyReply.results[k], s.only === 'python', `Python on ${showString(s.text)}`);
      });

      const result = await run(row.pattern, version);
      assert.equal(result.verdict, 'different');
      const shortest = Math.min(...row.strings.map((s) => length(s.text)));
      assert.equal(length(result.witness), shortest, `shortest string: got ${showString(result.witness)}`);
      const list = shown(result);
      for (const want of row.strings) {
        const match = list.find((s) => s.only === want.only && length(s.text) === length(want.text));
        const all = list.map((s) => showString(s.text)).join(', ');
        assert.ok(match, `expected a ${want.only}-only string like ${showString(want.text)}; shown: ${all}`);
      }
    });
  }

  const name = `Python ${version}, SemVer: the causes come out in order, $ first, then \\d, with these exact strings`;
  test(name, async () => {
    const semver = DIFFERENT.find((row) => row.name?.startsWith('SemVer'));
    const result = await run(semver.pattern, version);
    assert.deepEqual(result.causes.map((c) => c.rules), [['dollar'], ['digit']]);
    assert.deepEqual(result.causes.map((c) => c.witness), semver.strings.map((s) => s.text));
  });

  for (const pattern of SAME) {
    test(`Python ${version}, SAME: ${showString(pattern)}`, async () => {
      const result = await run(pattern, version);
      assert.equal(result.verdict, 'same');
      assert.ok(result.samples.length >= 500, 'checked on at least 500 strings built from the pattern');
    });
  }

  for (const { pattern, text } of BOTH_MATCH) {
    const name = `Python ${version}, SAME and not empty: ${showString(pattern)} matches ${showString(text)} in both`;
    test(name, async () => {
      const { python: py } = await engines(version);
      assert.equal((await javascript.check(pattern, [text])).results[0], true);
      if (py) assert.equal((await py.check(pattern, [text])).results[0], true);
    });
  }

  for (const row of WONT_LOAD) {
    if (row.versions && !row.versions.includes(version)) continue;
    const who = row.python ? 'JavaScript rejects' : row.javascript ? 'Python rejects' : 'both reject';
    test(`Python ${version}, WON'T LOAD (${who}): ${showString(row.pattern)}`, async () => {
      const result = await run(row.pattern, version);
      assert.equal(result.verdict, 'wont-load');
      assert.equal(result.javascriptLoads, row.javascript);
      // Python's answer is null ("not known") only when the reader stopped at a
      // feature it doesn't model, such as a++, and no live Python could settle it.
      if (result.pythonLoads === null) assert.equal(row.python, true);
      else assert.equal(result.pythonLoads, row.python);
    });
  }

  for (const row of NOT_SUPPORTED) {
    test(`Python ${version}, NOT SUPPORTED: ${showString(row.pattern)} names ${row.feature}`, async () => {
      const result = await run(row.pattern, version);
      assert.equal(result.verdict, 'not-supported');
      assert.equal(result.feature, row.feature);
    });
  }
}
