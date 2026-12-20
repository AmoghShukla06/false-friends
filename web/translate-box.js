// "Translate": two buttons under the answer. One writes a JavaScript regex that keeps the pattern's
// Python meaning, the other a Python regex that keeps its JavaScript meaning. The translation is
// proved in a worker (src/translate.js) and shown only if the proof passed, then run in this
// browser's JavaScript and, once it has loaded, in Pyodide's Python on the same strings.
//
// Like the fix box, the block for one pattern is built once and reused across the page's redraws.
// Each click starts a new generation; an answer from an older click is dropped, never drawn.

import { showString, provedText } from '../src/format.js';
import { el } from './dom.js';
import { copy } from './fix-panel.js';

const LIMIT_MS = 15000;
const WAYS = [
  { from: 'python', label: "Python's meaning, in JavaScript", target: 'JavaScript' },
  { from: 'javascript', label: "JavaScript's meaning, in Python", target: 'Python' },
];
let current = null;

const defaultWorker = () => new Worker(new URL('./workers/translate.js', import.meta.url), { type: 'module' });

/**
 * The block for this answer. pythonEngine() returns Pyodide's engine once it is ready, else null.
 * hooks.waitForPython registers a one-shot callback when Pyodide becomes ready (or fails).
 */
export function translateBox(result, pythonEngine, hooks = {}) {
  const key = JSON.stringify([result.pattern, result.python, result.options]);
  if (!hooks.fresh && current?.key === key) return current.node;
  if (!hooks.fresh) current?.stop();
  const built = build(result, pythonEngine, hooks);
  if (!hooks.fresh) current = { key, ...built };
  return built.node;
}

function build(result, pythonEngine, hooks) {
  const box = el('section', 'translate');
  box.append(el('h3', null, 'Translate'));
  box.append(el('p', 'translate-intro', 'The same meaning in the other language, shown only once it is proved'
    + ' over every string.'));
  const row = el('div', 'translate-row');
  const out = el('div', 'translate-result');
  out.setAttribute('aria-live', 'polite');
  box.append(row, out);

  const makeWorker = hooks.makeWorker ?? defaultWorker;
  const limitMs = hooks.limitMs ?? LIMIT_MS;
  let worker = null;
  let cancelWait = null;
  let generation = 0;
  const stop = () => {
    worker?.terminate();
    worker = null;
    cancelWait?.();
    cancelWait = null;
  };
  const run = (way) => startRun(way, result, { out, pythonEngine, hooks, makeWorker, limitMs, stop,
    next: () => ++generation, current: () => generation, setWorker: (w) => { worker = w; },
    setCancel: (fn) => { cancelWait = fn; } });
  for (const way of WAYS) {
    const button = el('button', 'check', way.label);
    button.type = 'button';
    const loads = way.from === 'python' ? result.pythonLoads !== false : result.javascriptLoads !== false;
    button.disabled = !loads;
    if (!loads) button.title = `${way.from === 'python' ? 'Python' : 'JavaScript'} does not load this pattern.`;
    button.addEventListener('click', () => run(way));
    row.append(button);
  }
  return { node: box, stop };
}

function startRun(way, result, ctx) {
  ctx.stop();
  const mine = ctx.next();
  ctx.out.replaceChildren(el('p', 'note', 'Translating and proving...'));
  const own = ctx.makeWorker();
  ctx.setWorker(own);
  const timer = setTimeout(() => {
    if (mine !== ctx.current()) return;
    ctx.stop();
    ctx.out.replaceChildren(el('p', 'note', 'The proof took longer than 15 seconds, so it was stopped.'));
  }, ctx.limitMs);
  own.onerror = () => {
    clearTimeout(timer);
    if (mine !== ctx.current()) return;
    ctx.stop();
    const message = 'Could not start the translation worker. Check that the server is reachable and try again.';
    ctx.out.replaceChildren(el('p', 'note', message));
  };
  own.onmessage = async ({ data }) => {
    clearTimeout(timer);
    if (mine !== ctx.current()) return;
    ctx.stop();
    if (data.error) return ctx.out.replaceChildren(el('p', 'note', data.error));
    if (!data.report.ok) return ctx.out.replaceChildren(...answer(data.report, way));
    await settleLive(data.report, way, mine, ctx);
  };
  const config = { ...result.options };
  if (way.from === 'javascript') config.mode = 'search';
  if (way.from === 'python') delete config.legacy;
  own.postMessage({ pattern: result.pattern, from: way.from, python: result.python, config });
}

