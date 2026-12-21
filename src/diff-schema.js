// Cross-language schema regression detection: --diff-schema old.json new.json.
//
// For every JSON pointer holding a "pattern" value or "patternProperties" key in
// either schema, walks the product of four machines (P_old, J_old, P_new, J_new)
// sharing one Alphabet to find the shortest string in each category:
//
//   newDisagreement       (P_new xor J_new) \ (P_old xor J_old)   [regression -> exit 1]
//   resolvedDisagreement  (P_old xor J_old) \ (P_new xor J_new)
//   pythonChanged         P_old != P_new
//   javascriptChanged     J_old != J_new
//
// Respects SCHEMA_LIMITS and DEFAULT_SEARCH_LIMITS, which count work, never time. Any cut-off walk becomes
// UNDECIDED (exit 2), never "no regression".

import { parse, PatternError, Unsupported, LimitReached } from './parse.js';
import { python, javascript, availablePythonVersions } from './dialects.js';
import { normalizeOptions, anchorMode } from './options.js';
import { Alphabet, Machine, setsOf, buildMachine } from './machine.js';
import { Backward, hasLook, hasLongBehind } from './backward.js';
import { compareFour, DEFAULT_SEARCH_LIMITS } from './compare.js';
import { readJson, findPatterns, SCHEMA_LIMITS } from './schema.js';
import { analyze } from './analyze.js';

export const DIFF_PREDICATES = {
  newDisagreement: ([po, jo, pn, jn]) => pn !== jn && po === jo,
  resolvedDisagreement: ([po, jo, pn, jn]) => po !== jo && pn === jn,
  pythonChanged: ([po, , pn]) => po !== pn,
  javascriptChanged: ([, jo, , jn]) => jo !== jn,
};

const PREDICATE_ORDER = ['newDisagreement', 'resolvedDisagreement', 'pythonChanged', 'javascriptChanged'];
const METHODS = { forward: Machine, backward: Backward };

function toWitness(groups, method, alphabet) {
  const ordered = method === 'backward' ? groups.slice().reverse() : groups;
  return ordered.map((g) => String.fromCodePoint(alphabet.examples[g])).join('');
}

function runPredicates(machines, method, alphabet, limits) {
  const findings = {};
  const categories = [];
  /** @type {string | null} */
  let undecidedReason = null;
  for (const name of PREDICATE_ORDER) {
    const res = compareFour(machines, DIFF_PREDICATES[name], limits);
    if (res.verdict === 'undecided') {
      undecidedReason ??= `${name}: ${res.reason}`;
      continue;
    }
    if (res.verdict === 'found') {
      categories.push(name);
      findings[name] = {
        witness: toWitness(res.groups, method, alphabet),
        old: { python: res.bits[0], javascript: res.bits[1] },
        new: { python: res.bits[2], javascript: res.bits[3] },
        states: res.states,
      };
    }
  }
  return { findings, categories, undecidedReason };
}

function loadSide(res) {
  if (res.verdict !== 'wont-load') return 'both';
  if (res.pythonLoads && !res.javascriptLoads) return 'python';
  if (!res.pythonLoads && res.javascriptLoads) return 'javascript';
  return 'neither';
}

function classifyLoadChange(oldPattern, newPattern, options) {
  const oldRes = analyze(oldPattern, { ...options, explain: false, fix: false });
  // The new pattern may now load in both engines but differ; ask for a proved fix to suggest.
  const newRes = analyze(newPattern, { ...options, explain: false });
  const oldSide = loadSide(oldRes);
  const newSide = loadSide(newRes);
  if (newSide === 'neither') {
    return {
      status: 'wont-load',
      loadStatus: 'new-neither',
      pythonLoads: false,
      javascriptLoads: false,
      reason: 'neither engine loads the new pattern',
      categories: [],
    };
  }
  if (newSide !== 'both') {
    const missing = newSide === 'python' ? 'JavaScript' : 'Python';
    if (oldSide === newSide) {
      return {
        status: 'wont-load',
        loadStatus: 'same-one-side',
        pythonLoads: newSide === 'python',
        javascriptLoads: newSide === 'javascript',
        reason: `still fails to load in ${missing}; not compared`,
        categories: [],
      };
    }
    const kind = oldSide === 'both' || oldSide === 'neither' ? 'new-one-side' : 'switched-side';
    return {
      status: 'wont-load',
      loadStatus: kind,
      pythonLoads: newSide === 'python',
      javascriptLoads: newSide === 'javascript',
      reason: kind === 'switched-side'
        ? `load failure switched side: now fails in ${missing}`
        : `new pattern fails to load in ${missing}`,
      categories: [],
    };
  }
  if (newRes.verdict === 'not-supported') {
    return { status: 'not-supported', feature: newRes.feature, categories: [] };
  }
  if (newRes.verdict === 'undecided') {
    return { status: 'undecided', reason: newRes.reason, categories: [] };
  }
  if (oldSide !== 'both') {
    const out = {
      status: newRes.verdict === 'different' ? 'changed' : 'resolved',
      loadStatus: 'resolved-load',
      pythonLoads: true,
      javascriptLoads: true,
      oldLoadStatus: oldSide,
      reason: newRes.verdict === 'different'
        ? 'both engines load the new pattern, but they disagree on it'
        : 'resolved: both engines load the new pattern',
      categories: newRes.verdict === 'different' ? ['newDisagreement'] : [],
      findings: {},
    };
    if (newRes.verdict === 'different') {
      out.witness = newRes.witness;
      out.matchedBy = newRes.matchedBy;
      if (newRes.fix?.pattern) out.suggestedFix = newRes.fix.pattern;
    }
    return out;
  }
  return null;
}

