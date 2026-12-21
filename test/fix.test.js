// Test 10: the fix. A portable version is offered only after both proofs finish,
// the bad fix ^0(?![\s\S]) is rejected, a portable pattern is left alone, every
// written character class means the same in both real engines, and every copy
// format gives back the exact pattern.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, compareReadings } from '../src/analyze.js';
import { checkFix, rewrite, FIXABLE } from '../src/fix.js';
import { judgeCandidate } from '../src/candidate.js';
import { HANDLE, HANDLE_ATTEMPTS } from '../web/examples.js';
import { spawnSync } from 'node:child_process';
import { DEFAULT_SEARCH_LIMITS } from '../src/compare.js';
import { CharSet, SCALARS } from '../src/charset.js';
import { availablePythonVersions, javascript } from '../src/dialects.js';
import { parse } from '../src/parse.js';
import { hasInteriorMatch } from '../src/interior.js';
import { copyFormats, showString } from '../src/format.js';
import { VERSION, NOTICE, python, recorded, stopPython } from './support/python.js';
import { CLASS_CASES, LITERAL_PATTERNS, LITERAL_TEXTS } from './support/fix-cases.js';
import { DIFFERENT, SAME } from './answer-key.js';

after(stopPython);

const raw = String.raw;
const tools = { analyze, compareReadings };
const fixOf = (pattern, version = VERSION, config = {}) => analyze(pattern, { ...config, python: version });
const isAscii = (text) => /^[\x20-\x7e]*$/.test(text);

test(NOTICE, () => {});

test('both proofs are required: ^0(?![\\s\\S]) is portable, but it is no fix for ^\\d$', () => {
  const bad = checkFix(raw`^\d$`, raw`^0(?![\s\S])`, VERSION, DEFAULT_SEARCH_LIMITS, tools);
  assert.equal(bad.agree.verdict, 'same', 'proof 1 alone would accept it');
  assert.equal(bad.javascriptUnchanged.verdict, 'different');
  assert.equal(bad.javascriptUnchanged.acceptedBy, 'original');
  assert.match(bad.javascriptUnchanged.witness, /^[1-9]$/);
  assert.equal(bad.ok, false);
  assert.match(bad.reason, /change what JavaScript accepts/);

  const half = checkFix(raw`^\d$`, raw`^\d(?![\s\S])`, VERSION, DEFAULT_SEARCH_LIMITS, tools);
  assert.equal(half.javascriptUnchanged.verdict, 'same', 'proof 2 alone would accept it');
  assert.equal(half.agree.verdict, 'different');
  assert.equal(half.ok, false);
  assert.match(half.reason, /still disagree/);

  assert.equal(checkFix(raw`^\d$`, raw`^[0-9](?![\s\S])`, VERSION, DEFAULT_SEARCH_LIMITS, tools).ok, true);
});

// SchemaStore's AVA schema (ava.json, "timeout"): the unit is optional, so "0" is a valid timeout.
const AVA = raw`^(\d+(?:\.\d+)?)(ms|s|m)?$`;

test('the tour three tries: each proof catches a fix the other passes, and only the third is safe', () => {
  const judged = HANDLE_ATTEMPTS.map(({ candidate }) => judgeCandidate(HANDLE, candidate, { python: VERSION }));
  const [ending, ascii, proved] = judged;
  assert.equal(ending.ok, false);
  assert.equal(ending.proofs.agree.verdict, 'different', 'U+00AA is a word character in Python only');
  assert.equal(ending.proofs.agree.witness, '@' + String.fromCodePoint(0xaa));
  assert.equal(ending.proofs.javascriptUnchanged.verdict, 'same');
  assert.equal(ascii.ok, false);
  assert.equal(ascii.proofs.agree.verdict, 'same');
  assert.equal(ascii.proofs.javascriptUnchanged.verdict, 'different', 'JavaScript accepted @0 before');
  assert.equal(ascii.proofs.javascriptUnchanged.witness, '@0');
  assert.equal(proved.ok, true);
});

