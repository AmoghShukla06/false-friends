// Test 19: translations are proved. Each row of the translation tables (src/translate.js) has a
// case here, in both directions, with the exact text expected. Every translation is then checked
// two more ways that do not share the translator's code path: the pair comparison (src/pair.js)
// must call source and translation SAME, and the real engines must give the same answers on the
// probe strings. Refusals name the feature, or show the string the best attempt gets wrong.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { translate, pickBestAttempt, refused } from '../src/translate.js';
import { evaluateTranslationLive, applyTranslationLive } from '../src/cli-live.js';
import { analyzePair } from '../src/pair.js';
import { PROBES } from '../src/probes.js';
import { jsFlags } from '../src/options.js';
import { showString } from '../src/format.js';
import { renderTranslation } from '../src/render-text.js';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VERSION, NOTICE, LIVE, python, stopPython } from './support/python.js';
import { findPythons } from '../src/engines.js';
import { fuzzPatterns, mulberry32, DEFAULT_SEED } from './support/fuzz.js';
import { writeCensusIfClean } from '../tools/translate-census.mjs';

const raw = String.raw;
after(stopPython);
// The \p{...} forms depend on the engine's Unicode version; these texts were written for 17.0.
const UNICODE_17 = process.versions.unicode === '17.0';

const PYTHON_TO_JS = [
  [raw`^\d+$`, {}, raw`^\p{Nd}+(?=\n?$)`, true],
  [raw`^\d+$`, { python: '3.14' }, raw`^(?:(?![\u{11de0}-\u{11de9}])\p{Nd})+(?=\n?$)`, true],
  [raw`^\w+$`, {}, raw`^[\p{L}\p{N}_]+(?=\n?$)`, true],
  [raw`\D`, {}, raw`\P{Nd}`, true],
  [raw`(?P<year>\d{4})`, {}, raw`(?<year>\p{Nd}{4})`, true],
  [raw`\s`, {}, raw`(?:(?!\ufeff)[\s\x1c-\x1f\u0085])`],
  [raw`\S+`, {}, raw`(?:[^\s\x1c-\x1f\u0085]|\ufeff)+`],
  [raw`a.b`, {}, raw`a[^\n]b`],
  [raw`a.b`, { dotAll: true }, raw`a[\s\S]b`],
  [raw`^a$`, { multiline: true }, raw`(?:^|(?<=\n))a(?=\n|$)`],
  [raw`a\Z`, {}, raw`a$`],
  [raw`\Aab{,3}`, {}, raw`^ab{0,3}`],
  [raw`\'\"\!\%\&\#\:\=\<\>\@\~\-`, {}, `'"!%&#:=<>@~-`],
  [raw`a]b}c{d`, {}, raw`a\]b\}c\{d`],
  [raw`\101\0\U0001F600`, {}, raw`A\0\u{1f600}`],
  [raw`\w+\d\s`, { ascii: true }, raw`\w+\d[\t-\r ]`],
  ['ab', { mode: 'match' }, '^ab'],
  ['ab', { mode: 'fullmatch' }, '^ab$'],
  ['ab', { ignoreCase: true }, 'ab'],
];

const JS_TO_PYTHON = [
  [raw`^\d+$`, {}, raw`^[0-9]+\Z`],
  [raw`^[\w.-]+$`, {}, raw`^[\-.0-9A-Z_a-z]+\Z`],
  [raw`\s`, {}, raw`[\t-\r \u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]`],
  [raw`a.b`, {}, raw`a[^\n\r\u2028\u2029]b`],
  [raw`a.b`, { dotAll: true }, raw`a[\s\S]b`],
  [raw`^a$`, { multiline: true }, raw`(?:^|(?<=[\n\r\u2028\u2029]))a(?=[\n\r\u2028\u2029]|\Z)`],
  [raw`\Bx`, {}, raw`(?:(?<=[0-9A-Z_a-z])(?=[0-9A-Z_a-z])|(?<![0-9A-Z_a-z])(?![0-9A-Z_a-z]))x`],
  [raw`\u{1F600}`, {}, raw`\U0001f600`],
  [raw`[^]`, {}, raw`[\s\S]`],
  [raw`[]`, {}, raw`[^\s\S]`],
  [raw`(?<y>\d+)`, {}, raw`(?P<y>[0-9]+)`],
  ['ab', { ignoreCase: true }, 'ab'],
  [raw`\w`, { ignoreCase: true }, raw`[0-9A-Z_a-z\u017f\u212a]`],
  [raw`a.`, { legacy: true }, raw`a[^\n\r\u2028\u2029]`],
];

