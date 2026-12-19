// Which characters are equal when case is ignored, in each language.
//
// Python's groups come from tables made by each Python version itself
// (src/tables/case-<version>.js, written by tools/make-case.py). JavaScript's are
// discovered from the running engine: its casing operations propose candidates
// and RegExp itself decides which of them are equal.

import { CharSet } from './charset.js';
import py312 from './tables/case-3.12.js';
import py313 from './tables/case-3.13.js';
import py314 from './tables/case-3.14.js';
import py315 from './tables/case-3.15.js';

const pythonGroups = { '3.12': py312, '3.13': py313, '3.14': py314, '3.15': py315 };
const ascii = Array.from({ length: 26 }, (_, i) => [65 + i, 97 + i]);
let jsGroups;

// Discover possible Unicode case relatives through the running engine's
// casing operations. Full upper/lower mappings are candidate buckets (including
// multi-character mappings), then RegExp itself decides simple-fold equality.
export function javascriptGroups() {
  if (jsGroups) return jsGroups;
  const buckets = new Map();
  for (let c = 0; c <= 0x10ffff; c++) {
    if (c >= 0xd800 && c <= 0xdfff) continue;
    const ch = String.fromCodePoint(c), lower = ch.toLowerCase(), upper = ch.toUpperCase();
    if (lower === ch && upper === ch) continue;
    for (const key of new Set([lower, upper, ch])) {
      let members = buckets.get(key);
      if (!members) buckets.set(key, members = new Set());
      members.add(c);
      if ([...key].length === 1) members.add(key.codePointAt(0));
    }
  }
  const related = new Map();
  for (const members of buckets.values()) for (const c of members) {
    const regex = new RegExp(String.fromCodePoint(c), 'iu');
    for (const d of members) if (regex.test(String.fromCodePoint(d))) {
      let group = related.get(c);
      if (!group) related.set(c, group = new Set([c]));
      group.add(d);
    }
  }
  // Merge transitive pairs; simple case folding is an equivalence relation.
  for (const group of related.values()) for (const c of group) {
    for (const d of related.get(c) ?? []) group.add(d);
  }
  jsGroups = [...related].filter(([c, g]) => g.size > 1 && c === Math.min(...g)).map(([, g]) => [...g]);
  return jsGroups;
}

export function caseGroups(version, asciiOnly = false) {
  return asciiOnly ? ascii : version ? pythonGroups[version] : javascriptGroups();
}

export function expandCase(set, groups) {
  if (!groups) return set;
  const additions = [];
  for (const group of groups) if (group.some(c => set.has(c))) {
    for (const c of group) if (!set.has(c)) additions.push(c);
  }
  return additions.length ? set.union(CharSet.of(...additions)) : set;
}

// Canonicalize a single UTF-16 code unit as defined for non-Unicode RegExp.
// Multi-unit uppercase mappings and non-ASCII-to-ASCII mappings are excluded.
let legacyGroups;
export function javascriptLegacyGroups() {
  if (legacyGroups) return legacyGroups;
  const buckets = new Map();
  for (let c = 0; c <= 0xffff; c++) {
    const upper = String.fromCharCode(c).toUpperCase();
    const mapped = upper.charCodeAt(0);
    const key = upper.length === 1 && !(c >= 128 && mapped < 128) ? mapped : c;
    if (key === c && !buckets.has(key)) continue;
    let group = buckets.get(key);
    if (!group) buckets.set(key, group = new Set([key]));
    group.add(c);
  }
  legacyGroups = [...buckets.values()].filter(g => g.size > 1).map(g => [...g]);
  return legacyGroups;
}
