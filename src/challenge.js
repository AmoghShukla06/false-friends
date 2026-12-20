// The bounded native challenge, in a form the page can run: build an alphabet from the pattern
// texts, list every string up to length k over it, and compare the real engines' answers.
//
// The scan and the enumeration are copied on purpose from tools/native-check.mjs, which must stay a
// single file with no imports from src/. test/native-check.test.js pins the two copies identical,
// so the page and the command line challenge a verdict on the same strings.

export const DEFAULT_MAX_COUNT = 5000;
export const PAGE_MAX_COUNT = 20000;
export const MAX_ALPHABET = 12;
export const MAX_K = 6;
const DEFAULT_K = 4;
const AUTO_ALPHA_LIMIT = 8;
const META = new Set('^$.*+?()[]{}|\\');

const SENTINELS = [
  String.fromCodePoint(0x1f600),
  '\n',
  String.fromCodePoint(0x0660),
  '0',
  String.fromCodePoint(0x00aa),
  ' ',
  '\r',
  String.fromCodePoint(0x001c),
];

function decodeEscape(chars, index) {
  const next = chars[index + 1];
  if (next === undefined) return null;
  if (next === 'n') return { char: '\n', end: index + 1 };
  if (next === 'r') return { char: '\r', end: index + 1 };
  if (next === 't') return { char: '\t', end: index + 1 };
  if (next === 'x' && /^[0-9a-fA-F]{2}$/.test(chars.slice(index + 2, index + 4).join(''))) {
    const code = parseInt(chars.slice(index + 2, index + 4).join(''), 16);
    return { char: String.fromCodePoint(code), end: index + 3 };
  }
  if (next === 'u' && chars[index + 2] === '{') {
    const close = chars.indexOf('}', index + 3);
    const hex = close > index + 3 ? chars.slice(index + 3, close).join('') : '';
    if (/^[0-9a-fA-F]{1,6}$/.test(hex)) {
      const code = parseInt(hex, 16);
      if (code <= 0x10ffff) return { char: String.fromCodePoint(code), end: close };
    }
  }
  if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(chars.slice(index + 2, index + 6).join(''))) {
    const code = parseInt(chars.slice(index + 2, index + 6).join(''), 16);
    if (code < 0xd800 || code > 0xdfff) return { char: String.fromCodePoint(code), end: index + 5 };
  }
  if (next === 'U' && /^[0-9a-fA-F]{8}$/.test(chars.slice(index + 2, index + 10).join(''))) {
    const code = parseInt(chars.slice(index + 2, index + 10).join(''), 16);
    if (code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)) {
      return { char: String.fromCodePoint(code), end: index + 9 };
    }
  }
  if (META.has(next)) return { char: next, end: index + 1 };
  return { char: null, end: index + 1 };
}

function addNeighbor(out, code) {
  for (const c of [code, code - 1, code + 1]) {
    if (c >= 0 && c <= 0x10ffff && (c < 0xd800 || c > 0xdfff)) out.push(String.fromCodePoint(c));
  }
}

/** Transparent lexical scan: pattern literals alternating with sentinels, then range-endpoint neighbors. */
export function scanAlphabet(patterns) {
  const literals = [];
  const endpoints = [];
  for (const text of patterns) {
    const chars = Array.from(text);
    let inClass = false;
    for (let k = 0; k < chars.length; k++) {
      const c = chars[k];
      if (c === '\\') {
        const dec = decodeEscape(chars, k);
        if (!dec) break;
        k = dec.end;
        if (dec.char) (inClass ? endpoints : literals).push(dec.char);
        continue;
      }
      if (inClass) {
        if (c === ']') {
          inClass = false;
        } else if (c !== '-' && c !== '^') {
          endpoints.push(c);
          if (chars[k + 1] === '-' && chars[k + 2] && chars[k + 2] !== ']') {
            addNeighbor(endpoints, c.codePointAt(0));
            const right = chars[k + 2] === '\\' ? decodeEscape(chars, k + 2) : { char: chars[k + 2], end: k + 2 };
            if (right?.char) addNeighbor(endpoints, right.char.codePointAt(0));
            k = right ? right.end : k + 2;
          }
        }
        continue;
      }
      if (c === '[') inClass = true;
      else if (c === '(' && chars[k + 1] === '?') {
        if (chars[k + 2] === '<' && (chars[k + 3] === '=' || chars[k + 3] === '!')) k += 3;
        else if (chars[k + 2] === '=' || chars[k + 2] === '!' || chars[k + 2] === ':') k += 2;
        else k += 1;
      } else if (!META.has(c)) {
        literals.push(c);
      }
    }
  }
  const seen = new Set();
  const pick = [];
  const add = (ch) => {
    if (!seen.has(ch)) {
      seen.add(ch);
      pick.push(ch);
    }
  };
  // Alternate pattern literals with sentinels, so that a literal-heavy pattern
  // still meets an astral character, a newline and an Arabic-Indic digit inside
  // the first AUTO_ALPHA_LIMIT characters.
  const unique = [...new Set(literals)].filter((ch) => !SENTINELS.includes(ch));
  for (let i = 0; i < Math.max(unique.length, SENTINELS.length); i++) {
    if (i < unique.length) add(unique[i]);
    if (i < SENTINELS.length) add(SENTINELS[i]);
  }
  for (const ch of endpoints) add(ch);
  return pick;
}