const translations = [];

test(NOTICE, () => {});

for (const [from, rows] of [['python', PYTHON_TO_JS], ['javascript', JS_TO_PYTHON]]) {
  test(`every row of the ${from} table translates to the text expected, proved`, () => {
    for (const [pattern, options, expected, needsUnicode17] of rows) {
      const report = translate(pattern, { from, python: '3.15', ...options });
      const name = `${showString(pattern)} ${JSON.stringify(options)}`;
      assert.equal(report.ok, true, `${name}: ${report.refusal}`);
      assert.equal(report.proof.verdict, 'same', name);
      if (!needsUnicode17 || UNICODE_17) assert.equal(report.translation, expected, name);
      translations.push(report);
    }
  });
}

test('the second proof: pair mode calls each source and its translation SAME', () => {
  assert.ok(translations.length >= PYTHON_TO_JS.length + JS_TO_PYTHON.length);
  let checked = 0;
  for (const report of translations) {
    const fromPython = report.from === 'python';
    const [py, js] = fromPython ? [report.pattern, report.translation] : [report.translation, report.pattern];
    // Pair mode gives both sides one set of options, so it applies when the source's options are
    // all the translation needs too: none, or only ignore case kept as the target's own flag.
    const { ignoreCase, ...rest } = report.config;
    const plain = Object.entries(rest).every(([k, v]) => !v || (k === 'mode' && v === 'search'));
    if (!plain || Boolean(ignoreCase) !== Boolean(report.targetConfig.ignoreCase)) continue;
    checked++;
    const pair = analyzePair(py, js, { python: report.python, ignoreCase });
    assert.equal(pair.verdict, 'same', `${showString(report.pattern)} -> ${showString(report.translation)}`);
  }
  assert.ok(checked >= 20, `${checked} translations checked in pair mode`);
});

test('the real engines agree with every translation on the probe strings', async () => {
  const engine = await python();
  // Each row again, for the Python under test, so its real engine can check that version's text.
  const rows = [...PYTHON_TO_JS.map((r) => ['python', ...r]), ...JS_TO_PYTHON.map((r) => ['javascript', ...r])];
  let checked = 0;
  for (const [from, pattern, options] of rows) {
    const report = translate(pattern, { from, ...options, python: VERSION });
    assert.equal(report.ok, true, `${showString(pattern)} for ${VERSION}: ${report.refusal}`);
    const fromPython = report.from === 'python';
    const [py, js] = fromPython ? [report.pattern, report.translation] : [report.translation, report.pattern];
    const flags = fromPython ? report.flags : jsFlags(report.config);
    const regex = new RegExp(js, flags);
    const jsAnswers = PROBES.map((text) => regex.test(text));
    if (!LIVE) continue;
    const pyOptions = fromPython ? report.config : report.targetConfig;
    const reply = await engine.check(py, PROBES, pyOptions);
    assert.ok(reply.loads, showString(py));
    assert.deepEqual(reply.results, jsAnswers, `${showString(report.pattern)} -> ${showString(report.translation)}`);
    checked++;
  }
  if (LIVE) assert.equal(checked, rows.length);
});

test('\\B in JavaScript skips the empty match V8 tries inside an astral character', () => {
  // U+10000 is a letter, so Python's \B matches nowhere in it; V8 in u mode also tries the position
  // between its two halves, where neither side has a character.
  const report = translate(raw`\B`, { from: 'python', python: '3.14' });
  assert.equal(report.ok, true, report.refusal);
  assert.equal(new RegExp(report.translation, 'u').test(String.fromCodePoint(0x10000)), false);
  assert.equal(new RegExp(raw`(?<![\w])(?![\w])`, 'u').test(String.fromCodePoint(0x10000)), true);
});

