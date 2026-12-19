// Deterministic regex fuzz generator for test/fuzz.test.js and full verify runs.
// Uses mulberry32 with a fixed default seed so any failure can be replayed exactly.
// All non-ASCII characters, control codes and lone surrogates are built with
// String.fromCodePoint so this file stays plain printable ASCII.

const raw = String.raw;
const ch = (cp) => String.fromCodePoint(cp);
const BACKSLASH = '\\';

export const DEFAULT_SEED = 20261219;

/** Seeded mulberry32 PRNG returning floats in [0, 1). */
export function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = (rng, list) => list[Math.floor(rng() * list.length)];

const SPECIAL_CHARS = [ch(0), ch(0x0a), ch(0x0d), ch(0x2028), ch(0x2029)];
const NON_ASCII = [ch(0xe9), ch(0xdf), ch(0x130), ch(0x660), ch(0x10d40), ch(0x1f600), ch(0xfeff)];
const LONE_SURROGATES = [ch(0xd800), ch(0xdc00)];

const RAW_TOKENS = [
  '(', ')', '[', ']', '{', '}', '^', '$', '.', '*', '+', '?', '|', BACKSLASH, '-', ',',
  '0', '1', '9', 'a', 'b', 'z', 'A', 'Z', '_', ' ',
  raw`\d`, raw`\D`, raw`\w`, raw`\W`, raw`\s`, raw`\S`, raw`\b`, raw`\B`,
  raw`\A`, raw`\Z`, raw`\z`, raw`\p{L}`, raw`\x41`, raw`\1`,
  BACKSLASH + 'u{61}', BACKSLASH + 'u{110000}', BACKSLASH + 'u{0}',
  '(?:', '(?=', '(?!', '(?<=', '(?P<n>', '(?<n>', '(?i)',
  '{0}', '{1,3}', '{1000}', '{1001}', '{999999999}', '{1,10000000}',
  ...SPECIAL_CHARS, ...NON_ASCII,
];

const ATOMS = [
  'a', 'b', '0', '9', 'A', '_', '.', '-',
  raw`\d`, raw`\D`, raw`\w`, raw`\W`, raw`\s`, raw`\S`,
  raw`\x41`, raw`\n`, raw`\r`, BACKSLASH + 'u{61}',
  '[a-z]', '[0-9]', '[a0_]', '[^a]', raw`[\d\s]`, raw`[\w-]`, '[z-a]', '[]', '[^]',
  ch(0), ch(0x0a), ch(0xe9), ch(0x660), ch(0x2028), ch(0xfeff),
];
const ANCHORS = ['^', '$', raw`\b`, raw`\B`, raw`\A`, raw`\Z`, raw`(?![\s\S])`];
const QUANTS = ['', '', '', '?', '*', '+', '*?', '+?', '{0}', '{1,2}', '{2}', '{0,3}', '{2,4}'];
const LOOKS = ['(?=', '(?!', '(?<=', '(?<!'];

function rawNoise(rng) {
  const count = 1 + Math.floor(rng() * 14);
  let out = '';
  for (let i = 0; i < count; i++) out += pick(rng, RAW_TOKENS);
  if (rng() < 0.03) out += pick(rng, LONE_SURROGATES);
  return out;
}

function structuredAtom(rng, depth) {
  const r = rng();
  if (depth < 3 && r < 0.16) {
    const open = r < 0.06 ? '(' : (r < 0.12 ? '(?:' : pick(rng, LOOKS));
    return open + structuredExpr(rng, depth + 1) + ')';
  }
  if (r < 0.24) return pick(rng, ANCHORS);
  if (r < 0.30) return raw`\p{L}`;
  if (r < 0.33) return raw`(a)\1`;
  if (r < 0.36) return '(?i)';
  if (r < 0.39) return '(?P<n>a)';
  if (r < 0.42) return '(?<n>a)';
  return pick(rng, ATOMS);
}

function structuredSeq(rng, depth) {
  const len = 1 + Math.floor(rng() * 5);
  let out = '';
  for (let i = 0; i < len; i++) {
    out += structuredAtom(rng, depth);
    if (rng() < 0.45) out += pick(rng, QUANTS);
  }
  return out;
}

