// Turns a parsed pattern into a machine that follows every possible match at once.
//
// The machine never backtracks. After each character it holds the set of places in
// the pattern a match could have reached, so it can answer "does the pattern match
// anywhere in this string?" for any string, one character at a time. Comparing two
// such machines step by step is what lets compare.js reason about every string.
//
// Each active place carries a note about what may still follow it:
//
//   ANYTHING           the usual case
//   ONE_FINAL_NEWLINE  set by Python's $, which also matches just before a final "\n"
//   NOTHING            the string must end here
//
// Anchors that look ahead ($, \Z, \b, \B) are decided when the next character, or
// the end of the string, is known. That is why every step takes the next character.

import { CharSet, SCALARS, partition, exampleOf, compareFriendliness } from './charset.js';
import { hasInteriorMatch } from './interior.js';
import { LimitReached } from './parse.js';

export const NOTHING = 0;
export const ONE_FINAL_NEWLINE = 1;
export const ANYTHING = 2;

// What came before the current position. \b and \B need to know whether it was
// a word character, and ^ needs to know whether it was the start of the string.
const START = 0;
const WORD = 1;
const OTHER = 2;
const LF = 4;
const OTHER_LINE = 8;
// Each distinct one-character lookbehind set gets its own bit from here up: set when the
// character just read is in it. A longer lookbehind (?<=S1 S2 ... Sn) gets one bit per prefix:
// bit j is set when the last j characters read are in S1 ... Sj, so bit n says the whole
// body ends here. The bits stay small: a pattern rarely has more than a few.
const FIRST_BEHIND_BIT = 16;
const MAX_BEHIND_BITS = 24;

export function lineType(code) {
  if (code === 10) return LF;
  return code === 13 || code === 0x2028 || code === 0x2029 ? OTHER_LINE : 0;
}

/** Stands for "the end of the string" wherever a character group is expected. */
export const END = -1;

const CHAR = 0;
const SPLIT = 1;
const ASSERT = 2;
const ACCEPT = 3;

const MAX_NODES = 60000;
const NEWLINE = 0x0a;

/**
 * The characters a comparison needs to tell apart, split into groups. All
 * characters in one group behave identically in every machine built on it.
 */
export class Alphabet {
  /** @param {CharSet[]} sets every set used by the machines that will share this alphabet */
  // Strings are Unicode scalar values (excluding lone surrogates) so both languages measure
  // witness length the same way; legacy --no-u refines astral characters internally.
  constructor(sets, domain = SCALARS) {
    const distinct = [...new Map([...sets, CharSet.of(NEWLINE)].map(set => [set.key(), set])).values()];
    const cuts = new Set(domain.bounds);
    for (const set of distinct) for (const point of set.bounds) cuts.add(point);
    if (cuts.size * distinct.length > 8000000) {
      throw new LimitReached('character alphabet construction exceeds its work budget');
    }
    const groups = partition(distinct, domain);
    const examples = groups.map(exampleOf);
    const order = groups.map((_, k) => k).sort((p, q) => compareFriendliness(examples[p], examples[q]));
    this.groups = order.map((k) => groups[k]);
    this.examples = order.map((k) => examples[k]);
    this.newline = this.groupOf(NEWLINE);
    // Flat lookup table: start of each range and its group, sorted by start.
    const starts = [];
    this.groups.forEach((group, k) => {
      for (const [first] of group.ranges()) starts.push([first, k]);
    });
    starts.sort((x, y) => x[0] - y[0]);
    this.rangeStarts = starts.map((s) => s[0]);
    this.rangeGroups = starts.map((s) => s[1]);
  }

  get size() {
    return this.groups.length;
  }

  /** The group holding a code point, or -1 for lone surrogates. */
  groupOf(codePoint) {
    if (this.rangeStarts === undefined) return this.groups.findIndex((g) => g.has(codePoint));
    let lo = 0;
    let hi = this.rangeStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.rangeStarts[mid] <= codePoint) lo = mid;
      else hi = mid - 1;
    }
    const k = this.rangeGroups[lo];
    return this.groups[k].has(codePoint) ? k : -1;
  }

  /** For each group, 1 if the set contains it. */
  maskOf(set) {
    return Uint8Array.from(this.examples, (c) => (set.has(c) ? 1 : 0));
  }
}

/** Every character set a parsed pattern relies on, for building an Alphabet. */
function rawSetsOf(ast, dialect) {
  const sets = [];
  let boundary = false;
  walk(ast, (node) => {
    if (node.type === 'set') sets.push(node.set);
    if (node.type === 'assert' && (node.kind === 'boundary' || node.kind === 'nonBoundary')) boundary = true;
    if (node.type === 'assert' && node.set) sets.push(node.set);
  });
  if (boundary) sets.push(dialect.wordChars);
  if (hasInteriorMatch(ast, dialect)) sets.push(CharSet.range(0x10000, 0x10ffff));
  if (dialect.config?.multiline) sets.push(CharSet.of(10), CharSet.of(13, 0x2028, 0x2029));
  return sets;
}

