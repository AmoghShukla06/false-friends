// The page: type a pattern, see the verdict at once, then watch both real engines
// confirm it. Every piece of user text is put on the page with textContent, never
// as HTML, so a pattern can't inject markup.

import { jsFlags, nonDefault, pythonCall, javascriptCall } from '../src/options.js';
import { RULES, whyOf, availablePythonVersions } from '../src/dialects.js';
import { checkLive } from '../src/live.js';
import { showString, escapeChar, copyFormats, provedText } from '../src/format.js';
import { BrowserJavaScriptEngine, PyodideEngine } from './engines.js';
import { cellsFor, namesLine } from './characters.js';
import { EXAMPLES, FIRST, SEMVER } from './examples.js';

const $ = (selector) => document.querySelector(selector);
const input = $('#pattern');
const versionSelect = $('#python');
const answer = $('#answer');
const optionInputs = { ignoreCase: $('#ignore-case'), multiline: $('#multiline'), dotAll: $('#dotall'), ascii: $('#ascii'), legacy: $('#legacy') };
const modeInput = $('#match-mode');
function getOptions() {
  return { ...Object.fromEntries(Object.entries(optionInputs).map(([name, el]) => [name, el.checked])), mode: modeInput.value };
}
function setOptions(options) {
  for (const [name, el] of Object.entries(optionInputs)) el.checked = options[name] === true;
  modeInput.value = ['search', 'match', 'fullmatch'].includes(options.mode) ? options.mode : 'search';
}
function showOptions() {
  const options = getOptions();
  $('#python-call').textContent = pythonCall(options);
  $('#js-call').textContent = javascriptCall(options);
}
const engineStatus = $('#engines');
const PYODIDE_VERSION = '3.14';

const javascript = new BrowserJavaScriptEngine();
let python = null;
let pythonState = { state: 'waiting' };

// Every change of pattern or version gets a new token; late answers for an old
// token are dropped, so an old answer can never overwrite a new one.
let token = 0;
let analysisWorker = null;
let busyAnalysis = null;
let debounce = null;
// The every-version report for the current token, and the last answer drawn, so
// the report can be added under it when it arrives.
let versionsShown = { token: -1, report: null };
let lastDrawn = null;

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
  button.addEventListener('click', () => setPattern(example.pattern, example.options));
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
for (const el of [...Object.values(optionInputs), modeInput]) el.addEventListener('change', () => changed({ now: true }));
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
  setOptions({ ...Object.fromEntries(Object.keys(optionInputs).map(name => [name, params.get(name) === '1'])), mode: params.get('mode') });
  input.value = pattern;
  autoGrow();
  changed({ now: true, keepAddress: true });
}

function writeAddress() {
  const params = new URLSearchParams({ p: input.value, python: versionSelect.value });
  for (const [name, value] of Object.entries(getOptions())) {
    if (value === true) params.set(name, '1');
    else if (name === 'mode' && value !== 'search') params.set(name, value);
  }
  history.replaceState(null, '', `#${params}`);
}