function structuredExpr(rng, depth) {
  const branches = rng() < 0.25 ? 2 : 1;
  const parts = [];
  for (let i = 0; i < branches; i++) parts.push(structuredSeq(rng, depth));
  return parts.join('|');
}

function boundaryEdge(rng) {
  const kind = Math.floor(rng() * 6);
  if (kind === 0) return '('.repeat(60 + Math.floor(rng() * 8)) + 'a' + ')'.repeat(60 + Math.floor(rng() * 8));
  if (kind === 1) return 'a'.repeat(4094 + Math.floor(rng() * 6));
  if (kind === 2) return `a{${pick(rng, ['0', '999', '1000', '1001', '999999999'])}}`;
  if (kind === 3) return pick(rng, LONE_SURROGATES) + pick(rng, ATOMS);
  if (kind === 4) return '[' + pick(rng, ['a-', '-z', raw`\d-a`, ch(0) + '-' + ch(0x7f), '^']) + ']';
  return structuredExpr(rng, 0) + pick(rng, [raw`\1`, raw`\Z`, raw`\z`, ch(0x2029)]);
}

// Portable patterns use only syntax both engines load, so they reach the full comparison (SAME or
// DIFFERENT with a witness) instead of stopping at WON'T LOAD. Quantifiers never follow an anchor or
// a lookaround, which JavaScript's u mode rejects.
const PORTABLE_ATOMS = [
  'a', 'b', 'z', '0', '9', 'A', '_', '-', ' ', '.', '.', ',',
  raw`\d`, raw`\d`, raw`\D`, raw`\w`, raw`\w`, raw`\W`, raw`\s`, raw`\s`, raw`\S`,
  raw`\x41`, raw`\n`, raw`\r`, raw`\t`, raw`\.`,
  '[a-z]', '[0-9]', '[a0_]', '[^a]', '[^0-9]', raw`[\d\s]`, raw`[\w-]`, raw`[^\w]`, raw`[\s\S]`, '[.]',
  ch(0xe9), ch(0xdf), ch(0x660), ch(0x2028), ch(0xfeff), ch(0x1f600),
];
const PORTABLE_ANCHORS = ['^', '^', '$', '$', '$', raw`\b`, raw`\B`, raw`(?![\s\S])`];

function portableSeq(rng, depth) {
  const len = 1 + Math.floor(rng() * 5);
  let out = '';
  for (let i = 0; i < len; i++) {
    const r = rng();
    if (r < 0.15) {
      out += pick(rng, PORTABLE_ANCHORS);
    } else if (r < 0.2) {
      out += pick(rng, ['(?=', '(?!']) + portableExpr(rng, depth + 1) + ')';
    } else if (r < 0.25) {
      // A one-character lookbehind, which both machines compare.
      out += pick(rng, ['(?<=', '(?<!']) + pick(rng, PORTABLE_ATOMS) + ')';
    } else {
      out += depth < 2 && r < 0.36
        ? pick(rng, ['(', '(?:']) + portableExpr(rng, depth + 1) + ')'
        : pick(rng, PORTABLE_ATOMS);
      if (rng() < 0.5) out += pick(rng, QUANTS);
    }
  }
  return out;
}

function portableExpr(rng, depth) {
  const parts = [portableSeq(rng, depth)];
  if (rng() < 0.25) parts.push(portableSeq(rng, depth));
  return parts.join('|');
}

/** Generate `count` deterministic fuzz patterns: half portable, the rest noise, mixed structure and edges. */
export function fuzzPatterns(count, seed = DEFAULT_SEED) {
  const rng = mulberry32(seed);
  const out = [];
  for (let i = 0; i < count; i++) {
    const r = rng();
    if (r < 0.5) out.push(portableExpr(rng, 0));
    else if (r < 0.65) out.push(rawNoise(rng));
    else if (r < 0.985) out.push(structuredExpr(rng, 0));
    else out.push(boundaryEdge(rng));
  }
  return out;
}
