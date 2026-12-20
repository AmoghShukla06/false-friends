// Regression Lab: compare a "Before" and "After" regex directly in the page.
// Uses the same 4-machine product walk (src/diff-schema.js diffPatterns) as
// --diff-schema, lets the visitor replay the witness in both real engines
// (Pyodide and this browser's JavaScript), prove a safe repair, and apply that
// repair as After to watch the regression disappear.
//
// Every piece of text goes in with textContent via el(). Stale worker or engine
// replies are dropped with createRequestGate() from src/freshness.js.

import { showString, codePoints } from '../src/format.js';
import { createRequestGate } from '../src/freshness.js';
import { el } from './dom.js';

export const REGRESSION_DEFAULT = {
  before: '^[0-9]{4}-(0[1-9]|1[0-2])-01(?![\\s\\S])',
  after: '^\\d{4}-(0[1-9]|1[0-2])-01$',
};
const PAGE_PYTHON = '3.14';
const LABELS = {
  newDisagreement: 'New disagreement (regression)',
  resolvedDisagreement: 'Resolved disagreement',
  pythonChanged: 'Python behaviour changed',
  javascriptChanged: 'JavaScript behaviour changed',
};

function describeWitness(text, names) {
  const cp = codePoints(text);
  const odd = Array.from(text)
    .map((c, i) => ({ c, code: c.codePointAt(0), label: names?.[i] ? `${cp[i]} ${names[i]}` : cp[i] }))
    .filter((x) => x.code < 0x20 || x.code > 0x7e);
  if (!odd.length) return showString(text);
  const uniq = [...new Set(odd.map((x) => x.label))];
  return `${showString(text)} (${uniq.join(', ')})`;
}

function makeGrid(finding) {
  const table = el('table', 'reg-grid');
  const head = el('tr');
  head.append(el('th', null, ''), el('th', 'lang python', 'Python'), el('th', 'lang javascript', 'JavaScript'));
  const thead = el('thead');
  thead.append(head);
  const body = el('tbody');
  const rowFor = (label, state) => {
    const tr = el('tr');
    // Before did not load in both engines, so it has no answer to compare.
    if (!state) {
      tr.append(el('th', null, label), el('td', 'answer', 'Not compared'), el('td', 'answer', 'Not compared'));
      return tr;
    }
    tr.append(
      el('th', null, label),
      el('td', state.python ? 'answer matches' : 'answer no-match', state.python ? 'Accepts' : 'Rejects'),
      el('td', state.javascript ? 'answer matches' : 'answer no-match', state.javascript ? 'Accepts' : 'Rejects'),
    );
    return tr;
  };
  body.append(rowFor('Before', finding.old), rowFor('After', finding.new));
  table.append(thead, body);
  const wrap = el('div', 'grid-scroll');
  wrap.append(table);
  return wrap;
}

function defaultWorker() {
  return new Worker(new URL('./workers/diff.js', import.meta.url), { type: 'module' });
}

function candidateWorker() {
  return new Worker(new URL('./workers/candidate.js', import.meta.url), { type: 'module' });
}

function waitPythonOnce(pythonEngine, waitForPython) {
  const ready = pythonEngine();
  if (ready) return Promise.resolve(ready);
  return new Promise((resolve) => waitForPython(resolve));
}