const BMP = CharSet.range(0, 0xffff);
const ASTRAL = CharSet.range(0x10000, 0x10ffff);

// The outer search moves by scalar values so a witness length is measured the
// same way for both languages. Refine its alphabet by the membership of each
// UTF-16 half in every set the legacy matcher reads.
function projectUnits(set) {
  const high = set.intersect(CharSet.range(0xd800, 0xdbff));
  const low = set.intersect(CharSet.range(0xdc00, 0xdfff));
  const highRanges = high.ranges().map(([a, b]) => [
    0x10000 + ((a - 0xd800) << 10),
    0x10000 + ((b - 0xd800 + 1) << 10) - 1,
  ]);
  const lowRanges = [];
  if (low.size() === 1024) lowRanges.push([0x10000, 0x10ffff]);
  else {
    const ranges = low.ranges();
    if (ranges.length > 64) throw new LimitReached('a legacy character class has too many surrogate ranges');
    for (let high = 0; high < 1024; high++) {
      const base = 0x10000 + high * 1024;
      for (const [a, b] of ranges) lowRanges.push([base + a - 0xdc00, base + b - 0xdc00]);
    }
  }
  return [set.intersect(BMP), CharSet.fromRanges(highRanges), CharSet.fromRanges(lowRanges)];
}

export function setsOf(ast, dialect) {
  const sets = rawSetsOf(ast, dialect);
  if (!dialect.codeUnits) return sets;
  const unique = [...new Map(sets.map(set => [set.key(), set])).values()];
  // A cap on the alphabet construction protects against adversarial collections
  // of different low-surrogate classes, each repeated over the astral planes.
  let work = 0;
  for (const set of unique) work += set.intersect(CharSet.range(0xdc00, 0xdfff)).ranges().length;
  if (work > 96) throw new LimitReached('too many legacy surrogate-class boundaries');
  return [ASTRAL, ...unique.flatMap(projectUnits).filter(set => !set.isEmpty())];
}

// The same forward and reverse machines operate on a private unit alphabet.
// A transition on an astral scalar performs two unit transitions in the
// appropriate order. No half-surrogate can appear in a returned witness.
export function buildMachine(Type, ast, dialect, alphabet) {
  if (!dialect.codeUnits) return new Type(ast, dialect, alphabet);
  const inner = new Type(ast, dialect, new Alphabet(rawSetsOf(ast, dialect), BMP));
  return new ScalarAdapter(inner, alphabet);
}

class ScalarAdapter {
  constructor(inner, alphabet) {
    this.inner = inner;
    this.alphabet = alphabet;
    this.reverse = inner.reverse;
    this.groups = alphabet.examples.map(code => {
      let units = code <= 0xffff ? [code] : [
        0xd800 + ((code - 0x10000) >> 10),
        0xdc00 + ((code - 0x10000) & 1023),
      ];
      if (this.reverse) units.reverse();
      return units.map(unit => inner.alphabet.groupOf(unit));
    });
  }
  initial() { return this.inner.initial(); }
  key(state) { return this.inner.key(state); }
  acceptsAtEnd(state) { return this.inner.acceptsAtEnd(state); }
  step(state, group) {
    for (const unit of this.groups[group]) state = this.inner.step(state, unit);
    return state;
  }
  matches(text) {
    if (this.reverse) this.inner.work = 0;
    const chars = Array.from(text);
    if (this.reverse) chars.reverse();
    let state = this.initial();
    for (const c of chars) {
      const group = this.alphabet.groupOf(c.codePointAt(0));
      if (group < 0) throw new Error('strings with lone surrogates are outside the scope of this tool');
      state = this.step(state, group);
    }
    return this.acceptsAtEnd(state);
  }
}

function walk(node, visit) {
  visit(node);
  if (node.items) for (const item of node.items) walk(item, visit);
  if (node.item) walk(node.item, visit);
}

export class Machine {
  /**
   * @param {Record<string, any>} ast from parse.js
   * @param {Record<string, any>} dialect from dialects.js
   * @param {Alphabet} alphabet
   */
  constructor(ast, dialect, alphabet) {
    this.alphabet = alphabet;
    this.dialect = dialect;
    this.interior = hasInteriorMatch(ast, dialect);
    this.nodes = [];
    this.expanded = 0;
    this.hasBoundary = false;
    this.wordMask = alphabet.maskOf(dialect.wordChars);
    this.lines = Uint8Array.from(alphabet.examples, lineType);
    this.newline = alphabet.newline;
    this.behind = []; // [{key, bit, mask}] for each distinct lookbehind set
    this.chains = []; // [{masks, bits}] for each sequence of a longer lookbehind
    this.behindBits = 0;
    this.accept = this.add({ kind: ACCEPT });
    this.start = this.compile(ast, this.accept);
    this.cache = new Map();
  }

