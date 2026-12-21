// The verdict pipeline: one pattern in, one of five answers out.
//
//   same           every string gets the same answer in both languages (with a proof)
//   different      a string that one language matches and the other doesn't
//   wont-load      one or both languages refuse to load the pattern
//   not-supported  both load it, but it uses a feature this tool can't reason about
//   undecided      the pattern is too large to finish within the limits
//
// JavaScript compilation checks syntax. Native matching runs separately in
// isolated workers, so a slow backtracking pattern cannot block the core.

import { normalizeOptions, jsFlags, anchorMode } from './options.js';
import { hasInteriorMatch } from './interior.js';
import { Backward, hasLook, hasLongBehind, matcher } from './backward.js';
import { parse, PatternError, Unsupported, LimitReached } from './parse.js';
import { python, javascript, availablePythonVersions } from './dialects.js';
import { Alphabet, Machine, setsOf, buildMachine } from './machine.js';
import { compareMachines, sameReading, sampleStrings, extraLimits, DEFAULT_SEARCH_LIMITS } from './compare.js';
import { explainDifferences } from './explain.js';
import { findFix } from './fix.js';
import { hintsFor } from './hints.js';

export const VERDICTS = ['same', 'different', 'wont-load', 'not-supported', 'undecided'];

/**
 * @param {string} pattern
 * @param {{python?: string, limits?: Record<string, any>, javaScriptLoads?: (pattern: string) => string | null,
 *   explain?: boolean, fix?: boolean, verdictOnly?: boolean, method?: 'forward' | 'backward'}} options
 *   javaScriptLoads returns null if JavaScript loads the pattern, or the error message.
 *   verdictOnly skips the causes, the other-way string, the fix and the samples (for bulk tests).
 *   fix: false skips the portable version (src/fix.js), which checks its own candidates.
 *   method: one matching method only, for checks inside a larger answer (see compareReadings).
 *   It defaults to asking this process's own RegExp, which is the real engine.
 */
export function analyze(pattern, options = {}) {
  try {
    return calculate(pattern, options);
  } catch (error) {
    if (!(error instanceof LimitReached)) throw error;
    const python = options.python ?? availablePythonVersions()[0];
    return { pattern, python, verdict: 'undecided', reason: error.message, checkedLength: -1 };
  }
}

// Three stages: read the pattern in both languages, compare the two readings
// over every string, and, for a difference, find what else the user needs.
function calculate(pattern, options) {
  const version = options.python ?? availablePythonVersions()[0];
  const limits = { ...DEFAULT_SEARCH_LIMITS, ...options.limits };
  let config;
  try {
    config = normalizeOptions(options);
  } catch (error) {
    return { pattern, python: version, verdict: 'wont-load', input: /** @type {Error} */ (error).message, notes: [] };
  }
  const base = { pattern, python: version, options: config, notes: hintsFor(pattern) };
  const readings = readBoth(pattern, version, config, options, base);
  if (readings.refusal) return readings.refusal;

  const { py, js } = readings;
  const outcome = compareReadings(py.ast, py.dialect, js.ast, js.dialect, limits, undefined, options.method ?? 'both');
  if (outcome.verdict === 'error') return { ...base, ...outcome };
  if (outcome.verdict === 'undecided') {
    return { ...base, verdict: 'undecided', reason: outcome.reason, checkedLength: outcome.checkedLength };
  }
  const { methods, oneWay, states } = outcome;
  if (outcome.verdict === 'same') {
    const samples = options.verdictOnly ? [] : samplesFor(py.ast, py.dialect, js.ast, js.dialect);
    return { ...base, verdict: 'same', proof: outcome.proof, methods, oneWay, states, samples };
  }
  const { witness, matchedBy } = outcome;
  const result = { ...base, verdict: 'different', witness, matchedBy, methods, oneWay, states };
  if (options.verdictOnly) return result;
  return describeDifference(result, readings, limits, options);
}

