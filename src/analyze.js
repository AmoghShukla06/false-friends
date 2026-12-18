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

import { Backward, hasLook, matcher } from './backward.js';
import { parse, PatternError, Unsupported, LimitReached } from './parse.js';
import { python, javascript, availablePythonVersions } from './dialects.js';
import { Alphabet, Machine, setsOf } from './machine.js';
import { compareMachines, sameReading, sampleStrings, DEFAULT_SEARCH_LIMITS } from './compare.js';
import { explainDifferences } from './explain.js';
import { findFix } from './fix.js';
import { hintsFor } from './hints.js';

export const VERDICTS = ['same', 'different', 'wont-load', 'not-supported', 'undecided'];

/**
 * @param {string} pattern
 * @param {{python?: string, limits?: object, javaScriptLoads?: (pattern: string) => string | null,
 *   explain?: boolean, fix?: boolean, verdictOnly?: boolean}} options
 *   javaScriptLoads returns null if JavaScript loads the pattern, or the error message.
 *   verdictOnly skips the causes, the other-way string, the fix and the samples (for bulk tests).
 *   fix: false skips the portable version (src/fix.js), which checks its own candidates.
 *   It defaults to asking this process's own RegExp, which is the real engine.
 */
export function analyze(pattern, options = {}) {
  try {
    return calculate(pattern, options);
  } catch (error) {
    if (error instanceof LimitReached) return { pattern, python: options.python ?? availablePythonVersions()[0], verdict: 'undecided', reason: error.message, checkedLength: -1 };
    throw error;
  }
}

function calculate(pattern, options) {
  const version = options.python ?? availablePythonVersions()[0];
  const limits = { ...DEFAULT_SEARCH_LIMITS, ...options.limits };
  const base = { pattern, python: version, notes: hintsFor(pattern) };

  if (typeof pattern !== 'string') {
    return { ...base, verdict: 'wont-load', input: 'the pattern must be a string' };
  }
  if (hasLoneSurrogate(pattern)) {
    return { ...base, verdict: 'not-supported', feature: 'lone surrogate characters in the pattern' };
  }

  const pyDialect = python(version);
  const jsDialect = javascript();
  const py = read(pattern, pyDialect);
  const js = read(pattern, jsDialect);

  // JavaScript's answer to "does it load?" comes from the real engine, always.
  // If the engine loads a pattern our reader rejects, our model of JavaScript is
  // wrong for it, so the tool refuses to guess.
  const jsEngineError = (options.javaScriptLoads ?? realJavaScriptLoads)(pattern);
  if (jsEngineError !== null) {
    Object.assign(js, { status: 'error', message: jsEngineError });
  } else if (js.status === 'error') {
    return {
      ...base,
      verdict: 'not-supported',
      feature: 'a JavaScript syntax this tool reads differently from the engine',
    };
  }

  if (py.status === 'error' || js.status === 'error') {
    return {
      ...base,
      verdict: 'wont-load',
      // null means "not known": the reader stopped at a feature it doesn't model
      // before reaching the end, so only the real engine can say.
      pythonLoads: py.status === 'error' ? false : py.status === 'ok' ? true : null,
      javascriptLoads: js.status !== 'error',
      pythonError: py.status === 'error' ? describeError(py) : undefined,
      javascriptError: js.status === 'error' ? js.message : undefined,
    };
  }
  // From here on, both load. Python's "loads" is known only if our reader got to the end.
  base.pythonLoads = py.status === 'ok' ? true : null;
  base.javascriptLoads = true;
  for (const side of [py, js]) {
    if (side.status === 'unsupported') return { ...base, verdict: 'not-supported', feature: side.feature };
  }
  for (const side of [py, js]) {
    if (side.status === 'limit') return { ...base, verdict: 'undecided', reason: side.message };
  }

  const samples = () => (options.verdictOnly ? [] : samplesFor(py.ast, pyDialect, js.ast, jsDialect));
  const outcome = compareReadings(py.ast, pyDialect, js.ast, jsDialect, limits);
  if (outcome.verdict === 'error') return { ...base, ...outcome };
  if (outcome.verdict === 'same') {
    return {
      ...base,
      verdict: 'same',
      proof: outcome.proof,
      methods: outcome.methods,
      states: outcome.states,
      samples: samples(),
    };
  }
  if (outcome.verdict === 'undecided') {
    return { ...base, verdict: 'undecided', reason: outcome.reason, checkedLength: outcome.checkedLength };
  }
  const result = {
    ...base,
    verdict: 'different',
    witness: outcome.witness,
    matchedBy: outcome.matchedBy,
    methods: outcome.methods,
    states: outcome.states,
  };
  if (options.verdictOnly) return result;
  // The shortest string the other way round, if there is one: for \bcaf\u00e9\b,
  // "caf\u00e9" matches only in Python but "caf\u00e90" matches only in JavaScript.
  const otherSide = outcome.matchedBy === 'python' ? 'b' : 'a';
  const other = compareReadings(py.ast, pyDialect, js.ast, jsDialect, limits, otherSide);
  if (other.verdict === 'error') return { ...base, ...other };
  if (other.verdict === 'different') result.otherWay = { witness: other.witness, matchedBy: other.matchedBy };

  if (options.explain !== false) {
    const causes = explainDifferences(pattern, version, outcome.witness, limits, compareReadings);
    // Later causes were found with earlier rules switched. Record what the real,
    // unswitched languages do on each cause's string, so it can be checked live.
    const alphabet = new Alphabet([...setsOf(py.ast, pyDialect), ...setsOf(js.ast, jsDialect)]);
    const pm = matcher(py.ast, pyDialect, alphabet);
    const jm = matcher(js.ast, jsDialect, alphabet);
    result.causes = causes.map((cause) => ({ ...cause, python: pm.matches(cause.witness), javascript: jm.matches(cause.witness) }));
  }
  if (options.fix !== false) Object.assign(result, findFix(result, limits, { analyze, compareReadings }));
  return result;
}

