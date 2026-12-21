// Supporting suite for tools/native-check.mjs and its CLI live challenge wiring.
// Verifies the standalone script runs away from the repository with no src/ imports,
// catches the cat astral-interior counterexample, agrees on a positive control,
// keeps the sentinels in literal-heavy alphabets, refuses oversized enumerations,
// reports missing Python as incomplete, reports empty-string differences, and
// turns a contradicted SAME into ERROR exit 4. Also the composed attacks of tools/attack.mjs: the judge
// catches planted wrong claims, a live seeded slice contradicts nothing, and the recorded sweep adds up.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyNativeChallenge } from '../src/cli-live.js';
import { scanAlphabet, enumerateStrings, structuredStrings, runNativeCheck } from '../tools/native-check.mjs';
import { brokenVerdict } from '../src/sabotage.js';
import { analyzePair } from '../src/pair.js';
import * as pageChallenge from '../src/challenge.js';
import { attackPatterns, challengeAlphabet, judgeClaim, runAttack, DEFAULT_SEED } from '../tools/attack.mjs';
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
    assert.equal(report.sources.enumerated, 4681);
    assert.equal(report.checked, report.sources.enumerated + report.sources.structured);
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
  assert.match(run.stdout, /^AGREED\s+bounded: \d+ strings tested, 0 disagreements/m);
  assert.match(run.stdout, /^sources\s+4681 enumerated, \d+ structured$/m);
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
  const copiedStructured = (path) => {
    const text = readFileSync(join(ROOT, path), 'utf8');
    const start = text.indexOf('const DEFAULT_STRUCTURED_MAX = 3000;');
    const tail = text.indexOf('export function structuredStrings');
    return text.slice(start, text.indexOf('\n}\n', tail) + 3);
  };
  assert.ok(copiedStructured('tools/native-check.mjs').length > 2000);
  assert.equal(copiedStructured('src/challenge.js'), copiedStructured('tools/native-check.mjs'));
  for (const pattern of ['^\\d+$', 'https?://[a-z0-9.-]+/[a-z]*$', ASTRAL_JS, ASTRAL_PY, '']) {
    assert.deepEqual(pageChallenge.scanAlphabet([pattern]), scanAlphabet([pattern]), pattern);
  }
  const { alphabet, k } = pageChallenge.defaultChallenge([ASTRAL_JS]);
  assert.deepEqual(pageChallenge.enumerateStrings(alphabet, k), enumerateStrings(alphabet, k));
  assert.equal(pageChallenge.enumerateStrings(alphabet, k).length, 4681);
  assert.deepEqual(
    pageChallenge.structuredStrings(['^(?#\\)(b|)1234', '^b?1234']),
    structuredStrings(['^(?#\\)(b|)1234', '^b?1234']),
  );
});

test('structure-aware challenge catches comment-tokenizer sabotage on unseen suffixes', async (t) => {
  const letters = 'abcdefghjkmnpqrstuvwxyz0123456789';
  let state = 0x20261220;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let x = Math.imul(state ^ (state >>> 15), 1 | state);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const d1Py = '^(?#\\)(b|)1234';
  const d1Js = '^b?1234';
  assert.equal(brokenVerdict(d1Py, { python: VERSION, js: d1Js }, 'comment-tokenizer').verdict, 'same');
  assert.ok(structuredStrings([d1Py, d1Js]).includes('b1234'));
  if (!LIVE) return t.skip('live Python required');
  const d1Report = await runNativeCheck(d1Py, d1Js, { python: VERSION });
  assert.equal(d1Report.status, 'disagree');
  assert.equal(d1Report.witness, 'b1234');
  for (const len of [5, 10, 20, 50]) {
    let suffix = '';
    for (let i = 0; i < len; i++) suffix += letters[Math.floor(next() * letters.length)];
    const py = `^(?#\\)(b|)${suffix}`;
    const js = `^b?${suffix}`;
    const sabotaged = brokenVerdict(py, { python: VERSION, js }, 'comment-tokenizer');
    assert.equal(sabotaged.verdict, 'same', `sabotage on length ${len}`);
    const caught = await runNativeCheck(py, js, { python: VERSION });
    assert.equal(caught.status, 'disagree', `challenge catches length ${len}`);
    assert.equal(caught.witness, `b${suffix}`);
    const sound = analyzePair(py, js, { python: VERSION });
    assert.equal(sound.verdict, 'different', `sound model differs on length ${len}`);
    assert.equal(sound.witness, `b${suffix}`);
    assert.equal(sound.matchedBy, 'javascript');
  }
});