/**
 * Read the pattern as Python and as JavaScript.
 * @returns {Readings} a refusal is the final
 *   answer: it won't load, it uses a feature the tool can't compare, or it is too
 *   large. Otherwise both readings, each with its dialect.
 */
function readBoth(pattern, version, config, options, base) {
  return readEach(pattern, pattern, version, config, options, base);
}

/**
 * A refusal, or both readings, each with its dialect.
 * @typedef {{refusal: Record<string, any>, py?: undefined, js?: undefined}
 *   | {refusal?: undefined, py: Record<string, any>, js: Record<string, any>}} Readings
 */

/**
 * readBoth for two patterns: `pyPattern` read as Python, `jsPattern` as JavaScript (see pair.js).
 * @returns {Readings}
 */
export function readEach(pyPattern, jsPattern, version, config, options, base) {
  for (const pattern of [pyPattern, jsPattern]) {
    if (typeof pattern !== 'string') {
      return { refusal: { ...base, verdict: 'wont-load', input: 'the pattern must be a string' } };
    }
    if (hasLoneSurrogate(pattern)) {
      return { refusal: { ...base, verdict: 'not-supported', feature: 'lone surrogate characters in the pattern' } };
    }
  }
  const pyDialect = python(version, config);
  const jsDialect = javascript(config);
  const py = { ...read(pyPattern, pyDialect), dialect: pyDialect };
  const js = { ...read(jsPattern, jsDialect), dialect: jsDialect };

  // JavaScript's answer to "does it load?" comes from the real engine, always.
  // If the engine loads a pattern our reader rejects, our model of JavaScript is
  // wrong for it, so the tool refuses to guess.
  const jsEngineError = (options.javaScriptLoads ?? realJavaScriptLoads)(jsPattern, jsFlags(config));
  if (jsEngineError !== null) {
    Object.assign(js, { status: 'error', message: jsEngineError });
  } else if (js.status === 'error') {
    const feature = 'a JavaScript syntax this tool reads differently from the engine';
    return { refusal: { ...base, verdict: 'not-supported', feature } };
  }
  if (py.status === 'error' || js.status === 'error') {
    return {
      refusal: {
        ...base,
        verdict: 'wont-load',
        // null means "not known": the reader stopped at a feature it doesn't model
        // before reaching the end, so only the real engine can say.
        pythonLoads: py.status === 'error' ? false : py.status === 'ok' ? true : null,
        javascriptLoads: js.status !== 'error',
        pythonError: py.status === 'error' ? describeError(py) : undefined,
        javascriptError: js.status === 'error' ? js.message : undefined,
      },
    };
  }
  // From here on, both load. Python's "loads" is known only if our reader got to the end.
  base.pythonLoads = py.status === 'ok' ? true : null;
  base.javascriptLoads = true;
  for (const side of [py, js]) {
    if (side.status === 'unsupported') return { refusal: { ...base, verdict: 'not-supported', feature: side.feature } };
  }
  for (const side of [py, js]) {
    if (side.status === 'limit') return { refusal: { ...base, verdict: 'undecided', reason: side.message } };
  }
  py.ast = anchorMode(py.ast, config.mode);
  if (js.used?.has('property')) base.notes = [...(base.notes ?? []), propertyNote()];
  return { py, js };
}

