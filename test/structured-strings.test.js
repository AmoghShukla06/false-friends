// The structure-aware string generator behind the native challenge: it reads a
// pattern with its own small parser (independent of src/parse.js) and must hand
// the real engines the strings most likely to split them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  structuredStrings, defaultChallenge, scanAlphabet, withFoldPartners, alphabetText, parseAlphabet,
  stringCount, enumerateStrings, compareAnswers, MAX_ALPHABET,
} from '../src/challenge.js';

const has = (strings, ...wanted) => {
  for (const w of wanted) assert.ok(strings.includes(w), `missing ${JSON.stringify(w)}`);
};

test('a repeat is tried one below its minimum, at both bounds and one above', () => {
  has(structuredStrings(['^a{2,4}$']), 'a', 'aa', 'aaaa', 'aaaaa');
  has(structuredStrings(['^b{3}$']), 'bb', 'bbb', 'bbbb');
  has(structuredStrings(['^c{2,}$']), 'c', 'cc', 'cccc');
});

test('?, * and + are tried at their bounds, read as {0,1}, {0,2} and {1,3}, and one past them', () => {
  has(structuredStrings(['^x?$']), '', 'x', 'xx');
  has(structuredStrings(['^y*$']), '', 'yy', 'yyy');
  has(structuredStrings(['^z+$']), 'z', 'zzz', 'zzzz');
});

test('a range is tried at its ends and just outside them', () => {
  const out = structuredStrings(['^[b-y]$']);
  has(out, 'b', 'y');
  assert.ok(out.includes('a') || out.includes('c'), 'a neighbour of b');
  assert.ok(out.includes('z') || out.includes('x'), 'a neighbour of y');
});

test('class shorthands bring the characters the two languages read differently', () => {
  const digits = structuredStrings(['^\\d$']);
  has(digits, String.fromCodePoint(0x0660));
  const word = structuredStrings(['^\\w+$']);
  assert.ok(word.some((s) => /[^\x00-\x7f]/.test(s)), 'a non-ASCII word character');
  has(structuredStrings(['^[\\d]$']), String.fromCodePoint(0x0660));
});

test('anchors and lookarounds add no characters, and a final newline is always tried', () => {
  const out = structuredStrings(['^(?=a)ab$', '(?<=x)y', '(?!q)r', '\\bw\\B', '\\Aa\\Z']);
  has(out, 'ab', 'ab\n', 'y', 'r');
  assert.ok(!out.some((s) => s.includes('^') || s.includes('$')), 'anchor characters leaked into a string');
});

test('named groups and alternatives are expanded; a comment is read both ways when it hides a paren', () => {
  const years = structuredStrings(['^(?P<year>19|20)\\d\\d$']);
  assert.ok(years.some((s) => /^19..$/u.test(s)) && years.some((s) => /^20..$/u.test(s)), years.slice(0, 9).join());
  has(structuredStrings(['^(?<k>a|bc)$']), 'a', 'bc');
  // Read properly, "(?#\)(b|)p" is a comment then "(b|)p"; read naively, the comment ends at "\)".
  const out = structuredStrings(['^(?#\\)(b|)p']);
  has(out, 'bp', 'p');
});

test('swaps reach the case-folding and digit lookalikes', () => {
  const out = structuredStrings(['^k$', '^s$', '^0$']);
  has(out, String.fromCodePoint(0x212a), String.fromCodePoint(0x017f), String.fromCodePoint(0x0660));
});

test('the generator stops at its budget and never repeats a string', () => {
  const out = structuredStrings(['^[a-z]{1,6}(x|y|z)[0-9]{2,4}$'], 50);
  assert.equal(out.length, 50);
  assert.equal(new Set(out).size, out.length);
});

test('an empty class or an empty pattern still gives strings to try', () => {
  has(structuredStrings(['[]']), 'a');
  has(structuredStrings(['']), '', '\n');
});

test('the default challenge keeps within its budget and adds fold partners only when asked', () => {
  const plain = defaultChallenge(['^[a-k]+$'], 5000);
  assert.ok(stringCount(plain.alphabet.length, plain.k) <= 5000);
  assert.ok(plain.alphabet.length <= MAX_ALPHABET);
  const folded = defaultChallenge(['^k$'], 5000, true);
  assert.ok(folded.alphabet.includes(String.fromCodePoint(0x212a)), 'KELVIN SIGN for k under ignore case');
  assert.deepEqual(withFoldPartners(['s']).includes(String.fromCodePoint(0x017f)), true);
});

test('an alphabet written as text reads back to the same characters', () => {
  const alphabet = scanAlphabet(['^[a\\d\\s]+\\\\$']);
  assert.deepEqual(parseAlphabet(alphabetText(alphabet)), { alphabet });
  assert.match(parseAlphabet('ab').error, /not one character/);
  assert.match(parseAlphabet('  ').error, /at least one/);
  assert.match(parseAlphabet('a b c d e f g h i j k l m').error, /at most/);
  assert.deepEqual(parseAlphabet('\\u{660} \\n'), { alphabet: [String.fromCodePoint(0x0660), '\n'] });
});

test('every string up to the length is listed once, shortest first', () => {
  const out = enumerateStrings(['a', 'b'], 2);
  assert.deepEqual(out, ['', 'a', 'b', 'aa', 'ab', 'ba', 'bb']);
  assert.equal(stringCount(2, 2), 7);
});

test('compareAnswers counts the splits and names the first one', () => {
  const r = compareAnswers(['a', 'b', 'c'], [true, true, false], [true, false, true]);
  assert.deepEqual(r, { checked: 3, disagreements: 2, first: { text: 'b', python: true, javascript: false } });
  assert.deepEqual(compareAnswers(['a'], [true], [true]), { checked: 1, disagreements: 0, first: null });
});