// Characters that fold to a letter in one engine's case-insensitive matching and not in the other's,
// keyed by that letter in lower case: KELVIN SIGN, LONG S, dotted and dotless I, CAPITAL SHARP S, MICRO SIGN,
// ANGSTROM SIGN and OHM SIGN.
const FOLD_PARTNERS = new Map([
  ['k', [0x212a]], ['s', [0x17f]], ['i', [0x130, 0x131]], [String.fromCodePoint(0xdf), [0x1e9e]],
  [String.fromCodePoint(0xb5), [0x3bc]], [String.fromCodePoint(0xe5), [0x212b]],
  [String.fromCodePoint(0x3c9), [0x2126]],
]);

/** For a case-insensitive check: the alphabet plus up to extra fold partners of its letters. */
export function withFoldPartners(alphabet, extra = 4) {
  const out = [...alphabet];
  for (const ch of alphabet) {
    for (const code of FOLD_PARTNERS.get(ch.toLowerCase()) ?? []) {
      const partner = String.fromCodePoint(code);
      if (out.length < alphabet.length + extra && !out.includes(partner)) out.push(partner);
    }
  }
  return out;
}

export function stringCount(alphabetSize, maxLen) {
  let total = 0;
  let power = 1;
  for (let len = 0; len <= maxLen; len++) {
    total += power;
    power *= alphabetSize;
  }
  return total;
}

export function enumerateStrings(alphabet, maxLen, maxCount = DEFAULT_MAX_COUNT) {
  const count = stringCount(alphabet.length, maxLen);
  if (count > maxCount) {
    throw new RangeError(`string count ${count} exceeds limit ${maxCount} (alphabet ${alphabet.length}, k=${maxLen})`);
  }
  const result = [''];
  let layer = [''];
  for (let len = 1; len <= maxLen; len++) {
    const next = [];
    for (const prefix of layer) {
      for (const ch of alphabet) {
        const s = prefix + ch;
        next.push(s);
        result.push(s);
      }
    }
    layer = next;
  }
  return result;
}

/**
 * The alphabet and length the command line uses by default: 8 characters (plus fold partners when case is
 * ignored), longest k within maxCount.
 */
export function defaultChallenge(patterns, maxCount = DEFAULT_MAX_COUNT, ignoreCase = false) {
  const scanned = scanAlphabet(patterns).slice(0, AUTO_ALPHA_LIMIT);
  const alphabet = ignoreCase ? withFoldPartners(scanned) : scanned;
  let k = DEFAULT_K;
  while (k > 1 && stringCount(alphabet.length, k) > maxCount) k--;
  return { alphabet, k };
}

const NAMED = new Map([['\n', '\\n'], ['\r', '\\r'], ['\t', '\\t'], [' ', '\\s'], ['\\', '\\\\']]);

/** The alphabet as an ASCII field value: one token per character, separated by spaces. */
export function alphabetText(alphabet) {
  return alphabet.map((ch) => {
    if (NAMED.has(ch)) return NAMED.get(ch);
    const cp = ch.codePointAt(0);
    return cp > 0x20 && cp < 0x7f ? ch : `\\u{${cp.toString(16).toUpperCase()}}`;
  }).join(' ');
}

/**
 * Reads a field value written by alphabetText: tokens separated by spaces, each one character or an
 * escape (\n \r \t \s \\ or \u{HEX}). Returns {alphabet} or {error} naming the bad token.
 */
export function parseAlphabet(text) {
  const out = [];
  for (const token of text.trim().split(/\s+/).filter(Boolean)) {
    const named = [...NAMED].find(([, name]) => name === token);
    const hex = /^\\u\{([0-9a-fA-F]{1,6})\}$/.exec(token);
    let ch = null;
    if (named) ch = named[0];
    else if (hex) {
      const cp = parseInt(hex[1], 16);
      if (cp <= 0x10ffff && (cp < 0xd800 || cp > 0xdfff)) ch = String.fromCodePoint(cp);
    } else if (Array.from(token).length === 1) ch = token;
    if (ch === null) return { error: `"${token}" is not one character or an escape such as \\n or \\u{660}` };
    if (!out.includes(ch)) out.push(ch);
  }
  if (out.length === 0) return { error: 'Give at least one character.' };
  if (out.length > MAX_ALPHABET) return { error: `Use at most ${MAX_ALPHABET} characters.` };
  return { alphabet: out };
}

/**
 * Compares the two engines' answers string by string.
 * @returns {{checked: number, disagreements: number, first: null | {text: string, python: boolean,
 *   javascript: boolean}}}
 */
export function compareAnswers(strings, pythonResults, javascriptResults) {
  let disagreements = 0;
  let first = null;
  for (let i = 0; i < strings.length; i++) {
    if (pythonResults[i] === javascriptResults[i]) continue;
    disagreements++;
    first ??= { text: strings[i], python: pythonResults[i], javascript: javascriptResults[i] };
  }
  return { checked: strings.length, disagreements, first };
}