  add(node) {
    if (this.nodes.length >= MAX_NODES) throw new LimitReached('the pattern expands to too many parts');
    this.nodes.push(node);
    return this.nodes.length - 1;
  }

  // Build back to front: compile(node, next) returns the entry point of `node`,
  // which continues to `next` when it has matched.
  compile(node, next) {
    // Even an empty body can cause billions of visits in nested counted repeats.
    if (++this.expanded > MAX_NODES * 4) throw new LimitReached('too many repeated parts');
    switch (node.type) {
      case 'empty':
        return next;
      case 'set':
        return this.add({ kind: CHAR, mask: this.alphabet.maskOf(node.set), next });
      case 'seq': {
        let entry = next;
        for (let k = node.items.length - 1; k >= 0; k--) entry = this.compile(node.items[k], entry);
        return entry;
      }
      case 'alt':
        return this.add({ kind: SPLIT, out: node.items.map((item) => this.compile(item, next)) });
      case 'group':
        return this.compile(node.item, next);
      case 'assert':
        if (node.kind === 'boundary' || node.kind === 'nonBoundary') this.hasBoundary = true;
        if (node.set) return this.add({ kind: ASSERT, test: node.kind, bit: this.behindBit(node.set), next });
        if (node.seqs) return this.add({ kind: ASSERT, test: node.kind, finals: this.behindChains(node.seqs), next });
        return this.add({ kind: ASSERT, test: node.kind, emptyFails: Boolean(node.emptyFails), next });
      case 'repeat':
        return this.compileRepeat(node, next);
      default:
        throw new Error(`cannot compile ${node.type}`);
    }
  }

  behindBit(set) {
    const key = set.key();
    const known = this.behind.find((b) => b.key === key);
    if (known) return known.bit;
    const bit = this.newBehindBit();
    this.behind.push({ key, bit, mask: this.alphabet.maskOf(set) });
    return bit;
  }

  newBehindBit() {
    if (this.behindBits >= MAX_BEHIND_BITS) {
      throw new LimitReached(`lookbehinds that need more than ${MAX_BEHIND_BITS} characters followed at once`);
    }
    return FIRST_BEHIND_BIT * 2 ** this.behindBits++;
  }

  // One chain per sequence; the bit of its last set says the sequence ends here. An empty
  // sequence always ends here, written as bit 0.
  behindChains(seqs) {
    return seqs.map((seq) => {
      if (seq.length === 0) return 0;
      const chain = { masks: seq.map((set) => this.alphabet.maskOf(set)), bits: seq.map(() => this.newBehindBit()) };
      this.chains.push(chain);
      return chain.bits[seq.length - 1];
    });
  }

  compileRepeat({ item, min, max }, next) {
    let entry;
    if (max === Infinity) {
      // A loop: try the item again, or move on.
      const loop = this.add({ kind: SPLIT, out: [] });
      this.nodes[loop].out = [this.compile(item, loop), next];
      entry = loop;
    } else {
      // Optional copies: each one may stop and jump straight to `next`.
      entry = next;
      for (let k = 0; k < max - min; k++) {
        const body = this.compile(item, entry);
        entry = this.add({ kind: SPLIT, out: [body, next] });
      }
    }
    for (let k = 0; k < min; k++) entry = this.compile(item, entry);
    return entry;
  }

  initial() {
    return { matched: false, prev: START, places: new Map() };
  }

  /**
   * Everywhere the machine can get to without reading a character, given what
   * came before and what comes next (a group, or END).
   */
  closure(state, next) {
    const best = new Map();
    const stack = [];
    const push = (id, note) => {
      const known = best.get(id);
      if (known !== undefined && known >= note) return;
      best.set(id, note);
      stack.push(id);
    };
    const atEnd = next === END;
    for (const [id, note] of state.places) {
      // Drop places whose note forbids what comes next.
      if (note === ANYTHING || atEnd || (note === ONE_FINAL_NEWLINE && next === this.newline)) push(id, note);
    }
    // re.search and .test() try a new match at every position.
    push(this.start, ANYTHING);

    while (stack.length) {
      const id = stack.pop();
      const note = best.get(id);
      const node = this.nodes[id];
      if (node.kind === SPLIT) {
        for (const out of node.out) push(out, note);
      } else if (node.kind === ASSERT && this.passes(node, state.prev, next)) {
        // Python's $ before a final newline lets the match continue, but only
        // if that newline turns out to be the last character.
        const after = node.test === 'endOrFinalNewline' && !atEnd ? Math.min(note, ONE_FINAL_NEWLINE) : note;
        push(node.next, after);
      }
    }
    return best;
  }