// For a DIFFERENT answer: the shortest string the other way round, the causes,
// and the portable version. Every follow-up search uses the method that settled
// the answer.
function describeDifference(result, { py, js }, limits, options) {
  const config = result.options;
  const method = result.methods.includes('forward') ? 'forward' : 'backward';
  const follow = (pa, pd, ja, jd, lim, only) => compareReadings(pa, pd, ja, jd, lim, only, method);
  const tools = { analyze: (p, o) => analyze(p, { ...config, ...o, method }), compareReadings: follow, config };
  // The shortest string the other way round, if there is one: for \bcaf\u00e9\b,
  // "caf\u00e9" matches only in Python but "caf\u00e90" matches only in JavaScript.
  const otherSide = result.matchedBy === 'python' ? 'b' : 'a';
  const other = follow(py.ast, py.dialect, js.ast, js.dialect, extraLimits(limits), otherSide);
  if (other.verdict === 'error') return { ...result, ...other };
  if (other.verdict === 'different') result.otherWay = { witness: other.witness, matchedBy: other.matchedBy };

  if (options.explain !== false) {
    const causes = explainDifferences(result.pattern, result.python, result.witness, limits, follow, config);
    // Later causes were found with earlier rules switched. Record what the real,
    // unswitched languages do on each cause's string, so it can be checked live.
    const alphabet = new Alphabet([...setsOf(py.ast, py.dialect), ...setsOf(js.ast, js.dialect)]);
    const pm = matcher(py.ast, py.dialect, alphabet);
    const jm = matcher(js.ast, js.dialect, alphabet);
    result.causes = causes.map((cause) => ({
      ...cause, python: pm.matches(cause.witness), javascript: jm.matches(cause.witness),
    }));
  }
  if (options.fix !== false) Object.assign(result, findFix(result, limits, tools));
  return result;
}

const METHODS = { forward: Machine, backward: Backward };

// After one method has finished, the other only checks it, on a smaller budget.
export const CROSS_CHECK_STATES = 4096;

/**
 * Compare two readings over every string.
 *
 * @param {'both' | 'forward' | 'backward'} how 'both' for the answer the user
 *   sees: left to right first, because its states are cheap, then right to left
 *   as an independent check, or in its place when left to right runs out. The
 *   follow-up searches (the other way round, the causes, the fix proofs) use
 *   only the method that settled the answer. Lookaheads always go right to left.
 * @param {'a' | 'b'} [only] look only for strings the first (a) or second (b) side matches
 * @returns {Record<string, any>} the verdict, with what proved it
 */
export function compareReadings(pyAst, pyDialect, jsAst, jsDialect, limits, only = undefined, how = 'both') {
  const identical = Boolean(pyDialect.codeUnits) === Boolean(jsDialect.codeUnits)
    && sameReading(pyAst, jsAst)
    && hasInteriorMatch(pyAst, pyDialect) === hasInteriorMatch(jsAst, jsDialect);
  // Identical readings behave identically. For the answer shown, the walks run
  // anyway, as a check on that shortcut.
  if (identical && how !== 'both') return { verdict: 'same', proof: 'identical-reading', methods: [] };
  const alphabet = new Alphabet([...setsOf(pyAst, pyDialect), ...setsOf(jsAst, jsDialect)]);
  function run(method, budget) {
    try {
      const Type = METHODS[method];
      const pyMachine = buildMachine(Type, pyAst, pyDialect, alphabet);
      const jsMachine = buildMachine(Type, jsAst, jsDialect, alphabet);
      const answer = compareMachines(pyMachine, jsMachine, budget, only);
      if (answer.verdict !== 'different') return answer;
      const groups = method === 'backward' ? answer.groups.reverse() : answer.groups;
      return {
        verdict: 'different',
        witness: groups.map((g) => String.fromCodePoint(alphabet.examples[g])).join(''),
        matchedBy: answer.acceptedBy === 'a' ? 'python' : 'javascript',
        states: answer.states,
      };
    } catch (error) {
      if (error instanceof LimitReached) return { verdict: 'undecided', reason: error.message, checkedLength: -1 };
      throw error;
    }
  }

  const lookahead = hasLook(pyAst) || hasLook(jsAst);
  // The parser never lets a lookahead and a long lookbehind meet in one pattern.
  const lookbehind = !lookahead && (hasLongBehind(pyAst) || hasLongBehind(jsAst));
  const order = lookahead ? ['backward'] : lookbehind ? ['forward'] : how === 'both' ? ['forward', 'backward'] : [how];
  /** @type {[string, Record<string, any>][]} */
  const runs = [[order[0], run(order[0], limits)]];
  if (order[1]) {
    const firstDone = runs[0][1].verdict !== 'undecided';
    const checkOnly = { ...limits, states: Math.min(limits.states, CROSS_CHECK_STATES) };
    runs.push([order[1], run(order[1], firstDone ? checkOnly : limits)]);
  }
  const complete = runs.filter(([, r]) => r.verdict !== 'undecided');
  const methods = complete.map(([method]) => method);
  // Why an answer was proved only one way, for the output.
  const unfinished = runs.find(([, r]) => r.verdict === 'undecided');
  const oneWay = lookahead ? 'lookahead' : lookbehind ? 'lookbehind'
    : unfinished && { method: unfinished[0], reason: unfinished[1].reason };
  const failure = { verdict: 'error', error: 'The two matching methods disagree. No verdict was issued.' };
  if (!complete.length) {
    if (identical) return { verdict: 'same', proof: 'identical-reading', methods };
    // Report the walk that got furthest.
    return runs.map(([, r]) => r).reduce((x, y) => (y.checkedLength > x.checkedLength ? y : x));
  }
  const best = complete[0][1];
  if (complete.some(([, r]) => r.verdict !== best.verdict)) return failure;
  if (best.verdict === 'same') {
    return { ...best, methods, oneWay, proof: identical ? 'identical-reading' : 'every-string' };
  }
  const length = (text) => Array.from(text).length;
  if (identical || complete.some(([, r]) => length(r.witness) !== length(best.witness))) return failure;
  // The walks worked on groups of characters, and ties can give different
  // strings. Replay every witness, as a real string, on each finished method.
  for (const method of methods) {
    const a = buildMachine(METHODS[method], pyAst, pyDialect, alphabet);
    const b = buildMachine(METHODS[method], jsAst, jsDialect, alphabet);
    for (const [, r] of complete) {
      const replayed = a.matches(r.witness) === (r.matchedBy === 'python')
        && b.matches(r.witness) === (r.matchedBy === 'javascript');
      if (!replayed) return failure;
    }
  }
  return { ...best, methods, oneWay };
}

