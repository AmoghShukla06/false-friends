// The comparison-options test corpus: class patterns for the all-scalar checks,
// answer-key rows with their known witnesses, and the patterns, flag sets and
// characters for the exhaustive checks. Used by test/options.test.js.

const raw = String.raw;
export const classPatterns = [
  raw`\d`, raw`\D`, raw`\w`, raw`\W`, raw`\s`, raw`\S`, '.', '[a-z]', '[A-Z]',
  '[^a-z]', '[a-fK]', raw`[\Wk]`, raw`[^\wI]`, raw`[\dA-Z]`,
  raw`\u00df`, raw`\u0130`, raw`\u03a3`, raw`[\u0390-\u03ff]`,
  raw`[\u1e00-\u1eff]`, raw`\U00010400`,
];
export const rows = [
  { pattern: '^[a-z]+$', options: { ignoreCase: true }, witness: String.fromCodePoint(0x130), only: 'python' },
  { pattern: '^a$', options: { multiline: true }, witness: 'a\r', only: 'javascript' },
  { pattern: raw`^.(?![\s\S])`, options: { dotAll: true }, same: true },
  { pattern: raw`^\d+$`, options: { mode: 'fullmatch' }, witness: String.fromCodePoint(0x660), only: 'python' },
  { pattern: '^.$', options: { mode: 'fullmatch', ascii: true }, witness: '\r', only: 'python' },
  { pattern: 'a', options: { mode: 'match' }, witness: 'ba', only: 'javascript' },
  { pattern: 'a', options: { mode: 'fullmatch' }, witness: 'ab', only: 'javascript' },
  { pattern: raw`\w`, options: { ascii: true }, same: true },
  { pattern: raw`\s`, options: { ascii: true }, witness: String.fromCodePoint(0xa0), only: 'javascript' },
  {
    pattern: raw`^\w(?![\s\S])`, options: { ascii: true, ignoreCase: true },
    witness: String.fromCodePoint(0x17f), only: 'javascript',
  },
];
export const patterns = [
  ...rows.map(row => row.pattern), raw`^\b[a-z]+\B`, raw`\B`,
  raw`(?:^a|b$)+`, raw`(?=^a$)a`, raw`(?!^a$).`, raw`(?=.)^.$`,
  raw`^$\n`, raw`a$\r`, raw`\d+|[^a-z]`, raw`[\Wk]`, raw`[^\wI]`,
  raw`[\u00dfA]`, raw`\u00df`, raw`\u0130`, raw`\u03a3`, raw`[\u0390-\u03ff]`
];
export const configs = [
  { ignoreCase: true }, { multiline: true }, { dotAll: true }, { ascii: true },
  { mode: 'match' }, { mode: 'fullmatch' }, { ignoreCase: true, multiline: true },
  { ignoreCase: true, ascii: true }, { multiline: true, mode: 'fullmatch' },
  { ignoreCase: true, multiline: true, dotAll: true, ascii: true, mode: 'match' },
];
// The characters where the flags change answers: line ends, case relatives, a
// digit, a BOM and astral letters.
const SPECIAL = [0x2028, 0x130, 0x131, 0xdf, 0x1e9e, 0x660, 0xfeff, 0x17f, 0x212a, 0x3a3, 0x3c2, 0x10400, 0x10428];
export const chars = ['a', 'A', '0', '\n', '\r', ...SPECIAL.map((c) => String.fromCodePoint(c))];