test('Python 3.14 to JavaScript: \\b, \\B and lookbehinds over a corrected set stay one character wide', () => {
  for (const pattern of [raw`\bfoo\b`, raw`\Bx`, raw`(?<=\W)a`, raw`(?<!\W)a`, raw`(?<=\d)x`]) {
    const report = translate(pattern, { from: 'python', python: '3.14' });
    assert.equal(report.ok, true, `${pattern}: ${report.refusal}`);
    assert.doesNotThrow(() => new RegExp(report.translation, 'u'));
  }
});

test('a feature with no proved translation is refused by name, never guessed', () => {
  const cases = [
    ['python', raw`(a)\1`, 'backreferences'],
    ['python', raw`(?x) a`, 'inline flags'],
    ['python', raw`(?(1)a|b)`, 'conditional groups'],
    ['javascript', raw`(?<n>a)\k<n>`, 'backreferences'],
  ];
  for (const [from, pattern, feature] of cases) {
    const report = translate(pattern, { from, python: '3.15' });
    assert.equal(report.ok, false);
    assert.equal(report.verdict, 'not-supported');
    assert.equal(report.feature, feature);
    assert.equal(report.translation, undefined);
  }
  const big = translate(raw`\p{Lu}`, { from: 'javascript', python: '3.15' });
  assert.equal(big.verdict, 'undecided');
  assert.match(big.refusal, /the exact Python class needs [\d,]+ characters; the limit is 4,096/);
  assert.equal(translate('(', { from: 'python', python: '3.15' }).verdict, 'wont-load');
  assert.equal(translate('a{2,1}', { from: 'javascript', python: '3.15' }).verdict, 'wont-load');
  // Found by FALSE_FRIENDS_FULL=1 translator fuzz: lone surrogates are outside the proof domain.
  const lone = 'z' + String.fromCodePoint(0xfeff) + String.fromCharCode(0xdc00);
  for (const from of ['python', 'javascript']) {
    const report = translate(lone, { from, python: '3.14' });
    assert.equal(report.ok, false, from);
    assert.equal(report.verdict, 'not-supported', from);
    assert.equal(report.feature, 'lone surrogate characters in the pattern', from);
    assert.equal(report.translation, undefined, from);
  }
});

test('every change is listed with its reason, and \\p{...} output names the Unicode version', () => {
  const report = translate(raw`^\d+$`, { from: 'python', python: '3.15' });
  assert.deepEqual(report.changes.map((c) => c.before), [raw`\d`, '$']);
  assert.ok(report.changes.every((c) => c.why.length > 10));
  assert.match(report.notes.join(' '), /proved with Unicode/);
  assert.match(report.call, /new RegExp\(translation, "u"\)\.test\(text\)/);
  const back = translate(raw`^\d+$`, { from: 'javascript', python: '3.15' });
  assert.equal(back.notes.length, 0);
  assert.equal(back.call, 're.search(translation, text)');
});

// ---- the census and the fuzzer ----------------------------------------------------------------

const CENSUS = JSON.parse(readFileSync(new URL('../docs/translate-census.json', import.meta.url), 'utf8'));
const FULL = process.env.FALSE_FRIENDS_FULL === '1';

function pickDistinct(items, count, seed) {
  const copy = items.slice();
  const rng = mulberry32(seed);
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy.slice(0, count);
}

const isEligible = (r) => r.result !== 'not-supported' || !/re\.X|flags argument/.test(r.reason);