function renderSummary(diff, primary, names) {
  if (diff.status === 'equivalent') {
    const text = 'Equivalent: Before and After accept the same strings in both languages, so nothing regressed.';
    return [el('p', 'reg-verdict same', text)];
  }
  if (diff.status === 'wont-load') {
    return [el('p', 'reg-verdict alert', `Won't load: ${diff.reason ?? 'syntax error'}`)];
  }
  if (diff.status === 'not-supported') {
    return [el('p', 'reg-verdict', `Not supported: ${diff.feature ?? 'unsupported feature'}`)];
  }
  if (diff.status === 'undecided') {
    return [el('p', 'reg-verdict', `Undecided: ${diff.reason ?? 'budget exceeded'}`)];
  }
  if (diff.loadStatus === 'resolved-load' && !diff.categories.includes('newDisagreement')) {
    return [el('p', 'reg-verdict same', diff.reason ?? 'Resolved: both engines load the new pattern.')];
  }
  const nodes = [];
  const head = diff.categories.includes('newDisagreement')
    ? 'New disagreement (regression)'
    : diff.categories.includes('resolvedDisagreement')
      ? 'Regression resolved'
      : 'Behaviour changed (no new disagreement)';
  const cls = diff.categories.includes('newDisagreement') ? 'reg-verdict different' : 'reg-verdict same';
  nodes.push(el('p', cls, head));
  if (diff.loadStatus === 'resolved-load') {
    nodes.push(el('p', 'note', `Before did not load in both engines; ${diff.reason}.`));
  }
  if (primary) {
    nodes.push(el('p', 'reg-witness', `Shortest witness: ${describeWitness(primary.witness, names)}`));
    nodes.push(makeGrid(primary));
  }
  for (const cat of diff.categories) {
    const f = diff.findings[cat];
    if (f) nodes.push(el('p', 'note', `${LABELS[cat] ?? cat}: ${showString(f.witness)}`));
  }
  return nodes;
}

function wireReplayButton(ctx, primary, liveOut) {
  const { before, after, version, javascript, pythonEngine, waitForPython, isLive } = ctx;
  const replayBtn = el('button', 'check', 'Replay in real engines');
  replayBtn.type = 'button';
  replayBtn.addEventListener('click', async () => {
    if (!isLive()) return;
    liveOut.replaceChildren(el('p', 'note', 'Running the witness in real engines...'));
    const hasOld = primary.old !== null;
    const jsOld = hasOld ? await javascript.check(before, [primary.witness]) : null;
    const jsNew = await javascript.check(after, [primary.witness]);
    if (!isLive()) return;
    if (version !== PAGE_PYTHON) {
      liveOut.replaceChildren(el('p', 'note',
        `partial: Python ${version} cannot run in this page. JavaScript gave `
        + `${hasOld ? `before=${jsOld.results?.[0] ? 'accept' : 'reject'}, ` : ''}`
        + `after=${jsNew.results?.[0] ? 'accept' : 'reject'}.`));
      return;
    }
    const py = await waitPythonOnce(pythonEngine, waitForPython);
    if (!isLive()) return;
    if (!py) {
      liveOut.replaceChildren(el('p', 'note', `partial: Python ${PAGE_PYTHON} did not load.`));
      return;
    }
    const [pyOld, pyNew, names] = await Promise.all([
      hasOld ? py.check(before, [primary.witness], {}) : null,
      py.check(after, [primary.witness], {}),
      py.names(primary.witness).catch(() => null),
    ]);
    if (!isLive()) return;
    const oldOk = !hasOld
      || (jsOld.results?.[0] === primary.old.javascript && pyOld.results?.[0] === primary.old.python);
    const ok = oldOk && jsNew.results?.[0] === primary.new.javascript && pyNew.results?.[0] === primary.new.python;
    const msg = ok
      ? `Confirmed live on ${describeWitness(primary.witness, names)}.`
      : 'ENGINE DISAGREEMENT: real engines did not match the calculation.';
    liveOut.replaceChildren(el('p', ok ? 'challenge-verdict held' : 'challenge-verdict caught', msg));
  });
  return replayBtn;
}

