// The portable version of a pattern: the same pattern, rewritten so that Python
// reads it with JavaScript's meaning, offered only after two proofs have finished.
//
// The rewrite works on the parsed pattern, never on the raw text. Each part that a
// found cause points to is replaced: \d, \w, \s, their capitals and `.` by the
// exact list of characters JavaScript means by them, a bracket class containing
// \d, \w or \s by the exact set JavaScript gives it, and `$` by (?![\s\S]),
// "nothing follows". Everything else is left as typed: [$] stays [$].
//
// Then two proofs, each over every possible string:
//   1. Python and JavaScript accept exactly the same strings with the new pattern.
//   2. JavaScript accepts exactly the same strings with the new pattern as with the
//      old one: the rewrite kept JavaScript's meaning.
// Proof 1 alone is not enough. ^0(?![\s\S]) is portable, but it is no fix for ^\d$.

import { anchorMode } from './options.js';
import { parse, Unsupported, LimitReached } from './parse.js';
import { python, javascript } from './dialects.js';
import { SCALARS, MAX_CODE_POINT } from './charset.js';
import { showString } from './format.js';
import { extraLimits } from './compare.js';

const BACKSLASH = '\\';

/** The rules a rewrite can fix. */
export const FIXABLE = ['dollar', 'digit', 'word', 'space', 'dot', 'boundary', 'lineStart'];

const NO_REPLACEMENT = {
  emptyNonBoundary: '\\B on an empty string has no simple replacement that means the same in both languages.',
  case: 'Ignoring case, the two languages treat different letters as equal, '
    + 'and no rewrite changes which letters a language folds together.',
  matchMode: 'The difference comes from the Python operation chosen (match or fullmatch), '
    + "which a rewrite of the pattern can't change for JavaScript's test().",
  legacy: 'Without the u flag, JavaScript reads the pattern by UTF-16 code units. No rewrite was attempted for that.',
  surrogateEscape: 'Without the u flag, JavaScript joins escaped surrogate halves into one character. '
    + 'No rewrite was attempted for that.',
};

/** "Nothing may follow": the true end of the string, read the same way by both. */
export const END_OF_STRING = `(?![${BACKSLASH}s${BACKSLASH}S])`;

// \b and \B written out with one-character lookarounds over JavaScript's word characters, W:
// \b is "a W behind and none ahead, or none behind and a W ahead"; \B is the other two cases.
// At either end of the string there is no character, so the "none" side holds there.
function boundaryText(node) {
  const w = classText(node.wordChars);
  return node.kind === 'boundary'
    ? `(?:(?<=${w})(?!${w})|(?<!${w})(?=${w}))`
    : `(?:(?<=${w})(?=${w})|(?<!${w})(?!${w}))`;
}

// JavaScript's multi-line ^: the start of the string, or just after \n, \r, U+2028 or U+2029.
const LINE_BREAKS = ['n', 'r', 'u2028', 'u2029'].map((e) => BACKSLASH + e).join('');
const LINE_START = `(?:(?<![${BACKSLASH}s${BACKSLASH}S])|(?<=[${LINE_BREAKS}]))`;

// Characters inside [...]. Both languages read these escapes the same way.
const SHORT = { 0x09: 't', 0x0a: 'n', 0x0b: 'v', 0x0c: 'f', 0x0d: 'r' };
const SPECIAL = new Set([0x5c, 0x5d, 0x5b, 0x5e, 0x2d]); // \ ] [ ^ -
// Python warns about a doubled &, | or ~ in a class, which may one day mean a set
// operation, so these three are written as hex escapes.
const AS_HEX = new Set([0x26, 0x7c, 0x7e]);

function hex(code, width) {
  return code.toString(16).padStart(width, '0');
}

/** One character inside [...], written so that Python and JavaScript read it alike. */
export function classChar(code) {
  if (code in SHORT) return BACKSLASH + SHORT[code];
  if (SPECIAL.has(code)) return BACKSLASH + String.fromCodePoint(code);
  if (AS_HEX.has(code) || code < 0x20 || code === 0x7f) return BACKSLASH + 'x' + hex(code, 2);
  if (code < 0x7f) return String.fromCodePoint(code);
  if (code <= 0xffff) return BACKSLASH + 'u' + hex(code, 4);
  // Python has no \u{...} and JavaScript has no \U, so above U+FFFF there is no
  // escape both read: the character itself is written. Shown on screen, it is
  // escaped like every other string.
  return String.fromCodePoint(code);
}

