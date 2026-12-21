// Every runtime at once: JavaScript and each supported Python, side by side.
//
// One walk over all the readings together, shortest strings first. Each step
// reads one character group; each tuple of machine states stands for every
// string that leads to it. At each tuple, the runtimes that accept form a
// pattern of yes and no answers, a "behaviour". The first string to reach a
// behaviour is the shortest string with that behaviour. Unlike the pairwise
// walk, this one does not stop at the first difference: only once no new tuples
// appear is the list of behaviours known to be complete.
//
// From a complete list, the fewest inputs that tell every differing pair of
// runtimes apart is a small exact search: at most 2^5 behaviours and 10 pairs.
//
// Runtimes that read the pattern identically are walked once and share answers,
// so the usual case (3.12 and 3.13 reading alike) costs nothing extra.

import { normalizeOptions, anchorMode, jsFlags } from './options.js';
import { parse, PatternError, Unsupported, LimitReached } from './parse.js';
import { python, javascript, availablePythonVersions } from './dialects.js';
import { Alphabet, Machine, setsOf, buildMachine } from './machine.js';
import { Backward, hasLook } from './backward.js';
import { DEFAULT_SEARCH_LIMITS, sameReading, stepper, innerWork, workReason } from './compare.js';
import { hasInteriorMatch } from './interior.js';
import { compareReadings } from './analyze.js';

/** Runtimes in a fixed order: JavaScript first, then Python oldest to newest. */
export function runtimeList() {
  return [
    { id: 'javascript', label: 'JavaScript' },
    ...[...availablePythonVersions()].reverse().map((version) => ({ id: version, label: `Python ${version}` })),
  ];
}

/**
 * @returns {{
 *   pattern: string, options: Record<string, any>,
 *   runtimes: {id: string, label: string, status: string, error?: string}[],
 *   status: 'complete' | 'partial' | 'wont-load' | 'not-supported' | 'undecided' | 'error',
 *   behaviours: {answers: boolean[], witness: string}[],
 *   pairs: {a: number, b: number, differ: boolean | null}[],
 *   tests: number[], fewest: boolean, reason?: string, states?: number, method?: string,
 * }}
 *   behaviours lists every yes/no pattern some string gives, each with its
 *   shortest string; tests indexes into it. fewest is true only when the walk
 *   finished, so the list of behaviours is complete.
 */
export function runtimeMap(pattern, options = {}) {
  const runtimes = runtimeList();
  let config;
  try {
    config = normalizeOptions(options);
  } catch (error) {
    return failed(pattern, options, runtimes, 'wont-load', /** @type {Error} */ (error).message);
  }
  const limits = { ...DEFAULT_SEARCH_LIMITS, ...options.limits };
  const base = { pattern, options: config };

  // Read the pattern once per runtime.
  const readings = runtimes.map((runtime) => {
    const dialect = runtime.id === 'javascript' ? javascript(config) : python(runtime.id, config);
    const reading = read(pattern, dialect);
    if (reading.status === 'ok' && dialect.lang === 'python') reading.ast = anchorMode(reading.ast, config.mode);
    if (reading.status === 'ok' && dialect.lang === 'javascript') {
      // JavaScript's own engine has the last word on whether it loads.
      try {
        new RegExp(pattern, jsFlags(config));
      } catch (error) {
        return { status: 'error', message: /** @type {Error} */ (error).message, dialect };
      }
    }
    return { ...reading, dialect };
  });
  const shown = runtimes.map((runtime, k) => ({
    ...runtime, status: readings[k].status, ...(readings[k].message ? { error: readings[k].message } : {}),
  }));
  const nothing = { runtimes: shown, behaviours: [], pairs: [], tests: [], fewest: false };
  for (const status of ['error', 'unsupported', 'limit']) {
    const k = readings.findIndex((r) => r.status === status);
    if (k < 0) continue;
    const verdict = { error: 'wont-load', unsupported: 'not-supported', limit: 'undecided' }[status];
    const reading = /** @type {Record<string, any>} */ (readings[k]);
    return { ...base, ...nothing, status: verdict, reason: reading.feature ?? reading.message };
  }

  // Runtimes that read the pattern identically share one machine.
  const groupOf = [];
  const distinct = [];
  readings.forEach((reading, k) => {
    const same = distinct.findIndex((d) => identical(readings[d], reading));
    if (same >= 0) groupOf[k] = same;
    else {
      groupOf[k] = distinct.length;
      distinct.push(k);
    }
  });

  let walk;
  try {
    walk = walkTogether(distinct.map((k) => readings[k]), limits);
  } catch (error) {
    if (error instanceof LimitReached) return { ...base, ...nothing, status: 'undecided', reason: error.message };
    throw error;
  }
  const behaviours = walk.behaviours.map(({ answers, witness }) => ({
    answers: runtimes.map((_, k) => answers[groupOf[k]]), witness,
  }));
  const pairs = pairsOf(runtimes.length, behaviours, walk.complete);
  const tests = fewestTests(runtimes.length, behaviours);
  const result = {
    ...base,
    runtimes: shown,
    status: walk.complete ? /** @type {const} */ ('complete') : /** @type {const} */ ('partial'),
    behaviours, pairs, tests, fewest: walk.complete, states: walk.states, method: walk.method,
    ...(walk.complete ? {} : { reason: walk.reason }),
  };
  const contradiction = crossCheck(result, readings, limits);
  if (contradiction) return { ...result, status: 'error', reason: contradiction, tests: [], fewest: false };
  return result;
}

