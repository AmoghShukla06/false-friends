// Probes aimed at the mechanical mutants that survived the public CI mutation run (run 50826031043):
// edge inputs for the parser, the search limits, the helpers and the candidate judge. Each probe
// returns a short, stable description of what the code did; test/deterministic.test.js pins them.
import { createHash } from 'node:crypto';
import { parse } from '../../src/parse.js';
import { python as pythonDialect, javascript as javascriptDialect } from '../../src/dialects.js';
import { analyze } from '../../src/analyze.js';
import { friendliness, partition, CharSet } from '../../src/charset.js';
import { classChar } from '../../src/fix.js';
import { javascriptGroups, javascriptLegacyGroups } from '../../src/case.js';
import { judgeCandidate, describeProofs } from '../../src/candidate.js';
import { sameReading, sampleStrings, compareMachines, DEFAULT_SEARCH_LIMITS } from '../../src/compare.js';
import { hasInteriorMatch } from '../../src/interior.js';
import { Alphabet, Machine, setsOf, buildMachine } from '../../src/machine.js';

export const VERSION = '3.14';

const DIALECTS = {
  js: () => javascriptDialect(),
  legacy: () => javascriptDialect({ legacy: true }),
  py: () => pythonDialect(VERSION),
};

/** A short digest of any value, stable across runs; Sets and CharSets are listed in order. */
export function digest(value) {
  const seen = (key, v) => {
    if (v instanceof Set) return [...v].sort();
    if (v instanceof Map) return [...v.entries()];
    if (typeof v === 'bigint') return String(v);
    return v;
  };
  return createHash('sha256').update(JSON.stringify(value, seen) ?? 'undefined').digest('hex').slice(0, 12);
}

function failure(error) {
  if (error && typeof error === 'object' && 'name' in error) {
    const at = error.position === undefined ? '' : ` @${error.position}`;
    return `${error.name}: ${error.message}${at}`;
  }
  throw error;
}

/** Parse in one dialect: "ok <digest>" or the error, with its position. */
export function parsed(pattern, dialect) {
  try {
    return 'ok ' + digest(parse(pattern, DIALECTS[dialect]()));
  } catch (error) {
    return failure(error);
  }
}

/** The fields of a verdict that a reader sees. */
export function judged(pattern, options = {}) {
  const r = analyze(pattern, { python: VERSION, ...options });
  const fields = [r.verdict, r.witness, r.proof, r.checkedLength, r.reason, r.fix?.pattern, r.acceptedBy, r.states];
  return fields.map((f) => (f === undefined ? '-' : JSON.stringify(f))).join(' | ');
}

