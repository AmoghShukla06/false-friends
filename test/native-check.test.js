// Supporting suite for tools/native-check.mjs and its CLI live challenge wiring.
// Verifies the standalone script runs away from the repository with no src/ imports,
// catches the cat astral-interior counterexample, agrees on a positive control,
// keeps the sentinels in literal-heavy alphabets, refuses oversized enumerations,
// reports missing Python as incomplete, reports empty-string differences, and
// turns a contradicted SAME into ERROR exit 4.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyNativeChallenge } from '../src/cli-live.js';
import { scanAlphabet, enumerateStrings } from '../tools/native-check.mjs';
import * as pageChallenge from '../src/challenge.js';
import { readFileSync } from 'node:fs';
import { LIVE, VERSION } from './support/python.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SCRIPT = join(ROOT, 'tools', 'native-check.mjs');
const BS = '\\';
const ASTRAL_PY = `[${BS}U00010000-${BS}U0010ffff]`;
const ASTRAL_JS = `(?=$)(?!$)|[${BS}u{10000}-${BS}u{10ffff}](?!cat)`;

test('standalone native-check.mjs runs outside the repo and catches the cat pair', (t) => {
  if (!LIVE) return t.skip('live Python required');
  const dir = mkdtempSync(join(tmpdir(), 'ff-native-'));
  try {
    const copy = join(dir, 'native-check.mjs');
    copyFileSync(SCRIPT, copy);
    const run = spawnSync(
      process.execPath,
      [copy, '--python', VERSION, '--json', ASTRAL_PY, ASTRAL_JS],
      { cwd: dir, encoding: 'utf8', timeout: 15000 },
    );
    assert.equal(run.status, 1, run.stdout + run.stderr);
    const report = JSON.parse(run.stdout);
    assert.equal(report.status, 'disagree');
    assert.equal(report.checked, 4681);
    assert.equal(report.k, 4);
    assert.equal(report.witness, String.fromCodePoint(0x1f600) + 'cat');
    assert.equal(report.pythonAnswer, true);
    assert.equal(report.javascriptAnswer, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('native-check.mjs agrees on a positive control and never prints SAME', (t) => {
  if (!LIVE) return t.skip('live Python required');
  const run = spawnSync(
    process.execPath,
    [SCRIPT, '--python', VERSION, '(?!)a', '(?=$)(?!$)'],
    { cwd: ROOT, encoding: 'utf8', timeout: 15000 },
  );
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /^AGREED\s+bounded: 4681 strings tested, 0 disagreements/m);
  assert.doesNotMatch(run.stdout, /\bSAME\b/);
});

test('native-check.mjs reports empty-string differences and enforces guards', (t) => {
  const over = spawnSync(
    process.execPath,
    [SCRIPT, '--alphabet', 'abcdefghi', '--k', '4', 'a', 'a'],
    { cwd: ROOT, encoding: 'utf8', timeout: 10000 },
  );
  assert.equal(over.status, 3, over.stdout + over.stderr);
  assert.match(over.stdout, /exceeds limit 5000/);

  const missing = spawnSync(
    process.execPath,
    [SCRIPT, '--python', '2.7', 'a', 'a'],
    { cwd: ROOT, encoding: 'utf8', timeout: 10000 },
  );
  assert.equal(missing.status, 2, missing.stdout + missing.stderr);
  assert.match(missing.stdout, /^INCOMPLETE\b/m);

  const recorded = spawnSync(
    process.execPath,
    [SCRIPT, '--python', VERSION, 'a', 'a'],
    { cwd: ROOT, encoding: 'utf8', timeout: 10000, env: { ...process.env, FALSE_FRIENDS_RECORDED: '1' } },
  );
  assert.equal(recorded.status, 2, recorded.stdout + recorded.stderr);
  assert.match(recorded.stdout, /^INCOMPLETE\b/m);

  if (!LIVE) return t.skip('live Python required for empty-string difference');
  const empty = spawnSync(
    process.execPath,
    [SCRIPT, '--python', VERSION, '--json', '', '[^]'],
    { cwd: ROOT, encoding: 'utf8', timeout: 15000 },
  );
  assert.equal(empty.status, 1, empty.stdout + empty.stderr);
  const report = JSON.parse(empty.stdout);
  assert.equal(report.witness, '');
  assert.equal(report.pythonAnswer, true);
  assert.equal(report.javascriptAnswer, false);
});

test('a literal-heavy pattern still meets the astral, newline and digit sentinels', () => {
  const url = scanAlphabet(['https?://[a-z0-9.-]+/[a-z]*$']).slice(0, 8);
  for (const sentinel of [String.fromCodePoint(0x1f600), '\n', String.fromCodePoint(0x0660)]) {
    assert.ok(url.includes(sentinel), `missing U+${sentinel.codePointAt(0).toString(16)} in ${JSON.stringify(url)}`);
  }
  assert.deepEqual(url.slice(0, 3), ['h', String.fromCodePoint(0x1f600), 't']);
});

test('native-check.mjs still reaches JavaScript when the caller runs in ES module mode', (t) => {
  if (!LIVE) return t.skip('live Python required');
  const url = new URL('../tools/native-check.mjs', import.meta.url).href;
  const code = `import { runNativeCheck } from ${JSON.stringify(url)};\n`
    + `const r = await runNativeCheck('a', 'a', { python: ${JSON.stringify(VERSION)} });\n`
    + 'console.log(r.status, r.reason ?? "");';
  const run = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 20000 });
  assert.equal(run.stdout.trim(), 'agreed', run.stdout + run.stderr);
});

test('the page challenge and native-check.mjs share one scan and enumeration, character for character', () => {
  const copied = (path) => {
    const text = readFileSync(join(ROOT, path), 'utf8');
    const start = text.indexOf('function decodeEscape');
    const tail = text.indexOf('export function enumerateStrings');
    return text.slice(start, text.indexOf('\n}\n', tail) + 3);
  };
  assert.ok(copied('tools/native-check.mjs').length > 2000);
  assert.equal(copied('src/challenge.js'), copied('tools/native-check.mjs'));
  for (const pattern of ['^\\d+$', 'https?://[a-z0-9.-]+/[a-z]*$', ASTRAL_JS, ASTRAL_PY, '']) {
    assert.deepEqual(pageChallenge.scanAlphabet([pattern]), scanAlphabet([pattern]), pattern);
  }
  const { alphabet, k } = pageChallenge.defaultChallenge([ASTRAL_JS]);
  assert.deepEqual(pageChallenge.enumerateStrings(alphabet, k), enumerateStrings(alphabet, k));
  assert.equal(pageChallenge.enumerateStrings(alphabet, k).length, 4681);
});

test('the page alphabet field reads back what it writes, and refuses what it cannot read', () => {
  const { alphabet } = pageChallenge.defaultChallenge(['^\\d+$']);
  const text = pageChallenge.alphabetText(alphabet);
  assert.match(text, /^[\x20-\x7e]+$/);
  assert.deepEqual(pageChallenge.parseAlphabet(text).alphabet, alphabet);
  assert.match(pageChallenge.parseAlphabet('ab').error, /not one character/);
  assert.match(pageChallenge.parseAlphabet('').error, /at least one/);
  assert.match(pageChallenge.parseAlphabet('a b c d e f g h i j k l m').error, /at most 12/);
  const answers = pageChallenge.compareAnswers(['x', 'y', 'z'], [true, false, true], [true, true, false]);
  assert.deepEqual(answers, { checked: 3, disagreements: 2, first: { text: 'y', python: false, javascript: true } });
});

test('applyNativeChallenge turns a contradicted SAME into ERROR and reports agreement', async () => {
  const base = {
    pattern: 'a',
    python: VERSION,
    options: {},
    verdict: 'same',
    live: { python: `Python ${VERSION}`, javascript: 'JavaScript', notes: [] },
  };
  const bad = await applyNativeChallenge(base, async () => ({
    status: 'disagree',
    checked: 4681,
    alphabet: ['a'],
    k: 4,
    witness: '',
    python: `Python ${VERSION}`,
    javascript: 'JavaScript',
    pythonAnswer: true,
    javascriptAnswer: false,
  }));
  assert.equal(bad.verdict, 'error');
  assert.match(bad.error, /""/);
  assert.equal(bad.challenge.checked, 4681);

  const incomplete = await applyNativeChallenge(base, async () => ({
    status: 'incomplete',
    reason: 'Python missing',
  }));
  assert.equal(incomplete.verdict, 'same');
  assert.equal(incomplete.challenge, undefined);
  assert.ok(incomplete.live.notes.some((n) => /incomplete/i.test(n)));
});

test('live CLI SAME reports the native challenge in JSON and text', (t) => {
  if (!LIVE) return t.skip('live Python required');
  const args = ['src/cli.js', '--python', VERSION, '^[0-9]+$'];
  const sameArgs = ['src/cli.js', '--python', VERSION, `^[0-9]+(?![${BS}s${BS}S])`];
  const textRun = spawnSync(process.execPath, sameArgs, { cwd: ROOT, encoding: 'utf8', timeout: 20000 });
  assert.equal(textRun.status, 0, textRun.stdout + textRun.stderr);
  assert.match(textRun.stdout, /also challenged on \d+ strings over \d+ characters by the real engines/);
  const jsonRun = spawnSync(process.execPath, [...sameArgs, '--json'], { cwd: ROOT, encoding: 'utf8', timeout: 20000 });
  assert.equal(jsonRun.status, 0, jsonRun.stdout + jsonRun.stderr);
  const parsed = JSON.parse(jsonRun.stdout);
  assert.equal(parsed.verdict, 'same');
  assert.ok(parsed.challenge.checked > 0);
  assert.equal(parsed.challenge.k, 4);
  assert.ok(Array.isArray(parsed.challenge.alphabet) && parsed.challenge.alphabet.length >= 1);
  // A DIFFERENT verdict passes through the challenge untouched: still exit 1.
  assert.equal(spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 20000 }).status, 1);
});
