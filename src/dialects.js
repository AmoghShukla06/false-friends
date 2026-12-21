// Every rule where Python and JavaScript read the same regex differently, side by side.
//
// "Python" means the `re` module with no flags, searching a str: re.search(pattern, s).
// "JavaScript" means new RegExp(pattern, "u").test(s). The u flag is what JSON Schema
// recommends, and it makes JavaScript read the pattern by code points, like Python.
//
// The syntax differences (which escapes exist, how `{` is read, and so on) live in
// parse.js next to the code that reads them. This file holds the meaning of the
// pieces that both languages accept but understand differently.

import { caseGroups, expandCase, javascriptLegacyGroups } from './case.js';
import { normalizeOptions } from './options.js';
import { CharSet } from './charset.js';
import { PYTHON_TABLES } from './tables/index.js';

const NEWLINE = 0x0a;

// JavaScript's character classes are fixed lists in the ECMAScript standard.
// https://tc39.es/ecma262/2025/#sec-compiletocharset (CharacterClassEscape)
const JS_DIGIT = CharSet.range(0x30, 0x39);
const JS_WORD = CharSet.fromRanges([
  [0x30, 0x39],
  [0x41, 0x5a],
  [0x5f, 0x5f],
  [0x61, 0x7a],
]);
// WhiteSpace and LineTerminator: https://tc39.es/ecma262/2025/#sec-white-space
const JS_SPACE = CharSet.fromRanges([
  [0x09, 0x0d],
  [0x20, 0x20],
  [0xa0, 0xa0],
  [0x1680, 0x1680],
  [0x2000, 0x200a],
  [0x2028, 0x2029],
  [0x202f, 0x202f],
  [0x205f, 0x205f],
  [0x3000, 0x3000],
  // JavaScript's \s includes U+FEFF (BOM/ZWNBSP); Python's \s stops at U+3000 (see src/tables/python-3.14.js).
  [0xfeff, 0xfeff],
]);
// `.` stops at any LineTerminator: https://tc39.es/ecma262/2025/#sec-line-terminators
const JS_LINE_TERMINATORS = CharSet.of(0x0a, 0x0d, 0x2028, 0x2029);

/**
 * The rules a Python reading can switch to JavaScript's. Explaining a difference
 * means finding which of these switches makes the two languages agree.
 * Each test in test/break-it.test.js turns one rule off and expects a named failure.
 */
/** Why a rule makes the languages differ, worded for the options in use. */
export function whyOf(rule, options = {}) {
  return (options.multiline && RULES[rule].multilineWhy) || RULES[rule].why;
}

export const RULES = {
  surrogateEscape: {
    label: 'surrogate escapes',
    why: 'Python reads the two escaped surrogate halves as separate code points. '
      + 'JavaScript can match them as the UTF-16 encoding of an astral character.',
    docs: 'https://docs.python.org/3/library/re.html#regular-expression-syntax',
    option: 'legacy',
  },
  legacy: {
    label: 'JavaScript legacy mode',
    why: 'Without the u flag, JavaScript consumes UTF-16 code units and uses legacy escape syntax. '
      + 'Python consumes Unicode code points.',
    docs: 'https://tc39.es/ecma262/2025/#sec-patterns',
    option: 'legacy',
  },
  case: {
    label: 'ignore case',
    why: 'The engines use different Unicode case equivalents (for example dotted and dotless I).',
    docs: 'https://docs.python.org/3/library/re.html#re.I',
    option: 'ignoreCase',
  },
  lineStart: {
    label: 'multiline ^',
    why: 'With multiline enabled, JavaScript starts a line after LF, CR, U+2028 or U+2029. Python uses LF.',
    docs: 'https://docs.python.org/3/library/re.html#re.M',
    option: 'multiline',
  },
  matchMode: {
    label: 'Python match operation',
    why: 'Python match starts at the beginning and fullmatch consumes the entire input. '
      + 'JavaScript test searches anywhere.',
    docs: 'https://docs.python.org/3/library/re.html#re.match',
    option: 'mode',
  },
  dollar: {
    label: '$',
    why: "Python's $ also matches just before a newline at the very end. JavaScript's $ matches only at the end.",
    multilineWhy: "With multi-line on, Python's $ matches before LF or at the end. "
      + "JavaScript's also matches before CR, U+2028 and U+2029.",
    docs: 'https://docs.python.org/3/library/re.html#regular-expression-syntax',
  },
  digit: {
    label: '\\d',
    why: "Python's \\d accepts digits from many scripts. JavaScript's is 0-9 only.",
    docs: 'https://docs.python.org/3/library/re.html#regular-expression-syntax',
  },
  word: {
    label: '\\w',
    why: "Python's \\w accepts letters and digits from every script. JavaScript's is A-Z, a-z, 0-9 and _ only.",
    docs: 'https://docs.python.org/3/library/re.html#regular-expression-syntax',
  },
  space: {
    label: '\\s',
    why: "Python's \\s and JavaScript's \\s list different space characters.",
    docs: 'https://docs.python.org/3/library/re.html#regular-expression-syntax',
  },
  dot: {
    label: '.',
    why: "Python's . excludes only \\n. JavaScript's also excludes \\r, U+2028 and U+2029.",
    docs: 'https://tc39.es/ecma262/2025/#sec-line-terminators',
  },
  boundary: {
    label: '\\b and \\B',
    why: "\\b and \\B use each language's own idea of a word character. "
      + 'Python counts letters from every script. JavaScript counts A-Z, a-z, 0-9 and _ only.',
    docs: 'https://docs.python.org/3/library/re.html#regular-expression-syntax',
  },
  emptyNonBoundary: {
    label: '\\B on an empty string',
    why: 'In Python 3.12 and 3.13, \\B never matches an empty string. JavaScript, and Python from 3.14, match it.',
    docs: 'https://docs.python.org/3.14/whatsnew/3.14.html#re',
  },
};