test('the translation census adds up, and 50 distinct eligible rows per corpus still translate the same', () => {
  for (const [name, corpus] of Object.entries(CENSUS.corpora)) {
    assert.equal(corpus.rows.length, corpus.total, name);
    assert.equal(Object.values(corpus.results).reduce((a, b) => a + b, 0), corpus.total, name);
    assert.equal(corpus.rows.filter((r) => r.result === 'translated').length, corpus.results.translated, name);
    assert.equal(corpus.live.disagreements.length, 0, `${name}: live disagreements`);
    assert.ok(corpus.rows.every((r) => r.result === 'translated' ? typeof r.translation === 'string' : r.reason), name);
    if (CENSUS.unicode !== process.versions.unicode) continue;
    const eligible = corpus.rows.filter(isEligible);
    const sample = pickDistinct(eligible, Math.min(50, eligible.length), DEFAULT_SEED);
    assert.equal(new Set(sample).size, sample.length, `${name}: sample must be distinct`);
    for (const row of sample) {
      const from = name === 'stdlib' ? 'python' : 'javascript';
      const mode = row.call && row.call !== 'compile' ? row.call : 'search';
      const options = name === 'stdlib' ? optionsOf(row.flags) : {};
      const report = translate(row.pattern, { from, python: '3.14', mode, ...options });
      assert.equal(report.ok ? 'translated' : report.verdict, row.result, showString(row.pattern));
      if (report.ok) assert.equal(report.translation, row.translation, showString(row.pattern));
    }
  }
});

const FLAG_OPTIONS = { I: 'ignoreCase', IGNORECASE: 'ignoreCase', M: 'multiline', MULTILINE: 'multiline',
  S: 'dotAll', DOTALL: 'dotAll', A: 'ascii', ASCII: 'ascii' };
function optionsOf(flags) {
  const names = (flags ?? '').split('|').map((f) => f.trim().replace(/^re\./, '')).filter(Boolean);
  return Object.fromEntries(names.filter((n) => FLAG_OPTIONS[n]).map((n) => [FLAG_OPTIONS[n], true]));
}

const FUZZ_COUNT = FULL ? 3000 : 300;
const MAX_PAIR_UNDECIDED = FULL ? 50 : 15;
const assertPairSame = (verdict, name) => assert.equal(verdict, 'same', name);

test(`translator fuzz: ${FUZZ_COUNT} seeded patterns, both ways, each SAME in pair mode and both engines`, async () => {
  const engine = LIVE ? await python() : null;
  const counts = {};
  let pairUndecided = 0;
  for (const pattern of fuzzPatterns(FUZZ_COUNT, DEFAULT_SEED + 19)) {
    for (const from of ['python', 'javascript']) {
      const report = translate(pattern, { from, python: VERSION, limits: { states: 2000 } });
      const key = report.ok ? 'translated' : report.verdict;
      counts[`${from} ${key}`] = (counts[`${from} ${key}`] ?? 0) + 1;
      if (!report.ok) continue;
      const [py, js] = from === 'python' ? [pattern, report.translation] : [report.translation, pattern];
      const pair = analyzePair(py, js, { python: VERSION, limits: { states: 2000 } });
      const name = `${from}: ${showString(pattern)} -> ${showString(report.translation)}`;
      if (pair.verdict === 'undecided') pairUndecided++;
      else assertPairSame(pair.verdict, name);
      const regex = new RegExp(js, 'u');
      const jsAnswers = PROBES.map((text) => regex.test(text));
      if (!engine) continue;
      const reply = await engine.check(py, PROBES, {});
      assert.deepEqual(reply.results, jsAnswers, name);
    }
  }
  assert.ok(pairUndecided <= MAX_PAIR_UNDECIDED, `pair undecided ${pairUndecided} > ${MAX_PAIR_UNDECIDED}`);
  assert.ok(counts['python translated'] > 50 && counts['javascript translated'] > 50, JSON.stringify(counts));
  console.log(`# translator fuzz: ${JSON.stringify(counts)} pairUndecided=${pairUndecided}`);
});