test('a hand-written fix is held to both proofs: the AVA timeout candidate loses "0"', () => {
  const plausible = judgeCandidate(AVA, raw`^[0-9]+s(?![\s\S])`, { python: VERSION });
  assert.equal(plausible.ok, false);
  assert.equal(plausible.failed, 'unchanged', 'both languages agree on it, so only proof 2 catches it');
  assert.equal(plausible.proofs.javascriptUnchanged.witness, '0');
  assert.equal(plausible.proofs.javascriptUnchanged.acceptedBy, 'original');
  assert.ok(new RegExp(AVA, 'u').test('0') && !new RegExp(raw`^[0-9]+s(?![\s\S])`, 'u').test('0'), 'native JS');
  assert.equal(plausible.suggested, raw`^([0-9]+(?:\.[0-9]+)?)(ms|s|m)?(?![\s\S])`);
  assert.equal(judgeCandidate(AVA, plausible.suggested, { python: VERSION }).ok, true, 'the tool passes its own fix');

  const keepsDigit = judgeCandidate(AVA, raw`^(\d+(?:\.\d+)?)(ms|s|m)?(?![\s\S])`, { python: VERSION });
  assert.equal(keepsDigit.failed, 'agree');
  assert.match(keepsDigit.reason, /still disagree/);

  assert.match(judgeCandidate(AVA, raw`(?<=\bab)c`, { python: VERSION }).reason, /uses lookbehind with an anchor/);
  assert.match(judgeCandidate(AVA, '(', { python: VERSION }).reason, /does not load in both/);
  assert.match(judgeCandidate('(', 'a', { python: VERSION }).refusal, /JavaScript does not load the original/);
});

