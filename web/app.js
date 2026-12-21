// The page: type a pattern, see the verdict at once, then watch both real engines
// confirm it. Every piece of user text is put on the page with textContent, never
// as HTML, so a pattern can't inject markup.

import { jsFlags, pythonCall, javascriptCall } from '../src/options.js';
import { availablePythonVersions } from '../src/dialects.js';
import { checkLive } from '../src/live.js';
import { BrowserJavaScriptEngine, PyodideEngine } from './engines.js';
import { EXAMPLES, TOUR, FIRST, SEMVER, FOOL } from './examples.js';
import { drawReadings } from './readings.js';
import { runtimesPanel } from './runtimes-panel.js';
import { verdictEntry, rowsOf, VERDICT_WORDS } from './verdict-panel.js';
import { proofLab } from './proof-lab.js';
import { setUpHunt, huntSource } from './census-hunt.js';
import { el } from './dom.js';
import { isCurrent } from '../src/freshness.js';
import { setUpSchemaPanel } from './schema-panel.js';
import { setUpRegressionLab, REGRESSION_DEFAULT } from './regression-lab.js';
import { presetCandidate, presetAttempts, clearCandidate, resetCandidateView } from './candidate-box.js';
import { resetKeepTestsPanel } from './keep-tests-panel.js';
import { translateBox } from './translate-box.js';

const $ = (selector) => document.querySelector(selector);
const input = $('#pattern');
// The JavaScript text of the same rule, when a project writes it twice: then the pattern box is
// read only as Python, and the answer compares the two texts (src/pair.js).
const pairNote = $('#pair-note');
const jsInput = $('#js-pattern');
const regBefore = $('#reg-before');
const regAfter = $('#reg-after');
const versionSelect = $('#python');
const answer = $('#answer');
const verdictStatus = $('#verdict-status');
const optionInputs = {
  ignoreCase: $('#ignore-case'),
  multiline: $('#multiline'),
  dotAll: $('#dotall'),
  ascii: $('#ascii'),
  legacy: $('#legacy'),
};
const modeInput = $('#match-mode');
function getOptions() {
  const flags = Object.fromEntries(Object.entries(optionInputs).map(([name, box]) => [name, box.checked]));
  return { ...flags, mode: modeInput.value };
}
function setOptions(options) {
  for (const [name, el] of Object.entries(optionInputs)) el.checked = options[name] === true;
  modeInput.value = ['search', 'match', 'fullmatch'].includes(options.mode) ? options.mode : 'search';
}
// The options stay folded away until one is in use; the summary always says which are on.
function showOptions() {
  const options = getOptions();
  $('#python-call').textContent = pythonCall(options);
  $('#js-call').textContent = javascriptCall(options);
  const on = Object.values(optionInputs)
    .filter((box) => box.checked)
    .map((box) => box.parentElement.textContent.trim());
  if (options.mode !== 'search') on.push(`Python ${options.mode}`);
  $('#options-summary').textContent = on.length ? on.join(', ') : 'none';
  if (on.length) $('#options-box').open = true;
  const pair = jsInput.value !== '';
  $('#pair-summary').textContent = pair ? 'on' : 'off';
  if (pair) $('#pair-box').open = true;
  $('#js-call').textContent = javascriptCall(options).replace('(pattern,', pair ? '(jsPattern,' : '(pattern,');
}
const engineStatus = $('#engines');
const PYODIDE_VERSION = '3.14';

function showPairNote(message) {
  pairNote.textContent = message;
  pairNote.hidden = !message;
  if (message) $('#pair-box').open = true;
}

const javascript = new BrowserJavaScriptEngine();
let python = null;
let pythonState = { state: 'waiting' };
const pythonWaiters = new Set();

function waitForPython(callback) {
  if (pythonState.state === 'ready') {
    callback(python);
    return () => {};
  }
  if (pythonState.state === 'failed') {
    callback(null);
    return () => {};
  }
  pythonWaiters.add(callback);
  return () => pythonWaiters.delete(callback);
}

