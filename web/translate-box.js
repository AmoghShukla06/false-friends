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

/**
 * The block for this answer. pythonEngine() returns Pyodide's engine once it is ready, else null.
 */
export function translateBox(result, pythonEngine) {
  const key = JSON.stringify([result.pattern, result.python, result.options]);
  if (current?.key === key) return current.node;
  current?.stop();
  current = { key, ...build(result, pythonEngine) };
  return current.node;
}

function build(result, pythonEngine) {
  const box = el('section', 'translate');
  box.append(el('h3', null, 'Translate'));
  box.append(el('p', 'translate-intro', 'The same meaning in the other language, shown only once it is proved'
    + ' over every string.'));
  const row = el('div', 'translate-row');
  const out = el('div', 'translate-result');
  out.setAttribute('aria-live', 'polite');
  box.append(row, out);

  let worker = null;
  let generation = 0;
  const stop = () => {
    worker?.terminate();
    worker = null;
  };
  const run = (way) => {
    stop();
    const mine = ++generation;
    out.replaceChildren(el('p', 'note', 'Translating and proving...'));
    const own = new Worker(new URL('./workers/translate.js', import.meta.url), { type: 'module' });
    worker = own;
    const timer = setTimeout(() => {
      if (mine !== generation) return;
      stop();
      out.replaceChildren(el('p', 'note', 'The proof took longer than 15 seconds, so it was stopped.'));
    }, LIMIT_MS);
    own.onmessage = async ({ data }) => {
      clearTimeout(timer);
      if (mine !== generation) return;
      stop();
      if (data.error) return out.replaceChildren(el('p', 'note', data.error));
      out.replaceChildren(...answer(data.report, way));
      const live = await checkPython(data.report, pythonEngine());
      if (live && mine === generation) out.replaceChildren(...answer({ ...data.report, live }, way));
    };
    const config = { ...result.options };
    if (way.from === 'javascript') config.mode = 'search';
    if (way.from === 'python') delete config.legacy;
    own.postMessage({ pattern: result.pattern, from: way.from, python: result.python, config });
  };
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

// Python's answers on the same strings, from Pyodide, when it is running and the translation's
// Python side is the version it runs.
async function checkPython(report, python) {
  if (!report.ok || !python || report.python !== '3.14') return null;
  const fromPython = report.from === 'python';
  const source = fromPython ? report.pattern : report.translation;
  const options = fromPython ? report.config : report.targetConfig;
  try {
    const reply = await python.check(source, report.strings, options);
    if (!reply.loads) return { problem: reply.error };
    const k = report.strings.findIndex((_, i) => reply.results[i] !== report.jsAnswers[i]);
    return { checked: report.strings.length, disagree: k < 0 ? null : report.strings[k] };
  } catch (error) {
    return { problem: String(error?.message ?? error) };
  }
}

const WORDS = { 'wont-load': "Won't load", 'not-supported': 'Not supported', undecided: 'Undecided' };

function answer(report, way) {
  const head = el('p', `translate-verdict ${report.ok ? 'accepted' : 'refused'}`);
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
  const n = report.strings.length;
  const { live } = report;
  if (!live) return `Run in this browser's JavaScript on ${n} strings; Python's answers come when it has loaded.`;
  if (live.problem) return `Python could not check it: ${live.problem}`;
  if (live.disagree !== null) {
    return `The real engines disagree on ${showString(live.disagree)}: the proof is wrong, so do not use this.`;
  }
  return `Run live on ${live.checked} strings: this browser's JavaScript and Python 3.14 agree.`;
}

function short(text) {
  return text.length > 120 ? `${text.slice(0, 100)}... (${text.length.toLocaleString('en')} characters)` : text;
}