test('--fix-candidate exits 0 for a proved fix, 1 for a refused one, 3 when there is nothing to keep', () => {
  const run = (...args) => spawnSync(process.execPath, ['src/cli.js', '--no-live', '--python', VERSION, ...args],
    { cwd: new URL('../', import.meta.url), encoding: 'utf8' });
  const refused = run(AVA, '--fix-candidate', raw`^[0-9]+s(?![\s\S])`);
  assert.equal(refused.status, 1, refused.stderr);
  assert.match(refused.stdout, /^REFUSED {8}It would change what JavaScript accepts: "0"/m);
  assert.match(refused.stdout, /^proof 2 {8}failed: "0" matched before and does not now$/m);
  assert.match(refused.stdout, /^try instead {4}\^\(\[0-9\]/m);
  assert.equal(run(AVA, '--fix-candidate', raw`^([0-9]+(?:\.[0-9]+)?)(ms|s|m)?(?![\s\S])`).status, 0);
  assert.equal(run('(', '--fix-candidate', 'a').status, 3);
  const json = JSON.parse(run(AVA, '--json', '--fix-candidate', raw`^[0-9]+s(?![\s\S])`).stdout);
  assert.equal(json.ok, false);
});

test('--fix-candidate never blames the candidate for an original it cannot decide (exit 2)', () => {
  const run = (...args) => spawnSync(process.execPath, ['src/cli.js', '--no-live', '--python', VERSION, ...args],
    { cwd: new URL('../', import.meta.url), encoding: 'utf8' });
  const cases = [
    ['a{1,10000000}', 'a', /^UNDECIDED {6}The original pattern could not be decided \(a repeat count/m],
    [raw`(a)\1`, 'a', /^NOT SUPPORTED {2}The original pattern uses backreferences/m],
    [raw`(?<=\bab)c`, 'c', /^NOT SUPPORTED {2}The original pattern uses lookbehind with an anchor or lookaround/m],
    [raw`^\d+$`, raw`(a)\1`, /^NOT SUPPORTED {2}The candidate uses backreferences/m],
  ];
  for (const [original, candidate, expected] of cases) {
    const result = run(original, '--fix-candidate', candidate);
    assert.equal(result.status, 2, `${original} / ${candidate}\n${result.stdout}${result.stderr}`);
    assert.match(result.stdout, expected);
    assert.doesNotMatch(result.stdout, /does not load the rewritten pattern/);
  }
});

test('a portable pattern is left alone: no SAME pattern is offered a fix', () => {
  for (const pattern of [...SAME, raw`^[0-9]+(?![\s\S])`]) {
    const result = fixOf(pattern);
    assert.equal(result.verdict, 'same', showString(pattern));
    assert.equal(result.fix, undefined);
    assert.equal(result.noFix, undefined);
  }
});

test('only the parts that cause the difference change, each with its place in both texts', () => {
  const result = fixOf(raw`^\d+$`);
  assert.equal(result.fix.pattern, raw`^[0-9]+(?![\s\S])`);
  assert.deepEqual(result.fix.changes.map((c) => [c.before, c.after, c.rules]), [
    [raw`\d`, '[0-9]', ['digit']],
    ['$', raw`(?![\s\S])`, ['dollar']],
  ]);
  for (const change of result.fix.changes) {
    assert.equal(result.pattern.slice(change.start, change.end), change.before);
    assert.equal(result.fix.pattern.slice(change.newStart, change.newEnd), change.after);
  }
  // In \d|. every digit is already matched by the dot, so only the dot is a cause.
  const dot = fixOf(raw`\d|.`);
  assert.deepEqual(dot.causes.map((c) => c.rules), [['dot']]);
  assert.equal(dot.fix.pattern, raw`\d|[^\n\r` + '\\u2028\\u2029]');
});

test('[$] is an ordinary dollar sign and stays as typed', () => {
  assert.equal(fixOf(raw`^[$]\d$`).fix.pattern, raw`^[$][0-9](?![\s\S])`);
});

test('a bracket class is rewritten as exactly the set JavaScript gives it', () => {
  assert.equal(fixOf(raw`^[a\D]$`).fix.pattern, raw`^[^0-9](?![\s\S])`);
  assert.equal(fixOf(raw`^[\d.]+$`).fix.pattern, raw`^[.0-9]+(?![\s\S])`);
  assert.equal(fixOf(raw`^[^\w-]$`).fix.pattern, raw`^[^\-0-9A-Z_a-z](?![\s\S])`);
});

test('what changes for Python is named: the strings it stops and starts matching', () => {
  const digits = fixOf(raw`^\d+$`).fix;
  assert.equal(digits.pythonStops, String.fromCodePoint(0x660));
  assert.equal(digits.pythonStarts, null);
  const spaces = fixOf(raw`^\s$`).fix;
  assert.equal(spaces.pythonStops, String.fromCodePoint(0x1c));
  assert.equal(spaces.pythonStarts, String.fromCodePoint(0xfeff));
});

test('\\b and \\B are rewritten with lookarounds over JavaScript\'s word characters, and proved', () => {
  const W = '[0-9A-Z_a-z]';
  const cases = [
    [raw`\bcaf` + String.fromCodePoint(0xe9) + raw`\b`, `(?:(?<=${W})(?!${W})|(?<!${W})(?=${W}))caf`],
    [raw`^a\B`, `^a(?:(?<=${W})(?=${W})|(?<!${W})(?!${W}))`],
    [raw`\b\d{13}\b`, `(?:(?<=${W})(?!${W})|(?<!${W})(?=${W}))[0-9]{13}`],
  ];
  for (const [pattern, starts] of cases) {
    const result = fixOf(pattern);
    assert.equal(result.verdict, 'different', showString(pattern));
    assert.ok(result.fix?.pattern.startsWith(starts), `${showString(pattern)}: ${result.fix?.pattern ?? result.noFix}`);
    assert.equal(fixOf(result.fix.pattern).verdict, 'same');
  }
  const lines = fixOf('^a', VERSION, { multiline: true }).fix;
  assert.equal(lines.pattern, raw`(?:(?<![\s\S])|(?<=[\n\r\u2028\u2029]))a`);
  const empty = fixOf(raw`\B`, '3.13');
  assert.equal(empty.fix, undefined);
  assert.match(empty.noFix, /\\B on an empty string/);
});

for (const version of availablePythonVersions()) {
  const name = `Python ${version}: every answer-key DIFFERENT row gets a proved portable version, `
    + 'or the reason \\B on an empty string has none';
  test(name, (t) => {
    let fixed = 0;
    for (const row of DIFFERENT) {
      if (row.versions && !row.versions.includes(version)) continue;
      const result = fixOf(row.pattern, version);
      const name = row.name ?? showString(row.pattern);
      const emptyB = result.causes.some((c) => c.rules.includes('emptyNonBoundary'));
      // A pattern that can match empty between the halves of an emoji does so in V8 alone;
      // no rewrite makes Python do that, so the refusal is right.
      const js = javascript();
      if (!result.fix && !emptyB && hasInteriorMatch(parse(row.pattern, js).ast, js)) {
        assert.match(result.noFix, /would still disagree/, name);
        continue;
      }
      if (emptyB) {
        assert.equal(result.fix, undefined, name);
        assert.match(result.noFix, /\\B/, name);
        continue;
      }
      const { fix } = result;
      assert.ok(fix, `${name}: ${result.noFix}`);
      assert.equal(fix.proofs.agree.verdict, 'same', name);
      assert.equal(fix.proofs.javascriptUnchanged.verdict, 'same', name);
      // The portable version is itself left alone, and nothing inserted is rewritten again.
      const again = fixOf(fix.pattern, version);
      assert.equal(again.verdict, 'same', name);
      assert.equal(again.fix, undefined, name);
      const used = FIXABLE.filter((rule) => fix.changes.some((c) => c.rules.includes(rule)));
      assert.equal(rewrite(fix.pattern, used).changes.length, 0, name);
      if (isAscii(row.pattern)) {
        assert.ok(isAscii(fix.pattern), `${name}: ${showString(fix.pattern)} is not plain ASCII`);
      }
      fixed++;
    }
    t.diagnostic(`${fixed} portable versions proved`);
    assert.ok(fixed >= 10);
  });
}

// The characters a pattern matches whole, in this Node, as bounds over scalars.
function javaScriptMembers(text) {
  const regex = new RegExp(`^(?:${text})$`, 'u');
  const bounds = [];
  let inside = false;
  for (let code = 0; code <= 0x10ffff; code++) {
    const matched = code >= 0xd800 && code <= 0xdfff ? inside : regex.test(String.fromCodePoint(code));
    if (matched !== inside) {
      bounds.push(code);
      inside = matched;
    }
  }
  if (inside) bounds.push(0x110000);
  return CharSet.fromBounds(bounds).intersect(SCALARS);
}

test('every class the fix writes means exactly its set on all 1,112,064 characters, in both engines', async (t) => {
  const py = await python();
  const saved = py ? null : recorded('fix-classes');
  assert.ok(py || saved, 'no live Python and no recorded answers');
  for (const { name, set, text } of CLASS_CASES) {
    const want = set.intersect(SCALARS);
    assert.ok(javaScriptMembers(text).equals(want), `JavaScript reads ${showString(text)} (${name}) differently`);
    const reply = py ? await py.members(text) : saved[name];
    if (!py) assert.equal(reply.text, text, `recorded answers for ${name} are out of date: run node test/record.js`);
    assert.ok(reply.loads, `Python rejects ${showString(text)}: ${reply.error}`);
    const members = CharSet.fromBounds(reply.bounds).intersect(SCALARS);
    assert.ok(members.equals(want), `Python reads ${showString(text)} (${name}) differently`);
  }
  t.diagnostic(py ? `Python: live, ${py.version}` : 'Python: recorded answers');
});

test('the three copy formats give back the exact pattern: JSON, JavaScript and Python', async () => {
  const py = await python();
  const saved = py ? null : recorded('fix-literals');
  for (let k = 0; k < LITERAL_PATTERNS.length; k++) {
    const pattern = LITERAL_PATTERNS[k];
    const formats = copyFormats(pattern);
    assert.equal(formats.python, LITERAL_TEXTS[k]);
    for (const text of Object.values(formats)) assert.ok(isAscii(text), `${showString(text)} is not plain ASCII`);
    assert.equal(JSON.parse(formats.json), pattern);
    const made = [];
    new Function('RegExp', `return ${formats.javascript}`)(function (source, flags) {
      made.push([source, flags]);
    });
    assert.deepEqual(made, [[pattern, 'u']]);
    const reply = py ? await py.literal(formats.python) : saved[formats.python];
    assert.ok(reply, `no recorded answer for ${formats.python}: run node test/record.js`);
    assert.equal(reply.value, pattern, `Python reads ${formats.python} as ${showString(String(reply.value))}`);
  }
  assert.equal(copyFormats(raw`^\d+$`).python, raw`r"^\d+$"`);
});

test('a hand-written fix whose proof cannot finish is UNDECIDED, never REFUSED, and keeps the reason', () => {
  const report = judgeCandidate(raw`^\d+$`, 'a{1,10000000}', { python: '3.14' });
  assert.equal(report.ok, false);
  assert.equal(report.undecided, true);
  assert.match(report.reason, /did not finish: a repeat count is above 1,000/);
  const cli = spawnSync(process.execPath, ['src/cli.js', '--python', '3.14', '--no-live', raw`^\d+$`,
    '--fix-candidate', 'a{1,10000000}'], { encoding: 'utf8', cwd: new URL('../', import.meta.url) });
  assert.equal(cli.status, 2, cli.stdout + cli.stderr);
  assert.match(cli.stdout, /^UNDECIDED\s/m);
  assert.doesNotMatch(cli.stdout, /REFUSED/);
  // A proof that found a string still refuses, whatever the other proof did.
  const lossy = judgeCandidate(raw`^\d+$`, raw`^0(?![\s\S])`, { python: '3.14' });
  assert.equal(lossy.undecided, undefined);
  assert.equal(lossy.failed, 'unchanged');
});

// Which tests to keep (web/minimal-suite.js): the smallest set of inputs that tells behaviours apart,
// checked against a brute-force reference that compares projected columns directly, with no bit masks.
import { smallestSuite, confusedPairs, MAX_ROWS } from '../web/minimal-suite.js';
import { proofWord, safeWord } from '../web/candidate-box.js';
import { PATTERNS, javascriptTests, pythonTests } from '../web/keep-tests.js';
import { plantedCandidate, regressionTest, challengeRows, replayChallenge } from '../web/hidden-regression.js';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { findPythons } from '../src/engines.js';

/** Column pairs told apart by these rows: both answers known and different, by plain comparison. */
function toldApart(answers, rows) {
  const columns = answers[0].length;
  const told = [];
  for (let a = 0; a < columns; a++) {
    for (let b = a + 1; b < columns; b++) {
      const known = (r) => answers[r][a] !== null && answers[r][b] !== null;
      if (rows.some((r) => known(r) && answers[r][a] !== answers[r][b])) told.push(a + ',' + b);
    }
  }
  return told.join(' ');
}

/** The size of the smallest subset of rows that tells apart everything all rows do, by trying them all. */
function bruteMinimum(answers) {
  const all = answers.map((_, r) => r);
  const target = toldApart(answers, all);
  for (let size = 0; size <= answers.length; size++) {
    const pick = (start, chosen) => {
      if (chosen.length === size) return toldApart(answers, chosen) === target;
      for (let r = start; r < answers.length; r++) if (pick(r + 1, [...chosen, r])) return true;
      return false;
    };
    if (pick(0, [])) return size;
  }
  throw new Error('unreachable');
}

function checkAgainstBrute(answers) {
  const suite = smallestSuite(answers);
  assert.equal(suite.status, 'ok');
  const all = answers.map((_, r) => r);
  assert.equal(toldApart(answers, suite.rows), toldApart(answers, all), JSON.stringify(answers));
  assert.equal(suite.rows.length, bruteMinimum(answers), JSON.stringify(answers));
  assert.deepEqual(confusedPairs(answers, suite.rows), []);
  const pairs = suite.unresolved.map(([a, b]) => a + ',' + b);
  for (const pair of pairs) assert.ok(!toldApart(answers, all).split(' ').includes(pair));
}

test('minimal suite: matches a brute-force minimum on all 4,096 binary matrices of 4 inputs by 3 behaviours', () => {
  for (let bits = 0; bits < 4096; bits++) {
    const cell = (r, c) => Boolean((bits >> (r * 3 + c)) & 1);
    const answers = Array.from({ length: 4 }, (_, r) => Array.from({ length: 3 }, (_, c) => cell(r, c)));
    checkAgainstBrute(answers);
  }
});

test('minimal suite: seeded matrices with unknown answers, duplicates and identical behaviours', () => {
  let seed = 20261221;
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let k = 0; k < 400; k++) {
    const rows = 1 + Math.floor(next() * 7);
    const columns = 2 + Math.floor(next() * 4);
    const answers = Array.from({ length: rows }, () => Array.from({ length: columns }, () => {
      const x = next();
      return x < 0.15 ? null : x < 0.6;
    }));
    if (k % 5 === 0) answers.push([...answers[0]]); // a duplicate input
    checkAgainstBrute(answers);
  }
});

test('minimal suite: unknown is never a rejection, ties go to the earlier input, and size limits are named', () => {
  assert.deepEqual(smallestSuite([[true, null]]), { status: 'ok', rows: [], unresolved: [[0, 1]] });
  assert.deepEqual(smallestSuite([[true, false], [false, true]]).rows, [0]);
  assert.deepEqual(smallestSuite([[true, true], [true, false], [false, true]]).rows, [1]);
  const tall = Array.from({ length: MAX_ROWS + 1 }, () => [true, false]);
  assert.equal(smallestSuite(tall).status, 'too-large');
  assert.equal(smallestSuite([[true, false, true, false, true, false, true]]).status, 'too-large');
});

test('tries table: only a finished proof says yes or no; an unfinished one says unproved', () => {
  assert.equal(proofWord(undefined), 'not checked');
  assert.equal(proofWord({ verdict: 'same' }), 'yes');
  assert.equal(proofWord({ verdict: 'different' }), 'no');
  assert.equal(proofWord({ verdict: 'undecided' }), 'unproved');
  assert.equal(proofWord({ verdict: 'not-supported' }), 'not supported');
  assert.equal(safeWord({ ok: true, proofs: {} }), 'yes');
  const report = (agree, kept) => ({
    ok: false, proofs: { agree: { verdict: agree }, javascriptUnchanged: { verdict: kept } },
  });
  assert.equal(safeWord(report('same', 'undecided')), 'unproved');
  assert.equal(safeWord(report('undecided', 'different')), 'no');
});

const exportDir = mkdtempSync(join(tmpdir(), 'keep-tests-'));
function runExport(file, text, command, args) {
  writeFileSync(join(exportDir, file), text);
  return spawnSync(command, [...args, join(exportDir, file)], { cwd: exportDir, encoding: 'utf8' });
}

test('take-away JavaScript tests pass on the proved repair and fail on each other behaviour, in a bare folder', () => {
  const ok = runExport('repair.mjs', javascriptTests(), process.execPath, []);
  assert.equal(ok.status, 0, ok.stderr);
  for (const [pattern, first] of [[PATTERNS.old, 'U+0009'], [PATTERNS.tried, 'U+FEFF']]) {
    const run = runExport('wrong.mjs', javascriptTests(pattern), process.execPath, []);
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, new RegExp(first.replace('+', '\\+') + ' should be rejected'));
  }
  assert.match(javascriptTests(), /^[\x09\x0a\x20-\x7e]*$/, 'ASCII only');
});

