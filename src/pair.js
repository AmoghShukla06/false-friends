// Two patterns, one for each language. The same rule is often written twice: once for a Python
// backend and once for a JavaScript page. Does Python's re.search (or match, or fullmatch) with
// the Python text accept exactly the strings that JavaScript's RegExp test accepts with the
// JavaScript text? The proof is the one used for a single pattern (src/analyze.js); only the
// reading differs, each side from its own text. There are no causes or portable version here:
// those explain one pattern read two ways, and two different texts can differ for any reason.

import { readEach, compareReadings, samplesFor } from './analyze.js';
import { normalizeOptions } from './options.js';
import { availablePythonVersions } from './dialects.js';
import { DEFAULT_SEARCH_LIMITS, extraLimits } from './compare.js';
import { LimitReached } from './parse.js';

/**
 * @param {string} pythonPattern read with Python's rules
 * @param {string} javascriptPattern read with JavaScript's rules
 * @param {Record<string, any>} options as for analyze(): python, limits, and the comparison options
 * @returns {Record<string, any>} an analyze()-shaped result with pair: true, pythonPattern and javascriptPattern
 */
export function analyzePair(pythonPattern, javascriptPattern, options = {}) {
  const version = options.python ?? availablePythonVersions()[0];
  const base = { pair: true, pattern: pythonPattern, pythonPattern, javascriptPattern, python: version, notes: [] };
  try {
    return calculatePair(base, options);
  } catch (error) {
    if (!(error instanceof LimitReached)) throw error;
    return { ...base, verdict: 'undecided', reason: error.message, checkedLength: -1 };
  }
}

function calculatePair(base, options) {
  const limits = { ...DEFAULT_SEARCH_LIMITS, ...options.limits };
  try {
    base.options = normalizeOptions(options);
  } catch (error) {
    return { ...base, verdict: 'wont-load', input: /** @type {Error} */ (error).message };
  }
  const { pythonPattern, javascriptPattern, python: version, options: config } = base;
  const readings = readEach(pythonPattern, javascriptPattern, version, config, options, base);
  if (readings.refusal) return readings.refusal;
  const { py, js } = readings;
  const outcome = compareReadings(py.ast, py.dialect, js.ast, js.dialect, limits, undefined, 'both');
  if (outcome.verdict === 'error') return { ...base, ...outcome };
  if (outcome.verdict === 'undecided') {
    return { ...base, verdict: 'undecided', reason: outcome.reason, checkedLength: outcome.checkedLength };
  }
  const { methods, oneWay, states } = outcome;
  if (outcome.verdict === 'same') {
    const samples = samplesFor(py.ast, py.dialect, js.ast, js.dialect);
    return { ...base, verdict: 'same', proof: outcome.proof, methods, oneWay, states, samples };
  }
  const result = { ...base, verdict: 'different', witness: outcome.witness, matchedBy: outcome.matchedBy,
    methods, oneWay, states };
  // The shortest string the other way round, as for one pattern.
  const method = methods.includes('forward') ? 'forward' : 'backward';
  const otherSide = result.matchedBy === 'python' ? 'b' : 'a';
  const other = compareReadings(py.ast, py.dialect, js.ast, js.dialect, extraLimits(limits), otherSide, method);
  if (other.verdict === 'error') return { ...result, ...other };
  if (other.verdict === 'different') result.otherWay = { witness: other.witness, matchedBy: other.matchedBy };
  return result;
}
