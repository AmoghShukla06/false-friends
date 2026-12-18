// The verdict pipeline: one pattern in, one of five answers out.
//
//   same           every string gets the same answer in both languages (with a proof)
//   different      a string that one language matches and the other doesn't
//   wont-load      one or both languages refuse to load the pattern
//   not-supported  both load it, but it uses a feature this tool can't reason about
//   undecided      the pattern is too large to finish within the limits
//
// This module never runs a real regex engine and never throws on user input.
// Real engines are checked separately (engines.js), so this core also runs in a
// browser and in tests without Python installed.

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
  if (sameReading(py.ast, js.ast)) {
    return { ...base, verdict: 'same', proof: 'identical-reading', samples: samples() };
  }

  const outcome = compareReadings(py.ast, pyDialect, js.ast, jsDialect, limits);
  if (outcome.verdict === 'same') {
    return {
      ...base,
      verdict: 'same',
      proof: 'every-string',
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
    states: outcome.states,
  };
  if (options.verdictOnly) return result;
  // The shortest string the other way round, if there is one: for \bcaf\u00e9\b,
  // "caf\u00e9" matches only in Python but "caf\u00e90" matches only in JavaScript.
  const otherSide = outcome.matchedBy === 'python' ? 'b' : 'a';
  const other = compareReadings(py.ast, pyDialect, js.ast, jsDialect, limits, otherSide);
  if (other.verdict === 'different') result.otherWay = { witness: other.witness, matchedBy: other.matchedBy };

  if (options.explain !== false) {
    const causes = explainDifferences(pattern, version, outcome.witness, limits, compareReadings);
    // Later causes were found with earlier rules switched. Record what the real,
    // unswitched languages do on each cause's string, so it can be checked live.
    const alphabet = new Alphabet([...setsOf(py.ast, pyDialect), ...setsOf(js.ast, jsDialect)]);
    const pm = new Machine(py.ast, pyDialect, alphabet);
    const jm = new Machine(js.ast, jsDialect, alphabet);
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
  let alphabet;
  let pm;
  let jm;
  try {
    alphabet = new Alphabet([...setsOf(pyAst, pyDialect), ...setsOf(jsAst, jsDialect)]);
    pm = new Machine(pyAst, pyDialect, alphabet);
    jm = new Machine(jsAst, jsDialect, alphabet);
  } catch (error) {
    if (error instanceof LimitReached) return { verdict: 'undecided', reason: error.message, checkedLength: -1 };
    throw error;
  }
  const outcome = compareMachines(pm, jm, limits, only);
  if (outcome.verdict !== 'different') return outcome;
  const witness = String.fromCodePoint(...outcome.groups.map((g) => alphabet.examples[g]));
  // The walk worked on groups of characters. Check the actual string on both
  // machines, so a mistake in grouping can never produce a wrong witness.
  const pyMatches = pm.matches(witness);
  const jsMatches = jm.matches(witness);
  if (pyMatches === jsMatches) throw new Error(`internal error: witness ${JSON.stringify(witness)} does not split the machines`);
  return { verdict: 'different', witness, matchedBy: pyMatches ? 'python' : 'javascript', states: outcome.states };
}

// Strings for the real engines to confirm a SAME verdict (see engines.js).
function samplesFor(pyAst, pyDialect, jsAst, jsDialect) {
  try {
    const alphabet = new Alphabet([...setsOf(pyAst, pyDialect), ...setsOf(jsAst, jsDialect)]);
    return sampleStrings(new Machine(pyAst, pyDialect, alphabet), new Machine(jsAst, jsDialect, alphabet));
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
