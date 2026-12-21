// Every limit counts work, never time: the same input gets the same answer on any
// machine. These tests make the clock lie and check that no answer changes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/analyze.js';
import { compareMachines, DEFAULT_SEARCH_LIMITS } from '../src/compare.js';
import { runtimeMap } from '../src/runtimes.js';
import { scanSchema } from '../src/schema.js';
import { diffSchemas } from '../src/diff-schema.js';
import { parse } from '../src/parse.js';
import { python, javascript } from '../src/dialects.js';
import { Alphabet, Machine, setsOf, buildMachine } from '../src/machine.js';
import {
  parsed, judged, helperProbes, searchProbes, candidateProbes, ANALYZE_PROBES, MORE_ANALYZE_PROBES,
} from './support/survivor-probes.js';

// The two slowest regexes in the SchemaStore census, and two with lookarounds.
const HOSTNAME = String.raw`^(?=.{1,253}\.?$)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?`
  + String.raw`(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$`;
const HEAVY = [
  '^\\d+$',
  '(?<=\\$)\\w+\\b',
  '^(?!.*\\.\\.)[\\w.]+@\\w+$',
  '^(a|b)*c(a|b){6}$',
];

/** Run fn while Date.now and performance.now jump an hour forward on every call. */
function withLyingClock(fn) {
  const realDate = Date.now;
  const realPerf = performance.now.bind(performance);
  let fake = realDate();
  Date.now = () => (fake += 3_600_000);
  performance.now = () => (fake += 3_600_000);
  try {
    return fn();
  } finally {
    Date.now = realDate;
    performance.now = realPerf;
  }
}

/** What an answer says, without anything that may legitimately vary. */
function gist(result) {
  const { verdict, witness, matchedBy, reason, checkedLength } = result;
  return JSON.stringify({ verdict, witness, matchedBy, reason, checkedLength, fix: result.fix?.pattern ?? null });
}

for (const pattern of HEAVY) {
  test(`a clock that jumps an hour per call changes nothing: ${pattern}`, () => {
    const honest = gist(analyze(pattern, { python: '3.14' }));
    const lied = gist(withLyingClock(() => analyze(pattern, { python: '3.14' })));
    assert.equal(lied, honest);
    assert.doesNotMatch(honest, /seconds/);
  });
}

test('the slowest census regex gets the same verdict and fix with a lying clock', () => {
  const honest = gist(analyze(HOSTNAME, { python: '3.14' }));
  assert.match(honest, /"verdict":"different"/);
  assert.equal(gist(withLyingClock(() => analyze(HOSTNAME, { python: '3.14' }))), honest);
});

test('the runtime grid is the same with a lying clock', () => {
  const pattern = '^[\\w-]+(?:\\.[\\w-]+)*$';
  const honest = JSON.stringify(runtimeMap(pattern));
  assert.equal(JSON.stringify(withLyingClock(() => runtimeMap(pattern))), honest);
});

test('a schema scan and a schema diff are the same with a lying clock', () => {
  const old = JSON.stringify({ properties: { a: { pattern: '^\\d+$' }, b: { pattern: '^[a-z]+$' } } });
  const now = JSON.stringify({ properties: { a: { pattern: '^[0-9]+$' }, b: { pattern: '^\\w+$' } } });
  const scan = JSON.stringify(scanSchema(now, { python: '3.14' }).rows.map((r) => gist(r.result)));
  const lied = withLyingClock(() => scanSchema(now, { python: '3.14' }).rows.map((r) => gist(r.result)));
  assert.equal(JSON.stringify(lied), scan);
  const diff = JSON.stringify(diffSchemas(old, now, { python: '3.14' }));
  assert.equal(JSON.stringify(withLyingClock(() => diffSchemas(old, now, { python: '3.14' }))), diff);
});

function machines(pattern) {
  const py = python('3.14');
  const js = javascript();
  const pa = parse(pattern, py).ast;
  const ja = parse(pattern, js).ast;
  const alphabet = new Alphabet([...setsOf(pa, py), ...setsOf(ja, js)]);
  return [buildMachine(Machine, pa, py, alphabet), buildMachine(Machine, ja, js, alphabet)];
}