function renderDiffView(output, diff, ctx, applyRepair) {
  // A pattern that now loads in both engines but differs carries its witness at the top level.
  const loadFixed = diff.loadStatus === 'resolved-load' && diff.witness !== undefined
    ? { witness: diff.witness, old: null,
      new: { python: diff.matchedBy === 'python', javascript: diff.matchedBy === 'javascript' } }
    : null;
  const primary = diff.findings?.newDisagreement ?? loadFixed ?? diff.findings?.resolvedDisagreement
    ?? diff.findings?.pythonChanged ?? diff.findings?.javascriptChanged ?? null;
  const nodes = renderSummary(diff, primary, null);
  const liveOut = el('div', 'reg-live');
  const fixOut = el('div', 'reg-fix');
  const actions = el('div', 'reg-actions');

  if (primary) actions.append(wireReplayButton(ctx, primary, liveOut));
  if (diff.suggestedFix) {
    const proveBtn = el('button', 'check', 'Prove a safe repair');
    proveBtn.type = 'button';
    const applyBtn = el('button', 'check', 'Use this repair as After');
    applyBtn.type = 'button';
    proveBtn.addEventListener('click', () => {
      if (!ctx.isLive()) return;
      fixOut.replaceChildren(el('p', 'note', 'Proving the repair...'));
      // The proof runs in the candidate worker so a slow proof never freezes the page.
      const own = ctx.makeCandidateWorker();
      own.onmessage = ({ data }) => {
        own.terminate();
        if (!ctx.isLive()) return;
        const checked = data.report ?? { ok: false, reason: data.error };
        const msg = checked.ok
          ? `Safe repair proved: ${diff.suggestedFix} (both languages agree and JavaScript is unchanged).`
          : `Repair refused: ${checked.reason ?? checked.refusal ?? 'proof did not pass'}`;
        fixOut.replaceChildren(el('p', checked.ok ? 'challenge-verdict held' : 'challenge-verdict caught', msg));
      };
      own.postMessage({ original: ctx.after, candidate: diff.suggestedFix, python: ctx.version, config: {} });
    });
    applyBtn.addEventListener('click', () => applyRepair(diff.suggestedFix));
    actions.append(proveBtn, applyBtn);
  }
  output.replaceChildren(...nodes, ...(actions.hasChildNodes() ? [actions] : []), liveOut, fixOut);
}

/** Set up the interactive Regression Lab panel in the page. */
export function setUpRegressionLab(parts) {
  const {
    beforeInput, afterInput, output, python, javascript, pythonEngine, waitForPython,
    onHashChange, makeWorker = defaultWorker, makeCandidateWorker = candidateWorker,
  } = parts;
  const gate = createRequestGate();
  let worker = null;
  let timer = null;

  const stop = () => {
    clearTimeout(timer);
    timer = null;
    gate.cancel();
    worker?.terminate();
    worker = null;
  };

  const applyRepair = (fix) => {
    afterInput.value = fix;
    onHashChange?.();
    run({ now: true });
  };

  const run = ({ now = false } = {}) => {
    stop();
    const mine = gate.next();
    const fire = () => {
      if (!gate.isCurrent(mine)) return;
      const before = beforeInput.value;
      const after = afterInput.value;
      const version = python();
      output.replaceChildren(el('p', 'note', 'Comparing Before and After...'));
      const own = makeWorker();
      worker = own;
      own.onmessage = ({ data }) => {
        if (!gate.isCurrent(mine)) return own.terminate();
        own.terminate();
        worker = null;
        if (data.error) return output.replaceChildren(el('p', 'note', data.error));
        const ctx = { before, after, version, javascript, pythonEngine, waitForPython, makeCandidateWorker,
          isLive: () => gate.isCurrent(mine) };
        renderDiffView(output, data.diff, ctx, applyRepair);
      };
      own.onerror = (event) => {
        if (!gate.isCurrent(mine)) return;
        own.terminate();
        worker = null;
        output.replaceChildren(el('p', 'note', event.message || 'The diff worker failed to start.'));
      };
      own.postMessage({ before, after, python: version, options: {} });
    };
    if (now) fire();
    else timer = setTimeout(fire, 150);
  };

  beforeInput.addEventListener('input', () => { onHashChange?.(); run(); });
  afterInput.addEventListener('input', () => { onHashChange?.(); run(); });
  return { run, stop };
}