const [python314] = process.env.FALSE_FRIENDS_RECORDED === '1' ? [] : findPythons('3.14');
test('take-away Python tests pass on the proved repair and fail on Python\'s own \\S at U+FEFF', {
  skip: python314 ? false : 'needs a live Python 3.14',
}, () => {
  const ok = runExport('repair.py', pythonTests(), python314.command, [...python314.args, '-I']);
  assert.equal(ok.status, 0, ok.stderr);
  const run = runExport('wrong.py', pythonTests(PATTERNS.new), python314.command, [...python314.args, '-I']);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /U\+FEFF should be rejected/);
  for (const pattern of [PATTERNS.old, PATTERNS.new, PATTERNS.tried, '(?!)']) {
    const optimized = runExport('optimized.py', pythonTests(pattern),
      python314.command, [...python314.args, '-I', '-O']);
    assert.notEqual(optimized.status, 0, pattern);
    assert.doesNotMatch(optimized.stdout, /ok:/);
  }
  assert.equal(runExport('optimized.py', pythonTests(), python314.command, [...python314.args, '-I', '-O']).status, 0);
});

function replay(report) {
  const witness = report.proofs.javascriptUnchanged.witness;
  const matches = pattern => new RegExp(pattern, 'u').test(witness);
  return { ...report, live: { witness, original: matches(report.original),
    candidate: matches(report.candidate), suggested: matches(report.suggested) } };
}