// Every change of pattern or version gets a new token; late answers for an old
// token are dropped, so an old answer can never overwrite a new one.
let token = 0;
let analysisWorker = null;
let busyAnalysis = null;
let debounce = null;
// The every-version report for the current token, and the last answer drawn, so
// the report can be added under it when it arrives.
let runtimesShown = { token: -1, report: null };
let runtimesLive = { answers: new Map(), names: new Map() };
let lastDrawn = null;
let revealed = null;
let sharedFix = null;
// A tour step that runs a block of the proof lab once its answer is drawn (see render).
let labAction = null;

// ---- start up --------------------------------------------------------------

for (const version of availablePythonVersions()) {
  const option = document.createElement('option');
  option.value = version;
  option.textContent = version === '3.14' ? `Python ${version}, run live here` : `Python ${version}, calculated only`;
  versionSelect.append(option);
}

const tourList = $('#tour');
const tourButtons = [];
TOUR.forEach((step) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = step.label;
  button.addEventListener('click', () => {
    for (const other of tourButtons) other.removeAttribute('aria-current');
    button.dataset.done = 'true';
    button.setAttribute('aria-current', 'step');
    if (step.hunt) {
      $('#hunt-filter').value = step.hunt;
      $('#hunt').click();
      return;
    }
    if (step.regression) {
      $('#regression-lab')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      regressionLab.run({ now: true });
      return;
    }
    labAction = step.action ? { pattern: step.pattern, action: step.action } : null;
    sharedFix = step.candidate ?? null;
    if (step.candidate) presetCandidate(step.pattern, step.candidate);
    if (step.attempts) presetAttempts(step.pattern, step.attempts);
    setPattern(step.pattern, step.options, step.js);
  });
  tourButtons.push(button);
  const item = document.createElement('li');
  item.append(button);
  tourList.append(item);
});

const examples = $('#examples');
const foolList = $('#fool');
const readings = $('#readings');
for (const example of [...EXAMPLES, ...FOOL]) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = example.label;
  button.addEventListener('click', () => {
    labAction = null;
    sharedFix = example.candidate ?? null;
    if (example.candidate) presetCandidate(example.pattern, example.candidate);
    setPattern(example.pattern, example.options);
    if (FOOL.includes(example) && example.candidate) revealCandidate(example.pattern);
  });
  const item = document.createElement('li');
  item.append(button);
  (FOOL.includes(example) ? foolList : examples).append(item);
}
/** Brings the verdict on a preset fix into view once it has been worked out for this pattern. */
function revealCandidate(pattern) {
  const started = Date.now();
  const look = () => {
    const verdict = answer.querySelector('.candidate-verdict');
    if (verdict && answer.dataset.pattern === pattern) {
      const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      verdict.closest('section, .fix, div')?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'center' });
    } else if (input.value === pattern && Date.now() - started < 30000) {
      setTimeout(look, 250);
    }
  };
  look();
}

$('#see-semver').addEventListener('click', (event) => {
  event.preventDefault();
  sharedFix = null;
  setPattern(SEMVER);
});

setUpSchemaPanel({
  drop: $('#schema-drop'),
  input: $('#schema-file'),
  output: $('#schema-result'),
  python: () => versionSelect.value,
  open: (pattern, version) => {
    if (availablePythonVersions().includes(version)) versionSelect.value = version;
    setPattern(pattern);
    input.scrollIntoView({ behavior: 'smooth', block: 'center' });
  },
});

const regressionLab = setUpRegressionLab({
  beforeInput: regBefore,
  afterInput: regAfter,
  output: $('#regression-result'),
  python: () => versionSelect.value,
  javascript,
  pythonEngine: () => (pythonState.state === 'ready' ? python : null),
  waitForPython,
  onHashChange: () => writeAddress(),
});

setUpHunt({
  button: $('#hunt'),
  filter: $('#hunt-filter'),
  status: $('#hunt-status'),
  open: (pattern, version) => {
    if (availablePythonVersions().includes(version)) versionSelect.value = version;
    sharedFix = null;
    labAction = null;
    setPattern(pattern);
  },
});