test('a search counts exactly the same work every time', () => {
  const runs = [0, 1, 2].map(() => compareMachines(...machines('^(a|b)*c(a|b){8}$')));
  assert.ok(runs[0].work > 0);
  for (const run of runs) assert.deepEqual(run, runs[0]);
});

test('a search that runs out of work stops at the same place every time, and says why', () => {
  const limits = { ...DEFAULT_SEARCH_LIMITS, work: 500 };
  const runs = [0, 1, 2].map(() => compareMachines(...machines('^(a|b)*c(a|b){8}$'), limits));
  assert.equal(runs[0].verdict, 'undecided');
  assert.match(runs[0].reason, /more than 500 steps of work/);
  for (const run of runs) assert.deepEqual(run, runs[0]);
});

test('no limit anywhere in the default limits is measured in time', () => {
  assert.deepEqual(Object.keys(DEFAULT_SEARCH_LIMITS).sort(), ['states', 'work']);
});

// The places where a mechanical mutant survived the public CI mutation run (Actions run 50826031043),
// pinned exactly: parser edges, verdict fields and search state counts, helpers and the candidate judge.
// The probes are in test/support/survivor-probes.js; docs/mutation-ci.json lists every survivor.

const PARSED = [
  ['a{1234567890}', 'py', 'LimitReached: a repeat count is above 1,000'],
  ['a{12345678901}', 'py', 'PatternError: the repetition number is too large @1'],
  ['a{4294967295}', 'py', 'PatternError: the repetition number is too large @1'],
  ['(?<=a)b', 'py', 'ok da89d8e99b45'],
  ['(?<!a)b', 'py', 'ok 07557dce4219'],
  ['(?>a)b', 'py', 'Unsupported: atomic groups not supported'],
  ['(?<=a)(b)\\1', 'py', 'Unsupported: backreferences not supported'],
  ['(?>a)(b)\\1', 'py', 'Unsupported: atomic groups not supported'],
  ['a\\', 'py', 'PatternError: bad escape (end of pattern) @1'],
  ['a\\', 'js', 'PatternError: \\ at end of pattern @1'],
  ['\\1', 'py', 'PatternError: invalid group reference 1 @0'],
  ['(a)\\1', 'py', 'Unsupported: backreferences not supported'],
  ['(a)\\12', 'py', 'PatternError: invalid group reference 12 @3'],
  ['\\012', 'py', 'ok 5ec7d1504b48'],
  ['\\0123', 'py', 'ok 6093836c5637'],
  ['\\08', 'py', 'ok 327429e3eaa2'],
  ['(a)\\18', 'py', 'PatternError: invalid group reference 18 @3'],
  ['\\777', 'py', 'PatternError: octal escape value \\777 outside of range 0-0o377 @0'],
  ['\\1a', 'py', 'PatternError: invalid group reference 1 @0'],
  ['(?i:a)b', 'js', 'Unsupported: inline flags not supported'],
  ['(?-i:a)b', 'js', 'Unsupported: inline flags not supported'],
  ['(?m-s:a)', 'js', 'Unsupported: inline flags not supported'],
  ['(?-:a)', 'js', 'PatternError: Invalid flag group @0'],
  ['(?i-:a)', 'js', 'Unsupported: inline flags not supported'],
  ['(?x:a)', 'js', 'PatternError: Invalid group @3'],
  ['(?ii:a)', 'js', 'PatternError: Repeated flag in flag group @0'],
  ['(?i)a', 'js', 'PatternError: Invalid group @0'],
  ['\\ud83d\\ude00', 'js', 'ok 18bf4d7916b5'],
  ['\\ud800\\udc00', 'js', 'ok 67af0992db77'],
  ['\\udbff\\udfff', 'js', 'ok cdeb290c2370'],
  ['\\ud7ff\\udc00', 'js', 'ok c2be0e597b1a'],
  ['\\ud800\\udbff', 'js', 'ok a1a79b38a84a'],
  ['\\ud800\\ue000', 'js', 'ok 9ecc67675efa'],
  ['\\ud800\\u0041', 'js', 'ok a1783fc19313'],
  ['\\ud800x', 'js', 'ok 490cf9060842'],
  ['\\udc00\\udc00', 'js', 'ok 0ca8c4760533'],
  ['[\\ud83d\\ude00]', 'js', 'ok cb8a5db8f470'],
  ['\\ud83d\\ude00', 'legacy', 'ok 8e9197d65359'],
  ['[b-a]', 'js', 'PatternError: Range out of order in character class @0'],
  ['[a-a]', 'js', 'ok c874ea0c8a73'],
  ['[b-a]', 'py', 'PatternError: bad character range b-a @1'],
  ['[a-a]', 'py', 'ok c874ea0c8a73'],
  ['\\B', 'py', 'ok 052d3a90c869'],
  ['\\b', 'py', 'ok 1634e9d97771'],
  ['\\B', 'js', 'ok 92284f983c5a'],
  ['(?<=abcdefghijklmnop)x', 'js', 'ok 29200bcbdcbe'],
  ['(?<=abcdefghijklmnopq)x', 'js', 'Unsupported: lookbehind longer than 16 characters in all not supported'],
  ['(?<=abcdefgh|ijklmnop)x', 'js', 'ok e5500c7a9887'],
  ['(?<=abcdefgh|ijklmnopq)x', 'js', 'Unsupported: lookbehind longer than 16 characters in all not supported'],
  ['(?<=a)\\1', 'py', 'PatternError: invalid group reference 1 @6'],
  ['(?<!a)\\1', 'py', 'PatternError: invalid group reference 1 @6'],
  ['\\812', 'py', 'PatternError: invalid group reference 81 @0'],
  ['\\81', 'py', 'PatternError: invalid group reference 81 @0'],
  ['(a)\\812', 'py', 'PatternError: invalid group reference 81 @3'],
  ['\\018', 'py', 'ok c487f091afe0'],
  ['(?<=abcdefgh)x', 'js', 'ok f5381102db68'],
  ['(?<=ab|cd)x', 'js', 'ok 0a171046b409'],
  ['(?<=a{8})x', 'js', 'ok 6108c0a09cb7'],
  ['(?<=a{9})x', 'js', 'ok 172a74687634'],
  ['(?<=(?:ab){4})x', 'js', 'ok 4028c76847d0'],
  ['(?<=(?:ab){5})x', 'js', 'ok 3f330ddf4cb0'],
  ['[(](a)\\1', 'legacy', 'Unsupported: backreferences not supported'],
  ['[(]\\1', 'legacy', 'ok 6e6aa8c5b746'],
  ['\\(\\1', 'legacy', 'ok bb2b92cb9929'],
  ['[\\]((]\\1', 'legacy', 'ok 1564c46346bd'],
  ['[](a)\\1', 'legacy', 'Unsupported: backreferences not supported'],
  ['(a)\\1', 'legacy', 'Unsupported: backreferences not supported'],
  ['\\1(a)', 'legacy', 'Unsupported: backreferences not supported'],
  ['(?:a)\\1', 'legacy', 'ok 20a06158fd1e'],
  ['(?<n>a)\\k<n>', 'legacy', 'Unsupported: backreferences not supported'],
  ['\\k<n>', 'legacy', 'ok 3063b63b0657'],
  ['[(?<n>]\\k<n>', 'legacy', 'ok 1eded774d329'],
  ['(?<n\\k<n>', 'legacy', 'PatternError: Invalid capture group name @9'],
  ['(?<=a)\\1', 'legacy', 'Unsupported: lookbehind in JavaScript without the u flag not supported'],
  ['(?<n>a)\\2', 'legacy', 'ok a191c40ec891'],
  ['(?<$a>x)', 'js', 'ok 39c09cafcc8f'],
  ['(?<_a>x)', 'js', 'ok 8c4638607507'],
  ['(?<a$>x)', 'js', 'ok 59297647e041'],
  ['(?<a_>x)', 'js', 'ok 55ccbca2bd96'],
  ['(?<1a>x)', 'js', 'PatternError: Invalid capture group name @6'],
  ['(?<a\\u200c>x)', 'js', 'PatternError: Invalid capture group name @11'],
  ['(?<a\u200cb>x)', 'js', 'ok 09ddf22954f7'],
  ['(?<a\u200db>x)', 'js', 'ok fb6e47d67ff2'],
  ['(?<\u200ca>x)', 'js', 'PatternError: Invalid capture group name @6'],
  ['(?<a\u00b7>x)', 'js', 'ok 2cdb3f9f7e71'],
  ['(?<a-b>x)', 'js', 'PatternError: Invalid capture group name @7'],
  ['(?<>x)', 'js', 'PatternError: Invalid capture group name @4'],
  ['\\p{L}', 'js', 'ok 3abb7ba2aa1a'],
  ['\\p{Nd}', 'js', 'ok 7214c857bf86'],
  ['\\P{Lu}', 'js', 'ok 4a6a0b31b7da'],
  ['(?i:a)*', 'js', 'Unsupported: inline flags not supported'],
  ['(?i:a){2}', 'js', 'Unsupported: inline flags not supported'],
  ['(?>a)\\1', 'py', 'PatternError: invalid group reference 1 @5'],
  ['(?>a)*', 'py', 'Unsupported: atomic groups not supported'],
];