/** Python versions this tool knows, and the rules that changed between them. */
export const PYTHON_VERSIONS = {
  '3.12': { emptyNonBoundaryFails: true, lowerZ: false },
  '3.13': { emptyNonBoundaryFails: true, lowerZ: false },
  '3.14': { emptyNonBoundaryFails: false, lowerZ: true },
  '3.15': { emptyNonBoundaryFails: false, lowerZ: true },
};

/** Versions with a generated character table, newest first. */
export function availablePythonVersions() {
  return Object.keys(PYTHON_TABLES).sort(compareVersions).reverse();
}

export function compareVersions(a, b) {
  const [a1, a2] = a.split('.').map(Number);
  const [b1, b2] = b.split('.').map(Number);
  return a1 - b1 || a2 - b2;
}

// ES2025 lets two groups share a name in different alternatives, (?<a>x)|(?<a>y). Engines before it
// (Node 22, older browsers) refuse that. "JavaScript" here is the engine running this code, so ask it once.
const DUPLICATE_NAMES_IN_ALTERNATIVES = (() => {
  try {
    new RegExp('(?<a>x)|(?<a>y)', 'u');
    return true;
  } catch {
    return false;
  }
})();

export function javascript(options = {}) {
  const config = normalizeOptions(options);
  const groups = config.ignoreCase ? (config.legacy ? javascriptLegacyGroups() : caseGroups()) : null;
  const word = expandCase(JS_WORD, groups);
  return {
    config, groups,
    start: config.multiline ? 'startLineJS' : 'start',
    lang: 'javascript',
    codeUnits: config.legacy,
    name: 'JavaScript',
    digit: JS_DIGIT,
    word,
    space: JS_SPACE,
    dot: config.dotAll ? CharSet.all() : JS_LINE_TERMINATORS.complement(),
    wordChars: word,
    dollar: config.multiline ? 'endLineJS' : 'end',
    emptyNonBoundaryFails: false,
    lowerZ: false,
    duplicateNamesInAlternatives: DUPLICATE_NAMES_IN_ALTERNATIVES,
    switched: [],
  };
}

/**
 * @param {string} version such as '3.13'
 * @param {import('./options.js').Options & {asJavaScript?: string[]}} options the flags, and rules from RULES
 *   to replace with JavaScript's
 */
export function python(version, options = {}) {
  const { asJavaScript = [] } = options;
  const config = normalizeOptions(options);
  const table = PYTHON_TABLES[version];
  const rules = PYTHON_VERSIONS[version];
  if (!table || !rules) {
    throw new Error(`No character table for Python ${version}. Available: ${availablePythonVersions().join(', ')}`);
  }
  const word = config.ascii ? JS_WORD : CharSet.fromBounds(table.word);
  const dialect = {
    config, groups: config.ignoreCase ? caseGroups(version, config.ascii) : null,
    start: config.multiline ? 'startLinePy' : 'start',
    lang: 'python',
    name: `Python ${version}`,
    version,
    digit: config.ascii ? JS_DIGIT : CharSet.fromBounds(table.digit),
    word,
    space: config.ascii ? CharSet.of(9, 10, 11, 12, 13, 32) : CharSet.fromBounds(table.space),
    identStart: CharSet.fromBounds(table.identStart),
    identContinue: CharSet.fromBounds(table.identContinue),
    // Without re.DOTALL, `.` matches anything except \n.
    dot: config.dotAll ? CharSet.all() : CharSet.of(NEWLINE).complement(),
    // \b and \B use the same test as \w: str.isalnum() or "_".
    wordChars: word,
    // Why: Python's $ also matches before one trailing \n, unlike JS's end-only $, a frequent silent split.
    dollar: config.multiline ? 'endLinePy' : 'endOrFinalNewline',
    emptyNonBoundaryFails: rules.emptyNonBoundaryFails,
    lowerZ: rules.lowerZ,
    switched: [...asJavaScript],
  };
  const js = javascript(config);
  for (const rule of asJavaScript) {
    if (rule === 'case') dialect.groups = js.groups;
    else if (rule === 'lineStart') dialect.start = js.start;
    else if (rule === 'matchMode') dialect.config = { ...config, mode: 'search' };
    else if (rule === 'dollar') dialect.dollar = js.dollar;
    else if (rule === 'digit') dialect.digit = js.digit;
    else if (rule === 'word') dialect.word = js.word;
    else if (rule === 'space') dialect.space = js.space;
    else if (rule === 'dot') dialect.dot = js.dot;
    else if (rule === 'boundary') dialect.wordChars = js.wordChars;
    else if (rule === 'emptyNonBoundary') dialect.emptyNonBoundaryFails = js.emptyNonBoundaryFails;
    else if (rule === 'comment-tokenizer') dialect.firstParenComment = true;
    else throw new Error(`Unknown rule: ${rule}`);
  }
  return dialect;
}
