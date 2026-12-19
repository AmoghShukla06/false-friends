// Test 19: translations are proved. Each row of the translation tables (src/translate.js) has a
// case here, in both directions, with the exact text expected. Every translation is then checked
// two more ways that do not share the translator's code path: the pair comparison (src/pair.js)
// must call source and translation SAME, and the real engines must give the same answers on the
// probe strings. Refusals name the feature, or show the string the best attempt gets wrong.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { translate } from '../src/translate.js';
import { analyzePair } from '../src/pair.js';
import { PROBES } from '../src/probes.js';
import { jsFlags } from '../src/options.js';
import { showString } from '../src/format.js';
import { readFileSync } from 'node:fs';
import { VERSION, NOTICE, LIVE, python, stopPython } from './support/python.js';
import { fuzzPatterns, mulberry32, DEFAULT_SEED } from './support/fuzz.js';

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
    const pair = analyzePair(py, js, { python: report.python, ignoreCase, verdictOnly: true });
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
  assert.match(big.refusal, /over the 4,096 this tool can prove/);
  assert.equal(translate('(', { from: 'python', python: '3.15' }).verdict, 'wont-load');
  assert.equal(translate('a{2,1}', { from: 'javascript', python: '3.15' }).verdict, 'wont-load');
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

test('the translation census adds up, and 50 rows of each corpus, chosen by seed, still translate the same', () => {
  for (const [name, corpus] of Object.entries(CENSUS.corpora)) {
    assert.equal(corpus.rows.length, corpus.total, name);
    assert.equal(Object.values(corpus.results).reduce((a, b) => a + b, 0), corpus.total, name);
    assert.equal(corpus.rows.filter((r) => r.result === 'translated').length, corpus.results.translated, name);
    assert.equal(corpus.live.disagreements.length, 0, `${name}: live disagreements`);
    assert.ok(corpus.rows.every((r) => r.result === 'translated' ? typeof r.translation === 'string' : r.reason), name);
    if (CENSUS.unicode !== process.versions.unicode) continue;
    const rng = mulberry32(DEFAULT_SEED);
    const sample = Array.from({ length: 50 }, () => corpus.rows[Math.floor(rng() * corpus.rows.length)]);
    for (const row of sample.filter((r) => r.result !== 'not-supported' || !/re\.X|flags argument/.test(r.reason))) {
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

test(`translator fuzz: ${FUZZ_COUNT} seeded patterns, both ways, each SAME in pair mode and both engines`, async () => {
  const engine = LIVE ? await python() : null;
  const counts = {};
  for (const pattern of fuzzPatterns(FUZZ_COUNT, DEFAULT_SEED + 19)) {
    for (const from of ['python', 'javascript']) {
      const report = translate(pattern, { from, python: VERSION, limits: { maxStates: 2000 } });
      const key = report.ok ? 'translated' : report.verdict;
      counts[`${from} ${key}`] = (counts[`${from} ${key}`] ?? 0) + 1;
      if (!report.ok) continue;
      const [py, js] = from === 'python' ? [pattern, report.translation] : [report.translation, pattern];
      const pair = analyzePair(py, js, { python: VERSION, verdictOnly: true });
      const name = `${from}: ${showString(pattern)} -> ${showString(report.translation)}`;
      assert.notEqual(pair.verdict, 'different', name);
      const regex = new RegExp(js, 'u');
      const jsAnswers = PROBES.map((text) => regex.test(text));
      if (!engine) continue;
      const reply = await engine.check(py, PROBES, {});
      assert.deepEqual(reply.results, jsAnswers, name);
    }
  }
  assert.ok(counts['python translated'] > 50 && counts['javascript translated'] > 50, JSON.stringify(counts));
  console.log(`# translator fuzz: ${JSON.stringify(counts)}`);
});

const cli = (...args) => spawnSync(process.execPath, ['src/cli.js', ...args], { encoding: 'utf8' });

test('the command line: --translate prints the proved text and exits 0, 2 or 3', () => {
  const ok = cli('--python', '3.15', '--no-live', '--translate', 'js-to-python', raw`^\d+$`);
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /TRANSLATED/);
  assert.match(ok.stdout, /translation {4}\^\[0-9\]\+\\Z/);
  const json = JSON.parse(cli('--python', '3.15', '--no-live', '--json', '--translate', 'python-to-js', 'a.b').stdout);
  assert.equal(json.translation, raw`a[^\n]b`);
  assert.equal(cli('--python', '3.15', '--translate', 'python-to-js', raw`(a)\1`).status, 2);
  assert.equal(cli('--python', '3.15', '--translate', 'python-to-js', '(').status, 3);
  const bad = cli('--translate', 'python-to-ruby', 'a');
  assert.equal(bad.status, 3);
  assert.match(bad.stderr, /python-to-js or --translate js-to-python/);
  assert.equal(cli('--translate', 'python-to-js', '--js', 'a', 'a').status, 3);
});