export const PARSE_PROBES = [
  ['a{1234567890}', 'py'], ['a{12345678901}', 'py'], ['a{4294967295}', 'py'],
  ['(?<=a)b', 'py'], ['(?<!a)b', 'py'], ['(?>a)b', 'py'], ['(?<=a)(b)\\1', 'py'], ['(?>a)(b)\\1', 'py'],
  ['a\\', 'py'], ['a\\', 'js'], ['\\1', 'py'], ['(a)\\1', 'py'], ['(a)\\12', 'py'], ['\\012', 'py'],
  ['\\0123', 'py'], ['\\08', 'py'], ['(a)\\18', 'py'], ['\\777', 'py'], ['\\1a', 'py'],
  ['(?i:a)b', 'js'], ['(?-i:a)b', 'js'], ['(?m-s:a)', 'js'], ['(?-:a)', 'js'], ['(?i-:a)', 'js'],
  ['(?x:a)', 'js'], ['(?ii:a)', 'js'], ['(?i)a', 'js'],
  ['\\ud83d\\ude00', 'js'], ['\\ud800\\udc00', 'js'], ['\\udbff\\udfff', 'js'], ['\\ud7ff\\udc00', 'js'],
  ['\\ud800\\udbff', 'js'], ['\\ud800\\ue000', 'js'], ['\\ud800\\u0041', 'js'], ['\\ud800x', 'js'],
  ['\\udc00\\udc00', 'js'], ['[\\ud83d\\ude00]', 'js'], ['\\ud83d\\ude00', 'legacy'],
  ['[b-a]', 'js'], ['[a-a]', 'js'], ['[b-a]', 'py'], ['[a-a]', 'py'],
  ['\\B', 'py'], ['\\b', 'py'], ['\\B', 'js'],
  ['(?<=abcdefghijklmnop)x', 'js'], ['(?<=abcdefghijklmnopq)x', 'js'], ['(?<=abcdefgh|ijklmnop)x', 'js'],
  ['(?<=abcdefgh|ijklmnopq)x', 'js'], ['(?<=a)\\1', 'py'], ['(?<!a)\\1', 'py'], ['\\812', 'py'], ['\\81', 'py'],
  ['(a)\\812', 'py'], ['\\018', 'py'], ['(?<=abcdefgh)x', 'js'],
  ['(?<=ab|cd)x', 'js'], ['(?<=a{8})x', 'js'], ['(?<=a{9})x', 'js'],
  ['(?<=(?:ab){4})x', 'js'], ['(?<=(?:ab){5})x', 'js'],
  ['[(](a)\\1', 'legacy'], ['[(]\\1', 'legacy'], ['\\(\\1', 'legacy'], ['[\\]((]\\1', 'legacy'],
  ['[](a)\\1', 'legacy'], ['(a)\\1', 'legacy'], ['\\1(a)', 'legacy'], ['(?:a)\\1', 'legacy'],
  ['(?<n>a)\\k<n>', 'legacy'], ['\\k<n>', 'legacy'], ['[(?<n>]\\k<n>', 'legacy'], ['(?<n\\k<n>', 'legacy'],
  ['(?<=a)\\1', 'legacy'], ['(?<n>a)\\2', 'legacy'],
  ['(?<$a>x)', 'js'], ['(?<_a>x)', 'js'], ['(?<a$>x)', 'js'], ['(?<a_>x)', 'js'], ['(?<1a>x)', 'js'],
  ['(?<a\\u200c>x)', 'js'], ['(?<a\u200cb>x)', 'js'], ['(?<a\u200db>x)', 'js'], ['(?<\u200ca>x)', 'js'],
  ['(?<a\u00b7>x)', 'js'], ['(?<a-b>x)', 'js'], ['(?<>x)', 'js'],
  ['\\p{L}', 'js'], ['\\p{Nd}', 'js'], ['\\P{Lu}', 'js'], ['(?i:a)*', 'js'], ['(?i:a){2}', 'js'], ['(?>a)\\1', 'py'],
  ['(?>a)*', 'py'],
];

export const ANALYZE_PROBES = [
  ['\\d'], ['\\w'], ['\\s'], ['\\b'], ['\\Ba'], ['a\\B'], ['^\\B$'], ['abc'], ['(?:abc)'], ['a|b'], ['b|a'],
  ['[a-z]+'], ['x(?=a)'], ['x(?!a)'], ['(?<=a)x'], ['(?<=ab|cd)x'], ['^$'], ['$'], ['a$'],
  ['^\\d{3}$'], ['\\u0041'], ['[\\ud83d\\ude00]'], ['\\ud83d\\ude00'], ['.'], ['^.$'], ['[^a]'],
  ['\\Sa'], ['(a|ab)c'], ['a{2,3}'], ['\\W'], ['[\\s\\S]'], ['\\p{L}'], ['(?i)k'], ['k', { ignoreCase: true }],
  ['\\w', { ignoreCase: true }], ['s', { ignoreCase: true, legacy: true }], ['^a$', { multiline: true }],
  ['\\bfoo\\b', { multiline: true }], ['x\\b'], ['\\b\\w+\\b'],
];

/** Small helpers, each at the edge the survivors moved. */
export function helperProbes() {
  const merged = partition([CharSet.range(0x41, 0x5a), CharSet.range(0x5b, 0x60), CharSet.range(0x41, 0x60)]);
  return {
    'friendliness ~ space DEL A 0': [0x7e, 0x20, 0x7f, 0x41, 0x30, 0x1f].map(friendliness).join(','),
    'classChar FFFF 10000 FFFE': [0xffff, 0x10000, 0xfffe, 0x7f].map(classChar).join(' '),
    'partition adjacent': digest(merged),
    'javascript groups': digest(javascriptGroups()),
    'javascript legacy groups': digest(javascriptLegacyGroups()),
  };
}

const LETTERS = 'abcdefghijklmnopqrstuvwxy';
const behind = (n) => [...LETTERS.slice(0, n)].map((c) => '(?<=' + c + ')').join('|') + 'z';

