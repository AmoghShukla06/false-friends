// Seeded per-side differential test cases for test/reading.test.js.
// Generates 64 patterns across three families (literal-alternation lookbehinds,
// negated Unicode property classes, and word-boundary contexts) with positive and
// negative literal inputs built before parsing.

import { mulberry32 } from './fuzz.js';

export const DIFF_SEED = 20261219;

const raw = String.raw;
const ch = (cp) => String.fromCodePoint(cp);

const U0030 = ch(0x0030);
const U0660 = ch(0x0660);
const U11DE0 = ch(0x11de0);
const U1F600 = ch(0x1f600);
const E_ACUTE = ch(0x00e9);

export const DIFF_INPUTS = [
  '', 'a', 'b', 'c', 'x', 'ax', 'bx', 'cx', 'a ', ' a', '0', '0x',
  U0030, U0660, U11DE0, U1F600, U0660 + 'x', U11DE0 + 'x', U1F600 + 'x',
  'caf' + E_ACUTE, 'caf' + E_ACUTE + '0', 'caf' + E_ACUTE + ' ', 'a_b', ' _ ',
];

const pick = (rng, list) => list[Math.floor(rng() * list.length)];

function lookbehindAltCase(rng) {
  const pair = pick(rng, [['a', 'b'], ['b', 'c'], ['a', 'c'], ['0', '1'], [U0660, U11DE0], [U0030, U0660]]);
  const tail = pick(rng, ['x', '']);
  const neg = rng() < 0.35;
  const pattern = `(?<${neg ? '!' : '='}${pair[0]}|${pair[1]})${tail}`;
  const inputs = [
    ...DIFF_INPUTS,
    pair[0] + tail,
    pair[1] + tail,
    'c' + tail,
    U0030 + tail,
    U0660 + tail,
    U11DE0 + tail,
  ];
  return {
    family: 'lookbehind-alt',
    pattern,
    python: true,
    javascript: true,
    options: {},
    inputs: [...new Set(inputs)],
  };
}

function negPropertyCase(rng) {
  const prop = pick(rng, ['Nd', 'L', 'N', 'Z', 'S']);
  const form = pick(rng, [raw`[\P{${prop}}]`, raw`^\P{${prop}}$`, raw`^[\P{${prop}}]$`, raw`[^\P{${prop}}]`]);
  return {
    family: 'neg-property',
    pattern: form,
    python: false, // Python re has no \p / \P escapes.
    javascript: true,
    options: {},
    inputs: DIFF_INPUTS,
  };
}

function boundaryCase(rng) {
  const body = pick(rng, [
    raw`\ba\b`, raw`\B`, raw`\b0\b`, raw`\bcaf` + E_ACUTE + raw`\b`, raw`\b` + U0660 + raw`\b`,
    raw`\B` + U1F600 + raw`\B`, raw`^\b`, raw`\b$`, raw`\b[\w]+\b`, raw`\B_\B`,
  ]);
  const ignoreCase = rng() < 0.25;
  return {
    family: 'boundary',
    pattern: body,
    python: true,
    javascript: true,
    options: ignoreCase ? { ignoreCase: true } : {},
    inputs: DIFF_INPUTS,
  };
}

/** 64 deterministic cases spanning lookbehind-alt, neg-property, and boundary families. */
export function differentialCases(seed = DIFF_SEED) {
  const rng = mulberry32(seed);
  const cases = [];
  for (let i = 0; i < 24; i++) cases.push(lookbehindAltCase(rng));
  for (let i = 0; i < 20; i++) cases.push(negPropertyCase(rng));
  for (let i = 0; i < 20; i++) cases.push(boundaryCase(rng));
  return cases;
}
