// Patterns and strings for test/upgrades.test.js. The strings are every
// character that some Python version's \d or \w gains over the version before,
// alone and after an "a", so that every upgrade's new characters are tried.
// Which of them each Python matches is recorded from real Python by
// test/record.js; nothing here says what the answers should be.

import { PYTHON_TABLES } from '../../src/tables/index.js';
import { CharSet } from '../../src/charset.js';
import { REAL_PATTERNS } from './real-patterns.js';
import { compareVersions, versionsOldestFirst } from '../../src/versions.js';

const raw = String.raw;

export const UPGRADE_PATTERNS = [...new Set([
  raw`^\d+$`, raw`^\w+$`, raw`\b\w+\b`, raw`^[0-9]+$`, raw`\s`, raw`\W`, raw`[^\d]`, raw`\D+$`,
  raw`^(?:\w|-)+$`, raw`\B`, raw`^[\w.]+@[\w.]+$`, raw`^\d{3}-\d{4}$`, raw`a\b`, raw`[\d\w]`,
  raw`(?=\w)\D`, raw`^(?!\d)\w+$`,
  ...REAL_PATTERNS.map((row) => row.pattern),
])];

let cached;
export function upgradeStrings() {
  if (cached) return cached;
  const versions = Object.keys(PYTHON_TABLES).sort();
  let gained = new CharSet();
  for (let k = 0; k + 1 < versions.length; k++) {
    for (const name of ['digit', 'word', 'space']) {
      const before = CharSet.fromBounds(PYTHON_TABLES[versions[k]][name]);
      const after = CharSet.fromBounds(PYTHON_TABLES[versions[k + 1]][name]);
      gained = gained.union(after.subtract(before)).union(before.subtract(after));
    }
  }
  const chars = [];
  for (const [start, end] of gained.ranges()) for (let c = start; c <= end; c++) chars.push(String.fromCodePoint(c));
  cached = [...chars, ...chars.map((c) => `a${c}`)];
  return cached;
}

/** The strings the tool shows for a pattern's upgrades, to record real answers on. */
export function upgradeWitnesses(pattern) {
  const versions = versionsOldestFirst();
  const texts = new Set();
  for (let k = 0; k + 1 < versions.length; k++) {
    const outcome = compareVersions(pattern, versions[k], versions[k + 1]);
    if (outcome.verdict === 'different') texts.add(outcome.witness);
  }
  return [...texts];
}

/** Patterns for test/runtimes.test.js: the upgrade set, plus lookaheads and anchors. */
export const RUNTIME_PATTERNS = [...new Set([
  ...UPGRADE_PATTERNS,
  raw`^(?=.*[A-Z])(?=.*\d).{8,}$`, raw`^(?!.*\d)`, raw`(?=\w)\D`, raw`^\s*$`, raw`a$`, raw`^.$`,
  raw`\bcaf\u00e9\b`, raw`[^\W\d]+`, raw`^$`, raw`^\d{1,3}(?:,\d{3})*$`,
])];