input.addEventListener('input', () => {
  sharedFix = null;
  labAction = null;
  changed();
});
jsInput.addEventListener('input', () => {
  showPairNote('');
  changed();
});
$('#pair-box').addEventListener('toggle', autoGrow);
versionSelect.addEventListener('change', () => changed({ now: true }));
for (const control of [...Object.values(optionInputs), modeInput]) {
  control.addEventListener('change', () => changed({ now: true }));
}
window.addEventListener('hashchange', () => readAddress());
autoGrow();
readAddress();

// ---- the address keeps the pattern, so any answer can be shared as a link -----

function readAddress() {
  const params = new URLSearchParams(location.hash.slice(1));
  const pattern = params.has('p') ? params.get('p') : FIRST;
  const version = params.get('python');
  if (version && availablePythonVersions().includes(version)) versionSelect.value = version;
  else versionSelect.value = availablePythonVersions().includes('3.14') ? '3.14' : availablePythonVersions()[0];
  const flags = Object.fromEntries(Object.keys(optionInputs).map((name) => [name, params.get(name) === '1']));
  setOptions({ ...flags, mode: params.get('mode') });
  // A shared link can carry a candidate fix: it goes in the fix box and is checked at once.
  if (params.has('fix')) {
    sharedFix = params.get('fix');
    presetCandidate(pattern, sharedFix);
  } else {
    sharedFix = null;
    clearCandidate();
  }
  input.value = pattern;
  const emptyJsHash = params.has('js') && params.get('js') === '';
  jsInput.value = params.get('js') ?? '';
  showPairNote(emptyJsHash ? 'The JavaScript box is empty, so pair mode is off.' : '');
  regBefore.value = params.has('before') ? params.get('before') : REGRESSION_DEFAULT.before;
  regAfter.value = params.has('after') ? params.get('after') : REGRESSION_DEFAULT.after;
  autoGrow();
  changed({ now: true, keepAddress: true });
  regressionLab.run({ now: true });
}

function writeAddress() {
  const params = new URLSearchParams({ p: input.value, python: versionSelect.value });
  if (jsInput.value) params.set('js', jsInput.value);
  if (sharedFix !== null) params.set('fix', sharedFix);
  if (regBefore.value !== REGRESSION_DEFAULT.before || regAfter.value !== REGRESSION_DEFAULT.after) {
    params.set('before', regBefore.value);
    params.set('after', regAfter.value);
  }
  for (const [name, value] of Object.entries(getOptions())) {
    if (value === true) params.set(name, '1');
    else if (name === 'mode' && value !== 'search') params.set(name, value);
  }
  history.replaceState(null, '', `#${params}`);
}

function setPattern(pattern, options = {}, js = '') {
  setOptions(options);
  input.value = pattern;
  jsInput.value = js;
  showPairNote('');
  const current = getOptions();
  const hasOptions = Object.values(optionInputs).some((box) => box.checked) || current.mode !== 'search';
  if (!hasOptions) $('#options-box').open = false;
  if (!js) $('#pair-box').open = false;
  autoGrow();
  changed({ now: true });
  input.focus();
}

function autoGrow() {
  // A box inside a closed <details> has no height to measure; it is grown when it opens.
  for (const box of [input, jsInput].filter((b) => b.offsetParent !== null)) {
    box.style.height = 'auto';
    box.style.height = `${box.scrollHeight}px`;
  }
}

// ---- calculate -------------------------------------------------------------

function changed({ now = false, keepAddress = false } = {}) {
  showOptions();
  token++;
  const mine = token;
  autoGrow();
  if (!keepAddress) writeAddress();
  resetCandidateView();
  resetKeepTestsPanel();
  // The old answer goes at once: it no longer describes what is in the box.
  answer.replaceChildren();
  answer.dataset.pattern = '';
  drawReadings(readings, null);
  clearTimeout(debounce);
  debounce = setTimeout(() => calculate(mine), now ? 0 : 150);
}

