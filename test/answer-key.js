// The answer key: patterns whose right answers were found by running the real
// engines (Python 3.13.17, Python 3.14.2 and Node 24.15.0), never by this tool.
//
// For DIFFERENT rows, `strings` lists strings that split the two languages and
// which language matches each one. Where several strings tie for shortest, the
// tests compare the length and the direction, not the exact text.

import { text } from './support/text.js';

const raw = String.raw;
// In three parts: the version, the pre-release label and the build label.
const SEMVER = [
  raw`^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)`,
  raw`(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?`,
  raw`(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$`,
].join('');

const py = (...parts) => ({ text: text(...parts), only: 'python' });
const js = (...parts) => ({ text: text(...parts), only: 'javascript' });

const OLD = ['3.12', '3.13'];
const NEW = ['3.14', '3.15'];

export const DIFFERENT = [
  { pattern: raw`(?:a|b)*a(?:a|b){20}$`, strings: [py('a'.repeat(21), '\n')] },
  { pattern: raw`^(?=.*[A-Z])(?=.*\d).{8,}$`, strings: [py('AAAAAAA', 0x660)] },
  { pattern: raw`^(?!.*\d)`, strings: [js(0x660)] },
  { pattern: raw`^\d+$`, strings: [py(0x660), py('0\n')] },
  { pattern: raw`^[0-9]+$`, strings: [py('0\n')] },
  { pattern: SEMVER, name: 'SemVer (numbered version)', strings: [py('0.0.0\n'), py('0.0.1', 0x660)] },
  { pattern: raw`^[\S](.*[\S])?$`, strings: [py(0xfeff), js(0x1c)] },
  { pattern: raw`^CWE-[1-9]\d{0,5}$`, strings: [py('CWE-1', 0x660), py('CWE-1\n')] },
  { pattern: raw`^[\w.+-]+@[\w-]+\.[\w.-]+$`, strings: [py('a@b.', 0xe9)] },
  { pattern: raw`^\w+$`, strings: [py(0xaa)] },
  { pattern: raw`^.$`, strings: [py('\r')] },
  { pattern: raw`^\s$`, strings: [py(0x1c), js(0xfeff)] },
  { pattern: text(raw`\bcaf`, 0xe9, raw`\b`), strings: [py('caf', 0xe9), js('caf', 0xe9, '0')] },
  { pattern: raw`\B`, versions: OLD, strings: [js('')] },
  { pattern: raw`\B`, versions: NEW, strings: [js(0xaa)] },
  { pattern: raw`^$\B`, versions: OLD, strings: [js(''), py('\n')] },
  { pattern: raw`^$`, strings: [py('\n')] },
  { pattern: raw`^$\n`, strings: [py('\n')] },
  { pattern: raw`a$\b`, strings: [py('a\n')] },
  { pattern: raw`a+?$`, strings: [py('a\n')] },
  { pattern: raw`(a+)+$`, strings: [py('a\n')] },
  { pattern: raw`^[$]+$`, strings: [py('$\n')] },
  // One-character lookbehind: the class inside differs, and at the start nothing is behind.
  { pattern: raw`(?<=\d)x`, strings: [py(0x660, 'x')] },
  { pattern: raw`(?<!\w)a`, strings: [js(0xaa, 'a')] },
  { pattern: raw`(?<=.)a`, strings: [py('\ra')] },
  { pattern: raw`(?<=a)b$`, strings: [py('ab\n')] },
  // Longer lookbehinds, followed left to right as sequences of characters.
  { pattern: raw`(?<=USD)\d+`, strings: [py('USD', 0x660)] },
  { pattern: raw`(?<!\w\w)a`, strings: [js('0', 0xaa, 'a')] },
  { pattern: raw`(?<=ab|cd)x$`, strings: [py('abx\n')] },
];

export const SAME = [
  raw`^[0-9]+(?![\s\S])`,
  raw`(?:a$|a)b`,
  raw`^a|b`,
  raw`$`,
  raw`a$\nb`,
  raw`[0-9]+`,
  raw`a{1,3}?`,
  raw`a{0}`,
  raw`()`,
  raw`|`,
  raw`(?:a*)*`,
  raw`(?:|a)+`,
  '',
  raw`(?=a)a`,
  raw`a(?![.\n])`,
  raw`(?<=a)b`,
  raw`(?<![0-9])[0-9]`,
  raw`(?<![\s\S])a`,
  raw`(?<=[a-z])(?=[0-9])`,
  raw`(?<=ab)c`,
  raw`(?<!foo)bar`,
  raw`(?<=[a-z]{2})[0-9]`,
  raw`(?<=ab|cd)x`,
];

// Strings that must match in both, to show SAME is not "matches nothing".
export const BOTH_MATCH = [
  { pattern: raw`(?:a$|a)b`, text: 'ab' },
  { pattern: raw`^a|b`, text: 'cb' },
];

export const WONT_LOAD = [
  ...[raw`a{,2}`, raw`[]a]`, raw`\A`, raw`\Z`, raw`a++`, raw`\-`, '}', raw`(?P<y>a)`]
    .map((pattern) => ({ pattern, python: true, javascript: false })),
  // Python refuses a lookbehind whose width can vary; JavaScript allows it. Python repeats one.
  ...[raw`(?<=a)*b`].map((pattern) => ({ pattern, python: true, javascript: false })),
  ...[raw`(?<=a|bc)c`, raw`(?<=a+)b`].map((pattern) => ({ pattern, python: false, javascript: true })),
  ...[raw`(?<y>a)`, raw`[^]`, raw`\p{L}`, raw`\cA`, raw`\u{61}`]
    .map((pattern) => ({ pattern, python: false, javascript: true })),
  ...['[', raw`[\d-a]`, raw`^*`, raw`a**`].map((pattern) => ({ pattern, python: false, javascript: false })),
  // \z arrived in Python 3.14, as another name for \Z. JavaScript has neither.
  { pattern: raw`a\z`, python: false, javascript: false, versions: OLD },
  { pattern: raw`a\z`, python: true, javascript: false, versions: NEW },
  // D1: Python comments consume backslash + next character as one token (1, 2, 3, 4 backslashes).
  ...[raw`(?#\))a`, raw`(?#\\)a`, raw`(?#\\\\)a`, raw`^(?#\)(b|)1234`, raw`a(?#x)*`]
    .map((pattern) => ({ pattern, python: true, javascript: false })),
  ...[raw`(?#\\\)a`, '(?#a\\']
    .map((pattern) => ({ pattern, python: false, javascript: false })),
  // D2: Python group names follow str.isidentifier() per version (ZWNJ joined in 3.13+).
  { pattern: `(?P<e${String.fromCodePoint(0x0301)}>a)`, python: true, javascript: false },
  { pattern: `(?P<a${String.fromCodePoint(0x200c)}>a)`, python: false, javascript: false, versions: ['3.12'] },
  { pattern: `(?P<a${String.fromCodePoint(0x200c)}>a)`, python: true, javascript: false,
    versions: ['3.13', '3.14', '3.15'] },
];

export const NOT_SUPPORTED = [
  { pattern: raw`(?<=\bab)c`, feature: 'lookbehind with an anchor or lookaround inside' },
  { pattern: raw`(a)\1`, feature: 'backreferences' },
];