function failed(pattern, options, runtimes, status, reason) {
  return { pattern, options, runtimes, status, reason, behaviours: [], pairs: [], tests: [], fewest: false };
}

function read(pattern, dialect) {
  try {
    return { status: 'ok', ast: parse(pattern, dialect).ast };
  } catch (error) {
    if (error instanceof PatternError) return { status: 'error', message: error.message };
    if (error instanceof Unsupported) return { status: 'unsupported', feature: error.feature };
    if (error instanceof LimitReached) return { status: 'limit', message: error.message };
    throw error;
  }
}

// The same test the pairwise comparison uses for its identical-reading shortcut.
function identical(x, y) {
  return Boolean(x.dialect.codeUnits) === Boolean(y.dialect.codeUnits)
    && sameReading(x.ast, y.ast)
    && hasInteriorMatch(x.ast, x.dialect) === hasInteriorMatch(y.ast, y.dialect);
}

/**
 * Walk machines for several readings together, recording the shortest string
 * for each pattern of answers. Lookaheads need the right-to-left machines, and
 * then every reading uses them, so one walk serves all.
 */
function walkTogether(readings, limits) {
  const alphabet = new Alphabet(readings.flatMap((r) => setsOf(r.ast, r.dialect)));
  const backward = readings.some((r) => hasLook(r.ast));
  const Type = backward ? Backward : Machine;
  const machines = readings.map((r) => buildMachine(Type, r.ast, r.dialect, alphabet));
  const meter = { work: 0 };
  const steps = machines.map((m) => stepper(m, meter));

  const states = machines.map((m) => m.initial());
  const keys = states.map((s, k) => machines[k].key(s));
  /** @type {{states: any[], keys: any[], parent: any, group: number}[]} */
  const queue = [{ states, keys, parent: null, group: -1 }];
  const seen = new Set([keys.join('#')]);
  const firstFor = new Map();
  let complete = true;
  let reason;

  for (let head = 0; head < queue.length; head++) {
    const entry = queue[head];
    if (meter.work > limits.work) {
      complete = false;
      reason = workReason(limits);
      break;
    }
    const before = machines.reduce((sum, m) => sum + innerWork(m), 0);
    const answers = entry.states.map((s, k) => machines[k].acceptsAtEnd(s));
    meter.work += machines.reduce((sum, m) => sum + innerWork(m), 0) - before;
    for (const k of entry.keys) meter.work += k.length;
    const signature = answers.map(Number).join('');
    if (!firstFor.has(signature)) firstFor.set(signature, { answers, entry });
    // Every runtime has found a match no later character can undo.
    if (entry.states.every((s) => s.matched)) continue;

    const rows = entry.states.map((s, k) => steps[k](s, entry.keys[k]));
    for (let group = 0; group < alphabet.size && complete; group++) {
      const next = rows.map((row) => row(group));
      const key = next.map((n) => n.k).join('#');
      meter.work += 1 + key.length;
      if (seen.has(key)) continue;
      if (seen.size >= limits.states) {
        complete = false;
        reason = `more than ${limits.states.toLocaleString('en')} states`;
        break;
      }
      seen.add(key);
      queue.push({ states: next.map((n) => n.s), keys: next.map((n) => n.k), parent: entry, group });
    }
    if (!complete) break;
  }

  const behaviours = [...firstFor.values()].map(({ answers, entry }) => {
    const groups = [];
    for (let e = entry; e.parent; e = e.parent) groups.push(e.group);
    if (!backward) groups.reverse();
    return { answers, witness: groups.map((g) => String.fromCodePoint(alphabet.examples[g])).join('') };
  });
  // Shortest first, then in a fixed order, so the output is the same every run.
  behaviours.sort((x, y) => Array.from(x.witness).length - Array.from(y.witness).length
    || order(x.answers) - order(y.answers));
  return { behaviours, complete, reason, states: seen.size, method: backward ? 'backward' : 'forward' };
}

