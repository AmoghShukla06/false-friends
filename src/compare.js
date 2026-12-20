// Walks two machines side by side over every possible string, shortest first.
//
// Each step reads one character group. A pair of machine states stands for every
// string that leads to it, so once no new pairs appear, every string has been
// covered: that is a proof the two machines accept exactly the same strings.
// The first pair where one machine accepts and the other doesn't gives the
// shortest string that splits them. Groups are tried friendliest first, so among
// strings of the same length the tool shows the most readable one.

export const DEFAULT_SEARCH_LIMITS = {
  states: 25000,
  milliseconds: 2000,
};

// Searches for extras, such as a string the other way round, can only end by
// covering every state when there is none. They get a smaller budget, so the
// answer stays quick; a verdict or a proof never uses it.
export const EXTRA_STATES = 4096;

/** Limits for a search whose answer is an extra, not a verdict or a proof. */
export function extraLimits(limits) {
  return { ...limits, states: Math.min(limits.states, EXTRA_STATES) };
}

/**
 * @param {import('./machine.js').Machine} a
 * @param {import('./machine.js').Machine} b built on the same Alphabet as `a`
 * @param {'a' | 'b'} [only] stop only at a string accepted by this machine and not the other
 * @returns {{verdict: 'same', states: number}
 *   | {verdict: 'different', groups: number[], acceptedBy: 'a' | 'b', states: number}
 *   | {verdict: 'undecided', checkedLength: number, reason: string, states: number}}
 */
export function compareMachines(a, b, limits = DEFAULT_SEARCH_LIMITS, only = undefined) {
  if (a.alphabet !== b.alphabet) throw new Error('both machines must share one alphabet');
  const groupCount = a.alphabet.size;
  const started = Date.now();
  // A machine state turns up in many pairs: work out each of its steps once.
  const nextA = stepper(a);
  const nextB = stepper(b);
  const sa = a.initial();
  const sb = b.initial();
  const first = { sa, sb, ka: a.key(sa), kb: b.key(sb), parent: null, group: -1, depth: 0 };
  const queue = [first];
  const seen = new Set([`${first.ka}#${first.kb}`]);

  // Breadth-first order (FIFO queue) guarantees the first disagreement popped is
  // a shortest distinguishing string, counted in alphabet steps (code points).
  for (let head = 0; head < queue.length; head++) {
    const entry = queue[head];
    if ((head & 15) === 0 && Date.now() - started > limits.milliseconds) {
      const reason = `more than ${limits.milliseconds / 1000} seconds`;
      return { verdict: 'undecided', checkedLength: entry.depth - 1, reason, states: seen.size };
    }
    const acceptsA = a.acceptsAtEnd(entry.sa);
    const acceptsB = b.acceptsAtEnd(entry.sb);
    if (acceptsA !== acceptsB && (only === undefined || (only === 'a') === acceptsA)) {
      return { verdict: 'different', groups: pathTo(entry), acceptedBy: acceptsA ? 'a' : 'b', states: seen.size };
    }
    // Both have found a match that no later character can undo.
    if (entry.sa.matched && entry.sb.matched) continue;

    const rowA = nextA(entry.sa, entry.ka);
    const rowB = nextB(entry.sb, entry.kb);
    for (let group = 0; group < groupCount; group++) {
      const na = rowA(group);
      const nb = rowB(group);
      const k = `${na.k}#${nb.k}`;
      if (seen.has(k)) continue;
      if (seen.size >= limits.states) {
        const reason = `more than ${limits.states.toLocaleString('en')} states`;
        return { verdict: 'undecided', checkedLength: entry.depth - 1, reason, states: seen.size };
      }
      seen.add(k);
      queue.push({ sa: na.s, sb: nb.s, ka: na.k, kb: nb.k, parent: entry, group, depth: entry.depth + 1 });
    }
  }
  return { verdict: 'same', states: seen.size };
}

/**
 * Breadth-first product walk over four machines sharing one Alphabet.
 * Stops at the shortest string where predicate(accepts[0..3]) is true.
 * @returns {{verdict: 'found', groups: number[], bits: boolean[], states: number}
 *   | {verdict: 'none', states: number}
 *   | {verdict: 'undecided', checkedLength: number, reason: string, states: number}}
 */
export function compareFour(machines, predicate, limits = DEFAULT_SEARCH_LIMITS) {
  const [m0, m1, m2, m3] = machines;
  if (m1.alphabet !== m0.alphabet || m2.alphabet !== m0.alphabet || m3.alphabet !== m0.alphabet) {
    throw new Error('all four machines must share one alphabet');
  }
  const groupCount = m0.alphabet.size;
  const started = Date.now();
  const steppers = machines.map(stepper);
  const s = machines.map((m) => m.initial());
  const k = machines.map((m, i) => m.key(s[i]));
  const first = { s, k, parent: null, group: -1, depth: 0 };
  const queue = [first];
  const seen = new Set([k.join('#')]);

  for (let head = 0; head < queue.length; head++) {
    const entry = queue[head];
    if ((head & 15) === 0 && Date.now() - started > limits.milliseconds) {
      const reason = `more than ${limits.milliseconds / 1000} seconds`;
      return { verdict: 'undecided', checkedLength: entry.depth - 1, reason, states: seen.size };
    }
    const bits = machines.map((m, i) => m.acceptsAtEnd(entry.s[i]));
    if (predicate(bits)) {
      return { verdict: 'found', groups: pathTo(entry), bits, states: seen.size };
    }
    if (entry.s.every((st) => st.matched)) continue;

    const rows = steppers.map((fn, i) => fn(entry.s[i], entry.k[i]));
    for (let group = 0; group < groupCount; group++) {
      const next = rows.map((row) => row(group));
      const keyStr = next.map((n) => n.k).join('#');
      if (seen.has(keyStr)) continue;
      if (seen.size >= limits.states) {
        const reason = `more than ${limits.states.toLocaleString('en')} states`;
        return { verdict: 'undecided', checkedLength: entry.depth - 1, reason, states: seen.size };
      }
      seen.add(keyStr);
      queue.push({
        s: next.map((n) => n.s),
        k: next.map((n) => n.k),
        parent: entry,
        group,
        depth: entry.depth + 1,
      });
    }
  }
  return { verdict: 'none', states: seen.size };
}