const JUDGED = [
  ['\\d', null, '"different" | "\u0660" | - | - | - | "[0-9]" | - | 5'],
  ['\\w', null, '"different" | "\u00aa" | - | - | - | "[0-9A-Z_a-z]" | - | 5'],
  [
    '\\s',
    null,
    '"different" | "\\u001c" | - | - | - | "[\\\\t-\\\\r \\\\u00a0\\\\u1680\\\\u2000-\\\\u200a\\\\u20'
      + '28\\\\u2029\\\\u202f\\\\u205f\\\\u3000\\\\ufeff]" | - | 6',
  ],
  [
    '\\b',
    null,
    '"different" | "\u00aa" | - | - | - | "(?:(?<=[0-9A-Z_a-z])(?![0-9A-Z_a-z])|(?<![0-9A-Z_a-z])(?=['
      + '0-9A-Z_a-z]))" | - | 4',
  ],
  [
    '\\Ba',
    null,
    '"different" | "\u00aaa" | - | - | - | "(?:(?<=[0-9A-Z_a-z])(?=[0-9A-Z_a-z])|(?<![0-9A-Z_a-z])(?!'
      + '[0-9A-Z_a-z]))a" | - | 7',
  ],
  [
    'a\\B',
    null,
    '"different" | "a\u00aa" | - | - | - | "a(?:(?<=[0-9A-Z_a-z])(?=[0-9A-Z_a-z])|(?<![0-9A-Z_a-z])(?'
      + '![0-9A-Z_a-z]))" | - | 7',
  ],
  ['^\\B$', null, '"different" | "\\n" | - | - | - | "^\\\\B(?![\\\\s\\\\S])" | - | 5'],
  ['abc', null, '"same" | - | "identical-reading" | - | - | - | - | 6'],
  ['(?:abc)', null, '"same" | - | "identical-reading" | - | - | - | - | 6'],
  ['a|b', null, '"same" | - | "identical-reading" | - | - | - | - | 4'],
  ['b|a', null, '"same" | - | "identical-reading" | - | - | - | - | 4'],
  ['[a-z]+', null, '"same" | - | "identical-reading" | - | - | - | - | 4'],
  ['x(?=a)', null, '"same" | - | "identical-reading" | - | - | - | - | 7'],
  ['x(?!a)', null, '"same" | - | "identical-reading" | - | - | - | - | 7'],
  ['(?<=a)x', null, '"same" | - | "identical-reading" | - | - | - | - | 5'],
  ['(?<=ab|cd)x', null, '"same" | - | "identical-reading" | - | - | - | - | 8'],
  ['^$', null, '"different" | "\\n" | - | - | - | "^(?![\\\\s\\\\S])" | - | 3'],
  ['$', null, '"same" | - | "every-string" | - | - | - | - | 3'],
  ['a$', null, '"different" | "a\\n" | - | - | - | "a(?![\\\\s\\\\S])" | - | 4'],
  ['^\\d{3}$', null, '"different" | "00\u0660" | - | - | - | "^[0-9]{3}(?![\\\\s\\\\S])" | - | 9'],
  ['\\u0041', null, '"same" | - | "identical-reading" | - | - | - | - | 4'],
  ['[\\ud83d\\ude00]', null, '"different" | "\ud83d\ude00" | - | - | - | - | - | 3'],
  ['\\ud83d\\ude00', null, '"different" | "\ud83d\ude00" | - | - | - | - | - | 3'],
  ['.', null, '"different" | "\\r" | - | - | - | "[^\\\\n\\\\r\\\\u2028\\\\u2029]" | - | 5'],
  ['^.$', null, '"different" | "\\r" | - | - | - | "^[^\\\\n\\\\r\\\\u2028\\\\u2029](?![\\\\s\\\\S])" | - | 5'],
  ['[^a]', null, '"same" | - | "identical-reading" | - | - | - | - | 4'],
  [
    '\\Sa',
    null,
    '"different" | "\\u001ca" | - | - | - | "[^\\\\t-\\\\r \\\\u00a0\\\\u1680\\\\u2000-\\\\u200a\\\\u'
      + '2028\\\\u2029\\\\u202f\\\\u205f\\\\u3000\\\\ufeff]a" | - | 9',
  ],
  ['(a|ab)c', null, '"same" | - | "identical-reading" | - | - | - | - | 6'],
  ['a{2,3}', null, '"same" | - | "identical-reading" | - | - | - | - | 5'],
  ['\\W', null, '"different" | "\u00aa" | - | - | - | "[^0-9A-Z_a-z]" | - | 5'],
  ['[\\s\\S]', null, '"same" | - | "identical-reading" | - | - | - | - | 3'],
  ['\\p{L}', null, '"wont-load" | - | - | - | - | - | - | -'],
  ['(?i)k', null, '"wont-load" | - | - | - | - | - | - | -'],
  ['k', {ignoreCase: true}, '"same" | - | "identical-reading" | - | - | - | - | 4'],
  ['\\w', {ignoreCase: true}, '"different" | "\u00aa" | - | - | - | - | - | 5'],
  ['s', {ignoreCase: true,legacy: true}, '"different" | "\u017f" | - | - | - | - | - | 5'],
  ['^a$', {multiline: true}, '"different" | "a\\r" | - | - | - | - | - | 8'],
  [
    '\\bfoo\\b',
    {multiline: true},
    '"different" | "foo\u00aa" | - | - | - | "(?:(?<=[0-9A-Z_a-z])(?![0-9A-Z_a-z])|(?<![0-9A-Z_a-z])('
      + '?=[0-9A-Z_a-z]))foo(?:(?<=[0-9A-Z_a-z])(?![0-9A-Z_a-z])|(?<![0-9A-Z_a-z])(?=[0-9A-Z_a-z]))" | - '
      + '| 14',
  ],
  [
    'x\\b',
    null,
    '"different" | "x\u00aa" | - | - | - | "x(?:(?<=[0-9A-Z_a-z])(?![0-9A-Z_a-z])|(?<![0-9A-Z_a-z])(?'
      + '=[0-9A-Z_a-z]))" | - | 7',
  ],
  [
    '\\b\\w+\\b',
    null,
    '"different" | "\u00aa" | - | - | - | "(?:(?<=[0-9A-Z_a-z])(?![0-9A-Z_a-z])|(?<![0-9A-Z_a-z])(?=['
      + '0-9A-Z_a-z]))[0-9A-Z_a-z]+(?:(?<=[0-9A-Z_a-z])(?![0-9A-Z_a-z])|(?<![0-9A-Z_a-z])(?=[0-9A-Z_a-z])'
      + ')" | - | 6',
  ],
  [
    '(?<=a)|(?<=b)|(?<=c)|(?<=d)|(?<=e)|(?<=f)|(?<=g)|(?<=h)|(?<=i)|(?<=j)|(?<=k)|(?<=l)|(?<=m)|(?<=n'
      + ')|(?<=o)|(?<=p)|(?<=q)|(?<=r)|(?<=s)|(?<=t)|(?<=u)|(?<=v)|(?<=w)z',
    null,
    '"same" | - | "identical-reading" | - | - | - | - | 27',
  ],
  [
    '(?<=a)|(?<=b)|(?<=c)|(?<=d)|(?<=e)|(?<=f)|(?<=g)|(?<=h)|(?<=i)|(?<=j)|(?<=k)|(?<=l)|(?<=m)|(?<=n'
      + ')|(?<=o)|(?<=p)|(?<=q)|(?<=r)|(?<=s)|(?<=t)|(?<=u)|(?<=v)|(?<=w)|(?<=x)z',
    null,
    '"same" | - | "identical-reading" | - | - | - | - | 28',
  ],
  [
    '(?<=a)|(?<=b)|(?<=c)|(?<=d)|(?<=e)|(?<=f)|(?<=g)|(?<=h)|(?<=i)|(?<=j)|(?<=k)|(?<=l)|(?<=m)|(?<=n'
      + ')|(?<=o)|(?<=p)|(?<=q)|(?<=r)|(?<=s)|(?<=t)|(?<=u)|(?<=v)|(?<=w)|(?<=x)|(?<=y)z',
    null,
    '"same" | - | "identical-reading" | - | - | - | - | 6',
  ],
  ['(?<=a)(?<=b)c', null, '"same" | - | "identical-reading" | - | - | - | - | 4'],
  ['\\b\\B', null, '"same" | - | "every-string" | - | - | - | - | 4'],
  ['a\\b', {legacy: true}, '"different" | "a\u00aa" | - | - | - | - | - | 7'],
  ['[\\ud800-\\udbff][\\udc00-\\udfff]', {legacy: true}, '"different" | "\ud83d\ude00" | - | - | - | - | - | 3'],
  ['(?<=\\b)a', null, '"not-supported" | - | - | - | - | - | - | -'],
  ['\\Z', null, '"wont-load" | - | - | - | - | - | - | -'],
  ['a$\\n', null, '"different" | "a\\n" | - | - | - | "a(?![\\\\s\\\\S])\\\\n" | - | 4'],
  ['a\\n$', null, '"different" | "a\\n\\n" | - | - | - | "a\\\\n(?![\\\\s\\\\S])" | - | 5'],
  ['(?=a$)a', null, '"different" | "a\\n" | - | - | - | "(?=a(?![\\\\s\\\\S]))a" | - | 8'],
  ['a(?=$)', null, '"different" | "a\\n" | - | - | - | "a(?=(?![\\\\s\\\\S]))" | - | 7'],
  ['a$|b', null, '"different" | "a\\n" | - | - | - | "a(?![\\\\s\\\\S])|b" | - | 6'],
  ['$a', null, '"same" | - | "every-string" | - | - | - | - | 2'],
  ['a\\n?$', null, '"different" | "a\\n\\n" | - | - | - | "a\\\\n?(?![\\\\s\\\\S])" | - | 5'],
  ['(?<=a$)', null, '"not-supported" | - | - | - | - | - | - | -'],
  ['a$', {multiline: true}, '"different" | "a\\r" | - | - | - | - | - | 7'],
  ['a\\n$', {multiline: true}, '"different" | "a\\n\\r" | - | - | - | - | - | 8'],
  ['^$', {multiline: true}, '"different" | "\\r" | - | - | - | - | - | 6'],
  ['(?=\\n$)', null, '"same" | - | "every-string" | - | - | - | - | 5'],
  ['a$(?!b)', null, '"different" | "a\\n" | - | - | - | "a(?![\\\\s\\\\S])(?!b)" | - | 8'],
];

