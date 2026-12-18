// The page: type a pattern, see the verdict at once, then watch both real engines
// confirm it. Every piece of user text is put on the page with textContent, never
// as HTML, so a pattern can't inject markup.

import { RULES, availablePythonVersions } from '../src/dialects.js';
import { checkLive } from '../src/live.js';
import { showString } from '../src/format.js';
import { BrowserJavaScriptEngine, PyodideEngine } from './engines.js';
import { cellsFor, namesLine } from './characters.js';
import { EXAMPLES, FIRST, SEMVER } from './examples.js';

const $ = (selector) => document.querySelector(selector);
const input = $('#pattern');
const versionSelect = $('#python');
const answer = $('#answer');
const engineStatus = $('#engines');

const javascript = new BrowserJavaScriptEngine();
let python = null;
let pythonState = { state: 'waiting' };

// Every change of pattern or version gets a new token; late answers for an old
// token are dropped, so an old answer can never overwrite a new one.
let token = 0;
let analysisWorker = null;
let busyAnalysis = null;
let debounce = null;

// ---- start up --------------------------------------------------------------

for (const version of availablePythonVersions()) {
  const option = document.createElement('option');
  option.value = version;
  option.textContent = version === '3.14' ? `Python ${version}, run live here` : `Python ${version}, calculated only`;
  versionSelect.append(option);
}

const examples = $('#examples');
for (const example of EXAMPLES) {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = example.label;
  button.addEventListener('click', () => setPattern(example.pattern));
  const item = document.createElement('li');
  item.append(button);
  examples.append(item);
}
$('#see-semver').addEventListener('click', (event) => {
  event.preventDefault();
  setPattern(SEMVER);
});

input.addEventListener('input', () => changed());
versionSelect.addEventListener('change', () => changed({ now: true }));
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
  if (input.value !== pattern || !answer.dataset.pattern) {
    input.value = pattern;
    autoGrow();
    changed({ now: true, keepAddress: true });
  }
}

function writeAddress() {
  const params = new URLSearchParams({ p: input.value, python: versionSelect.value });
  history.replaceState(null, '', `#${params}`);
}

function setPattern(pattern) {
  input.value = pattern;
  autoGrow();
  changed({ now: true });
  input.focus();
}

function autoGrow() {
  input.style.height = 'auto';
  input.style.height = `${input.scrollHeight}px`;
}

// ---- calculate -------------------------------------------------------------

function changed({ now = false, keepAddress = false } = {}) {
  token++;
  const mine = token;
  autoGrow();
  if (!keepAddress) writeAddress();
  // The old answer goes at once: it no longer describes what is in the box.
  answer.replaceChildren();
  answer.dataset.pattern = '';
  clearTimeout(debounce);
  debounce = setTimeout(() => calculate(mine), now ? 0 : 150);
}

function analyse(pattern, version) {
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
      busyAnalysis = null;
      if (data.error) reject(new Error(data.error));
      else resolve(data.result);
    };
    worker.onerror = (event) => {
      busyAnalysis = null;
      reject(new Error(event.message || 'the calculation worker failed to start'));
    };
    worker.postMessage({ pattern, python: version });
  });
}

async function calculate(mine) {
  const pattern = input.value;
  const version = versionSelect.value;
  const slow = setTimeout(() => {
    if (mine === token) showWorking();
  }, 300);
  let result;
  try {
    result = await analyse(pattern, version);
  } catch (error) {
    clearTimeout(slow);
    if (error.message !== 'superseded' && mine === token) showFailure(error);
    return;
  }
  clearTimeout(slow);
  if (mine !== token) return;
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
    checked = { ...result, live: { javascript: javascript.name, python: null, notes: [`The live check failed: ${error.message}`] } };
  }
  if (mine !== token) return;
  let names = null;
  if (engines.python && checked.verdict === 'different') {
    names = await namesFor(checked).catch(() => null);
    if (mine !== token) return;
  }
  render(checked, names);
}

async function namesFor(result) {
  const texts = rowsOf(result).map((row) => row.text);
  const all = await Promise.all(texts.map((text) => python.names(text)));
  return new Map(texts.map((text, k) => [text, all[k]]));
}