function order(answers) {
  return answers.reduce((n, yes) => n * 2 + (yes ? 1 : 0), 0);
}


/** Every pair of runtimes, and whether some string gives them different answers. */
export function pairsOf(count, behaviours, complete = true) {
  const pairs = [];
  for (let a = 0; a < count; a++) {
    for (let b = a + 1; b < count; b++) {
      const differ = behaviours.some((x) => x.answers[a] !== x.answers[b]);
      // Without a complete walk, "no difference found" proves nothing.
      pairs.push({ a, b, differ: differ ? true : complete ? false : null });
    }
  }
  return pairs;
}

/** The pairs of runtimes one behaviour tells apart, as bits in pair order. */
export function pairBits(count, answers) {
  let bits = 0;
  let index = 0;
  for (let a = 0; a < count; a++) {
    for (let b = a + 1; b < count; b++, index++) if (answers[a] !== answers[b]) bits |= 1 << index;
  }
  return bits;
}

/**
 * The fewest behaviours whose strings, as tests, tell apart every pair of
 * runtimes that any behaviour tells apart. Exact: a table from "pairs covered so
 * far" to the smallest set reaching it, built one behaviour at a time, so every
 * subset is considered. Ties go to the fewer characters, then to the earlier
 * behaviours. Returns indexes into behaviours, in their order.
 */
export function fewestTests(count, behaviours) {
  const bits = behaviours.map((x) => pairBits(count, x.answers));
  const goal = bits.reduce((all, b) => all | b, 0);
  if (goal === 0) return [];
  const length = (picks) => picks.reduce((n, i) => n + Array.from(behaviours[i].witness).length, 0);
  const better = (x, y) => !y || x.length < y.length || (x.length === y.length && length(x) < length(y));
  /** @type {Map<number, number[]>} */
  let best = new Map([[0, []]]);
  bits.forEach((b, i) => {
    if (b === 0) return;
    const next = new Map(best);
    for (const [covered, picks] of best) {
      const reached = covered | b;
      const candidate = [...picks, i];
      if (better(candidate, next.get(reached))) next.set(reached, candidate);
    }
    best = next;
  });
  // Every pair can be told apart by some set of strings (at worst all of them), so the goal is reached.
  return /** @type {number[]} */ (best.get(goal));
}

/**
 * The walk and the pairwise comparison are separate code: for every pair of
 * runtimes, they must agree on whether the two differ, and on the length of the
 * shortest string that tells them apart. Returns a description of the first
 * disagreement, or null.
 */
function crossCheck(result, readings, limits) {
  const { behaviours, pairs, runtimes } = result;
  const method = result.method;
  const checked = new Map();
  for (const pair of pairs) {
    const x = readings[pair.a];
    const y = readings[pair.b];
    const names = `${runtimes[pair.a].label} against ${runtimes[pair.b].label}`;
    if (identical(x, y)) {
      if (pair.differ) return `${names}: they read the pattern identically, yet the walk separated them`;
      continue;
    }
    const memo = `${pair.a}:${pair.b}`;
    const outcome = checked.get(memo)
      ?? compareReadings(x.ast, x.dialect, y.ast, y.dialect, limits, undefined, method);
    checked.set(memo, outcome);
    if (outcome.verdict === 'undecided' || outcome.verdict === 'error') continue;
    const differs = outcome.verdict === 'different';
    if (pair.differ === null) {
      if (differs) pair.differ = true;
      continue;
    }
    if (differs !== pair.differ) return `${names}: the walk and the pairwise comparison disagree`;
    if (differs) {
      const splitting = behaviours.filter((s) => s.answers[pair.a] !== s.answers[pair.b]);
      const shortest = Math.min(...splitting.map((s) => Array.from(s.witness).length));
      if (shortest !== Array.from(outcome.witness).length) {
        return `${names}: the shortest strings have different lengths`;
      }
    }
  }
  return null;
}