function rangesText(set) {
  const ranges = [];
  for (const [first, last] of set.ranges()) {
    const previous = ranges[ranges.length - 1];
    // Strings never hold lone surrogates, so a range may run straight across them.
    if (previous && previous[1] === 0xd7ff && first === 0xe000) previous[1] = last;
    else ranges.push([first, last]);
  }
  return ranges
    .map(([first, last]) => {
      if (first === last) return classChar(first);
      if (last === first + 1) return classChar(first) + classChar(last);
      return `${classChar(first)}-${classChar(last)}`;
    })
    .join('');
}

/** A bracket class that means exactly `set` (on Unicode scalar values) in both languages. */
export function classText(set) {
  const chars = set.intersect(SCALARS);
  // [] and [^] mean different things in the two languages, so never write them.
  if (chars.isEmpty()) return `[^${BACKSLASH}s${BACKSLASH}S]`;
  if (chars.equals(SCALARS)) return `[${BACKSLASH}s${BACKSLASH}S]`;
  if (chars.has(MAX_CODE_POINT)) return `[^${rangesText(SCALARS.subtract(chars))}]`;
  return `[${rangesText(chars)}]`;
}

function visit(node, see) {
  see(node);
  if (node.items) for (const item of node.items) visit(item, see);
  if (node.item) visit(node.item, see);
}

/**
 * The pattern with every part that depends on one of `rules` given JavaScript's
 * meaning. Each change records where it was in the old text and is in the new.
 * @param {string} pattern one that JavaScript loads
 * @param {string[]} rules from FIXABLE
 */
export function rewrite(pattern, rules, config = {}) {
  const { ast } = parse(pattern, javascript(config));
  const changes = [];
  const replace = (node, after, rule) => {
    changes.push({ start: node.start, end: node.end, before: pattern.slice(node.start, node.end), after, rules: rule });
  };
  visit(ast, (node) => {
    if (node.type === 'assert' && node.rule === 'dollar') {
      if (rules.includes('dollar')) replace(node, END_OF_STRING, ['dollar']);
    } else if (node.type === 'assert' && node.rule === 'boundary') {
      if (rules.includes('boundary')) replace(node, boundaryText(node), ['boundary']);
    } else if (node.type === 'assert' && node.rule === 'lineStart') {
      if (rules.includes('lineStart')) replace(node, LINE_START, ['lineStart']);
    } else if (node.type === 'set' && node.isClass) {
      const hit = FIXABLE.filter((rule) => node.classRules.has(rule) && rules.includes(rule));
      if (hit.length) replace(node, classText(node.set), hit);
    } else if (node.type === 'set' && node.rule && rules.includes(node.rule)) {
      replace(node, classText(node.set), [node.rule]);
    }
  });
  changes.sort((a, b) => a.start - b.start);
  let text = '';
  let at = 0;
  for (const change of changes) {
    change.newStart = text.length + (change.start - at);
    text += pattern.slice(at, change.start) + change.after;
    change.newEnd = text.length;
    at = change.end;
  }
  return { pattern: text + pattern.slice(at), changes };
}

/**
 * Both proofs for a candidate portable version of `original`.
 * @param {string} original
 * @param {string} candidate
 * @param {string} version
 * @param {Record<string, any>} limits
 * @param {{analyze: Function, compareReadings: Function, config?: Record<string, any>}} tools from analyze.js,
 *   passed in to avoid an import cycle
 * @returns {{ok: boolean, reason?: string, agree: Record<string, any>, javascriptUnchanged: Record<string, any>,
 *   samples: string[]}}
 */
export function checkFix(original, candidate, version, limits, { analyze, compareReadings, config = {} }) {
  // Proof 1: the two languages agree on the candidate.
  const result = analyze(candidate, { ...config, python: version, limits, explain: false, fix: false });
  const agree = { verdict: result.verdict, proof: result.proof, states: result.states };
  if (result.reason) agree.reason = result.reason;
  if (result.verdict === 'different') Object.assign(agree, { witness: result.witness, matchedBy: result.matchedBy });

  // Proof 2: JavaScript reads the candidate exactly as it read the original.
  const js = javascript(config);
  let unchanged;
  try {
    const outcome = compareReadings(parse(original, js).ast, js, parse(candidate, js).ast, js, limits);
    unchanged = { verdict: outcome.verdict, states: outcome.states };
    if (outcome.verdict === 'different') {
      const acceptedBy = outcome.matchedBy === 'python' ? 'original' : 'candidate';
      Object.assign(unchanged, { witness: outcome.witness, acceptedBy });
    }
  } catch (error) {
    // Only a real syntax error means "does not load"; a feature or a size limit is named as such.
    if (error instanceof Unsupported) unchanged = { verdict: 'not-supported', feature: error.feature };
    else if (error instanceof LimitReached) unchanged = { verdict: 'undecided', reason: error.message };
    else unchanged = { verdict: 'wont-load' };
  }

  const proofs = { agree, javascriptUnchanged: unchanged, samples: result.samples ?? [] };
  if (agree.verdict !== 'same') return { ok: false, reason: agreeFailure(result, version), ...proofs };
  if (unchanged.verdict !== 'same') return { ok: false, reason: unchangedFailure(unchanged), ...proofs };
  return { ok: true, ...proofs };
}

