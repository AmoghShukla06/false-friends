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

/**
 * @param {import('./machine.js').Machine} a
 * @param {import('./machine.js').Machine} b built on the same Alphabet as `a`
 * @returns {{verdict: 'same', states: number}
 *   | {verdict: 'different', groups: number[], acceptedBy: 'a' | 'b', states: number}
 *   | {verdict: 'undecided', checkedLength: number, reason: string, states: number}}
 */
export function compareMachines(a, b, limits = DEFAULT_SEARCH_LIMITS) {
  if (a.alphabet !== b.alphabet) throw new Error('both machines must share one alphabet');
  const groupCount = a.alphabet.size;
  const started = Date.now();
  const first = { sa: a.initial(), sb: b.initial(), parent: null, group: -1, depth: 0 };
  const queue = [first];
  const seen = new Set([key(a, b, first.sa, first.sb)]);

  for (let head = 0; head < queue.length; head++) {
    const entry = queue[head];
    if ((head & 15) === 0 && Date.now() - started > limits.milliseconds) {
      return { verdict: 'undecided', checkedLength: entry.depth - 1, reason: `more than ${limits.milliseconds / 1000} seconds`, states: seen.size };
    }
    const acceptsA = a.acceptsAtEnd(entry.sa);
    const acceptsB = b.acceptsAtEnd(entry.sb);
    if (acceptsA !== acceptsB) {
      return { verdict: 'different', groups: pathTo(entry), acceptedBy: acceptsA ? 'a' : 'b', states: seen.size };
    }
    // Both have found a match that no later character can undo.
    if (entry.sa.matched && entry.sb.matched) continue;

    for (let group = 0; group < groupCount; group++) {
      const sa = a.step(entry.sa, group);
      const sb = b.step(entry.sb, group);
      const k = key(a, b, sa, sb);
      if (seen.has(k)) continue;
      if (seen.size >= limits.states) {
        const reason = `more than ${limits.states.toLocaleString('en')} states`;
        return { verdict: 'undecided', checkedLength: entry.depth - 1, reason, states: seen.size };
      }
      seen.add(k);
      queue.push({ sa, sb, parent: entry, group, depth: entry.depth + 1 });
    }
  }
  return { verdict: 'same', states: seen.size };
}

function key(a, b, sa, sb) {
  return `${a.key(sa)}#${b.key(sb)}`;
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
    case 'repeat':
      return a.min === b.min && a.max === b.max && equalNodes(a.item, b.item);
    case 'assert':
      if (a.kind !== b.kind) return false;
      if (a.kind === 'boundary' || a.kind === 'nonBoundary') {
        return a.wordChars.equals(b.wordChars) && Boolean(a.emptyFails) === Boolean(b.emptyFails);
      }
      return true;
    default:
      return false;
  }
}