const CANDIDATES = [
  'false | - | true | - | "not-supported" | "The original pattern uses backreferences, which cannot'
      + ' be compared yet, so there is no proved meaning for a fix to keep." | - | null | -',
  'false | - | true | - | "undecided" | "The original pattern could not be decided (a repeat count '
      + 'is above 1,000), so there is no proved meaning for a fix to keep." | - | null | -',
  'false | "unchanged" | - | - | - | - | "It would change what JavaScript accepts: \\"9\\" matched '
      + 'before and would not now." | {"agree":"passed: Python 3.14 and JavaScript agree on the candidate'
      + ', for every string","unchanged":"failed: \\"9\\" matched before and does not now"} | "It would c'
      + 'hange what JavaScript accepts: \\"9\\" matched before and would not now."',
  'false | "unchanged" | - | - | - | - | "It would change what JavaScript accepts: \\"a\\" would ma'
      + 'tch now and did not before." | {"agree":"passed: Python 3.14 and JavaScript agree on the candida'
      + 'te, for every string","unchanged":"failed: \\"a\\" matches now and did not before"} | "It would '
      + 'change what JavaScript accepts: \\"a\\" would match now and did not before."',
  'true | - | - | - | - | - | - | {"agree":"passed: Python 3.14 and JavaScript agree on the candida'
      + 'te, for every string","unchanged":"passed: JavaScript accepts exactly the strings it accepted be'
      + 'fore"} | -',
  'false | "agree" | true | - | - | - | "The candidate uses backreferences, which cannot be compare'
      + 'd yet." | {"agree":"not reached: it uses a feature not supported yet","unchanged":"not reached: '
      + 'the candidate uses backreferences"} | "The rewritten pattern does not load in both languages."',
  'false | "unchanged" | - | - | - | - | "It would change what JavaScript accepts: \\"0\\" matched '
      + 'before and would not now." | {"agree":"passed: Python 3.14 and JavaScript agree on the candidate'
      + ', for every string","unchanged":"failed: \\"0\\" matched before and does not now"} | "It would c'
      + 'hange what JavaScript accepts: \\"0\\" matched before and would not now."',
  'false | "agree" | false | - | - | - | "The candidate does not load in both languages." | {"agree'
      + '":"not reached: it won\'t load in both","unchanged":"not reached: the candidate could not be rea'
      + 'd as JavaScript"} | "The rewritten pattern does not load in both languages."',
  'false | "unchanged" | - | - | - | - | "It would change what JavaScript accepts: \\"\\\\u00a0\\" '
      + 'would match now and did not before." | {"agree":"passed: Python 3.14 and JavaScript agree on the'
      + ' candidate, for every string","unchanged":"failed: \\"\\\\u00a0\\" matches now and did not befor'
      + 'e"} | "It would change what JavaScript accepts: \\"\\\\u00a0\\" would match now and did not befo'
      + 're."',
  'false | "unchanged" | - | true | - | - | "The proof that JavaScript\'s meaning is unchanged did '
      + 'not finish: the search ran out of budget." | {"agree":"passed: Python 3.14 and JavaScript agree '
      + 'on the candidate, for every string","unchanged":"did not finish: the search ran out of budget"} '
      + '| "The proof that JavaScript\'s meaning is unchanged did not finish: the search ran out of budge'
      + 't."',
  'true | - | - | - | - | - | - | {"agree":"passed: Python 3.14 and JavaScript agree on the candida'
      + 'te, for every string","unchanged":"passed: JavaScript accepts exactly the strings it accepted be'
      + 'fore"} | -',
  'false | "agree" | - | - | - | - | "Python 3.14 and JavaScript would still disagree, for example '
      + 'on \\"\\\\u00aaa\\"." | {"agree":"failed: they split on \\"\\\\u00aaa\\" (only Python 3.14 match'
      + 'es it)","unchanged":"failed: \\"0\\" matched before and does not now"} | "Python 3.14 and JavaSc'
      + 'ript would still disagree, for example on \\"\\\\u00aaa\\"."',
];