/**
 * Compare two readings over every string. Shared with explain.js, which uses it
 * on readings with some Python rules switched to JavaScript's.
 */
export function compareReadings(pyAst, pyDialect, jsAst, jsDialect, limits, only = undefined) {
  const identical = sameReading(pyAst, jsAst);
  const alphabet = new Alphabet([...setsOf(pyAst, pyDialect), ...setsOf(jsAst, jsDialect)]);
  const look = hasLook(pyAst) || hasLook(jsAst);
  function run(Type, budget) {
    try {
      const a = new Type(pyAst, pyDialect, alphabet);
      const b = new Type(jsAst, jsDialect, alphabet);
      const answer = compareMachines(a, b, budget, only);
      if (answer.verdict !== 'different') return answer;
      const groups = Type === Backward ? answer.groups.reverse() : answer.groups;
      return { verdict: 'different', witness: groups.map(g => String.fromCodePoint(alphabet.examples[g])).join(''),
        matchedBy: answer.acceptedBy === 'a' ? 'python' : 'javascript', states: answer.states };
    } catch (error) {
      if (error instanceof LimitReached) return { verdict: 'undecided', reason: error.message, checkedLength: -1 };
      throw error;
    }
  }

  // Each direction has its own state space. One can be exponential when the
  // other is tiny. Give the second walk a smaller budget after a complete proof.
  const reverse = run(Backward, limits);
  const forward = look ? null : run(Machine, reverse.verdict === 'undecided' ? limits :
    { ...limits, states: Math.min(limits.states, 2048) });
  const complete = [forward, reverse].filter(r => r && r.verdict !== 'undecided');
  const methods = [forward && forward.verdict !== 'undecided' && 'forward',
    reverse.verdict !== 'undecided' && 'backward'].filter(Boolean);
  const failure = { verdict: 'error', error: 'The matching methods disagree. No verdict was issued.' };
  if (!complete.length) {
    if (identical) return { verdict: 'same', proof: 'identical-reading', methods };
    return reverse;
  }
  const best = complete[0];
  if (complete.some(r => r.verdict !== best.verdict)) return failure;
  if (best.verdict === 'same') return { ...best, methods, proof: identical ? 'identical-reading' : 'every-string' };
  if (identical || complete.some(r => Array.from(r.witness).length !== Array.from(best.witness).length)) return failure;
  // Ties can yield different witnesses. Replay both in each completed method.
  for (const method of methods) {
    const Type = method === 'forward' ? Machine : Backward;
    const a = new Type(pyAst, pyDialect, alphabet);
    const b = new Type(jsAst, jsDialect, alphabet);
    for (const r of complete) {
      if (a.matches(r.witness) !== (r.matchedBy === 'python') ||
          b.matches(r.witness) !== (r.matchedBy === 'javascript')) return failure;
    }
  }
  return { ...best, methods };
}

// Strings for the real engines to confirm a SAME verdict (see engines.js).
function samplesFor(pyAst, pyDialect, jsAst, jsDialect) {
  try {
    const alphabet = new Alphabet([...setsOf(pyAst, pyDialect), ...setsOf(jsAst, jsDialect)]);
    const Type = hasLook(pyAst) || hasLook(jsAst) ? Backward : Machine;
    return sampleStrings(new Type(pyAst, pyDialect, alphabet), new Type(jsAst, jsDialect, alphabet));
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

function realJavaScriptLoads(pattern) {
  try {
    new RegExp(pattern, 'u');
    return null;
  } catch (error) {
    return error.message;
  }
}

function hasLoneSurrogate(text) {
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
