// Patterns for test 7 (reading), shared with test/record.js.
import { randomPatterns, smallWorldPatterns } from './patterns.js';

const raw = String.raw;
const BACKSLASH = '\\';
// The two halves of an emoji written as escapes: one character in JavaScript,
// two broken halves in Python. Built from parts so no tool can turn it into the emoji.
const SURROGATE_PAIR = `${BACKSLASH}uD83D${BACKSLASH}uDE00`;

// Every row of the README's syntax table, plus patterns that once fooled a parser.
export const SYNTAX_ROWS = [
  raw`a++`, raw`(?>a)`, raw`(?#note)`, raw`\A`, raw`\Z`, raw`\a`, raw`\01`, raw`\N{BULLET}`, raw`\U0001F600`,
  raw`\-`, raw`\_`, raw`[\_]`, '{', '}', ']', raw`a{,2}`, raw`[]a]`,
  '[]', '[^]', raw`\p{L}`, raw`\cA`, raw`\u{61}`,
  raw`(?P<name>a)`, raw`(?<name>a)`,
  raw`[\d-a]`, raw`^*`, raw`$+`, raw`\b?`, raw`a**`, raw`a{2}{3}`,
  raw`[\b]`, raw`\0`, raw`\x41`, `${BACKSLASH}u0041`, raw`(?:^)*`, raw`[\w-]`, SURROGATE_PAIR,
  raw`a+?`, raw`a{1,3}?`, raw`a{1,2}+`, raw`\1`, raw`\8`, raw`\101`, raw`(a)\10`, raw`(?P<a>x)(?P=a)`, raw`(?P=a)`,
  raw`[a-]`, raw`[-a]`, raw`[a-b-c]`, raw`[--a]`, raw`[a--]`, raw`a{4294967295}`, raw`a{2,1}`, raw`(?=a)*`,
  raw`(?![\s\S])*`, raw`[^\W\d]`, raw`\x4`, raw`\u12`, '(', '\\', raw`(?P<1>a)`, raw`(?P<n>a)(?P<n>b)`, raw`(a(?:b)\2)`,
  raw`[\A]`, raw`[\z]`, raw`a{1}?`, raw`a*?+`, raw`a*?*`, raw`(?<y>`, 'x{*', 'x{}', 'a{,}', '{1}', raw`[\8]`, raw`[\1]`,
  raw`(?i)a`, raw`(?i:a)`, raw`(?ii:a)`, raw`(?-:a)`,
  raw`(?<a>x)(?<a>y)`, raw`(?<a>x)|(?<a>y)`, raw`\k<a>(?<a>x)`, raw`\k<b>(?<a>x)`,
  raw`\2(a)(b)`, raw`[\d-]`, raw`[z-a]`, raw`\cJ`, raw`[\c]`, raw`\c1`,
  raw`\x{41}`, raw`[a&&b]`, raw`[[a]`, raw`a{01}`, raw`a{1,02}`,
];

/** Everything test 7 checks for loading and shape. */
export const READING_PATTERNS = [
  ...new Set([...SYNTAX_ROWS, ...smallWorldPatterns().slice(0, 300), ...randomPatterns(3000)]),
];