test('D1 (F04, F07, F08): reasons match active flags, source \\p notes Unicode, legacy lookbehind explains', () => {
  const pyDot = translate('.', { from: 'python', python: '3.14', dotAll: true });
  assert.equal(pyDot.changes[0].why, "Python's . with re.S: every character, including line breaks");
  const jsDot = translate('.', { from: 'javascript', python: '3.14', dotAll: true });
  assert.equal(jsDot.changes[0].why, "JavaScript's . with s: every character, including line breaks");
  const jsWord = translate(raw`\w`, { from: 'javascript', python: '3.14', ignoreCase: true });
  assert.equal(jsWord.changes[0].why, "JavaScript's \\w with iu: A-Z, a-z, 0-9, _, U+017F and U+212A");
  const pySpace = translate(raw`\s`, { from: 'python', python: '3.14', ascii: true });
  assert.equal(pySpace.changes[0].why, "Python's \\s with re.A: ASCII whitespace only (\\t-\\r and space)");

  const propSrc = translate(raw`\p{Nd}`, { from: 'javascript', python: '3.14' });
  assert.equal(propSrc.ok, true);
  assert.match(propSrc.notes.join(' '), /proved with Unicode/);

  const legacyLb = translate(raw`(?<=a)b`, { from: 'javascript', python: '3.14', legacy: true });
  assert.equal(legacyLb.verdict, 'not-supported');
  assert.equal(legacyLb.feature, 'lookbehind in JavaScript without the u flag');

  const quantLb = translate(raw`(?<=a{1,2})b`, { from: 'javascript', python: '3.14' });
  assert.equal(quantLb.verdict, 'not-supported');
  assert.equal(quantLb.feature, 'lookbehind with a repeat of varying length');
});

test('D2 (D02 census, D06): census refuses overwrite on conflict and strict pair check rejects undecided', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ff-census-guard-'));
  try {
    const file = join(dir, 'translate-census.json');
    writeFileSync(file, '{"sentinel":true}\n');
    const hashBefore = createHash('sha256').update(readFileSync(file)).digest('hex');
    const bad = { corpora: { stdlib: { live: { disagreements: [{ pattern: 'a', string: '' }] } } } };
    const result = writeCensusIfClean(bad, file);
    assert.equal(result.ok, false);
    assert.equal(result.totalDisagreements, 1);
    const hashAfter = createHash('sha256').update(readFileSync(file)).digest('hex');
    assert.equal(hashAfter, hashBefore);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  assert.throws(() => assertPairSame('undecided', 'forced undecided'), /undecided/);
});

const cli = (...args) => spawnSync(process.execPath, ['src/cli.js', ...args], { encoding: 'utf8' });

test('the command line: --translate prints the proved text and exits 0, 2 or 3', () => {
  const ok = cli('--python', '3.15', '--no-live', '--translate', 'js-to-python', raw`^\d+$`);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /TRANSLATED/);
  assert.match(ok.stdout, /translation {4}r"\^\[0-9\]\+\\Z"/);
  assert.match(ok.stdout, /Python literal/);
  const json = JSON.parse(cli('--python', '3.15', '--no-live', '--json', '--translate', 'python-to-js', 'a.b').stdout);
  assert.equal(json.translation, raw`a[^\n]b`);
  assert.equal(cli('--python', '3.15', '--translate', 'python-to-js', raw`(a)\1`).status, 2);
  assert.equal(cli('--python', '3.15', '--translate', 'python-to-js', '(').status, 3);
  const bad = cli('--translate', 'python-to-ruby', 'a');
  assert.equal(bad.status, 3);
  assert.match(bad.stderr, /python-to-js or --translate js-to-python/);
  assert.equal(cli('--translate', 'python-to-js', '--js', 'a', 'a').status, 3);
});

