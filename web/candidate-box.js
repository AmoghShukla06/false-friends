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
import { nonDefault } from '../src/options.js';
import { appliesTo, javascriptTests, pythonTests } from './keep-tests.js';
import { plantedCandidate, witnessLabel, regressionTest, challengeRows, replayChallenge } from './hidden-regression.js';
import { confusedPairs, smallestSuite } from './minimal-suite.js';
import { copy } from './fix-panel.js';

const LIMIT_MS = 15000;
let current = null;
let preset = null;
let clearRequested = false;
let tries = null;

/** Shows a row of prepared attempts for this pattern, each held to both proofs in a running table. */
export function presetAttempts(pattern, attempts) {
  tries = { pattern, attempts };
}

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

/** A new main-pattern request invalidates the old worker and cached verdict. */
export function resetCandidateView() {
  current?.stop();
  current = null;
}

/** The box for this answer; the same element for as long as the pattern, version and options stay. */
export function candidateBox(result, getPython) {
  const key = JSON.stringify([result.pattern, result.python, result.options]);
  if (current?.key === key) {
    if (tries?.pattern === result.pattern) current.showTries(tries.attempts);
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
  current = { key, ...build(result, getPython) };
  if (tries?.pattern === result.pattern) current.showTries(tries.attempts);
  return current.node;
}

function build(result, getPython) {
  const box = el('form', 'candidate');
  box.noValidate = true;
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
  const table = triesTable();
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
      const nodes = data.error ? [el('p', 'note', data.error)] : verdict(data.report, use, result.options, getPython);
      out.replaceChildren(...nodes);
      if (data.report) table.record(data.report);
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
  if (appliesTo(result) && !nonDefault(result.options)) box.insertBefore(challengeControl(use), row);
  box.addEventListener('submit', (event) => {
    event.preventDefault();
    check();
  });
  // Editing the text withdraws its verdict and stops its check: an old "Accepted" never sits by new text.
  field.addEventListener('input', () => {
    stop();
    out.replaceChildren(el('p', 'note', 'Edited: press Check my fix to prove this version.'));
  });
  if (preset?.pattern === result.pattern) {
    const value = preset.candidate;
    preset = null;
    apply(value);
  }
  return { node: box, stop, apply, clear, showTries: (attempts) => showTries(box, row, table, attempts, use) };
}

function challengeControl(use) {
  const challenge = el('div', 'candidate-challenge');
  const length = el('input');
  Object.assign(length, { type: 'number', min: '2', max: '99', step: '1', value: '32', required: true });
  length.setAttribute('aria-label', 'Length of hidden exception');
  const launch = el('button', 'check', 'Try to fool it');
  launch.type = 'button';
  launch.addEventListener('click', () => {
    if (!length.checkValidity()) return length.reportValidity();
    use(plantedCandidate(Number(length.value)));
  });
  challenge.append(el('h5', null, 'Can a portable repair hide one bad input?'),
    el('p', 'note', 'Choose the length of a planted exception. The original four checks all miss it.'),
    length, launch);
  return challenge;
}

// Puts one button per prepared attempt above the field, once, and the running table under the result.
function showTries(box, row, table, attempts, use) {
  if (box.contains(table.node)) return;
  const buttons = el('div', 'tries-buttons');
  for (const attempt of attempts) {
    const button = el('button', 'check', attempt.label);
    button.type = 'button';
    button.addEventListener('click', () => use(attempt.candidate));
    buttons.append(button);
  }
  box.insertBefore(buttons, row);
  box.append(table.node);
}

// One row per candidate checked: did the languages agree on it, did JavaScript keep its meaning, and
// so is it safe. A fix can pass either proof alone and still be wrong; the table shows why both exist.
const PROOF_WORDS = { same: 'yes', different: 'no', undecided: 'unproved', 'not-supported': 'not supported' };

/** One proof in words: only a finished proof says yes or no; anything short of that says so. */
export function proofWord(proof) {
  if (!proof) return 'not checked';
  return PROOF_WORDS[proof.verdict] ?? 'unproved';
}

/** Safe: yes when both proofs pass, no only when one proof found a difference, else unproved. */
export function safeWord(report) {
  if (report.ok) return 'yes';
  const proofs = Object.values(report.proofs ?? {});
  return proofs.some((proof) => proof?.verdict === 'different') ? 'no' : 'unproved';
}

function triesTable() {
  const node = el('table', 'tries');
  const head = el('tr');
  for (const word of ['Candidate', 'Languages agree', 'JavaScript kept', 'Safe']) head.append(el('th', null, word));
  const body = el('tbody');
  const thead = el('thead');
  thead.append(head);
  node.append(thead, body);
  const rows = new Map();
  const record = (report) => {
    const proofs = report.proofs ?? {};
    const tr = el('tr');
    const safe = safeWord(report);
    tr.append(el('td', 'tries-pattern', report.candidate), el('td', null, proofWord(proofs.agree)),
      el('td', null, proofWord(proofs.javascriptUnchanged)),
      el('td', { yes: 'safe', no: 'unsafe' }[safe] ?? 'unproved', safe));
    rows.get(report.candidate)?.remove();
    rows.set(report.candidate, tr);
    body.append(tr);
  };
  return { node, record };
}

function verdict(report, use, options, getPython) {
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
    if (!nonDefault(options)) {
      const script = regressionTest(report);
      if (script) {
        const button = el('button', 'copy', 'Copy regression test');
        button.type = 'button';
        const code = el('pre', 'keep-code');
        button.addEventListener('click', () => {
          code.textContent = script;
          copy(script, button, 'regression test', code);
        });
        nodes.push(el('p', 'note', `Discovered input: ${witnessLabel(report.live.witness)}. `
          + 'The copied Node test expects the original JavaScript answer.'), button, code);
        const challenge = challengeRows(report);
        if (challenge) nodes.push(challengePanel(challenge, report, getPython));
      }
    }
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

function challengePanel({ rows, added }, report, getPython) {
  const section = el('section', 'keep-tests');
  section.append(el('h4', null, 'A new behaviour defeats the minimum suite'));
  const table = el('table', 'keep-table challenge-table');
  const head = el('tr');
  const labels = ['Old rule', 'Python edit', 'JS / proved repair', 'Hand repair', 'Planted repair'];
  for (const label of ['Input', ...labels]) head.append(el('th', null, label));
  const thead = el('thead');
  thead.append(head);
  const body = el('tbody');
  table.append(thead, body);
  const status = el('p', 'keep-status');
  status.setAttribute('aria-live', 'polite');
  const toggle = el('button', 'check', 'Add the missing test');
  toggle.type = 'button';
  const exports = el('div', 'keep-export');
  for (const [label, script] of [['Copy five JavaScript checks', javascriptTests(report.suggested, [added])],
    ['Copy five Python checks', pythonTests(report.suggested, [added])]]) {
    const button = el('button', 'copy', label);
    button.type = 'button';
    const code = el('pre', 'keep-code');
    button.addEventListener('click', () => {
      code.textContent = script;
      copy(script, button, label, code);
    });
    exports.append(button, code);
  }
  let included = false;
  const draw = () => {
    const shown = included ? [...rows, added] : rows;
    body.replaceChildren();
    for (const row of shown) {
      const tr = el('tr');
      tr.append(el('th', null, row.name));
      for (const [index, answer] of row.answers.entries()) {
        const word = answer ? 'accepts' : 'rejects';
        const cell = el('td', word, word);
        cell.dataset.label = labels[index];
        tr.append(cell);
      }
      body.append(tr);
    }
    const matrix = shown.map(row => row.answers);
    const all = [...rows, added].map(row => row.answers);
    const pairs = confusedPairs(all, matrix.map((_, index) => index));
    const minimum = smallestSuite(matrix);
    status.textContent = pairs.length
      ? '4/4 existing checks pass on the planted repair. It looks identical to the intended rule.'
      : '4/5 checks pass on the planted repair. The proved repair passes all five. '
        + `${minimum.rows.length} distinguishing inputs separate all five behaviours.`;
    toggle.textContent = included ? 'Remove the missing test' : 'Add the missing test';
    exports.style.display = included ? '' : 'none';
  };
  toggle.addEventListener('click', () => { included = !included; draw(); });
  section.append(table, status, toggle, exports, el('p', 'note',
    'Exactly this string is added by the planted anchored branch. Every separating suite needs it, '
    + 'plus at least three inputs for the original four behaviours. Python column uses the verified '
    + 'recorded profile; other columns use JavaScript.'));
  addLiveReplay(section, { rows, added }, report, getPython, exports, toggle);
  draw();
  return section;
}

function addLiveReplay(section, challenge, report, getPython, exports, toggle) {
  const button = el('button', 'check', 'Replay all five in real Python');
  button.type = 'button';
  const status = el('p', 'note');
  status.setAttribute('aria-live', 'polite');
  button.addEventListener('click', async () => {
    const python = getPython?.();
    if (!python || python.minor !== '3.14') {
      status.textContent = 'Python 3.14 is unavailable right now. Recorded answers remain labelled. Try again.';
      return;
    }
    button.disabled = true;
    status.textContent = 'Running the old rule, edit, hand repair, planted repair and suggested repair...';
    try {
      const replay = await replayChallenge(python, challenge, report);
      if (!section.isConnected) return;
      if (!replay.ok) {
        status.textContent = 'Live disagreement: ' + replay.reason + '. Five-case exports withdrawn.';
        section.querySelector('.keep-status').textContent = 'The recorded five-case claim is disputed by live Python.';
        section.querySelector('.challenge-table').style.display = 'none';
        toggle.disabled = true;
        exports.replaceChildren();
        button.style.display = 'none';
      } else {
        status.textContent = `${python.name}: 25/25 live answers agree with the expected results. `
          + 'The suggested repair passes all five regression checks.';
      }
    } catch {
      status.textContent = 'Python did not finish the replay. Recorded answers remain labelled. Try again.';
    } finally {
      button.disabled = false;
    }
  });
  section.append(button, status);
}