const HELPERS = {
  'friendliness ~ space DEL A 0': '3,3,4,2,0,4',
  'classChar FFFF 10000 FFFE': '\\uffff \ud800\udc00 \\ufffe \\x7f',
  'partition adjacent': '241dd6f25796',
  'javascript groups': 'ad8c047234a8',
  'javascript legacy groups': '69ae88ca4702',
  'same': '0101000010',
  'edge': 'undecided different',
  'samples': '2 3 4 7',
  'sampled': '561113718571 0845e39b58d7 fc6c554c796d',
  'interior': '100 000 100 1r0 1r0 0rr 1rr 0r0 100 000 100 100 100 100 000',
};

test('parser edge cases read, refuse or report the position exactly as before', () => {
  for (const [pattern, dialect, expected] of PARSED) {
    assert.equal(parsed(pattern, dialect), expected, `${dialect} ${JSON.stringify(pattern)}`);
  }
});

test('verdict, witness, proof and limits for edge patterns stay exactly as recorded', () => {
  for (const [pattern, options, expected] of JUDGED) {
    assert.equal(judged(pattern, options ?? {}), expected, `${JSON.stringify(pattern)} ${JSON.stringify(options)}`);
  }
});

test('helpers at their edges: friendliness bands, escapes at U+FFFF, partitions and case groups', () => {
  assert.deepEqual({ ...helperProbes(), ...searchProbes() }, HELPERS);
});

test('the candidate judge refuses, stalls and explains each way exactly as recorded', () => {
  assert.deepEqual(candidateProbes(), CANDIDATES);
});

test('every analyse probe is pinned', () => {
  assert.equal(JUDGED.length, ANALYZE_PROBES.length + MORE_ANALYZE_PROBES.length);
});
