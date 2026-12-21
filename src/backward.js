// Right-to-left search. Each vertex asks whether the rest of a pattern can
// match HERE. A lookahead has its own graph and shares the same input cursor.
// Its answer is final before its parent runs, even for negative lookaheads.
// Why this second direction exists: walking right to left independently cross-checks the
// forward walk, and because the suffix is already known it settles nested lookaheads.
import { hasInteriorMatch } from './interior.js';
import { Machine, lineType, buildMachine } from './machine.js';
import { LimitReached } from './parse.js';

export function hasLook(node) {
  return node.type === 'look' || !!node.items?.some(hasLook) || !!(node.item && hasLook(node.item));
}

/** A lookbehind longer than one character, which only the left-to-right machine reads. */
export function hasLongBehind(node) {
  return node.kind === 'afterSeq' || node.kind === 'notAfterSeq'
    || !!node.items?.some(hasLongBehind) || !!(node.item && hasLongBehind(node.item));
}

export function matcher(ast, dialect, alphabet) {
  const Type = hasLook(ast) ? Backward : Machine;
  return buildMachine(Type, ast, dialect, alphabet);
}

export class Backward {
  constructor(ast, dialect, alphabet) {
    // Read right to left, the characters a long lookbehind needs have not been read yet.
    if (hasLongBehind(ast)) throw new LimitReached('a lookbehind longer than one character is read only left to right');
    this.alphabet = alphabet;
    this.reverse = true;
    this.interior = hasInteriorMatch(ast, dialect);
    this.word = alphabet.maskOf(dialect.wordChars);
    this.lines = Uint8Array.from(alphabet.examples, lineType);
    this.multiline = dialect.config?.multiline;
    this.graphs = [];
    this.size = 0;
    // Which groups each character set accepts, worked out once per set.
    this.masks = new Map();
    this.main = this.graph(ast);
    this.work = 0;
    // Edges looked at, for the search's work meter (see compare.js).
    this.edges = 0;
    // resolve() marks vertices with a fresh number instead of building sets.
    this.stamp = 0;
  }

  // Edges point back to possible predecessors. Each graph has a separate
  // accepting vertex, so a lookahead cannot consume part of its parent.
  graph(ast) {
    const graph = {};
    const vertex = () => {
      if (++this.size > 12000) throw new LimitReached('reverse graph too large');
      const v = { id: this.size, incoming: [], graph, yes: 0, seed: 0 };
      return v;
    };
    const edge = (from, to, test) => to.incoming.push({ from, test });
    const build = (node, from, to) => {
      switch (node.type) {
        case 'empty': return edge(from, to);
        case 'group': return build(node.item, from, to);
        case 'assert': return edge(from, to, node);
        case 'set': return edge(from, to, { type: 'set', mask: this.maskFor(node.set) });
        case 'look': return edge(from, to, { ...node, graph: this.graph(node.item) });
        case 'alt':
          for (const item of node.items) build(item, from, to);
          return;
        case 'seq':
          for (const item of node.items) {
            const next = vertex();
            build(item, from, next);
            from = next;
          }
          return edge(from, to);
        case 'repeat': {
          for (let i = 0; i < node.min; i++) {
            const next = vertex();
            build(node.item, from, next);
            from = next;
          }
          edge(from, to);
          if (node.max === Infinity) {
            // Isolate the loop from sibling alternatives sharing 'from'.
            const loop = vertex();
            edge(from, loop);
            build(node.item, loop, loop);
            edge(loop, to);
          } else {
            for (let i = node.min; i < node.max; i++) {
              const next = vertex();
              build(node.item, from, next);
              edge(next, to);
              from = next;
            }
          }
          return;
        }
        default: throw new Error('Unknown reverse node ' + node.type);
      }
    };
    const start = vertex();
    const end = vertex();
    build(ast, start, end);
    Object.assign(graph, { start, end });
    this.graphs.push(graph);
    return graph;
  }

  maskFor(set) {
    if (!this.masks.has(set)) this.masks.set(set, this.alphabet.maskOf(set));
    return this.masks.get(set);
  }

