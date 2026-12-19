// Strings that split Python and JavaScript in the census, plus their neighbours: line breaks of
// each kind, digits and letters from other scripts, the spaces only one language counts, an
// emoji, and the empty string. Whenever the tool says two readings agree, the real engines are
// run on these as well as on strings built from the pattern (test/fuzz.test.js, src/cli-live.js).

const cp = (...points) => String.fromCodePoint(...points);

export const PROBES = Object.freeze([
  '', 'a', 'A', 'z', '_', '-', ' ', '.', '0', '9', 'aa', 'a0', '0a', 'a b', 'b', '\n', '\r', '\t', '\r\n',
  'a\n', '0\n', '\na', 'a\n\n', cp(0xe9), cp(0xdf), cp(0x130), cp(0x660), cp(0x2028), cp(0x2029), cp(0xfeff),
  cp(0x1f600), cp(0xaa), cp(0x85), cp(0x1c), cp(0x3000), 'a' + cp(0x660), cp(0x660) + '\n', 'A' + cp(0xe9),
]);