function startPython() {
  if (python) return;
  python = new PyodideEngine((state) => {
    pythonState = state;
    showEngines();
  });
}

// ---- show ------------------------------------------------------------------

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function showWorking() {
  answer.replaceChildren(el('p', 'working', 'Calculating...'));
}

function showFailure(error) {
  const box = el('div', 'entry');
  box.append(el('p', 'verdict error', 'Something went wrong'), el('p', 'summary', `The calculation stopped with an internal error. Please report it with the pattern. ${error.message.split('\n')[0]}`));
  answer.replaceChildren(box);
}

const VERDICT_WORDS = {
  same: 'Same',
  different: 'Different',
  'wont-load': "Won't load",
  'not-supported': 'Not supported',
  undecided: 'Undecided',
  error: 'Error: no verdict',
};

// Refused for good; everything else not supported is planned for a later stage.
const NEVER = new Set(['backreferences', 'lookbehind']);

function render(result, names = null) {
  const py = `Python ${result.python}`;
  const entry = el('article', `entry verdict-${result.verdict}`);
  entry.append(headword(result.pattern));
  entry.append(el('p', 'verdict', VERDICT_WORDS[result.verdict]));

  switch (result.verdict) {
    case 'same':
      entry.append(el('p', 'summary', `${py} and JavaScript accept exactly the same strings.`));
      entry.append(el('p', 'proof', result.proof === 'identical-reading'
        ? 'Proof: both languages read every part of this pattern identically.'
        : `Proof: every string was covered by walking both matching machines side by side (${result.states.toLocaleString('en')} pairs of states), and no pair splits them.`));
      break;
    case 'different': {
      const winner = result.matchedBy === 'python' ? py : 'JavaScript';
      const loser = result.matchedBy === 'python' ? 'JavaScript' : py;
      entry.append(el('p', 'summary', `${winner} matches a string that ${loser} doesn't. No shorter string splits them.`));
      entry.append(stringsTable(result, names));
      break;
    }
    case 'wont-load': {
      const who = result.pythonLoads === false && result.javascriptLoads === false
        ? 'Neither language loads this pattern.'
        : result.javascriptLoads === false
          ? `JavaScript rejects this pattern. ${py} ${result.pythonLoads === null ? 'may or may not load it: not checked live yet.' : 'loads it.'}`
          : `${py} rejects this pattern. JavaScript loads it.`;
      entry.append(el('p', 'summary', who));
      const errors = el('dl', 'errors');
      if (result.pythonError) errors.append(el('dt', 'lang python', py), el('dd', null, result.pythonError));
      if (result.javascriptError) errors.append(el('dt', 'lang javascript', 'JavaScript'), el('dd', null, result.javascriptError));
      entry.append(errors);
      break;
    }
    case 'not-supported':
      entry.append(el('p', 'summary', NEVER.has(result.feature)
        ? `This pattern uses ${result.feature}, which False Friends does not compare. Rather than guess, it gives no verdict.`
        : `This pattern uses ${result.feature}, which False Friends can't compare yet. Rather than guess, it gives no verdict.`));
      break;
    case 'undecided':
      entry.append(el('p', 'summary', `The calculation stopped: ${result.reason}.`));
      if (result.checkedLength >= 0) entry.append(el('p', 'proof', `Every string up to ${result.checkedLength} characters long gets the same answer in both.`));
      break;
    case 'error':
      entry.append(el('p', 'summary', result.error));
      break;
  }

  for (const note of [...(result.notes ?? []), ...(result.live?.notes ?? [])]) entry.append(el('p', 'note', note));
  entry.append(liveLine(result));
  answer.replaceChildren(entry);
}

function headword(pattern) {
  const head = el('h2', 'headword');
  const chars = Array.from(pattern);
  const code = el('code', null);
  // Show printable ASCII as typed; anything else escaped, so nothing hides.
  const shown = /^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(pattern) ? pattern : showString(pattern);
  if (chars.length > 160) {
    code.textContent = Array.from(shown).slice(0, 120).join('') + '...';
    const more = el('button', 'more', `Show all ${chars.length.toLocaleString('en')} characters`);
    more.type = 'button';
    more.addEventListener('click', () => {
      code.textContent = shown;
      more.remove();
    });
    head.append(code, more);
  } else {
    code.textContent = shown || '(empty pattern)';
    head.append(code);
  }
  return head;
}