function key(a, b, sa, sb) {
  return `${a.key(sa)}#${b.key(sb)}`;
}

/** Steps of one machine, each worked out once per state and group. */
function stepper(machine) {
  const rows = new Map();
  return (state, stateKey) => {
    let row = rows.get(stateKey);
    if (!row) rows.set(stateKey, (row = []));
    return (group) => {
      if (!row[group]) {
        const s = machine.step(state, group);
        row[group] = { s, k: machine.key(s) };
      }
      return row[group];
    };
  };
}

function pathTo(entry) {
  const groups = [];
  for (let e = entry; e.parent; e = e.parent) groups.push(e.group);
  return groups.reverse();
}

/** Two parsed patterns that are identical piece by piece behave identically. */
export function sameReading(x, y) {
  const a = normalize(x);
  const b = normalize(y);
  return equalNodes(a, b);
}

// Remove what can't change the answer: group brackets, captures and laziness.
function normalize(node) {
  switch (node.type) {
    case 'group':
      return normalize(node.item);
    case 'seq': {
      const items = [];
      for (const item of node.items.map(normalize)) {
        if (item.type === 'seq') items.push(...item.items);
        else if (item.type !== 'empty') items.push(item);
      }
      if (items.length === 0) return { type: 'empty' };
      return items.length === 1 ? items[0] : { type: 'seq', items };
    }
    case 'alt':
      return { type: 'alt', items: node.items.map(normalize) };
    case 'look':
      return { type: 'look', negate: node.negate, item: normalize(node.item) };
    case 'repeat':
      return { type: 'repeat', item: normalize(node.item), min: node.min, max: node.max };
    default:
      return node;
  }
}

function equalNodes(a, b) {
  if (a.type !== b.type) return false;
  switch (a.type) {
    case 'empty':
      return true;
    case 'set':
      return a.set.equals(b.set);
    case 'seq':
    case 'alt':
      return a.items.length === b.items.length && a.items.every((item, k) => equalNodes(item, b.items[k]));
    case 'look':
      return a.negate === b.negate && equalNodes(a.item, b.item);
    case 'repeat':
      return a.min === b.min && a.max === b.max && equalNodes(a.item, b.item);
    case 'assert':
      if (a.kind !== b.kind) return false;
      if (a.kind === 'boundary' || a.kind === 'nonBoundary') {
        return a.wordChars.equals(b.wordChars) && Boolean(a.emptyFails) === Boolean(b.emptyFails);
      }
      // A one-character lookbehind is equal only if it looks for the same characters.
      if (a.set || b.set) return Boolean(a.set && b.set) && a.set.equals(b.set);
      // A longer one only if it has the same sequences of characters, in the same order.
      if (a.seqs || b.seqs) {
        return Boolean(a.seqs && b.seqs) && a.seqs.length === b.seqs.length && a.seqs.every((seq, k) =>
          seq.length === b.seqs[k].length && seq.every((set, j) => set.equals(b.seqs[k][j])));
      }
      return true;
    default:
      return false;
  }
}

/**
 * Strings built from the pattern, for checking a SAME verdict in the real engines.
 * First the shortest string that reaches each distinct pair of machine states,
 * then random strings of up to 12 characters drawn from random members of each
 * character group, which also tests that a group's characters really behave alike.
 * The random part uses a fixed seed, so the same pattern always gets the same strings.
 */
export function sampleStrings(a, b, count = 500, seed = 1) {
  const alphabet = a.alphabet;
  const groupCount = alphabet.size;
  const out = [];
  const queue = [{ sa: a.initial(), sb: b.initial(), path: [] }];
  const seen = new Set([key(a, b, queue[0].sa, queue[0].sb)]);
  for (let head = 0; head < queue.length && out.length < count / 2; head++) {
    const { sa, sb, path } = queue[head];
    out.push(String.fromCodePoint(...(a.reverse ? path.slice().reverse() : path).map((g) => alphabet.examples[g])));
    if (queue.length >= count) continue;
    for (let group = 0; group < groupCount; group++) {
      const na = a.step(sa, group);
      const nb = b.step(sb, group);
      const k = key(a, b, na, nb);
      if (seen.has(k)) continue;
      seen.add(k);
      queue.push({ sa: na, sb: nb, path: [...path, group] });
    }
  }
  const random = seededRandom(seed);
  const pick = (n) => Math.floor(random() * n);
  while (out.length < count) {
    const length = 1 + pick(12);
    let text = '';
    for (let k = 0; k < length; k++) {
      const ranges = alphabet.groups[pick(groupCount)].ranges();
      const [first, last] = ranges[pick(ranges.length)];
      text += String.fromCodePoint(first + pick(last - first + 1));
    }
    out.push(text);
  }
  return out;
}

// Mulberry32: a tiny generator with a fixed seed, so tests and samples repeat exactly.
function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
