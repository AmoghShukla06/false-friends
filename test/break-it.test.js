// Test 6: break it on purpose. Each language rule the tool models is switched off
// in turn, by giving Python JavaScript's version of it, and the answer key (whose
// answers come from the real engines, never from this tool) must catch the mistake
// on a named row. A rule no test can catch would be a rule nobody checks.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { parse, PatternError } from '../src/parse.js';
import { python, availablePythonVersions, RULES } from '../src/dialects.js';
import { matcher } from '../src/backward.js';
import { Alphabet, setsOf } from '../src/machine.js';
import { showString } from '../src/format.js';
import { DIFFERENT, WONT_LOAD } from './answer-key.js';
import { brokenVerdict, breakableFor, BREAKABLE, BREAK_EXAMPLES, BREAK_JS } from '../src/sabotage.js';
import { analyze } from '../src/analyze.js';
import { analyzePair } from '../src/pair.js';
import { runNativeCheck } from '../tools/native-check.mjs';
import { LIVE, VERSION } from './support/python.js';

const FIELDS = ['dollar', 'digit', 'word', 'space', 'dot', 'wordChars', 'emptyNonBoundaryFails'];
const describeDialect = (d) => FIELDS.map((f) => (typeof d[f] === 'object' ? d[f].key() : String(d[f]))).join('|');

function matches(pattern, dialect, text) {
  const { ast } = parse(pattern, dialect);
  return matcher(ast, dialect, new Alphabet(setsOf(ast, dialect))).matches(text);
}

/** Answer-key rows whose real-engine answers the broken dialect gets wrong. */
function caughtBy(version, broken) {
  const caught = [];
  for (const row of DIFFERENT) {
    if (row.versions && !row.versions.includes(version)) continue;
    for (const s of row.strings) {
      if (matches(row.pattern, broken, s.text) !== (s.only === 'python')) {
        caught.push(`Python ${version}, ${row.name ?? showString(row.pattern)} on ${showString(s.text)}`);
      }
    }
  }
  return caught;
}

for (const [rule, { label, option }] of Object.entries(RULES)) {
  if (option) continue; // Flag-dependent rules have dedicated tests in options.test.js.
  test(`switching off Python's rule for ${label} is caught by the answer key`, (t) => {
    let switchable = 0;
    const caught = [];
    for (const version of availablePythonVersions()) {
      const broken = python(version, { asJavaScript: [rule] });
      // In 3.14 and later, \B on an empty string already behaves as in JavaScript.
      if (describeDialect(broken) === describeDialect(python(version))) continue;
      switchable++;
      caught.push(...caughtBy(version, broken));
    }
    assert.ok(switchable > 0, 'the rule differs from JavaScript in at least one version');
    assert.ok(caught.length > 0, 'no answer-key row notices the rule is gone');
    t.diagnostic(`caught by ${caught.length} answers, first: ${caught[0]}`);
  });
}

test("switching off the version rule for \\z (Python 3.14's new escape) is caught by the answer key", (t) => {
  const caught = [];
  for (const version of availablePythonVersions()) {
    const broken = { ...python(version) };
    broken.lowerZ = !broken.lowerZ;
    for (const row of WONT_LOAD) {
      if (!row.versions?.includes(version)) continue;
      let loads = true;
      try {
        parse(row.pattern, broken);
      } catch (error) {
        if (!(error instanceof PatternError)) throw error;
        loads = false;
      }
      if (loads !== row.python) caught.push(`Python ${version}, ${showString(row.pattern)}`);
    }
  }
  assert.equal(caught.length, availablePythonVersions().length, 'every version notices');
  t.diagnostic(`caught by: ${caught.join('; ')}`);
});

const runCli = (...args) => spawnSync(process.execPath, ['src/cli.js', ...args], {
  cwd: new URL('../', import.meta.url), encoding: 'utf8',
});

test('M1: lookbehind literal alternation keeps both alternatives in the character set', () => {
  const r = runCli('--python', '3.14', '--no-live', '--js', '(?<=a|b)x', '(?<=b)x');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /DIFFERENT\s+JavaScript matches, Python 3\.14 does not/);
  assert.match(r.stdout, /shortest\s+"ax"/);
});

test('M2: negated Unicode property escape inside brackets stays negated', (t) => {
  if (process.versions.unicode !== '17.0') return t.skip('requires Node with Unicode 17.0 for U+11DE0');
  const r = runCli('--python', '3.14', '--no-live', '--js', String.raw`[\P{Nd}]`, String.raw`\D`);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /DIFFERENT\s+Python 3\.14 matches, JavaScript does not/);
  assert.match(r.stdout, /U\+11DE0/);
});

// The page's "Break the model" uses the same switch. For each rule a visitor can break there, one
// example where the broken model wrongly says SAME, and the bounded native challenge (the page's and
// the CLI's strings) must catch it in the real engines.
test('every rule the page lets a visitor break gives a wrong SAME that the real engines catch', async (t) => {
  assert.deepEqual(BREAKABLE.map((r) => r.key).sort(), Object.keys(BREAK_EXAMPLES).sort());
  assert.throws(() => brokenVerdict('a', { python: VERSION }, 'nope'), /unknown rule/);
  assert.equal(brokenVerdict('^[0-9]+(?![\\s\\S])', { python: VERSION }, 'digit').applies, false);
  assert.deepEqual(breakableFor('3.14').map((r) => r.key),
    ['dollar', 'digit', 'word', 'space', 'dot', 'boundary', 'comment-tokenizer']);
  assert.ok(breakableFor('3.12').some((r) => r.key === 'emptyNonBoundary'));
  for (const [rule, pattern] of Object.entries(BREAK_EXAMPLES)) {
    const jsPattern = BREAK_JS[rule] ?? pattern;
    const broken = brokenVerdict(pattern, { python: VERSION, js: jsPattern }, rule);
    if (!broken.applies) {
      t.diagnostic(`${rule}: Python ${VERSION} already reads it as JavaScript does`);
      continue;
    }
    const sound = BREAK_JS[rule]
      ? analyzePair(pattern, jsPattern, { python: VERSION })
      : analyze(pattern, { python: VERSION });
    assert.equal(sound.verdict, 'different', `${rule}: the sound model differs`);
    assert.equal(broken.verdict, 'same', `${rule}: the broken model says SAME on ${pattern}`);
    if (!LIVE) continue;
    // A real engine that runs out of time has checked nothing: on a loaded machine, try again (a miss fails at once).
    let report = await runNativeCheck(pattern, jsPattern, { python: VERSION });
    for (let retry = 0; retry < 2 && report.status === 'incomplete'; retry++) {
      report = await runNativeCheck(pattern, jsPattern, { python: VERSION });
    }
    assert.equal(report.status, 'disagree', `${rule}: the real engines catch it (${report.reason ?? ''})`);
  }
});
