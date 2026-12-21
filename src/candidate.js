// "Try your own fix": checks a portable version someone wrote by hand, with the same two proofs the
// tool demands of its own rewrites (src/fix.js). Proof 1: Python and JavaScript agree on the candidate
// for every string. Proof 2: JavaScript accepts exactly the strings it accepted with the original.
// A candidate that fails either is refused with the shortest string that shows why.
//
// The CLI (--fix-candidate) and the page both call judgeCandidate, so they give the same answer.

import { analyze, compareReadings } from './analyze.js';
import { checkFix } from './fix.js';
import { DEFAULT_SEARCH_LIMITS } from './compare.js';
import { showString } from './format.js';

/**
 * @param {string} original the pattern as it is now
 * @param {string} candidate the proposed portable version
 * @param {{python: string, config?: Record<string, any>, limits?: Record<string, any>}} options
 * @returns {{ok: boolean, original: string, candidate: string, python: string, reason?: string,
 *   failed?: 'agree' | 'unchanged', proofs?: Record<string, any>, suggested: string | null, refusal?: string,
 *   undecidable?: boolean, originalVerdict?: string, notes?: string[], live?: Record<string, any>,
 *   undecided?: boolean}}
 */
export function judgeCandidate(original, candidate, { python, config = {}, limits = DEFAULT_SEARCH_LIMITS }) {
  const base = { original, candidate, python };
  const before = analyze(original, { ...config, python });
  const suggested = before.fix?.pattern ?? null;
  if (before.verdict === 'not-supported' || before.verdict === 'undecided') {
    // The original's own meaning is unknown, so no candidate can be held to it. Say so about the
    // original, never about the candidate.
    const why = before.verdict === 'not-supported'
      ? `uses ${before.feature}, which cannot be compared yet`
      : `could not be decided (${before.reason})`;
    return { ...base, ok: false, suggested, undecidable: true, originalVerdict: before.verdict,
      refusal: `The original pattern ${why}, so there is no proved meaning for a fix to keep.` };
  }
  if (!before.javascriptLoads) {
    // Proof 2 keeps JavaScript's meaning; with no meaning to keep, there is nothing to prove.
    return { ...base, ok: false, suggested, refusal: 'JavaScript does not load the original pattern, so there is'
      + ' no meaning for a fix to keep. Make the original load in JavaScript first.' };
  }
  const proofs = checkFix(original, candidate, python, limits, { analyze, compareReadings, config });
  const agreeVerdict = proofs.agree.verdict;
  if (agreeVerdict === 'not-supported' || agreeVerdict === 'wont-load') {
    const what = agreeVerdict === 'wont-load' ? 'does not load in both languages'
      : `uses ${featureOf(candidate, python, config)}, which cannot be compared yet`;
    return { ...base, ok: false, suggested, proofs, failed: 'agree', reason: `The candidate ${what}.`,
      undecidable: agreeVerdict === 'not-supported' };
  }
  if (proofs.ok) return { ...base, ok: true, suggested, proofs };
  return { ...base, ok: false, suggested, proofs, ...unresolved(proofs) };
}

// A proof that found a string is a refusal, whichever proof it was. Only when neither proof found
// one is the candidate undecided (a proof did not finish) or not supported, never refused.
/** @returns {{failed: 'agree' | 'unchanged', reason?: string, undecidable?: boolean, undecided?: boolean}} */
function unresolved(proofs) {
  const { agree, javascriptUnchanged: unchanged } = proofs;
  if (agree.verdict === 'different') return { failed: 'agree', reason: proofs.reason };
  if (unchanged.verdict === 'different') {
    return { failed: 'unchanged', reason: unchangedReason(unchanged) };
  }
  const failed = agree.verdict === 'same' ? 'unchanged' : 'agree';
  if (unchanged.verdict === 'not-supported' && agree.verdict === 'same') {
    return { failed, reason: proofs.reason, undecidable: true };
  }
  const open = [agree, unchanged].some((p) => p.verdict === 'undecided');
  return { failed, reason: proofs.reason, ...(open ? { undecided: true } : {}) };
}

function unchangedReason(unchanged) {
  const when = unchanged.acceptedBy === 'original'
    ? 'matched before and would not now'
    : 'would match now and did not before';
  return `It would change what JavaScript accepts: ${showString(unchanged.witness)} ${when}.`;
}

function featureOf(candidate, python, config) {
  return analyze(candidate, { ...config, python, explain: false, fix: false }).feature ?? 'a feature';
}

/** One line for each proof, in the words the CLI and the page both show. */
export function describeProofs(report) {
  const { agree, javascriptUnchanged: unchanged } = report.proofs;
  return { agree: agreeLine(agree, report.python), unchanged: unchangedLine(unchanged) };
}

function agreeLine(agree, python) {
  const goal = `Python ${python} and JavaScript agree on the candidate, for every string`;
  if (agree.verdict === 'same') return `passed: ${goal}`;
  if (agree.verdict === 'different') {
    const side = agree.matchedBy === 'python' ? `Python ${python}` : 'JavaScript';
    return `failed: they split on ${showString(agree.witness)} (only ${side} matches it)`;
  }
  if (agree.verdict === 'undecided') return `did not finish: ${agree.reason ?? 'the search ran out of budget'}`;
  const words = { 'wont-load': "it won't load in both", 'not-supported': 'it uses a feature not supported yet' };
  return `not reached: ${words[agree.verdict] ?? agree.verdict}`;
}

function unchangedLine(unchanged) {
  if (unchanged.verdict === 'same') return 'passed: JavaScript accepts exactly the strings it accepted before';
  if (unchanged.verdict === 'different') {
    const when = unchanged.acceptedBy === 'original'
      ? 'matched before and does not now'
      : 'matches now and did not before';
    return `failed: ${showString(unchanged.witness)} ${when}`;
  }
  if (unchanged.verdict === 'undecided') return `did not finish: ${unchanged.reason ?? 'the search ran out of budget'}`;
  if (unchanged.verdict === 'not-supported') return `not reached: the candidate uses ${unchanged.feature}`;
  return 'not reached: the candidate could not be read as JavaScript';
}