test('A1 (D01, Q04): live contradictions suppress translations and proof errors survive retries', async () => {
  const base = translate('', { from: 'python', python: '3.14' });
  assert.equal(base.ok, true);
  const stub = (answers) => ({ name: 'StubEngine', check: async () => answers });

  // Empty-string disagreement (falsy witness "").
  const emptyLive = await evaluateTranslationLive({ ...base, samples: [''] }, { version: '3.14' }, {
    python: stub({ loads: true, results: Array(PROBES.length + 1).fill(true) }),
    javascript: stub({ loads: true, results: [false, ...Array(PROBES.length).fill(true)] }),
  });
  assert.equal(emptyLive.disagree, true);
  assert.equal(emptyLive.witness, '');
  const emptyFinal = applyTranslationLive(base, emptyLive);
  assert.equal(emptyFinal.ok, false);
  assert.equal(emptyFinal.verdict, 'error');
  assert.equal('translation' in emptyFinal, false);
  const emptyText = renderTranslation(emptyFinal);
  assert.match(emptyText, /^ERROR/m);
  assert.doesNotMatch(emptyText, /^translation /m);
  assert.match(emptyText, /""/);
  assert.match(emptyText, /match.*no match/);

  // Non-empty disagreement.
  const nonEmptyLive = await evaluateTranslationLive({ ...base, samples: ['abc'] }, { version: '3.14' }, {
    python: stub({ loads: true, results: Array(PROBES.length + 1).fill(false) }),
    javascript: stub({ loads: true, results: [true, ...Array(PROBES.length).fill(false)] }),
  });
  assert.equal(nonEmptyLive.disagree, true);
  assert.equal(nonEmptyLive.witness, 'abc');
  const nonEmptyFinal = applyTranslationLive(base, nonEmptyLive);
  assert.equal(nonEmptyFinal.verdict, 'error');
  assert.equal('translation' in nonEmptyFinal, false);

  // Present engine rejection contradicts the proof.
  const rejLive = await evaluateTranslationLive(base, { version: '3.14' }, {
    python: stub({ loads: true, results: [] }),
    javascript: stub({ loads: false, error: 'bad syntax' }),
  });
  assert.equal(rejLive.rejected, true);
  const rejFinal = applyTranslationLive(base, rejLive);
  assert.equal(rejFinal.ok, false);
  assert.equal(rejFinal.verdict, 'error');
  assert.equal('translation' in rejFinal, false);
  assert.match(renderTranslation(rejFinal), /contradicted/);

  // Python absent is not a contradiction: keep translated status and note.
  const absLive = await evaluateTranslationLive(base, { version: '3.14' }, {
    python: null,
    javascript: stub({ loads: true, results: Array(PROBES.length).fill(true) }),
  });
  assert.equal(absLive.checked, 0);
  assert.equal(absLive.rejected, undefined);
  assert.equal(absLive.disagree, undefined);
  assert.match(absLive.note, /not installed/);
  const absFinal = applyTranslationLive(base, absLive);
  assert.equal(absFinal.ok, true);
  assert.equal(absFinal.verdict, 'translated');

  // Q04: a proof error from an earlier attempt is never replaced by undecided or different.
  const errAttempt = { text: 'x', proof: { verdict: 'error', reason: 'methods disagree' } };
  const undAttempt = { text: 'y', proof: { verdict: 'undecided', reason: 'too many states' } };
  const diffAttempt = { text: 'z', proof: { verdict: 'different', witness: 'a', matchedBy: 'source' } };
  assert.equal(pickBestAttempt(errAttempt, undAttempt), errAttempt);
  assert.equal(pickBestAttempt(errAttempt, diffAttempt), errAttempt);
  const err = refused({ pattern: 'a', from: 'python', to: 'javascript', python: '3.14' }, errAttempt);
  assert.equal(err.verdict, 'error');
});