test('planted exception escapes four checks but needs a fifth check at every chosen length', () => {
  for (const length of [2, 7, 23, 32, 41, 64, 99]) {
    const candidate = plantedCandidate(length);
    const report = replay(judgeCandidate(PATTERNS.new, candidate, { python: '3.14' }));
    assert.equal(report.proofs.agree.verdict, 'same');
    assert.equal(report.live.witness, ' '.repeat(length));
    const { rows, added } = challengeRows(report);
    const matrix = [...rows, added].map(row => row.answers);
    assert.equal(smallestSuite(matrix).rows.length, 4);
    assert.deepEqual(confusedPairs(matrix, [0, 1, 2, 3]), [[2, 4]]);
    assert.deepEqual(confusedPairs(matrix, [0, 1, 2, 3, 4]), []);
    assert.equal(runExport('four.mjs', javascriptTests(candidate), process.execPath, []).status, 0);
    assert.notEqual(runExport('five.mjs', javascriptTests(candidate, [added]), process.execPath, []).status, 0);
    assert.equal(runExport('five.mjs', javascriptTests(report.suggested, [added]), process.execPath, []).status, 0);
    if (python314) {
      const args = [...python314.args, '-I', '-O'];
      assert.equal(runExport('four.py', pythonTests(candidate), python314.command, args).status, 0);
      assert.notEqual(runExport('five.py', pythonTests(candidate, [added]), python314.command, args).status, 0);
      assert.equal(runExport('five.py', pythonTests(report.suggested, [added]), python314.command, args).status, 0);
    }
  }
});