function agreeFailure(result, version) {
  if (result.verdict === 'different') {
    return `Python ${version} and JavaScript would still disagree, for example on ${showString(result.witness)}.`;
  }
  if (result.verdict === 'undecided') {
    const why = result.reason ?? 'the search ran out of budget';
    return `The proof that both languages agree on it did not finish: ${why}.`;
  }
  return 'The rewritten pattern does not load in both languages.';
}

function unchangedFailure(unchanged) {
  if (unchanged.verdict === 'different') {
    const when = unchanged.acceptedBy === 'original'
      ? 'matched before and would not now'
      : 'would match now and did not before';
    return `It would change what JavaScript accepts: ${showString(unchanged.witness)} ${when}.`;
  }
  if (unchanged.verdict === 'undecided') {
    return "The proof that JavaScript's meaning is unchanged did not finish: "
      + `${unchanged.reason ?? 'the search ran out of budget'}.`;
  }
  if (unchanged.verdict === 'not-supported') {
    return `The rewritten pattern uses ${unchanged.feature}, not supported yet.`;
  }
  return 'JavaScript does not load the rewritten pattern.';
}

/**
 * The verified portable version of a pattern whose verdict is DIFFERENT, or the
 * reason there is none.
 * @returns {{fix: Record<string, any>} | {noFix: string}}
 */
export function findFix(result, limits, tools) {
  const { pattern, python: version } = result;
  const causes = result.causes ?? [];
  const causeRules = causes.flatMap((cause) => cause.rules);
  const unfixable = causeRules.filter((rule) => !FIXABLE.includes(rule));
  if (unfixable.length) {
    const noFix = NO_REPLACEMENT[unfixable[0]]
      ?? 'The difference depends on the selected flags or match operation. No equivalent rewrite was proved.';
    return { noFix };
  }

  // The smallest change first: only the parts the found causes point to. If the
  // explanation was incomplete, every part a rule could affect.
  const explained = causes.length > 0 && causes.every((cause) => cause.rules.length > 0);
  const attempts = explained ? [FIXABLE.filter((rule) => causeRules.includes(rule)), FIXABLE] : [FIXABLE];
  let reason = 'Nothing in this pattern can be rewritten to remove the difference.';
  const tried = new Set();
  for (const rules of attempts) {
    const { pattern: candidate, changes } = rewrite(pattern, rules, tools.config);
    if (changes.length === 0 || tried.has(candidate)) continue;
    tried.add(candidate);
    const proofs = checkFix(pattern, candidate, version, limits, tools);
    if (!proofs.ok) {
      // A failed proof always says why; keep the last reason if one ever did not.
      reason = proofs.reason ?? reason;
      continue;
    }
    return {
      fix: {
        pattern: candidate,
        changes,
        proofs: { agree: proofs.agree, javascriptUnchanged: proofs.javascriptUnchanged },
        samples: proofs.samples,
        ...pythonChange(pattern, candidate, version, limits, tools.compareReadings, tools.config),
      },
    };
  }
  return { noFix: reason };
}

/**
 * What changes for Python: the shortest string Python matched with the old pattern
 * and won't with the new one, and the other way round. null: there is none.
 * undefined: the search did not finish.
 */
function pythonChange(original, candidate, version, limits, compareReadings, config = {}) {
  const py = python(version, config);
  const before = anchorMode(parse(original, py).ast, py.config.mode);
  const after = anchorMode(parse(candidate, py).ast, py.config.mode);
  const find = (only) => {
    const outcome = compareReadings(before, py, after, py, extraLimits(limits), only);
    if (outcome.verdict === 'different') return outcome.witness;
    return outcome.verdict === 'same' ? null : undefined;
  };
  return { pythonStops: find('a'), pythonStarts: find('b') };
}