test('a case-insensitive challenge adds the fold partners where the engines can differ', async (t) => {
  const kelvin = String.fromCodePoint(0x212a);
  assert.ok(pageChallenge.defaultChallenge(['^k$'], undefined, true).alphabet.includes(kelvin));
  assert.ok(!pageChallenge.defaultChallenge(['^k$']).alphabet.includes(kelvin));
  assert.equal(pageChallenge.withFoldPartners(['a', 'b']).length, 2);
  if (!LIVE) return t.skip('live Python required');
  const run = spawnSync(process.execPath, [SCRIPT, '--python', VERSION, '-i', '--no-u', `^k(?![${BS}s${BS}S])`,
    `^k(?![${BS}s${BS}S])`], { encoding: 'utf8', timeout: 60000 });
  assert.equal(run.status, 1, run.stdout + run.stderr);
  assert.match(run.stdout, /DISAGREE\s+"\\u\{212A\}"/);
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

test('composed attacks: the native judge contradicts a planted wrong SAME, witness and load claim', async (t) => {
  if (!LIVE) return t.skip('live Python required');
  const options = { python: VERSION, mode: 'search' };
  const sameDigit = await judgeClaim({ verdict: 'same' }, `^${BS}d$`, options);
  assert.equal(sameDigit.status, 'contradicted', 'U+0660 splits ^\\d$');
  const end = `(?![${BS}s${BS}S])`;
  const folded = await judgeClaim({ verdict: 'same' }, `^k${end}`, { ...options, ignoreCase: true, legacy: true });
  assert.equal(folded.status, 'contradicted', 'KELVIN SIGN folds to k in Python, not in JavaScript without u');
  const witness = await judgeClaim({ verdict: 'different', witness: 'a' }, 'a', options);
  assert.equal(witness.status, 'contradicted', 'both engines match "a"');
  const loads = await judgeClaim({ verdict: 'wont-load', pythonLoads: false, javascriptLoads: true }, 'a', options);
  assert.equal(loads.status, 'contradicted', 'both engines load "a"');
  const claim = { verdict: 'wont-load', pythonLoads: true, javascriptLoads: false };
  const honest = await judgeClaim(claim, '(?P<n>a)', options);
  assert.equal(honest.status, 'agreed');
  assert.ok(challengeAlphabet('k').includes(String.fromCodePoint(0x212a)));
});

test('composed attacks: a live seeded slice gets no claim contradicted by the native engines', async (t) => {
  if (!LIVE) return t.skip('live Python required');
  const summary = await runAttack({ count: 60, seed: DEFAULT_SEED + 99, pythons: [VERSION] });
  const row = summary.pythons[VERSION];
  assert.deepEqual(summary.contradictions, []);
  assert.ok(row.agreed >= 40, JSON.stringify(row));
});

test('composed attacks: the recorded sweep adds up, covers every Python and found nothing', () => {
  const record = JSON.parse(readFileSync(new URL('../docs/attack.json', import.meta.url), 'utf8'));
  assert.equal(record.seed, DEFAULT_SEED);
  assert.deepEqual(Object.keys(record.pythons).sort(), ['3.12', '3.13', '3.14', '3.15']);
  assert.deepEqual(record.contradictions, []);
  for (const [python, row] of Object.entries(record.pythons)) {
    assert.equal(row.same + row.different + row['wont-load'] + row.other, record.count, python);
    assert.equal(row.agreed + row.contradicted + row.unchecked, row.same + row.different + row['wont-load'], python);
    assert.equal(row.contradicted, 0, python);
  }
  assert.deepEqual(attackPatterns(3, DEFAULT_SEED, '3.14'), attackPatterns(3, DEFAULT_SEED, '3.14'), 'seeded');
  const rows = Object.values(record.pythons);
  const total = (key) => rows.reduce((n, row) => n + row[key], 0);
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  assert.ok(readme.includes(`**${(record.count * rows.length).toLocaleString('en')} composed attacks`), 'README total');
  const claims = (total('agreed') + total('unchecked')).toLocaleString('en');
  const agreed = total('agreed').toLocaleString('en');
  assert.ok(readme.includes(`${agreed} of the ${claims} SAME, DIFFERENT and won't-load claims`));
  assert.ok(readme.includes(`${total('translationsAgreed').toLocaleString('en')} translations agreed`), 'translations');
  assert.ok(readme.includes(`${total('translationsUnchecked')} unchecked`), 'unchecked translations');
  const attacks = (record.count * rows.length).toLocaleString('en');
  assert.ok(readme.includes(`${total('other').toLocaleString('en')} of ${attacks}`));
});