test('A2 (F01, F02, F14): bad directions, empty incompatible options and --ascii on JS exit 3', () => {
  for (const dir of ['constructor', 'toString', '__proto__']) {
    const r = cli('--python', '3.14', '--no-live', '--translate', dir, 'a');
    assert.equal(r.status, 3, dir);
    assert.match(r.stderr, /python-to-js or --translate js-to-python/);
  }
  const badAscii = cli('--python', '3.14', '--no-live', '--translate', 'js-to-python', '--ascii', raw`\s`);
  assert.equal(badAscii.status, 3);
  assert.match(badAscii.stderr, /--ascii/);
  assert.equal(cli('--python', '3.14', '--no-live', '--translate', 'python-to-js', '--js=', 'a').status, 3);
  assert.equal(cli('--python', '3.14', '--no-live', '--translate', 'js-to-python', '--fix-candidate=', 'a').status, 3);
  assert.equal(cli('--python', '3.14', '--no-live', '--fix-candidate=', '--js', 'a', 'a').status, 3);
  const dir = mkdtempSync(join(tmpdir(), 'ff-schema-empty-'));
  try {
    const file = join(dir, 'ok.schema.json');
    writeFileSync(file, '{"pattern":"a"}');
    assert.equal(cli('--python', '3.14', '--no-live', '--schema', file, '--js=').status, 3);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  // Standalone --js= remains valid (compares against empty pattern).
  assert.equal(cli('--python', '3.14', '--no-live', '--js=', 'a').status, 1);
});

test('A3 (F13, F10, F05): Python literal output, scalar length gate and no refused attempt in JSON', (t) => {
  const smiley = String.fromCodePoint(0x1f600);
  const probeA = cli('--python', '3.14', '--no-live', '--translate', 'js-to-python', smiley);
  assert.equal(probeA.status, 0, probeA.stderr);
  const literalMatch = /^translation {4}(.+)$/m.exec(probeA.stdout);
  assert.ok(literalMatch, probeA.stdout);
  assert.match(literalMatch[1], /\\U0001f600/);
  assert.match(probeA.stdout, /Python literal/);
  if (LIVE) {
    const install = findPythons('3.14').next().value;
    const py = spawnSync(install.command, [...install.args, '-I', '-X', 'utf8', '-c',
      `import re; p=${literalMatch[1]}; print(bool(re.search(p, chr(0x1f600))), len(p))`], { encoding: 'utf8' });
    assert.equal(py.status, 0, py.stderr);
    assert.equal(py.stdout.trim(), 'True 1');
  } else {
    t.diagnostic('skipping live CPython literal round-trip (recorded mode)');
  }

  // F10: 2,049 astral scalars pass the 4,096 scalar cap; 4,097 refuse.
  const ok2049 = translate(smiley.repeat(2049), { from: 'python', python: '3.14' });
  assert.equal(ok2049.ok, true, ok2049.refusal);
  const bad4097 = translate(smiley.repeat(4097), { from: 'python', python: '3.14' });
  assert.equal(bad4097.ok, false);
  assert.equal(bad4097.verdict, 'undecided');
  assert.match(bad4097.refusal, /4,096/);

  // F05: refused JSON omits attempt and translation while keeping witness/refusal.
  const legacyRefused = JSON.parse(
    cli('--python', '3.14', '--json', '--no-live', '--translate', 'js-to-python', '--no-u', raw`^.$`).stdout,
  );
  assert.equal(legacyRefused.ok, false);
  assert.match(legacyRefused.refusal, /None of the forms tried passed; this input breaks the closest attempt/);
  assert.match(legacyRefused.refusal, /Python 3\.14, no flags/);
  assert.match(legacyRefused.refusal, /Try another candidate with --js/);
  assert.equal('attempt' in legacyRefused, false);
  assert.equal('translation' in legacyRefused, false);
  assert.ok(legacyRefused.refusal);
  const propRefused = JSON.parse(
    cli('--python', '3.14', '--json', '--no-live', '--translate', 'js-to-python', raw`\p{L}`).stdout,
  );
  assert.equal(propRefused.ok, false);
  assert.equal('attempt' in propRefused, false);
  assert.equal('translation' in propRefused, false);
  assert.ok(propRefused.refusal);
  assert.match(propRefused.refusal, /the exact Python class needs [\d,]+ characters; the limit is 4,096/);
});

test('M3: live CLI translation runs the real engines when Python is installed', (t) => {
  if (!LIVE) return t.skip('no live Python installed');
  const r = cli('--python', VERSION, '--json', '--translate', 'python-to-js', 'a');
  assert.equal(r.status, 0, r.stderr);
  const json = JSON.parse(r.stdout);
  assert.equal(json.ok, true);
  assert.ok(json.live && json.live.checked > 0, `expected live.checked > 0, got ${JSON.stringify(json.live)}`);
});

test('D1: translating a Python comment with escaped ) keeps Python meaning', () => {
  const report = translate(raw`^(?#\)(b|)1234`, { from: 'python', python: '3.14' });
  assert.equal(report.ok, true, report.refusal);
  assert.equal(report.translation, '^1234');
  assert.equal(new RegExp(report.translation, 'u').test('b1234'), false);
  assert.equal(new RegExp(report.translation, 'u').test('1234'), true);
});