function analyse(pattern, version, onRuntimes) {
  // A calculation still running for an older pattern is stopped, not waited for.
  if (busyAnalysis) {
    analysisWorker.terminate();
    analysisWorker = null;
    busyAnalysis.reject(new Error('superseded'));
    busyAnalysis = null;
  }
  analysisWorker ??= new Worker(new URL('./workers/analysis.js', import.meta.url), { type: 'module' });
  const worker = analysisWorker;
  return new Promise((resolve, reject) => {
    busyAnalysis = { reject };
    worker.onmessage = ({ data }) => {
      if (data.error) {
        busyAnalysis = null;
        reject(new Error(data.error));
      } else if ('result' in data) {
        // Still busy with the every-version report: a new pattern stops it.
        busyAnalysis = { reject() {} };
        resolve(data.result);
      } else {
        busyAnalysis = null;
        onRuntimes(data.runtimes);
      }
    };
    worker.onerror = (event) => {
      busyAnalysis = null;
      reject(new Error(event.message || 'the calculation worker failed to start'));
    };
    worker.postMessage({ pattern, js: jsInput.value, python: version, options: getOptions() });
  });
}

async function calculate(mine) {
  const pattern = input.value;
  const version = versionSelect.value;
  const slow = setTimeout(() => {
    if (isCurrent(mine, token)) showWorking();
  }, 300);
  let result;
  try {
    result = await analyse(pattern, version, (report) => {
      if (!isCurrent(mine, token) || !report) return;
      runtimesShown = { token: mine, report };
      runtimesLive = { answers: new Map(), names: new Map() };
      if (lastDrawn) render(...lastDrawn);
      checkRuntimesLive(report, pattern, mine);
    });
  } catch (error) {
    clearTimeout(slow);
    if (error.message !== 'superseded' && isCurrent(mine, token)) showFailure(error);
    return;
  }
  clearTimeout(slow);
  if (!isCurrent(mine, token)) return;
  render(result);
  answer.dataset.pattern = pattern;

  // Then the real engines: JavaScript now, Python as soon as it has loaded.
  startPython();
  await confirm(result, mine);
  if (pythonState.state !== 'ready') {
    python.ready().then(() => confirm(result, mine), () => {});
  }
}

async function confirm(result, mine) {
  const engines = { javascript, python: pythonState.state === 'ready' ? python : null };
  let checked;
  try {
    checked = await checkLive(result, engines);
  } catch (error) {
    const notes = [`The live check failed: ${error.message}`];
    checked = { ...result, live: { javascript: javascript.name, python: null, notes } };
  }
  if (!isCurrent(mine, token)) return;
  let names = null;
  if (engines.python && checked.verdict === 'different') {
    names = await namesFor(checked).catch(() => null);
    if (!isCurrent(mine, token)) return;
  }
  render(checked, names);
}

async function namesFor(result) {
  const texts = rowsOf(result).map((row) => row.text);
  for (const text of [result.fix?.pythonStops, result.fix?.pythonStarts]) {
    if (typeof text === 'string') texts.push(text);
  }
  const all = await Promise.all(texts.map((text) => python.names(text)));
  return new Map(texts.map((text, k) => [text, all[k]]));
}

function startPython() {
  if (python) return;
  python = new PyodideEngine((state) => {
    pythonState = state;
    showEngines();
    if (state.state === 'ready' || state.state === 'failed') {
      const value = state.state === 'ready' ? python : null;
      for (const cb of [...pythonWaiters]) {
        pythonWaiters.delete(cb);
        cb(value);
      }
    }
  });
}

// ---- show ------------------------------------------------------------------

function showWorking() {
  answer.replaceChildren(el('p', 'working', 'Calculating...'));
}

function showFailure(error) {
  const box = el('div', 'entry');
  const detail = error.message.split('\n')[0];
  box.append(
    el('p', 'verdict error', 'Something went wrong'),
    el('p', 'summary', `The calculation stopped with an internal error. Please report it with the pattern. ${detail}`),
  );
  answer.replaceChildren(box);
}