  passes(node, prev, next) {
    switch (node.test) {
      case 'start':
        return prev === START;
      case 'startLinePy': return prev === START || Boolean(prev & LF);
      case 'startLineJS': return prev === START || Boolean(prev & (LF | OTHER_LINE));
      case 'endLinePy': return next === END || this.lines[next] === LF;
      case 'endLineJS': return next === END || Boolean(this.lines[next]);
      case 'end':
        return next === END;
      case 'endOrFinalNewline':
        return next === END || next === this.newline;
      case 'boundary':
        return Boolean(prev & WORD) !== this.isWord(next);
      case 'nonBoundary':
        // Python 3.12 and 3.13: \B fails when the whole string is empty.
        if (node.emptyFails && prev === START && next === END) return false;
        return Boolean(prev & WORD) === this.isWord(next);
      // One-character lookbehind: at the start there is no character before, so (?<=X) fails
      // and (?<!X) passes.
      case 'after': return prev !== START && Boolean(prev & node.bit);
      case 'notAfter': return prev === START || !(prev & node.bit);
      // A longer lookbehind: one of its sequences ended with the character just read.
      case 'afterSeq': return node.finals.some((bit) => bit === 0 || Boolean(prev & bit));
      case 'notAfterSeq': return !node.finals.some((bit) => bit === 0 || Boolean(prev & bit));
      default:
        throw new Error(`unknown assertion ${node.test}`);
    }
  }

  isWord(group) {
    return group !== END && this.wordMask[group] === 1;
  }

  /** The state after reading one character from `group`. */
  step(state, group) {
    if (state.matched) return state;
    if (this.interior && this.alphabet.examples[group] >= 0x10000) return MATCHED;
    const reach = this.closure(state, group);
    const acceptNote = reach.get(this.accept);
    // A finished match with nothing to restrict it: the search has succeeded,
    // whatever the rest of the string is.
    if (acceptNote === ANYTHING) return MATCHED;
    const places = new Map();
    const add = (id, note) => {
      const known = places.get(id);
      if (known === undefined || note > known) places.set(id, note);
    };
    for (const [id, note] of reach) {
      const node = this.nodes[id];
      if (node.kind !== CHAR || !node.mask[group]) continue;
      if (note === ANYTHING) add(node.next, ANYTHING);
      else if (note === ONE_FINAL_NEWLINE && group === this.newline) add(node.next, NOTHING);
    }
    // A match that ended just before a final newline: it counts only if the
    // string ends right after that newline.
    if (acceptNote === ONE_FINAL_NEWLINE && group === this.newline) add(this.accept, NOTHING);
    const kind = this.hasBoundary && this.wordMask[group] ? WORD : OTHER;
    let prev = kind | (this.dialect.config?.multiline ? this.lines[group] : 0);
    for (const { bit, mask } of this.behind) if (mask[group]) prev |= bit;
    for (const { masks, bits } of this.chains) {
      if (masks[0][group]) prev |= bits[0];
      for (let j = 1; j < bits.length; j++) if ((state.prev & bits[j - 1]) && masks[j][group]) prev |= bits[j];
    }
    return { matched: false, prev, places };
  }

  /** Does the string read so far contain a match? */
  acceptsAtEnd(state) {
    return state.matched || this.closure(state, END).has(this.accept);
  }

  key(state) {
    if (state.matched) return 'M';
    const parts = [];
    for (const [id, note] of state.places) parts.push(id * 3 + note);
    parts.sort((p, q) => p - q);
    return `${state.prev}|${parts.join(',')}`;
  }

  /** Run the machine on a real string. Used by the tests and the live checks. */
  matches(text) {
    let state = this.initial();
    for (const c of text) {
      const group = this.alphabet.groupOf(c.codePointAt(0));
      if (group < 0) throw new Error('strings with lone surrogates are outside the scope of this tool');
      state = this.cachedStep(state, group);
    }
    return this.acceptsAtEnd(state);
  }

  cachedStep(state, group) {
    const key = this.key(state);
    let row = this.cache.get(key);
    if (!row) {
      row = new Map();
      if (this.cache.size > 20000) this.cache.clear();
      this.cache.set(key, row);
    }
    let after = row.get(group);
    if (!after) {
      after = this.step(state, group);
      row.set(group, after);
    }
    return after;
  }
}

const MATCHED = Object.freeze({ matched: true, prev: OTHER, places: new Map() });
