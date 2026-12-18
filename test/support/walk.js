// Strings for test 4, built by walking a parsed pattern.
//
// Purely random strings almost never match a real pattern, so they test
// little. A walk follows the pattern instead: each character set gives one of
// its characters, each repeat a count, each alternation one branch. Assertions
// and lookaheads add nothing, so a walk may still fail to match. Each walk then
// gives near misses: one or two characters changed, one deleted or inserted,
// and a final newline, the string most likely to split $. The seed is fixed,
// so every run, and every recording, uses the same strings.

import { text } from './text.js';

export const MAX_LENGTH = 40;

// Characters the two languages are most likely to treat differently.
const TRICKY = [
  'a', 'A', 'z', '0', '9', '_', ' ', '-', '.', '@', '/', '+', '\n', '\r', '\t',
  text(0x660), text(0xaa), text(0xe9), text(0x1c), text(0xfeff), text(0xa0),
  text(0x2028), text(0x131), text(0x130), text(0x17f), text(0x212a), text(0x1f600),
];

/** A small fixed-seed generator: pick(n) gives a whole number from 0 to n - 1. */
export function picker(seed) {
  let state = seed >>> 0;
  return (n) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state >>> 8) % n;
  };
}

function member(set, pick) {
  const tricky = TRICKY.filter((c) => set.has(c.codePointAt(0)));
  if (tricky.length > 0 && pick(3) > 0) return tricky[pick(tricky.length)];
  const ranges = set.ranges();
  if (ranges.length === 0) return '';
  const [low, high] = ranges[pick(ranges.length)];
  const code = low + pick(Math.min(high - low, 255) + 1);
  // A lone surrogate is not a string either language can be asked about.
  return code >= 0xd800 && code <= 0xdfff ? 'a' : String.fromCodePoint(code);
}

function walk(node, pick, out) {
  if (out.length >= MAX_LENGTH) return;
  switch (node.type) {
    case 'set': {
      const c = member(node.set, pick);
      if (c) out.push(c);
      return;
    }
    case 'group':
      return walk(node.item, pick, out);
    case 'seq':
      for (const item of node.items) walk(item, pick, out);
      return;
    case 'alt':
      return walk(node.items[pick(node.items.length)], pick, out);
    case 'repeat': {
      // Usually a few more than the minimum; one time in three, many more.
      const most = pick(3) === 0 ? 30 : 4;
      const extra = node.max === Infinity ? most : Math.min(node.max - node.min, most);
      const count = Math.min(node.min + pick(extra + 1), MAX_LENGTH);
      for (let k = 0; k < count && out.length < MAX_LENGTH; k++) walk(node.item, pick, out);
      return;
    }
    default:
      // empty, assert, look: nothing to read.
      return;
  }
}

/**
 * Strings up to `maxLength` characters for one parsed pattern: `walks` walks,
 * each followed by its near misses.
 */
export function walkStrings(ast, { seed = 4, walks = 12, maxLength = MAX_LENGTH } = {}) {
  const pick = picker(seed);
  const strings = new Set();
  const add = (chars) => strings.add(chars.slice(0, maxLength).join(''));
  const trick = () => TRICKY[pick(TRICKY.length)];
  for (let k = 0; k < walks; k++) {
    const chars = [];
    walk(ast, pick, chars);
    add(chars);
    add([...chars, '\n']);
    if (chars.length === 0) {
      add([trick()]);
      continue;
    }
    const at = () => pick(chars.length);
    const changed = (edit) => {
      const copy = [...chars];
      edit(copy);
      add(copy);
    };
    changed((c) => { c[at()] = trick(); });
    changed((c) => { c[at()] = trick(); c[at()] = trick(); });
    changed((c) => { c.splice(at(), 1); });
    changed((c) => { c.splice(at(), 0, trick()); });
  }
  return [...strings];
}

/**
 * True if an unbounded repeat contains another one, as in (a+)+$. Real
 * backtracking engines can take exponential time on near misses for these, so
 * their strings are kept shorter.
 */
export function nestedUnbounded(node, inside = false) {
  if (node.type === 'repeat' && node.max === Infinity) {
    if (inside) return true;
    return nestedUnbounded(node.item, true);
  }
  if (node.items) return node.items.some((item) => nestedUnbounded(item, inside));
  return node.item ? nestedUnbounded(node.item, inside) : false;
}
