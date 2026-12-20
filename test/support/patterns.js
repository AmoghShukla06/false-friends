// Generated patterns for the small-world and reading tests.

const raw = String.raw;

// Pieces both languages load. Each targets a known difference or a tricky rule.
const REPEATABLE = [
  'a', '0', raw`\d`, raw`\D`, raw`\w`, raw`\W`, raw`\s`, raw`\S`, '.', raw`\n`, '[a0]', raw`[^a]`, raw`[\d\s]`,
];
const ANCHORS = [
  '^', '$', raw`\b`, raw`\B`, raw`(?![\s\S])`, raw`(?<=a)`, raw`(?<!\d)`, raw`(?<=\w)`, raw`(?<!.)`,
  // Longer lookbehinds, followed as sequences of characters.
  raw`(?<=a\d)`, raw`(?<!\w.)`, raw`(?<=[a0]{2})`,
];
const QUANTIFIERS = ['*', '+', '?', '{2}', '*?'];

/**
 * Every pattern of one or two units, where a unit is a piece, a repeated piece,
 * an anchor, or a choice between two pieces. About 2,500 patterns.
 */
export function smallWorldPatterns() {
  const units = [...REPEATABLE, ...ANCHORS];
  for (const piece of REPEATABLE.slice(0, 9)) {
    for (const q of QUANTIFIERS.slice(0, 3)) units.push(piece + q);
  }
  const pairs = [['a', '$'], [raw`\d`, raw`\w`], ['.', raw`\n`], [raw`\s`, '$'], [raw`\b`, 'a'], ['^', raw`\B`]];
  for (const [x, y] of pairs) {
    units.push(`(?:${x}|${y})`);
  }
  const out = new Set(units);
  for (const x of units) for (const y of units) out.add(x + y);
  return [...out];
}

// Characters that make up regex syntax, for random syntax-heavy patterns.
const SYNTAX = [
  'a', 'b', '0', '1', '-', ',', ':', '=', '!', '<', '>', 'P', 'd', 'w', 's', 'b', 'B', 'A', 'Z', 'z',
  'x', 'u', 'k', 'c', '\\', '\\', '\\', '^', '$', '.', '*', '+', '?', '{', '}', '[', ']', '(', ')',
  '(', ')', '|', ' ', '\n',
];

/** Random syntax-heavy patterns with a fixed seed, so every run tests the same ones. */
export function randomPatterns(count, seed = 7) {
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = new Set();
  while (out.size < count) {
    const length = 1 + Math.floor(random() * 8);
    let pattern = '';
    for (let k = 0; k < length; k++) pattern += SYNTAX[Math.floor(random() * SYNTAX.length)];
    out.add(pattern);
  }
  return [...out];
}

// Lookaheads for tests 4 and 8: nested, negative, nullable and anchored ones.
export const LOOKAHEAD_PATTERNS = [
  '(?=a)a', '(?!)', '(?=)', 'a(?!b)', '(?=a|)b', 'a(?=^a)', 'a(?=a$)',
  '(?=(?!a)b)b', '(?!a(?!b))a', '(?:(?=a)a?)*b', '^(?!(?:a|0)*$).*',
  raw`(?=\b)\w+`, raw`(?=\B)`, raw`(?=a(?=\d))a`, raw`(?=(?:a?)*$)a`,
  raw`a(?![.\n])`, raw`(?=^\d+$)(?!.*0)`, raw`^(?!.*\d)`, raw`(?=$)\n`,
  raw`^(?=.*[A-Z])(?=.*\d).{8,}$`, raw`(?=(?:\w|$)+)\b`, raw`(?!(?=\s))`,
];
