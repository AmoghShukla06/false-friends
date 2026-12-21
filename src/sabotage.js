// "Break the model": the same comparison as analyze(), but with one of Python's modelled rules
// replaced by JavaScript's, the way test 6 (test/break-it.test.js) breaks the model on purpose.
// The page uses it to show that the independent native challenge catches a wrong model: a broken
// model can say SAME where the real engines still split.
//
// Nothing else calls this. analyze() never takes a broken dialect, so no verdict outside the
// demonstration can come from a broken model.

import { parse, PatternError, Unsupported, LimitReached } from './parse.js';
import { python, javascript, RULES, availablePythonVersions } from './dialects.js';
import { normalizeOptions, anchorMode } from './options.js';
import { compareReadings } from './analyze.js';
import { DEFAULT_SEARCH_LIMITS } from './compare.js';

/** The rules a judge can switch off: those that hold without any option, plus comment-tokenizer. */
export const BREAKABLE = [
  ...Object.entries(RULES)
    .filter(([, rule]) => !rule.option)
    .map(([key, rule]) => ({ key, label: rule.label })),
  { key: 'comment-tokenizer', label: 'escaped ) in Python comments' },
];

/**
 * For each breakable rule, a pattern where the broken model wrongly says SAME and the real engines
 * still split on one of the challenge's default strings (pinned by test/break-it.test.js).
 */
export const BREAK_EXAMPLES = {
  dollar: '^[0-9]+$', digit: '^\\d+(?![\\s\\S])', word: '^\\w+(?![\\s\\S])', space: '^\\s(?![\\s\\S])',
  dot: '^.(?![\\s\\S])', boundary: '\\bcat\\b', emptyNonBoundary: '^\\B(?![\\s\\S])',
  'comment-tokenizer': '^(?#\\)(b|)1234',
};

/** Optional JavaScript counterpart for pair-only breakable rules (JS has no (?#...) comments). */
export const BREAK_JS = {
  'comment-tokenizer': '^b?1234',
};

/**
 * The verdict a model with Python's `rule` replaced by JavaScript's would give.
 * @returns {{verdict: string, witness?: string, matchedBy?: string, applies: boolean, reason?: string}}
 *   applies is false when switching the rule off leaves Python's reading unchanged for this pattern.
 */
export function brokenVerdict(pattern, options, rule) {
  if (!BREAKABLE.some((r) => r.key === rule)) throw new Error(`unknown rule ${rule}`);
  const version = options.python ?? availablePythonVersions()[0];
  try {
    const config = normalizeOptions(options);
    const sound = python(version, config);
    const broken = python(version, { ...config, asJavaScript: [rule] });
    const js = javascript(config);
    const jsPattern = options.js ?? BREAK_JS[rule] ?? pattern;
    const jsAst = parse(jsPattern, js).ast;
    const read = (dialect) => anchorMode(parse(pattern, dialect).ast, config.mode);
    const outcome = compareReadings(read(broken), broken, jsAst, js, DEFAULT_SEARCH_LIMITS);
    const before = compareReadings(read(sound), sound, read(broken), broken, DEFAULT_SEARCH_LIMITS);
    const result = { verdict: outcome.verdict, applies: before.verdict !== 'same' };
    if (outcome.verdict === 'different') {
      Object.assign(result, { witness: outcome.witness, matchedBy: outcome.matchedBy });
    }
    if (outcome.reason) result.reason = outcome.reason;
    return result;
  } catch (error) {
    if (error instanceof PatternError || error instanceof Unsupported || error instanceof LimitReached) {
      const reason = error.message ?? (error instanceof Unsupported ? error.feature : undefined);
      return { verdict: 'undecided', applies: false, reason };
    }
    throw error;
  }
}

/** The breakable rules that differ from JavaScript's in this Python version (3.14 already reads \B as JS does). */
export function breakableFor(version) {
  return BREAKABLE.filter(({ key }) => brokenVerdict(BREAK_EXAMPLES[key], { python: version }, key).applies);
}
