// "Try your own fix": under the portable version, a box where you type the rewrite you would have
// written. It is held to the same two proofs as the tool's own fix, and a refusal shows the
// shortest string that proves it wrong, run in this browser's JavaScript.
//
// The page redraws the answer as live checks arrive, so the box for one pattern is built once and
// reused: what you typed and its result survive the redraws.

import { describeProofs } from '../src/candidate.js';
import { showString } from '../src/format.js';
import { el } from './dom.js';
import { isCurrent } from '../src/freshness.js';

const LIMIT_MS = 15000;
let current = null;
let preset = null;
let clearRequested = false;

/** Puts a candidate in the box for this pattern and checks it as soon as the box appears. */
export function presetCandidate(pattern, candidate) {
  preset = { pattern, candidate };
  clearRequested = false;
}

/** Clears the cached candidate box when a hash navigation removes #fix=. */
export function clearCandidate() {
  preset = null;
  clearRequested = true;
}

/** The box for this answer; the same element for as long as the pattern, version and options stay. */
export function candidateBox(result) {
  const key = JSON.stringify([result.pattern, result.python, result.options]);
  if (current?.key === key) {
    if (preset?.pattern === result.pattern) {
      const value = preset.candidate;
      preset = null;
      current.apply(value);
    } else if (clearRequested) {
      clearRequested = false;
      current.clear();
    }
    return current.node;
  }
  current?.stop();
  clearRequested = false;
  current = { key, ...build(result) };
  return current.node;
}

function build(result) {
  const box = el('form', 'candidate');
  box.append(el('h4', null, 'Try your own fix'));
  const why = 'Type the portable version you would write. It must pass the same two proofs: both languages'
    + ' agree on it, and JavaScript accepts exactly the strings it accepted before.';
  box.append(el('p', 'candidate-intro', why));
  const field = el('input', 'candidate-input');
  Object.assign(field, { type: 'text', spellcheck: false, autocomplete: 'off', placeholder: 'your rewrite' });
  field.setAttribute('aria-label', 'Your portable version');
  const button = el('button', 'check', 'Check my fix');
  button.type = 'submit';
  const row = el('div', 'candidate-row');
  row.append(field, button);
  const out = el('div', 'candidate-result');
  out.setAttribute('aria-live', 'polite');
  box.append(row, out);

  let worker = null;
  let timer = null;
  let runId = 0;
  const stop = () => {
    clearTimeout(timer);
    timer = null;
    runId++;
    worker?.terminate();
    worker = null;
  };
  const check = () => {
    stop();
    if (!field.value) return out.replaceChildren(el('p', 'note', 'Type a pattern first.'));
    const mine = runId;
    out.replaceChildren(el('p', 'note', 'Checking both proofs...'));
    const own = new Worker(new URL('./workers/candidate.js', import.meta.url), { type: 'module' });
    worker = own;
    timer = setTimeout(() => {
      if (!isCurrent(mine, runId)) return;
      stop();
      out.replaceChildren(el('p', 'note', 'The proofs took longer than 15 seconds, so they were stopped.'));
    }, LIMIT_MS);
    own.onmessage = ({ data }) => {
      if (!isCurrent(mine, runId)) return;
      stop();
      out.replaceChildren(...(data.error ? [el('p', 'note', data.error)] : verdict(data.report, use)));
    };
    const { pattern: original, python, options: config } = result;
    own.postMessage({ original, candidate: field.value, python, config });
  };
  const use = (pattern) => {
    field.value = pattern;
    check();
  };
  const apply = (value) => {
    field.value = value;
    queueMicrotask(check);
  };
  const clear = () => {
    stop();
    field.value = '';
    out.replaceChildren();
  };
  box.addEventListener('submit', (event) => {
    event.preventDefault();
    check();
  });
  // A verdict belongs to the text it was given. Editing that text withdraws it at once, and a check
  // still running for the old text is stopped, so an old "Accepted" never sits beside new text.
  field.addEventListener('input', () => {
    if (!out.hasChildNodes() && worker === null) return;
    stop();
    out.replaceChildren(el('p', 'note', 'Edited: press Check my fix to prove this version.'));
  });
  if (preset?.pattern === result.pattern) {
    const value = preset.candidate;
    preset = null;
    apply(value);
  }
  return { node: box, stop, apply, clear };
}

function verdict(report, use) {
  // The same labels as the CLI: a pattern that cannot be compared yet, or a proof that did not
  // finish, is not a refused fix.
  const unsure = { 'not-supported': 'Not supported', undecided: 'Undecided' }[report.originalVerdict]
    ?? (report.undecided ? 'Undecided' : report.undecidable ? 'Not supported' : null);
  const tone = report.ok ? 'accepted' : unsure ? 'unsure' : 'refused';
  const head = el('p', `candidate-verdict ${tone}`);
  head.append(el('strong', null, report.ok ? 'Accepted' : unsure ?? 'Refused'), ' ');
  head.append(report.ok ? 'It passes both proofs: a safe portable version.' : report.refusal ?? report.reason);
  const nodes = [head];
  if (report.proofs) {
    const lines = describeProofs(report);
    const list = el('dl', 'candidate-proofs');
    list.append(el('dt', null, 'Proof 1'), el('dd', null, lines.agree));
    list.append(el('dt', null, 'Proof 2'), el('dd', null, lines.unchanged));
    nodes.push(list);
  }
  if (report.live) {
    const said = (answer) => (answer === null ? 'does not load' : answer ? 'matches' : 'does not match');
    const line = `Run in this browser's JavaScript on ${showString(report.live.witness)}:`
      + ` your original ${said(report.live.original)}, your fix ${said(report.live.candidate)}.`;
    nodes.push(el('p', 'live-line', line));
  }
  if (!report.ok && report.suggested && report.suggested !== report.candidate) {
    const better = el('p', 'candidate-instead');
    const button = el('button', 'copy', 'Check it');
    button.type = 'button';
    button.addEventListener('click', () => use(report.suggested));
    better.append('The tool\'s proved version: ', el('code', null, report.suggested), ' ', button);
    nodes.push(better);
  }
  return nodes;
}