async function settleLive(report, way, mine, ctx) {
  if (report.python !== '3.14') {
    const live = { unsupportedVersion: report.python };
    return ctx.out.replaceChildren(...answer({ ...report, live }, way));
  }
  const py = ctx.pythonEngine();
  if (py) {
    const live = await checkPython(report, py);
    if (mine === ctx.current()) ctx.out.replaceChildren(...answer({ ...report, live }, way));
    return;
  }
  if (!ctx.hooks.waitForPython) {
    return ctx.out.replaceChildren(...answer({ ...report, live: { unavailable: true } }, way));
  }
  ctx.out.replaceChildren(el('p', 'note', 'Python check starts when Python is ready.'));
  const cancel = ctx.hooks.waitForPython(async (readyPy) => {
    if (mine !== ctx.current()) return;
    ctx.setCancel(null);
    const live = readyPy ? await checkPython(report, readyPy) : { unavailable: true };
    if (mine === ctx.current()) ctx.out.replaceChildren(...answer({ ...report, live }, way));
  });
  ctx.setCancel(cancel);
}

// Python's answers on the same strings, from Pyodide, when it is running and the translation's
// Python side is the version it runs.
async function checkPython(report, python) {
  const fromPython = report.from === 'python';
  const source = fromPython ? report.pattern : report.translation;
  const options = fromPython ? report.config : report.targetConfig;
  try {
    const reply = await python.check(source, report.strings, options);
    if (!reply.loads) return { rejected: true, problem: reply.error };
    const k = report.strings.findIndex((_, i) => reply.results[i] !== report.jsAnswers[i]);
    return { checked: report.strings.length, disagree: k < 0 ? null : report.strings[k] };
  } catch (error) {
    return { problem: String(error?.message ?? error) };
  }
}

const WORDS = { 'wont-load': "Won't load", 'not-supported': 'Not supported', undecided: 'Undecided', error: 'Error' };

function isContradiction(live) {
  if (!live) return false;
  return Boolean(live.rejected) || (live.disagree !== null && live.disagree !== undefined);
}

function answer(report, way) {
  const head = el('p', `translate-verdict ${report.ok && !isContradiction(report.live) ? 'accepted' : 'refused'}`);
  if (!report.ok) {
    head.append(el('strong', null, WORDS[report.verdict] ?? 'Refused'), ' ', report.refusal);
    const nodes = [head];
    if (report.witness !== undefined) {
      const who = report.matchedBy === 'source' ? 'only the original matches' : 'only the attempt matches';
      const line = `Shortest string the best attempt gets wrong: ${showString(report.witness)} (${who}).`;
      nodes.push(el('p', 'note', line));
    }
    return nodes;
  }
  if (isContradiction(report.live)) {
    const why = report.live.rejected
      ? `Python rejected the translation: ${report.live.problem}. Do not use this translation.`
      : `The real engines disagree on ${showString(report.live.disagree)}: the proof is wrong, so do not use this.`;
    head.append(el('strong', null, 'Error'), ' ', why);
    return [head];
  }
  head.append(el('strong', null, 'Translated'), ` ${way.label}.`);
  const value = el('div', 'translate-text');
  const code = el('code', null, report.translation);
  const button = el('button', 'copy', `Copy ${way.target}`);
  button.type = 'button';
  button.addEventListener('click', () => copy(report.translation, button, way.target, code));
  value.append(code, button);
  const nodes = [head, value, el('p', 'note', `Use: ${report.call}`)];
  if (report.changes.length) {
    const list = el('ul', 'translate-changes');
    for (const change of report.changes) {
      const item = el('li');
      item.append(el('code', null, change.before), ' became ', el('code', null, short(change.after)));
      item.append(`: ${change.why}`);
      list.append(item);
    }
    nodes.push(list);
  }
  nodes.push(el('p', 'proof', `Proved over every string. ${provedText(report.proof) ?? ''}`.trim()));
  nodes.push(el('p', 'live-line', liveLine(report)));
  for (const note of report.notes ?? []) nodes.push(el('p', 'note', note));
  return nodes;
}

function liveLine(report) {
  const { live } = report;
  if (live.unsupportedVersion) {
    return `Python ${live.unsupportedVersion} cannot run in this page; the translation is proved, not run.`;
  }
  if (live.unavailable) return 'Python could not run in this page; JavaScript ran, the translation is proved.';
  if (live.problem) return `Python could not check it: ${live.problem}`;
  return `Run live on ${live.checked} strings: this browser's JavaScript and Python 3.14 agree.`;
}

function short(text) {
  return text.length > 120 ? `${text.slice(0, 100)}... (${text.length.toLocaleString('en')} characters)` : text;
}