// Strings for the real engines to confirm a SAME verdict (see engines.js).
export function samplesFor(pyAst, pyDialect, jsAst, jsDialect) {
  try {
    const alphabet = new Alphabet([...setsOf(pyAst, pyDialect), ...setsOf(jsAst, jsDialect)]);
    const Type = hasLook(pyAst) || hasLook(jsAst) ? Backward : Machine;
    const pyMachine = buildMachine(Type, pyAst, pyDialect, alphabet);
    return sampleStrings(pyMachine, buildMachine(Type, jsAst, jsDialect, alphabet));
  } catch (error) {
    if (error instanceof LimitReached) return [];
    throw error;
  }
}

function read(pattern, dialect) {
  try {
    const { ast, used } = parse(pattern, dialect);
    return { status: 'ok', ast, used };
  } catch (error) {
    if (error instanceof PatternError) return { status: 'error', message: error.message, position: error.position };
    if (error instanceof Unsupported) return { status: 'unsupported', feature: error.feature };
    if (error instanceof LimitReached) return { status: 'limit', message: error.message };
    throw error;
  }
}

function describeError(side) {
  return side.position === undefined ? side.message : `${side.message} at position ${side.position}`;
}

function realJavaScriptLoads(pattern, flags) {
  try {
    new RegExp(pattern, flags);
    return null;
  } catch (error) {
    return /** @type {Error} */ (error).message;
  }
}

export function hasLoneSurrogate(text) {
  for (let k = 0; k < text.length; k++) {
    const c = text.charCodeAt(k);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = text.charCodeAt(k + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        k++;
        continue;
      }
      return true;
    }
    if (c >= 0xdc00 && c <= 0xdfff) return true;
  }
  return false;
}

// \p{...} sets are read from the engine running this code, so the answer is for its Unicode version.
function propertyNote() {
  const unicode = globalThis.process?.versions?.unicode;
  const which = unicode ? `this engine's Unicode ${unicode}` : "this browser's Unicode version";
  return `JavaScript's \\p{...} sets were read from ${which}.`;
}
