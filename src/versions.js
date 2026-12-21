// The same pattern across Python versions. Each Python release brings a newer
// Unicode, and with it more characters in \d and \w, so a regex can change
// meaning on an upgrade. This module answers two questions:
//
//   1. For each version, the verdict against JavaScript (verdict only).
//   2. For each upgrade (3.12 to 3.13, and so on), whether Python's own meaning
//      changes, with the shortest string that changes, proved the same way as a
//      Python-against-JavaScript answer: the two readings are compared over
//      every string by src/analyze.js's compareReadings.

import { analyze, compareReadings } from './analyze.js';
import { normalizeOptions, anchorMode } from './options.js';
import { parse, PatternError, Unsupported, LimitReached } from './parse.js';
import { python, availablePythonVersions } from './dialects.js';
import { DEFAULT_SEARCH_LIMITS, sameReading } from './compare.js';
import { PYTHON_TABLES } from './tables/index.js';

/** Versions from oldest to newest. */
export function versionsOldestFirst() {
  return [...availablePythonVersions()].reverse();
}

/** The Unicode version behind each Python's tables, such as '16.0.0'. */
export function unicodeOf(version) {
  return PYTHON_TABLES[version].unicode;
}

/**
 * @returns {{pattern: string, options: Record<string, any>,
 *   versions: {python: string, unicode: string, verdict: string, witness?: string, matchedBy?: string}[],
 *   changes: {from: string, to: string, verdict: string, witness?: string, matchedBy?: string, reason?: string}[]}}
 */
export function acrossVersions(pattern, options = {}) {
  const versions = versionsOldestFirst();
  const answers = versions.map((version) => {
    const result = analyze(pattern, { ...options, python: version, verdictOnly: true });
    return {
      python: version,
      unicode: unicodeOf(version),
      verdict: result.verdict,
      ...(result.verdict === 'different' ? { witness: result.witness, matchedBy: result.matchedBy } : {}),
    };
  });
  const changes = [];
  for (let k = 0; k + 1 < versions.length; k++) {
    const [from, to] = [versions[k], versions[k + 1]];
    changes.push({ from, to, ...compareVersions(pattern, from, to, options) });
  }
  return { pattern, options: normalizeOptions(options), versions: answers, changes };
}

/**
 * Does the pattern mean the same in two Python versions?
 * matchedBy names the version that matches the witness.
 */
export function compareVersions(pattern, from, to, options = {}) {
  let config;
  try {
    config = normalizeOptions(options);
  } catch (error) {
    return { verdict: 'wont-load', reason: /** @type {Error} */ (error).message };
  }
  const limits = { ...DEFAULT_SEARCH_LIMITS, ...options.limits };
  const readings = [from, to].map((version) => read(pattern, python(version, config)));
  const failed = readings.filter((r) => r.status !== 'ok');
  if (failed.length) {
    const loads = readings.map((r) => r.status !== 'error');
    if (loads[0] !== loads[1]) return { verdict: 'wont-load', loadsIn: loads[0] ? from : to };
    const first = failed[0];
    if (first.status === 'error') return { verdict: 'wont-load', loadsIn: null };
    if (first.status === 'unsupported') return { verdict: 'not-supported', reason: first.feature };
    return { verdict: 'undecided', reason: first.message };
  }
  const [a, b] = readings;
  // Most patterns read identically in every version (no \d, \w or \b), and
  // identical readings behave identically: no walk is needed.
  if (sameReading(a.ast, b.ast)) return { verdict: 'same', proof: 'identical-reading' };
  try {
    const [aAst, bAst] = [anchorMode(a.ast, config.mode), anchorMode(b.ast, config.mode)];
    const outcome = compareReadings(aAst, a.dialect, bAst, b.dialect, limits);
    if (outcome.verdict === 'different') {
      return { verdict: 'different', witness: outcome.witness, matchedBy: outcome.matchedBy === 'python' ? from : to };
    }
    if (outcome.verdict === 'error') return { verdict: 'error', reason: outcome.error };
    if (outcome.verdict === 'undecided') return { verdict: 'undecided', reason: outcome.reason };
    return { verdict: 'same', proof: 'every-string' };
  } catch (error) {
    if (error instanceof LimitReached) return { verdict: 'undecided', reason: error.message };
    throw error;
  }
}

function read(pattern, dialect) {
  try {
    return { status: 'ok', ast: parse(pattern, dialect).ast, dialect };
  } catch (error) {
    if (error instanceof PatternError) return { status: 'error' };
    if (error instanceof Unsupported) return { status: 'unsupported', feature: error.feature };
    if (error instanceof LimitReached) return { status: 'limit', message: error.message };
    throw error;
  }
}
