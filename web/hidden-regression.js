// Construct the planted exception and export regression checks from confirmed witnesses.
import { PATTERNS, INPUTS, CONTROL } from './keep-tests.js';

export function plantedCandidate(length) {
  if (!Number.isInteger(length) || length < 2 || length > 99) throw new RangeError('Choose a length from 2 to 99.');
  return PATTERNS.repair + '|^\\x20{' + length + '}(?![\\s\\S])';
}

export function witnessLabel(text) {
  return /^ +$/.test(text) ? 'SPACE x ' + text.length + ' (U+0020)' : JSON.stringify(text);
}

// Only export a witness confirmed by the native engine in the bounded candidate worker.
export function regressionTest(report, pattern = report.suggested) {
  const live = report.live;
  const proof = report.proofs?.javascriptUnchanged;
  if (proof?.verdict !== 'different' || typeof proof.witness !== 'string'
    || live?.witness !== proof.witness || typeof live.original !== 'boolean'
    || typeof live.candidate !== 'boolean' || live.original === live.candidate
    || live.original !== (proof.acceptedBy === 'original')
    || live.suggested !== live.original || !report.suggested) return null;
  return [
    "import assert from 'node:assert/strict';",
    '// Replace this pattern with the version you want to check.',
    'const pattern = new RegExp(' + JSON.stringify(pattern) + ', "u");',
    'const input = ' + JSON.stringify(live.witness) + ';',
    'assert.equal(pattern.test(input), ' + live.original + ', "Regression on " + JSON.stringify(input));',
    'console.log("Regression test passed");',
    '',
  ].join('\n');
}

// The special family adds just one full string to the existing portable repair.
export function challengeRows(report) {
  const witness = report.live?.witness;
  if (report.original !== PATTERNS.new || report.python !== '3.14'
    || typeof witness !== 'string' || !/^ +$/.test(witness)
    || witness.length < 2 || witness.length > 99
    || report.candidate !== plantedCandidate(witness.length)
    || report.proofs?.agree?.verdict !== 'same' || !regressionTest(report)) return null;
  const candidate = new RegExp(report.candidate, 'u');
  if (report.suggested !== PATTERNS.repair) return null;
  const repair = new RegExp(report.suggested, 'u');
  const old = new RegExp(PATTERNS.old, 'u');
  const original = new RegExp(PATTERNS.new, 'u');
  const tried = new RegExp(PATTERNS.tried, 'u');
  const rows = [...INPUTS, CONTROL].map(input => ({
    ...input, answers: [...input.answers, candidate.test(input.text)],
  }));
  const added = { text: witness, name: witnessLabel(witness), answers: [false, false, false, false, true] };
  const all = [...rows, added];
  if (!rows.every(row => row.answers[2] === row.answers[4])
    || !all.every(row => old.test(row.text) === row.answers[0] && original.test(row.text) === row.answers[2]
      && repair.test(row.text) === row.answers[2] && tried.test(row.text) === row.answers[3])
    || !candidate.test(witness)) return null;
  return { rows, added };
}

/** Re-run all five cases for each Python behaviour and the actual suggested repair. */
export async function replayChallenge(python, { rows, added }, report) {
  const cases = [...rows, added];
  const inputs = cases.map(row => row.text);
  for (const [pattern, column, label] of [
    [PATTERNS.old, 0, 'old rule'], [PATTERNS.new, 1, 'Python edit'],
    [PATTERNS.tried, 3, 'hand repair'], [report.candidate, 4, 'planted repair'],
    [report.suggested, 2, 'suggested repair'],
  ]) {
    const answer = await python.check(pattern, inputs);
    if (!answer.loads || answer.results?.length !== inputs.length) {
      return { ok: false, reason: label + ' did not load or returned incomplete answers' };
    }
    const wrong = cases.findIndex((row, index) => answer.results[index] !== row.answers[column]);
    if (wrong >= 0) return { ok: false, reason: label + ' on ' + cases[wrong].name };
  }
  return { ok: true };
}
