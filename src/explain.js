// Finds which rule makes Python and JavaScript disagree.
//
// For a witness string, switch one Python rule at a time to JavaScript's and ask
// whether Python's answer on that string flips to JavaScript's. A rule that flips
// it is a cause. If no single rule does, try pairs. Then keep the cause switched
// and compare again over every string: if a difference remains, it has another
// cause, found the same way. On a SemVer pattern this finds $ first, then \d.

import { anchorMode } from './options.js';
import { matcher } from './backward.js';
import { parse } from './parse.js';
import { python, javascript, RULES } from './dialects.js';
import { Alphabet, setsOf } from './machine.js';

/**
 * @param {Function} compareReadings from analyze.js, passed in to avoid an import cycle
 * @returns {Array<{rules: string[], witness: string, matchedBy: string}>} causes in the
 *   order found. An entry with rules [] means no single rule or pair explains it.
 */
export function explainDifferences(pattern, version, firstWitness, limits, compareReadings, config = {}) {
  const js = javascript(config);
  const jsAst = parse(pattern, js).ast;
  const jsMatches = (text) => runOn(jsAst, js, text);
  const causes = [];
  const switched = [];
  let witness = firstWitness;

  while (witness !== null && causes.length < Object.keys(RULES).length) {
    const target = jsMatches(witness);
    const used = parse(pattern, python(version, config)).used;
    if (config.ignoreCase) used.add('case');
    if (config.multiline) used.add('lineStart');
    if (config.mode && config.mode !== 'search') used.add('matchMode');
    const candidates = Object.keys(RULES).filter((rule) => used.has(rule) && !switched.includes(rule));
    const found = findCause(pattern, version, switched, witness, target, candidates, config);
    causes.push({ rules: found, witness, matchedBy: target ? 'javascript' : 'python' });
    if (found.length === 0) break;
    switched.push(...found);

    const pyDialect = python(version, { ...config, asJavaScript: switched });
    const next = compareReadings(anchorMode(parse(pattern, pyDialect).ast, pyDialect.config.mode), pyDialect, jsAst, js, limits);
    witness = next.verdict === 'different' ? next.witness : null;
  }
  return causes;
}

function findCause(pattern, version, switched, witness, target, candidates, config) {
  const flips = (rules) => pythonMatches(pattern, version, [...switched, ...rules], witness, config) === target;
  for (const rule of candidates) {
    if (flips([rule])) return [rule];
  }
  for (let a = 0; a < candidates.length; a++) {
    for (let b = a + 1; b < candidates.length; b++) {
      if (flips([candidates[a], candidates[b]])) return [candidates[a], candidates[b]];
    }
  }
  return [];
}

function pythonMatches(pattern, version, switched, text, config) {
  const dialect = python(version, { ...config, asJavaScript: switched });
  return runOn(anchorMode(parse(pattern, dialect).ast, dialect.config.mode), dialect, text);
}

function runOn(ast, dialect, text) {
  return matcher(ast, dialect, new Alphabet(setsOf(ast, dialect))).matches(text);
}