/** The strings to show for a DIFFERENT verdict, in order, with what each language does. */
function rowsOf(result) {
  const rows = [];
  const [first, ...rest] = result.causes ?? [];
  rows.push({ text: result.witness, python: result.matchedBy === 'python', javascript: result.matchedBy === 'javascript', label: 'Shortest string that splits them', cause: first });
  if (result.otherWay) {
    const { witness, matchedBy } = result.otherWay;
    rows.push({ text: witness, python: matchedBy === 'python', javascript: matchedBy === 'javascript', label: 'Shortest the other way round' });
  }
  for (const cause of rest) {
    rows.push({ text: cause.witness, python: cause.python, javascript: cause.javascript, label: 'Another cause', cause });
  }
  return rows;
}

function stringsTable(result, names) {
  const py = `Python ${result.python}`;
  const table = el('table', 'strings');
  const head = el('tr');
  head.append(el('th', null, 'String'), el('th', 'lang python', py), el('th', 'lang javascript', 'JavaScript'));
  const thead = el('thead');
  thead.append(head);
  table.append(thead);
  const body = el('tbody');
  const live = result.live?.strings ?? [];
  rowsOf(result).forEach((row, k) => {
    const tr = el('tr');
    const first = el('td', 'string');
    const rowNames = names?.get(row.text) ?? null;
    first.append(el('span', 'row-label', row.label), cellsFor(row.text, rowNames));
    const line = namesLine(row.text, rowNames);
    if (line) first.append(line);
    tr.append(first, answerCell(row.python, live[k]?.python), answerCell(row.javascript, live[k]?.javascript));
    body.append(tr);
    if (row.cause) {
      const why = el('tr', 'why');
      const td = el('td', null);
      td.colSpan = 3;
      td.textContent = row.cause.rules.length
        ? row.cause.rules.map((rule) => RULES[rule].why).join(' ')
        : 'Several rules together cause this; no single rule or pair explains it.';
      why.append(td);
      body.append(why);
    }
  });
  table.append(body);
  return table;
}

function answerCell(calculated, live) {
  const td = el('td', calculated ? 'answer matches' : 'answer no-match');
  td.append(el('span', 'word', calculated ? 'matches' : 'no match'));
  td.append(el('span', 'how', live === undefined ? 'calculated' : 'confirmed live'));
  return td;
}

function liveLine(result) {
  const line = el('p', 'live-line');
  const live = result.live;
  if (!live) {
    line.textContent = 'Checking in the real engines...';
    return line;
  }
  const parts = [];
  if (result.verdict === 'same' && live.checked) {
    parts.push(live.samplesAgree
      ? `${live.checked} strings built from the pattern give the same answer in ${live.python} and ${live.javascript}.`
      : `${live.checked} strings built from the pattern were checked in ${live.javascript}; Python is still to come.`);
  } else if (live.python || live.javascript) {
    parts.push(`Checked live in ${[live.javascript, live.python].filter(Boolean).join(' and ')}.`);
  }
  line.textContent = parts.join(' ');
  return line;
}

function showEngines() {
  const words = {
    waiting: 'Python loads after the first answer.',
    loading: 'Python 3.14 is loading in this page (about 6 MB, once). Answers appear first and are confirmed when it is ready.',
    ready: `Python ${pythonState.detail} is running in this page, through Pyodide.`,
    restarting: 'A pattern froze Python, so it was stopped after 1.5 seconds. A fresh Python is taking over.',
    failed: `Python could not load here (${pythonState.detail}). Answers are still calculated and checked in JavaScript.`,
  };
  engineStatus.textContent = `JavaScript is this browser's own. ${words[pythonState.state]}`;
  engineStatus.dataset.state = pythonState.state;
}
showEngines();