function setPattern(pattern, options = {}) {
  setOptions(options);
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
  showOptions();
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

function analyse(pattern, version, onVersions) {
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
        onVersions(data.versions);
      }
    };
    worker.onerror = (event) => {
      busyAnalysis = null;
      reject(new Error(event.message || 'the calculation worker failed to start'));
    };
    worker.postMessage({ pattern, python: version, options: getOptions() });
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
    result = await analyse(pattern, version, (report) => {
      if (mine !== token || !report) return;
      versionsShown = { token: mine, report };
      if (lastDrawn) render(...lastDrawn);
      checkVersionsLive(report, pattern, mine);
    });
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
  for (const text of [result.fix?.pythonStops, result.fix?.pythonStarts]) if (typeof text === 'string') texts.push(text);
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
  lastDrawn = [result, names];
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
      if (provedText(result)) entry.append(el('p', 'proof', provedText(result)));
      break;
    case 'different': {
      const winner = result.matchedBy === 'python' ? py : 'JavaScript';
      const loser = result.matchedBy === 'python' ? 'JavaScript' : py;
      entry.append(el('p', 'summary', `${winner} matches a string that ${loser} doesn't. No shorter string splits them.`));
      if (provedText(result)) entry.append(el('p', 'proof', provedText(result)));
      entry.append(stringsTable(result, names));
      entry.append(fixSection(result, names));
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
  if (versionsShown.token === token) entry.append(versionsSection(versionsShown.report));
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
      if (row.cause.rules.length) {
        for (const rule of row.cause.rules) td.append(`${whyOf(rule, result.options)} `, docsLink(RULES[rule].docs), ' ');
      } else {
        td.textContent = 'Several rules together cause this; no single rule or pair explains it.';
      }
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

function docsLink(url) {
  const link = el('a', 'docs', url.includes('tc39.es') ? 'ECMAScript specification' : 'Python documentation');
  link.href = url;
  link.rel = 'noopener';
  return link;
}

// ---- every Python version ----------------------------------------------------------

// Python 3.14 runs in this page, so a string that changes meaning on an upgrade
// to or from 3.14 is run in it. The other versions are calculated only.
async function checkVersionsLive(report, pattern, mine) {
  startPython();
  try {
    await python.ready();
  } catch {
    return;
  }
  const live = PYODIDE_VERSION;
  let any = false;
  for (const change of report.changes) {
    if (change.verdict !== 'different' || (change.from !== live && change.to !== live)) continue;
    const [answer] = (await python.check(pattern, [change.witness], report.options)).results ?? [];
    change.live = { version: live, matches: answer };
    if (change.to === live) change.names = await python.names(change.witness).catch(() => undefined);
    any = true;
  }
  if (any && mine === token && lastDrawn) render(...lastDrawn);
}

const VERSION_VERDICTS = { same: 'Same', different: 'Different', 'wont-load': "Won't load", 'not-supported': 'Not supported', undecided: 'Undecided', error: 'Error' };

function versionsSection(report) {
  const section = el('section', 'versions');
  section.append(el('h3', null, 'Every Python version'));
  const table = el('table', 'version-table');
  const head = el('tr');
  head.append(el('th', null, 'Python'), el('th', null, 'Unicode'), el('th', null, 'Against JavaScript'));
  const thead = el('thead');
  thead.append(head);
  const body = el('tbody');
  for (const v of report.versions) {
    const tr = el('tr');
    const verdict = el('td', `verdict-word verdict-${v.verdict}`, VERSION_VERDICTS[v.verdict] ?? v.verdict);
    if (v.verdict === 'different') verdict.append(' ', el('span', 'how', `${showString(v.witness)}, ${v.matchedBy === 'python' ? 'Python' : 'JavaScript'} only`));
    tr.append(el('td', null, v.python), el('td', null, v.unicode.replace(/\.0$/, '')), verdict);
    body.append(tr);
  }
  table.append(thead, body);
  section.append(table);

  const list = el('ul', 'upgrades');
  for (const c of report.changes) {
    const item = el('li');
    const step = el('strong', null, `${c.from} to ${c.to}: `);
    item.append(step);
    if (c.verdict === 'same') item.append('the same meaning, proved for every string.');
    else if (c.verdict === 'different') {
      item.append(`the meaning changes. Only ${c.matchedBy} matches `, cellsFor(c.witness, c.names ?? null));
      const line = namesLine(c.witness, c.names ?? null);
      if (line) item.append(line);
      if (c.live) item.append(el('span', 'how', `Python ${c.live.version} here: ${c.live.matches ? 'matches' : 'no match'}, confirmed live.`));
    } else if (c.verdict === 'wont-load') item.append(c.loadsIn ? `loads only in ${c.loadsIn}.` : 'neither loads it.');
    else item.append(`${VERSION_VERDICTS[c.verdict] ?? c.verdict}${c.reason ? `: ${c.reason}` : ''}.`);
    list.append(item);
  }
  section.append(list);
  section.append(el('p', 'note', 'Each Python release brings a newer Unicode, so \\d and \\w accept more characters. Only Python 3.14 runs in this page. The other versions are calculated from character tables made by that version of Python.'));
  return section;
}

// ---- the portable version ------------------------------------------------------

function fixSection(result, names) {
  const section = el('section', 'fix');
  section.append(el('h3', null, 'Portable version'));
  const { fix } = result;
  if (!fix) {
    section.append(el('p', null, `None is offered. ${result.noFix ?? ''}`.trim()));
    return section;
  }
  const py = `Python ${result.python}`;
  section.append(el('p', 'fix-intro', `The same pattern with JavaScript's meaning, written so that ${py} reads it the same way.`));

  const pair = el('dl', 'before-after');
  pair.append(el('dt', null, 'Before'), highlighted(result.pattern, fix.changes.map((c) => [c.start, c.end])));
  pair.append(el('dt', null, 'After'), highlighted(fix.pattern, fix.changes.map((c) => [c.newStart, c.newEnd])));
  section.append(pair);

  section.append(el('p', 'proof', `Proved over every string: ${py} and JavaScript agree on it, and JavaScript matches exactly what it matched before.`));
  for (const [text, words] of [[fix.pythonStops, `${py} stops matching`], [fix.pythonStarts, `${py} starts matching`]]) {
    if (typeof text !== 'string') continue;
    const line = el('div', 'change');
    line.append(el('span', 'row-label', `${words}, shortest example:`), cellsFor(text, names?.get(text) ?? null));
    const named = namesLine(text, names?.get(text) ?? null);
    if (named) line.append(named);
    section.append(line);
  }

  const copies = el('dl', 'copies');
  const formats = copyFormats(fix.pattern, result.options);
  for (const [key, label] of [['json', 'JSON'], ['javascript', 'JavaScript'], ['python', 'Python']]) {
    const value = el('dd', null);
    const code = el('code', null, formats[key]);
    const button = el('button', 'copy', `Copy ${label}`);
    button.type = 'button';
    button.addEventListener('click', () => copy(formats[key], button, label, code));
    value.append(code, button);
    copies.append(el('dt', null, label), value);
  }
  section.append(copies);
  if (nonDefault(result.options)) section.append(el('p', 'note', 'The JSON copy contains only the regex text. Use the selected options wherever you run it.'));

  const live = result.live?.fix;
  if (live) {
    section.append(el('p', 'live-line', live.python
      ? `Confirmed live on ${live.checked} strings: both engines agree, and JavaScript answers as before.`
      : `Checked live in JavaScript on ${live.checked} strings; Python is still to come.`));
  }
  return section;
}

/** A pattern with the given [start, end) spans marked; unusual characters escaped. */
function highlighted(pattern, spans) {
  const dd = el('dd', null);
  const code = el('code', null);
  let at = 0;
  let plain = '';
  const flush = () => {
    if (plain) code.append(plain);
    plain = '';
  };
  const shown = (text) => Array.from(text, (c) => (/^[\x20-\x7e]$/.test(c) ? c : escapeChar(c))).join('');
  for (const [start, end] of spans) {
    plain += shown(pattern.slice(at, start));
    flush();
    code.append(el('mark', null, shown(pattern.slice(start, end))));
    at = end;
  }
  plain += shown(pattern.slice(at));
  flush();
  dd.append(code);
  return dd;
}

async function copy(text, button, label, code) {
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    // Some browsers refuse the clipboard API: copy from a hidden selection instead.
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.className = 'offscreen';
    document.body.append(area);
    area.select();
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    area.remove();
  }
  if (!copied) {
    // Last resort: select the text on the page, ready for the keyboard.
    const range = document.createRange();
    range.selectNodeContents(code);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  }
  button.textContent = copied ? 'Copied' : 'Selected: copy with Ctrl+C or Cmd+C';
  setTimeout(() => {
    button.textContent = `Copy ${label}`;
  }, 2500);
}

function showEngines() {
  const words = {
    waiting: 'Python loads after the first answer.',
    loading: 'Python 3.14 is loading in this page. Answers appear first and are confirmed when it is ready.',
    ready: `Python ${pythonState.detail} is running in this page, through Pyodide.`,
    restarting: 'A pattern froze Python, so it was stopped after 1.5 seconds. A fresh Python is taking over.',
    failed: `Python could not load here (${pythonState.detail}). Answers are still calculated and checked in JavaScript.`,
  };
  engineStatus.textContent = `JavaScript is this browser's own. ${words[pythonState.state]}`;
  engineStatus.dataset.state = pythonState.state;
}
showEngines();