/** Single-pattern entry point shared by the schema diff and the page's Regression Lab. */
export function diffPatterns(oldPattern, newPattern, options = {}) {
  return diffPatternPair(oldPattern, newPattern, options);
}

/**
 * Compare (oldPattern, newPattern) with a 4-machine product walk.
 * Exported directly so unit tests can inspect individual predicates.
 */
export function diffPatternPair(oldPattern, newPattern, options = {}) {
  const version = options.python ?? availablePythonVersions()[0];
  const config = normalizeOptions(options);
  const limits = { ...DEFAULT_SEARCH_LIMITS, ...options.limits };
  const py = python(version, config);
  const js = javascript(config);

  let asts;
  try {
    asts = [
      anchorMode(parse(oldPattern, py).ast, config.mode),
      parse(oldPattern, js).ast,
      anchorMode(parse(newPattern, py).ast, config.mode),
      parse(newPattern, js).ast,
    ];
  } catch (error) {
    if (error instanceof PatternError) {
      const classified = classifyLoadChange(oldPattern, newPattern, { python: version, ...config, limits });
      if (classified) return classified;
      return { status: 'wont-load', loadStatus: 'new-neither', reason: error.message, categories: [] };
    }
    if (error instanceof Unsupported) return { status: 'not-supported', feature: error.feature, categories: [] };
    if (error instanceof LimitReached) return { status: 'undecided', reason: error.message, categories: [] };
    throw error;
  }

  const dialects = [py, js, py, js];
  const look = asts.some(hasLook);
  const longBehind = asts.some(hasLongBehind);
  if (look && longBehind) {
    return {
      status: 'not-supported',
      feature: 'a lookahead and a long lookbehind together across old and new patterns',
      categories: [],
    };
  }
  const method = look ? 'backward' : 'forward';
  const alphabet = new Alphabet(asts.flatMap((ast, i) => setsOf(ast, dialects[i])));
  let machines;
  try {
    machines = asts.map((ast, i) => buildMachine(METHODS[method], ast, dialects[i], alphabet));
  } catch (error) {
    if (error instanceof LimitReached) return { status: 'undecided', reason: error.message, categories: [] };
    throw error;
  }

  const { findings, categories, undecidedReason } = runPredicates(machines, method, alphabet, limits);
  if (undecidedReason) return { status: 'undecided', reason: undecidedReason, categories, findings, method };
  const out = { status: categories.length ? 'changed' : 'equivalent', categories, findings, method };
  if (findings.newDisagreement) {
    const after = analyze(newPattern, { python: version, ...config, explain: false });
    if (after.fix?.pattern) out.suggestedFix = after.fix.pattern;
  }
  return out;
}

function indexSchema(text, limits) {
  const { patterns, problems } = findPatterns(readJson(text, limits), limits);
  const byPath = new Map();
  for (const entry of patterns) byPath.set(entry.path, entry.pattern);
  return { byPath, problems };
}

/**
 * Diff two JSON Schema texts path by path and detect cross-language regressions.
 */