test('witness export preserves accepted and rejected inputs and withdraws unverified results', () => {
  for (const [original, candidate, expected] of [
    [PATTERNS.new, plantedCandidate(32), false],
    [raw`^(\d+(?:\.\d+)?)(ms|s|m)?$`, raw`^[0-9]+s(?![\s\S])`, true],
    [raw`^a?$`, raw`^a(?![\s\S])`, true],
  ]) {
    const report = replay(judgeCandidate(original, candidate, { python: '3.14' }));
    assert.equal(report.live.original, expected);
    assert.equal(runExport('regression.mjs', regressionTest(report), process.execPath, []).status, 0);
    assert.notEqual(runExport('regression.mjs', regressionTest(report, candidate), process.execPath, []).status, 0);
    assert.equal(regressionTest({ ...report, live: { ...report.live, suggested: null } }), null);
    assert.equal(regressionTest({ ...report, live: { ...report.live,
      original: !expected, candidate: expected, suggested: !expected } }), null);
  }
});

test('five-case replay checks every Python answer and rejects a single wrong answer', async () => {
  const report = replay(judgeCandidate(PATTERNS.new, plantedCandidate(32), { python: '3.14' }));
  const challenge = challengeRows(report);
  const expected = [0, 1, 3, 4, 2];
  let calls = 0;
  // Each call uses a single column across all five rows.
  const python = { check: async (_pattern, inputs) => {
    const column = expected[calls++];
    return { loads: true, results: inputs.map((_, row) => [...challenge.rows, challenge.added][row].answers[column]) };
  } };
  assert.deepEqual(await replayChallenge(python, challenge, report), { ok: true });
  assert.equal(calls, 5);
  const wrong = { check: async () => ({ loads: true, results: Array(5).fill(false) }) };
  assert.match((await replayChallenge(wrong, challenge, report)).reason, /old rule/);
});