  initial() {
    return { matched: false, seeds: [], empty: true, finalLF: false, line: 0, word: false };
  }

  key(s) {
    if (s.matched) return 'M';
    return [Number(s.empty), Number(s.finalLF), Number(s.word), s.line, ...s.seeds.map((v) => v.id)].join(',');
  }

  // 'left' is the character about to be prepended, or -1 at the true
  // beginning. Nothing to the left of that character can affect this cursor.
  resolve(s, left) {
    if ((this.work += this.size) > 30000000) throw new LimitReached('reverse search work limit');
    const stamp = ++this.stamp;
    const first = left === -1;
    const boundary = Boolean(this.word[left]) !== s.word;
    for (const v of s.seeds) v.yes = stamp;
    const seeds = [];
    const passes = (test) => {
      if (!test) return true;
      if (test.type === 'look') return (test.graph.start.yes === stamp) !== test.negate;
      switch (test.kind) {
        case 'start': return first;
        case 'startLinePy': return first || this.lines[left] === 4;
        case 'startLineJS': return first || Boolean(this.lines[left]);
        case 'endLinePy': return s.empty || s.line === 4;
        case 'endLineJS': return s.empty || Boolean(s.line);
        case 'end': return s.empty;
        case 'endOrFinalNewline': return s.empty || s.finalLF;
        case 'boundary': return boundary;
        case 'nonBoundary': return !boundary && !(first && s.empty && test.emptyFails);
        // One-character lookbehind: the character to the left is known here.
        case 'after': return !first && this.maskFor(test.set)[left] === 1;
        case 'notAfter': return first || this.maskFor(test.set)[left] !== 1;
        default: throw new Error('Unknown reverse assertion ' + test.kind);
      }
    };
    // Least fixed point. Only successful positions enter the stack, once
    // each, so nullable loops terminate without assuming a match. Inner
    // lookaheads come first in this.graphs, so each is settled before its parent asks.
    for (const graph of this.graphs) {
      const stack = [graph.end, ...(s.byGraph?.get(graph) ?? [])];
      graph.end.yes = stamp;
      while (stack.length) {
        const { incoming } = stack.pop();
        this.edges += incoming.length;
        for (const { from, test } of incoming) {
          if (test?.type === 'set') {
            if (!first && test.mask[left] && from.seed !== stamp) {
              from.seed = stamp;
              seeds.push(from);
            }
          } else if (from.yes !== stamp && passes(test)) {
            from.yes = stamp;
            stack.push(from);
          }
        }
      }
    }
    return { seeds, found: this.main.start.yes === stamp };
  }

  step(s, group) {
    // A match found inside the suffix stays found whatever is put before it,
    // so every such state is the same state.
    if (s.matched) return s;
    if (this.interior && this.alphabet.examples[group] >= 0x10000) return MATCHED;
    const result = this.resolve(s, group);
    if (result.found) return MATCHED;
    const seeds = result.seeds.sort((a, b) => a.id - b.id);
    const byGraph = new Map();
    for (const v of seeds) {
      if (!byGraph.has(v.graph)) byGraph.set(v.graph, []);
      byGraph.get(v.graph).push(v);
    }
    return { matched: false, seeds, byGraph, empty: false,
      finalLF: s.empty && group === this.alphabet.newline,
      line: this.multiline ? this.lines[group] : 0,
      word: Boolean(this.word[group]) };
  }

  acceptsAtEnd(s) {
    return s.matched || this.resolve(s, -1).found;
  }

  matches(text) {
    this.work = 0;
    let s = this.initial();
    for (const c of Array.from(text).reverse()) {
      const group = this.alphabet.groupOf(c.codePointAt(0));
      // The same guard as Machine.matches: the model covers Unicode scalar values only.
      if (group < 0) throw new Error('strings with lone surrogates are outside the scope of this tool');
      s = this.step(s, group);
    }
    return this.acceptsAtEnd(s);
  }
}

const MATCHED = Object.freeze({ matched: true, seeds: [], empty: false, finalLF: false, line: 0, word: false });