export function diffSchemas(oldText, newText, options = {}) {
  const schemaLimits = { ...SCHEMA_LIMITS, ...options.schemaLimits };
  const version = options.python ?? availablePythonVersions()[0];
  const oldIdx = indexSchema(oldText, schemaLimits);
  const newIdx = indexSchema(newText, schemaLimits);
  const paths = [...new Set([...oldIdx.byPath.keys(), ...newIdx.byPath.keys()])].sort();
  // Each analysis has its own work limit; the whole diff analyses at most schemaLimits.analyses paths.
  let analyses = 0;
  const overBudget = () => ++analyses > schemaLimits.analyses;

  const summary = {
    newDisagreement: 0, resolvedDisagreement: 0, pythonChanged: 0, javascriptChanged: 0,
    unchanged: 0, added: 0, removed: 0, undecided: 0, wontLoad: 0, notSupported: 0, loadFixed: 0,
  };
  const entries = [];
  const { schemaLimits: _ignored, ...analyzeOpts } = options;

  for (const path of paths) {
    const hasOld = oldIdx.byPath.has(path);
    const hasNew = newIdx.byPath.has(path);
    const before = hasOld ? oldIdx.byPath.get(path) : null;
    const after = hasNew ? newIdx.byPath.get(path) : null;

    if (hasOld && !hasNew) {
      summary.removed++;
      const res = analyze(before, { python: version, ...analyzeOpts, explain: false, fix: false });
      entries.push({ path, status: 'removed', before, beforeVerdict: res.verdict });
      continue;
    }
    if (!hasOld && hasNew) {
      summary.added++;
      if (overBudget()) {
        summary.undecided++;
        entries.push({ path, status: 'added', after, verdict: 'undecided', reason: 'schema diff analysis budget' });
        continue;
      }
      const res = analyze(after, { python: version, ...analyzeOpts, explain: false });
      if (res.verdict === 'undecided') summary.undecided++;
      if (res.verdict === 'not-supported') summary.notSupported++;
      if (res.verdict === 'wont-load') summary.wontLoad++;
      const entry = { path, status: 'added', after, verdict: res.verdict };
      if (res.witness !== undefined) entry.witness = res.witness;
      if (res.matchedBy) entry.matchedBy = res.matchedBy;
      if (res.pythonLoads !== undefined) entry.pythonLoads = res.pythonLoads;
      if (res.javascriptLoads !== undefined) entry.javascriptLoads = res.javascriptLoads;
      if (res.fix?.pattern) entry.suggestedFix = res.fix.pattern;
      entries.push(entry);
      continue;
    }
    if (before === after) {
      summary.unchanged++;
      entries.push({ path, status: 'unchanged', before, after });
      continue;
    }
    if (overBudget()) {
      summary.undecided++;
      entries.push({ path, status: 'undecided', before, after, reason: 'schema diff analysis budget' });
      continue;
    }
    const diff = diffPatternPair(before, after, { python: version, ...analyzeOpts });
    if (diff.status === 'undecided') summary.undecided++;
    else if (diff.status === 'wont-load') summary.wontLoad++;
    else if (diff.status === 'not-supported') summary.notSupported++;
    else if (diff.status === 'equivalent') summary.unchanged++;
    else if (diff.status === 'resolved') summary.loadFixed++;
    for (const cat of diff.categories) summary[cat]++;
    entries.push({ path, before, after, ...diff });
  }

  return {
    python: version,
    summary,
    problems: [...oldIdx.problems.map((p) => ({ side: 'old', ...p })),
      ...newIdx.problems.map((p) => ({ side: 'new', ...p }))],
    entries,
  };
}

/**
 * Unified exit-code contract (same precedence as --schema):
 *   live contradiction -> 4, any 1 -> 1, internal error -> 4,
 *   any 3 (problem or neither-loads) -> 3, any 2 -> 2, else 0.
 */
export function schemaDiffExitCode(report) {
  if (report.entries.some((e) => e.live && !e.live.agrees)) return 4;
  const addedLoadOne = (e) => e.status === 'added' && e.verdict === 'wont-load'
    && (e.pythonLoads || e.javascriptLoads);
  const addedDifferent = (e) => e.status === 'added' && e.verdict === 'different';
  const changedLoadOne = (e) => e.loadStatus === 'new-one-side' || e.loadStatus === 'switched-side';
  if (report.entries.some((e) => e.categories?.includes('newDisagreement')
    || addedDifferent(e) || addedLoadOne(e) || changedLoadOne(e))) {
    return 1;
  }
  if (report.entries.some((e) => e.verdict === 'error' || e.status === 'error')) return 4;
  const hasProblems = (report.problems?.length ?? 0) > 0;
  const addedNeither = (e) => e.status === 'added' && e.verdict === 'wont-load';
  const changedNeither = (e) => e.loadStatus === 'new-neither';
  if (hasProblems || report.entries.some((e) => addedNeither(e) || changedNeither(e))) return 3;
  if (report.summary.undecided > 0 || report.summary.notSupported > 0
    || report.entries.some((e) => e.loadStatus === 'same-one-side')) {
    return 2;
  }
  return 0;
}