// The verdict, then the five-runtime grid once it has arrived for this pattern.
function render(result, names = null) {
  const active = document.activeElement;
  const keepFocus = active && answer.contains(active) ? active : null;
  const caret = keepFocus && typeof keepFocus.selectionStart === 'number'
    ? [keepFocus.selectionStart, keepFocus.selectionEnd, keepFocus.selectionDirection]
    : null;
  lastDrawn = [result, names];
  const getPython = () => (pythonState.state === 'ready' ? python : null);
  const entry = verdictEntry(result, names, getPython);
  const source = result.pair ? null : huntSource(result.pattern);
  if (source) entry.prepend(source);
  // The verdict's reveal plays once per pattern, not again when the live checks redraw it.
  if (revealed !== token) entry.classList.add('arrive');
  revealed = token;
  const lab = proofLab(result, { javascript, pythonEngine: getPython, waitForPython });
  if (lab) entry.append(lab);
  if (lab && labAction?.pattern === result.pattern) runLabAction(lab, labAction.action);
  if (!result.pair && result.verdict !== 'error') {
    entry.append(translateBox(result, getPython, { waitForPython }));
  }
  if (runtimesShown.token === token) entry.append(runtimesPanel(runtimesShown.report, runtimesLive));
  answer.replaceChildren(entry);
  drawReadings(readings, result, names);
  if (keepFocus && answer.contains(keepFocus)) {
    keepFocus.focus({ preventScroll: true });
    if (caret && typeof keepFocus.setSelectionRange === 'function') keepFocus.setSelectionRange(...caret);
  }
  if (verdictStatus) {
    const label = VERDICT_WORDS[result.verdict] ?? result.verdict;
    const length = typeof result.witness === 'string' ? Array.from(result.witness).length : null;
    const extra = result.verdict !== 'different' || length === null ? ''
      : `. The shortest string that splits them has ${length} character${length === 1 ? '' : 's'}.`;
    verdictStatus.textContent = `${label}${extra}`;
  }
}

/** Presses a proof-lab button for a tour step, once, and brings its block into view. */
function runLabAction(lab, action) {
  const block = lab.querySelector(action === 'break' ? '.break-model' : '.challenge');
  const button = block?.querySelector('button.check');
  if (!button) return;
  labAction = null;
  queueMicrotask(() => {
    button.click();
    block.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
}

// ---- every runtime -----------------------------------------------------------------

// Every string in the grid is run in this browser's JavaScript, and in Python
// 3.14 once Pyodide is ready. A cell whose live answer differs from the
// calculated one says so in the grid: nothing is hidden.
async function checkRuntimesLive(report, pattern, mine) {
  if (report.status !== 'complete' && report.status !== 'partial') return;
  const texts = report.behaviours.map((b) => b.witness);
  const column = (id) => report.runtimes.findIndex((r) => r.id === id);
  const store = (index, results) => results?.forEach((answer, i) => {
    const row = runtimesLive.answers.get(i) ?? report.runtimes.map(() => null);
    row[index] = answer;
    runtimesLive.answers.set(i, row);
  });
  try {
    store(column('javascript'), (await javascript.check(pattern, texts, jsFlags(report.options))).results);
  } catch {}
  if (isCurrent(mine, token) && lastDrawn) render(...lastDrawn);
  startPython();
  try {
    await python.ready();
    store(column(PYODIDE_VERSION), (await python.check(pattern, texts, report.options)).results);
    for (const i of report.tests) runtimesLive.names.set(texts[i], await python.names(texts[i]).catch(() => undefined));
  } catch {
    return;
  }
  if (isCurrent(mine, token) && lastDrawn) render(...lastDrawn);
}

// ---- engines -----------------------------------------------------------------

function showEngines() {
  const words = {
    waiting: 'Python loads after the first answer.',
    loading: 'Python 3.14 is loading in this page. Answers appear first and are confirmed when it is ready.',
    ready: `Python ${pythonState.detail} is running in this page, through Pyodide.`,
    restarting: 'A pattern froze Python, so it was stopped after 1.5 seconds. A fresh Python is taking over.',
    failed: `Python could not load here (${pythonState.detail}). `
      + 'Answers are still calculated and checked in JavaScript.',
  };
  engineStatus.textContent = `JavaScript is this browser's own. ${words[pythonState.state]}`;
  engineStatus.dataset.state = pythonState.state;
}
showEngines();
