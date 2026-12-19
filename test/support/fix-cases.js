// Cases shared by test/fix.test.js and test/record.js, so the answers recorded
// from real Python are for exactly the texts the tests check.

import { CharSet } from '../../src/charset.js';
import { parse } from '../../src/parse.js';
import { javascript } from '../../src/dialects.js';
import { classText } from '../../src/fix.js';
import { copyFormats } from '../../src/format.js';

const js = javascript();
const setOf = (text) => parse(text, js).ast.set;
const codes = (text) => Array.from(text, (c) => c.codePointAt(0));

/** Character sets whose written class (src/fix.js classText) both engines must read exactly. */
export const CLASS_CASES = [
  ...['\\d', '\\D', '\\w', '\\W', '\\s', '\\S', '.']
    .map((escape) => ({ name: `JavaScript's ${escape}`, set: setOf(escape) })),
  { name: 'no character', set: CharSet.empty() },
  { name: 'every character', set: CharSet.all() },
  { name: 'characters special inside brackets', set: CharSet.of(...codes('&|~^-[]\\')) },
  {
    name: 'controls, DEL, and a range across the surrogates',
    set: CharSet.fromRanges([[0, 0x1f], [0x7f, 0x7f], [0xd000, 0xe0ff]]),
  },
  { name: 'characters above U+FFFF', set: CharSet.range(0x1f600, 0x1f64f) },
  {
    name: 'everything but characters above U+FFFF',
    set: CharSet.fromRanges([[0x1f600, 0x1f64f], [0x10ffff, 0x10ffff]]).complement(),
  },
].map((entry) => ({ ...entry, text: classText(entry.set) }));

/** Patterns whose Python copy text real Python must read back exactly. */
export const LITERAL_PATTERNS = [
  String.raw`^[0-9]+(?![\s\S])`,
  'say "hi"',
  'ends with a backslash \\',
  'ends with two \\\\',
  'caf' + String.fromCodePoint(0xe9),
  String.fromCodePoint(0x1f600) + '+',
  'tab\tand\nnewline',
  '',
];

export const LITERAL_TEXTS = LITERAL_PATTERNS.map((pattern) => copyFormats(pattern).python);