export const MORE_ANALYZE_PROBES = [[behind(23)], [behind(24)], [behind(25)], ['(?<=a)(?<=b)c'], ['\\b\\B'],
  ['a\\b', { legacy: true }], ['[\\ud800-\\udbff][\\udc00-\\udfff]', { legacy: true }], ['(?<=\\b)a'], ['\\Z'],
  ['a$\\n'], ['a\\n$'], ['(?=a$)a'], ['a(?=$)'], ['a$|b'], ['$a'], ['a\\n?$'], ['(?<=a$)'], ['a$', { multiline: true }],
  ['a\\n$', { multiline: true }], ['^$', { multiline: true }], ['(?=\\n$)'], ['a$(?!b)']];

/** The candidate judge: a refused original, both ways a candidate can change JavaScript, a stalled proof. */
export const CANDIDATE_PROBES = [
  ['(a)\\1', 'a'], ['a{1001}', 'a'], ['\\d', '[0-8]'], ['\\d', '[0-9a]'], ['\\d', '[0-9]'], ['\\d', '(a)\\1'],
  ['\\d', '(?<=a)b'], ['\\d', '['], ['\\S', '[^\\t-\\r ]'], ['\\S', '[^\\t-\\r ]', { states: 3, work: 50 }],
  ['\\d', '[0-9]', { states: 2, work: 10 }], ['\\w', '\\w(?=a)'],
];

export function candidateProbes() {
  return CANDIDATE_PROBES.map(([original, candidate, limits]) => {
    const r = judgeCandidate(original, candidate, { python: VERSION, ...(limits ? { limits } : {}) });
    const lines = r.proofs ? describeProofs(r) : null;
    return [r.ok, r.failed, r.undecidable, r.undecided, r.originalVerdict, r.refusal, r.reason, lines, r.proofs?.reason]
      .map((f) => (f === undefined ? '-' : JSON.stringify(f))).join(' | ');
  });
}

function machines(pattern) {
  const py = DIALECTS.py();
  const js = DIALECTS.js();
  const pa = parse(pattern, py).ast;
  const ja = parse(pattern, js).ast;
  const alphabet = new Alphabet([...setsOf(pa, py), ...setsOf(ja, js)]);
  return [buildMachine(Machine, pa, py, alphabet), buildMachine(Machine, ja, js, alphabet)];
}

/** 1 or 0 for the astral-interior check, or r where the dialect refuses the pattern. */
function interiorOf(pattern, dialect) {
  try {
    return hasInteriorMatch(parse(pattern, DIALECTS[dialect]()).ast, DIALECTS[dialect]()) ? 1 : 0;
  } catch {
    return 'r';
  }
}

/** Structural equality, sampling, the state limit at its exact edge, and the astral-interior check. */
export function searchProbes() {
  const ast = (p, d) => parse(p, DIALECTS[d]()).ast;
  const same = [['\\b', 'py', '\\b', 'js'], ['\\b', 'js', '\\b', 'js'], ['\\b', 'js', '\\B', 'js'],
    ['(?<=ab)x', 'js', '(?<=ab)x', 'js'], ['(?<=ab)x', 'js', '(?<=ac)x', 'js'], ['(?<=ab)x', 'js', '(?<=abc)x', 'js'],
    ['(?<=a)x', 'js', '(?<=ab)x', 'js'], ['a', 'js', '\\b', 'js'], ['(?=a)', 'js', '(?=a)', 'js'],
    ['(?<=ab|cd)x', 'js', '(?<=ab|ce)x', 'js']].map(([p, d, q, e]) => sameReading(ast(p, d), ast(q, e)));
  const full = compareMachines(...machines('^[a-c]+x$'));
  const edge = [full.states - 1, full.states].map((states) =>
    compareMachines(...machines('^[a-c]+x$'), { ...DEFAULT_SEARCH_LIMITS, states }).verdict);
  const interior = ['', 'a', '\\B', '(?<!a)', '(?<!ab)', '(?<!ab|)', '(?<=ab|)', '(?<=ab)', '(?=)', '(?!)', '(?!a)',
    'a*', 'a|', '(?:)', '$'].map((p) => ['js', 'legacy', 'py'].map((d) => interiorOf(p, d)).join('')).join(' ');
  return {
    same: same.map(Number).join(''),
    edge: edge.join(' '),
    samples: [2, 3, 4, 7].map((n) => sampleStrings(...machines('a|bc'), n).length).join(' '),
    sampled: [8, 9, 10].map((n) => digest(sampleStrings(...machines('^[ab]{2,3}c$'), n, 3))).join(' '),
    interior,
  };
}
