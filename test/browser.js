// The answer key, run live in the browser: real JavaScript in this browser and
// real CPython 3.14 in Pyodide, exactly as the page runs them. Open
// http://localhost:8080/test/browser.html after `npm start`.
//
// It also freezes each engine on purpose, to prove the time limit stops it and
// that the page keeps answering afterwards.

import { analyze } from '../src/analyze.js';
import { checkLive } from '../src/live.js';
import { showString } from '../src/format.js';
import { EngineTimeout } from '../src/engine-timeout.js';
import { BrowserJavaScriptEngine, PyodideEngine } from '../web/engines.js';
import { setUpSchemaPanel } from '../web/schema-panel.js';
import { translateBox } from '../web/translate-box.js';
import { candidateBox, presetCandidate, clearCandidate, resetCandidateView } from '../web/candidate-box.js';
import { plantedCandidate } from '../web/hidden-regression.js';
import { proofLab } from '../web/proof-lab.js';
import { setUpRegressionLab, REGRESSION_DEFAULT } from '../web/regression-lab.js';
import { setUpHunt, huntSource } from '../web/census-hunt.js';
import { legacyRows } from './support/legacy-cases.js';
import { jsFlags } from '../src/options.js';
import { rows as optionRows } from './support/option-cases.js';
import { DIFFERENT, SAME, WONT_LOAD, NOT_SUPPORTED } from './answer-key.js';

const VERSION = '3.14';
const results = [];
const list = document.getElementById('results');
const status = document.getElementById('status');

function report(name, ok, detail = '') {
  results.push({ name, ok, detail });
  const item = document.createElement('li');
  item.className = ok ? 'pass' : 'fail';
  item.textContent = `${ok ? 'pass' : 'FAIL'}  ${name}${detail ? `: ${detail}` : ''}`;
  list.append(item);
}

async function check(name, run) {
  try {
    await run();
    report(name, true);
  } catch (error) {
    report(name, false, error.message);
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const length = (s) => Array.from(s).length;

status.textContent = 'Loading Python...';
const javascript = new BrowserJavaScriptEngine();
const python = await new PyodideEngine().ready();
status.textContent = `Running with ${python.name} and ${javascript.name}...`;
const engines = { javascript, python };

async function run(pattern) {
  const result = await checkLive(analyze(pattern, { python: VERSION }), engines);
  assert(result.verdict !== 'error', result.error);
  return result;
}

function shown(result) {
  const list = [{ text: result.witness, only: result.matchedBy }];
  for (const cause of (result.causes ?? []).slice(1)) {
    const only = cause.python ? 'python' : 'javascript';
    if (cause.python !== cause.javascript) list.push({ text: cause.witness, only });
  }
  if (result.otherWay) list.push({ text: result.otherWay.witness, only: result.otherWay.matchedBy });
  return list;
}

for (const row of DIFFERENT) {
  if (row.versions && !row.versions.includes(VERSION)) continue;
  await check(`DIFFERENT ${row.name ?? showString(row.pattern)}`, async () => {
    const strings = row.strings.map((s) => s.text);
    const py = await python.check(row.pattern, strings);
    const js = await javascript.check(row.pattern, strings);
    row.strings.forEach((s, k) => {
      assert(py.results[k] === (s.only === 'python'), `real Python on ${showString(s.text)}`);
      assert(js.results[k] === (s.only === 'javascript'), `real JavaScript on ${showString(s.text)}`);
    });
    const result = await run(row.pattern);
    assert(result.verdict === 'different', `verdict ${result.verdict}`);
    assert(length(result.witness) === Math.min(...strings.map(length)), `shortest ${showString(result.witness)}`);
    for (const want of row.strings) {
      const found = shown(result).some((s) => s.only === want.only && length(s.text) === length(want.text));
      assert(found, `no ${want.only}-only string like ${showString(want.text)}`);
    }
    const both = result.live.strings.every((s) => s.python !== undefined && s.javascript !== undefined);
    assert(result.live.python && both, 'not confirmed live in both');
    // The portable version, where there is one, must also be confirmed in both engines.
    assert(result.fix || /\\B/.test(result.noFix ?? ''), `no portable version: ${result.noFix}`);
    if (result.fix) assert(result.live.fix?.python, 'portable version not confirmed live in both');
  });
}

for (const pattern of SAME) {
  await check(`SAME ${showString(pattern)}`, async () => {
    const result = await run(pattern);
    assert(result.verdict === 'same', `verdict ${result.verdict}`);
    assert(result.live.samplesAgree && result.live.checked >= 500, 'samples not confirmed in both engines');
  });
}

for (const row of WONT_LOAD) {
  if (row.versions && !row.versions.includes(VERSION)) continue;
  await check(`WON'T LOAD ${showString(row.pattern)}`, async () => {
    const result = await run(row.pattern);
    assert(result.verdict === 'wont-load', `verdict ${result.verdict}`);
    assert(result.javascriptLoads === row.javascript, 'JavaScript load status');
    assert(result.pythonLoads === row.python, `Python load status ${result.pythonLoads}`);
  });
}

for (const row of NOT_SUPPORTED) {
  await check(`NOT SUPPORTED ${showString(row.pattern)}`, async () => {
    const result = await run(row.pattern);
    assert(result.verdict === 'not-supported' && result.feature === row.feature, `${result.verdict} ${result.feature}`);
  });
}

for (const row of optionRows) {
  await check('Options ' + showString(row.pattern) + ' ' + JSON.stringify(row.options), async () => {
    const result = await checkLive(analyze(row.pattern, { ...row.options, python: VERSION }), engines);
    assert(result.verdict === (row.same ? 'same' : 'different'), result.error || result.verdict);
    if (row.same) assert(result.live.samplesAgree, 'samples not confirmed by both engines');
    else {
      assert(result.matchedBy === row.only && length(result.witness) === length(row.witness), 'wrong witness');
      const both = result.live.strings.every((s) => s.python !== undefined && s.javascript !== undefined);
      assert(both, 'missing live results');
    }
  });
}

for (const row of legacyRows) {
  await check('Legacy ' + showString(row.pattern), async () => {
    const options = { legacy:true, ...row.options, python:VERSION };
    const result = await checkLive(analyze(row.pattern, options), engines);
    assert(result.verdict === (row.same?'same':'different'), result.error || result.verdict);
    if (row.same) assert(result.live.samplesAgree, 'samples not confirmed live');
    else {
      const py = await python.check(row.pattern,[row.text],options);
      const js = await javascript.check(row.pattern,[row.text],jsFlags(options));
      const split = py.results[0] === (row.only === 'python') && js.results[0] === (row.only === 'javascript');
      assert(split, 'native answer-key split');
      assert(length(result.witness) <= length(row.text), 'shortest length');
      if (row.other) assert(result.otherWay?.witness === row.other, 'opposite witness');
    }
  });
}

await check('the schema panel names lookbehind in an unsupported row', async () => {
  const drop = document.createElement('div');
  const input = document.createElement('input');
  input.type = 'file';
  const output = document.createElement('section');
  setUpSchemaPanel({ drop, input, output, python: () => VERSION, open: () => {} });
  const transfer = new DataTransfer();
  transfer.items.add(new File(['{"pattern":"(?<=\\\\bab)c"}'], 'lookbehind.json'));
  input.files = transfer.files;
  await new Promise((resolve, reject) => {
    const observer = new MutationObserver(() => {
      if (!output.querySelector('tbody tr')) return;
      clearTimeout(timer);
      observer.disconnect();
      resolve();
    });
    const timer = setTimeout(() => {
      observer.disconnect();
      reject(new Error(output.textContent || 'No schema result'));
    }, 5000);
    observer.observe(output, { childList: true });
    input.dispatchEvent(new Event('change'));
  });
  const row = output.querySelector('tbody tr');
  assert(row.cells[0].textContent === 'Not supported', row.textContent);
  assert(row.cells[2].textContent === 'lookbehind with an anchor or lookaround inside', row.textContent);
});

// A pattern that backtracks for ages on this string, in both engines.
const FREEZER = String.raw`(a+)+$`;
const LONG = 'a'.repeat(40) + 'b';

await check('a frozen JavaScript regex is stopped after 1.5 seconds, and the next check works', async () => {
  let stopped = false;
  try {
    await javascript.check(FREEZER, [LONG]);
  } catch (error) {
    stopped = error instanceof EngineTimeout;
  }
  assert(stopped, 'not stopped');
  const after = await javascript.check('a', ['a']);
  assert(after.results[0] === true, 'no answer after restart');
});

await check('a frozen Python regex is stopped after 1.5 seconds, and the spare Python takes over', async () => {
  let stopped = false;
  try {
    await python.check(FREEZER, [LONG]);
  } catch (error) {
    stopped = error instanceof EngineTimeout;
  }
  assert(stopped, 'not stopped');
  const started = performance.now();
  const after = await python.check('a', ['a']);
  assert(after.results[0] === true, 'no answer after restart');
  report(`  (the spare answered ${Math.round(performance.now() - started)} ms after the freeze was stopped)`, true);
});

const fakeReport = (overrides = {}) => ({
  ok: true, verdict: 'translated', from: 'python', to: 'javascript', python: '3.14', pattern: 'a',
  translation: 'a', call: 'new RegExp(translation, "u").test(text)', changes: [], notes: [],
  proof: { verdict: 'same', methods: ['forward'] }, strings: ['', 'a'], jsAnswers: [true, true],
  config: { mode: 'search' }, targetConfig: {}, ...overrides,
});

function fakeWorker(handler) {
  const w = { onmessage: null, terminated: false, terminate() { w.terminated = true; } };
  w.postMessage = (msg) => handler(msg, (data) => {
    if (!w.terminated && w.onmessage) w.onmessage({ data });
  });
  return w;
}

const waitForText = (node, pattern) => new Promise((resolve, reject) => {
  const done = () => pattern.test(node.textContent);
  if (done()) return resolve();
  const timer = setTimeout(() => { obs.disconnect(); reject(new Error(node.textContent || 'timeout')); }, 4000);
  const obs = new MutationObserver(() => {
    if (!done()) return;
    clearTimeout(timer);
    obs.disconnect();
    resolve();
  });
  obs.observe(node, { childList: true, subtree: true, characterData: true });
});

await check('F03: delayed Pyodide runs the translation check once automatically when ready', async () => {
  let readyCb = null;
  let calls = 0;
  const stubPy = { check: async () => { calls++; return { loads: true, results: [true, true] }; } };
  const box = translateBox(
    { pattern: 'a', python: '3.14', options: { mode: 'search' }, pythonLoads: true, javascriptLoads: true },
    () => null,
    {
      fresh: true,
      makeWorker: () => fakeWorker((_, reply) => setTimeout(() => reply({ report: fakeReport() }), 10)),
      waitForPython: (cb) => { readyCb = cb; return () => { readyCb = null; }; },
    },
  );
  box.querySelector('button.check').click();
  await waitForText(box, /Python check starts when Python is ready/);
  assert(!box.querySelector('button.copy'), 'no Copy button before Python settles');
  readyCb(stubPy);
  await waitForText(box, /Translated/);
  assert(calls === 1, `expected 1 Python check, got ${calls}`);
  assert(Boolean(box.querySelector('button.copy')), 'Copy button shown after live check agrees');
});

await check('F03: non-bundled Python version says calculated only, not a pending check', async () => {
  const box = translateBox(
    { pattern: 'a', python: '3.12', options: { mode: 'search' }, pythonLoads: true, javascriptLoads: true },
    () => null,
    {
      fresh: true,
      makeWorker: () => fakeWorker((_, reply) => setTimeout(() => reply({
        report: fakeReport({ python: '3.12' }),
      }), 5)),
    },
  );
  box.querySelector('button.check').click();
  await waitForText(box, /Python 3\.12 cannot run in this page; the translation is proved, not run/);
  assert(!/when Python is ready/.test(box.textContent), 'must not promise a Python check');
});

await check('D02: empty-string contradiction suppresses Copy button and translation text', async () => {
  const badPy = { check: async () => ({ loads: true, results: [false, true] }) };
  const box = translateBox(
    { pattern: 'a', python: '3.14', options: { mode: 'search' }, pythonLoads: true, javascriptLoads: true },
    () => badPy,
    {
      fresh: true,
      makeWorker: () => fakeWorker((_, reply) => setTimeout(() => reply({
        report: fakeReport({ translation: 'UNIQUE_BAD_TRANSLATION' }),
      }), 5)),
    },
  );
  box.querySelector('button.check').click();
  await waitForText(box, /disagree on ""/);
  assert(!box.querySelector('button.copy'), 'Copy button must not appear on contradiction');
  assert(!box.textContent.includes('UNIQUE_BAD_TRANSLATION'), 'translation text must be hidden');
});

await check('translate box keeps only the latest response after switching direction', async () => {
  const workers = [];
  const box = translateBox(
    { pattern: 'a', python: '3.14', options: { mode: 'search' }, pythonLoads: true, javascriptLoads: true },
    () => ({ check: async () => ({ loads: true, results: [true, true] }) }),
    {
      fresh: true,
      makeWorker: () => {
        const w = fakeWorker((msg, reply) => { w.reply = reply; w.msg = msg; });
        workers.push(w);
        return w;
      },
    },
  );
  const [pyBtn, jsBtn] = box.querySelectorAll('button.check');
  pyBtn.click();
  jsBtn.click();
  workers[1].reply({ report: fakeReport({ from: 'javascript', to: 'python', translation: 'SECOND_OK' }) });
  await waitForText(box, /SECOND_OK/);
  workers[0].reply({ report: fakeReport({ translation: 'STALE_FIRST' }) });
  await new Promise((r) => setTimeout(r, 30));
  assert(!box.textContent.includes('STALE_FIRST'), 'stale response overwrote latest');
  assert(box.textContent.includes('SECOND_OK'), 'latest response missing');
});

await check('translate box recovers cleanly after a proof timeout', async () => {
  let n = 0;
  const box = translateBox(
    { pattern: 'a', python: '3.14', options: { mode: 'search' }, pythonLoads: true, javascriptLoads: true },
    () => ({ check: async () => ({ loads: true, results: [true, true] }) }),
    {
      fresh: true,
      limitMs: 60,
      makeWorker: () => fakeWorker((_, reply) => {
        if (n++ > 0) setTimeout(() => reply({ report: fakeReport({ translation: 'RECOVERED' }) }), 5);
      }),
    },
  );
  box.querySelector('button.check').click();
  await waitForText(box, /took longer than 15 seconds/);
  box.querySelector('button.check').click();
  await waitForText(box, /RECOVERED/);
});

await check('F06: explicit empty #js= hash shows the pair-mode-off note', async () => {
  const frame = document.createElement('iframe');
  frame.src = '/#p=a&js=';
  document.body.append(frame);
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('iframe timeout')), 8000);
      frame.addEventListener('load', () => { clearTimeout(timer); resolve(); });
    });
    const note = frame.contentDocument.querySelector('#pair-note');
    assert(note && !note.hidden, 'pair note should be visible');
    assert(/empty, so pair mode is off/.test(note.textContent), note.textContent);
  } finally {
    frame.remove();
  }
});

await check('tour step 4 then step 1 closes the pair panel and marks one current step', async () => {
  const frame = document.createElement('iframe');
  frame.src = '/';
  document.body.append(frame);
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('iframe timeout')), 8000);
      frame.addEventListener('load', () => { clearTimeout(timer); resolve(); });
    });
    const doc = frame.contentDocument;
    const buttons = [...doc.querySelectorAll('#tour button')];
    assert(buttons.length === 7, `expected 7 tour buttons, got ${buttons.length}`);
    buttons[3].click();
    assert(doc.querySelector('#pair-box').open, 'step 4 opens pair box');
    buttons[0].click();
    assert(!doc.querySelector('#pair-box').open, 'step 1 closes pair box');
    assert(!doc.querySelector('#options-box').open, 'step 1 closes options box');
    const current = [...doc.querySelectorAll('#tour button[aria-current="step"]')];
    assert(current.length === 1 && current[0] === buttons[0], 'only step 1 is aria-current');
  } finally {
    frame.remove();
  }
});

await check('tour step 5 breaks the model and the real engines catch it, with no other click', async () => {
  const frame = document.createElement('iframe');
  frame.src = '/';
  document.body.append(frame);
  try {
    await new Promise((resolve) => frame.addEventListener('load', resolve));
    const doc = frame.contentDocument;
    const step = [...doc.querySelectorAll('#tour button')].find((b) => b.textContent === '5. Break the model');
    assert(step, 'tour step 5 exists');
    step.click();
    let caught = null;
    for (let i = 0; i < 600 && !caught; i++) {
      await new Promise((r) => setTimeout(r, 100));
      caught = doc.querySelector('.break-verdict');
    }
    assert(caught && caught.classList.contains('caught'), `expected caught, got ${caught?.textContent}`);
  } finally {
    frame.remove();
  }
});

await check('a cached fix box takes a new shared fix, then clears when the link drops it', async () => {
  const result = {
    pattern: '^\\d+$',
    python: '3.14',
    options: { ignoreCase: false, multiline: false, dotAll: false, ascii: false, legacy: false, mode: 'search' },
  };
  presetCandidate(result.pattern, 'a');
  const first = candidateBox(result);
  await new Promise((r) => setTimeout(r, 20));
  assert(first.querySelector('.candidate-input').value === 'a', 'preset a applied');
  presetCandidate(result.pattern, 'b');
  const second = candidateBox(result);
  assert(second === first, 'reuses cached element');
  await new Promise((r) => setTimeout(r, 20));
  assert(second.querySelector('.candidate-input').value === 'b', 'preset b applied on cache hit');
  clearCandidate();
  candidateBox(result);
  assert(second.querySelector('.candidate-input').value === '', 'cleared when #fix removed');
});

const labHooks = (py) => ({ javascript, pythonEngine: () => py, waitForPython: (cb) => { cb(py); return () => {}; } });
const until = async (find) => {
  for (let i = 0; i < 200 && !find(); i++) await new Promise((r) => setTimeout(r, 100));
  return find();
};

await check('challenge this proof: the default strings run in both real engines and the proof holds', async () => {
  const result = analyze('^[0-9]+(?![\\s\\S])', { python: '3.14' });
  assert(result.verdict === 'same', `expected SAME, got ${result.verdict}`);
  const lab = proofLab(result, labHooks(python));
  assert(/^4,681 \+ \d+ structured$/.test(lab.querySelector('.challenge-count').textContent),
    lab.querySelector('.challenge-count').textContent);
  lab.querySelector('.challenge button.check').click();
  const verdict = await until(() => lab.querySelector('.challenge-verdict'));
  assert(verdict && verdict.classList.contains('held'), `expected held, got ${verdict?.textContent}`);
  assert(/4,681 enumerated,/.test(lab.querySelector('.challenge-tally').textContent), 'reports sources');
});

await check('challenge this proof: a case-insensitive SAME is challenged with KELVIN SIGN too, and holds', async () => {
  const result = analyze('^k(?![\\s\\S])', { python: '3.14', ignoreCase: true });
  assert(result.verdict === 'same', `expected SAME, got ${result.verdict}`);
  const lab = proofLab(result, labHooks(python));
  const kelvin = `${'\\'}u{212A}`;
  assert(lab.querySelector('.challenge-chars').value.includes(kelvin), lab.querySelector('.challenge-chars').value);
  lab.querySelector('.challenge button.check').click();
  const verdict = await until(() => lab.querySelector('.challenge-verdict'));
  assert(verdict && verdict.classList.contains('held'), `expected held, got ${verdict?.textContent}`);
});

await check('challenge this proof: an engine that disagrees makes the page call the proof wrong', async () => {
  const result = analyze('^0+(?![\\s\\S])', { python: '3.14' });
  assert(result.verdict === 'same', `expected SAME, got ${result.verdict}`);
  const never = async (p, strings) => ({ loads: true, results: strings.map(() => false) });
  const liar = { name: 'Stub Python', check: never };
  const lab = proofLab(result, labHooks(liar));
  lab.querySelector('.challenge button.check').click();
  const verdict = await until(() => lab.querySelector('.challenge-verdict'));
  assert(verdict && verdict.classList.contains('caught'), `expected caught, got ${verdict?.textContent}`);
  assert(/disagree with the proof: on "0"/.test(verdict.textContent), verdict.textContent);
});

await check('break the model: without Python\'s \\d the model says SAME, and the real engines catch it', async () => {
  const result = analyze('^\\d+(?![\\s\\S])', { python: '3.14' });
  const lab = proofLab(result, labHooks(python));
  assert(lab.querySelector('.break-rule').value === 'digit', 'digit is the default rule');
  lab.querySelector('.break-model button.check').click();
  const verdict = await until(() => lab.querySelector('.break-verdict'));
  assert(/says SAME/.test(lab.querySelector('.break-said').textContent), 'the broken model says SAME');
  assert(verdict && verdict.classList.contains('caught'), `expected caught, got ${verdict?.textContent}`);
  assert(/U\+0660/.test(verdict.textContent), verdict.textContent);
});

await check('hunt in the wild: a real SchemaStore regex arrives with its source, filtered by cause', async () => {
  const button = document.createElement('button');
  const filter = document.createElement('select');
  filter.append(new Option('other', 'other'));
  const status = document.createElement('p');
  let opened = null;
  const open = (pattern, version) => { opened = { pattern, version }; };
  setUpHunt({ button, filter, status, open, random: () => 0 });
  button.click();
  await until(() => opened);
  assert(opened && opened.version === '3.14', `expected a 3.14 pattern, got ${JSON.stringify(opened)}`);
  assert(/1,085 of 1,277 distinct regexes in 1,048 SchemaStore schemas/.test(status.textContent), status.textContent);
  assert(/the 270 that match/.test(status.textContent), status.textContent);
  const source = huntSource(opened.pattern);
  assert(source && /Found in the wild/.test(source.textContent), 'the answer names where the regex came from');
  assert(/^https:\/\/github\.com\/SchemaStore\/schemastore\/blob\/b195a86/.test(source.querySelector('a').href));
  assert(huntSource(`${opened.pattern}x`) === null, 'no source line once the box holds something else');
  assert(analyze(opened.pattern, { python: '3.14' }).verdict === 'different', 'the picked regex differs');
});

await check('editing an accepted fix withdraws the old verdict at once', async () => {
  const result = {
    pattern: '^\\d+$',
    python: '3.14',
    options: { ignoreCase: false, multiline: false, dotAll: false, ascii: false, legacy: false, mode: 'search' },
  };
  presetCandidate(result.pattern, '^[0-9]+(?![\\s\\S])');
  const box = candidateBox(result);
  const verdictText = () => box.querySelector('.candidate-verdict')?.textContent ?? '';
  for (let i = 0; i < 100 && !verdictText(); i++) await new Promise((r) => setTimeout(r, 100));
  assert(/^Accepted/.test(verdictText()), `expected Accepted first, got ${verdictText()}`);
  const field = box.querySelector('.candidate-input');
  field.value = '^[0-8]+(?![\\s\\S])';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  assert(!box.querySelector('.candidate-verdict'), 'the old verdict must go as soon as the text changes');
  assert(/Edited/.test(box.querySelector('.candidate-result').textContent), 'says the edit needs a new check');
});

await check('tour step 3 puts its hand-written fix in the shareable link', async () => {
  const frame = document.createElement('iframe');
  frame.src = '/';
  document.body.append(frame);
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('iframe timeout')), 8000);
      frame.addEventListener('load', () => { clearTimeout(timer); resolve(); });
    });
    const doc = frame.contentDocument;
    const buttons = [...doc.querySelectorAll('#tour button')];
    buttons[2].click();
    const params = new URLSearchParams(frame.contentWindow.location.hash.slice(1));
    assert(params.has('fix') && params.get('fix').length > 0, `expected #fix in hash, got ${params}`);
  } finally {
    frame.remove();
  }
});

await check('verdicts are announced in words, with a jump link and 4.5:1 contrast for SAME', async () => {
  const frame = document.createElement('iframe');
  frame.src = '/';
  document.body.append(frame);
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('iframe timeout')), 8000);
      frame.addEventListener('load', () => { clearTimeout(timer); resolve(); });
    });
    const doc = frame.contentDocument;
    const win = frame.contentWindow;
    assert(!doc.querySelector('#answer').hasAttribute('aria-live'), '#answer must not be aria-live');
    const statusEl = doc.querySelector('#verdict-status');
    assert(statusEl && statusEl.getAttribute('aria-atomic') === 'true', 'atomic verdict status required');
    win.location.hash = '#p=(&python=3.14';
    for (let i = 0; i < 40 && !/load/.test(statusEl.textContent); i++) await new Promise((r) => setTimeout(r, 100));
    assert(statusEl.textContent === "Won't load", `spoken verdict should be words, got ${statusEl.textContent}`);
    assert(Boolean(doc.querySelector('a.jump-result[href="#answer"]')), 'jump-result link required');
    // Agreement is drawn in plain ink and a split or refusal in one red; both must read at 4.5:1
    // or better on the page in the theme the visitor is using.
    const token = (name) => win.getComputedStyle(doc.documentElement).getPropertyValue(name).trim();
    const dark = win.matchMedia('(prefers-color-scheme: dark)').matches;
    assert(token('--same') === token('--ink'), `--same should be the ink colour, got ${token('--same')}`);
    assert(token('--different') === (dark ? '#f97066' : '#b42318'), `unexpected --different: ${token('--different')}`);
    const lum = (hex) => {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const ratio = (a, b) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi + 0.05) / (lo + 0.05);
    };
    for (const [paper, ink, red] of [['#f5f6f7', '#18191c', '#b42318'], ['#121316', '#ebecef', '#f97066']]) {
      assert(ratio(ink, paper) >= 4.5, `--same on ${paper} must be >= 4.5:1`);
      assert(ratio(red, paper) >= 4.5, `--different on ${paper} must be >= 4.5:1`);
    }
  } finally {
    frame.remove();
  }
});

await check('a translation worker that fails to start says so at once instead of timing out', async () => {
  const box = translateBox(
    { pattern: 'a', python: '3.14', options: { mode: 'search' }, pythonLoads: true, javascriptLoads: true },
    () => ({ check: async () => ({ loads: true, results: [true, true] }) }),
    {
      fresh: true,
      limitMs: 15000,
      makeWorker: () => {
        const w = fakeWorker(() => setTimeout(() => w.onerror?.(new Error('fetch failed')), 10));
        return w;
      },
    },
  );
  box.querySelector('button.check').click();
  await waitForText(box, /Could not start the translation worker/);
});

await check('Regression Lab detects regression, replays live, proves repair, and applies it', async () => {
  const beforeInput = document.createElement('textarea');
  const afterInput = document.createElement('textarea');
  const output = document.createElement('div');
  beforeInput.value = REGRESSION_DEFAULT.before;
  afterInput.value = REGRESSION_DEFAULT.after;
  const lab = setUpRegressionLab({
    beforeInput,
    afterInput,
    output,
    python: () => '3.14',
    javascript,
    pythonEngine: () => python,
    waitForPython: (cb) => { cb(python); return () => {}; },
  });
  lab.run({ now: true });
  await waitForText(output, /New disagreement/);
  assert(/U\+0660/.test(output.textContent), output.textContent);
  assert(output.querySelector('table.reg-grid'), '2x2 table rendered');
  const buttons = [...output.querySelectorAll('button')];
  buttons.find((b) => /Replay in real engines/.test(b.textContent)).click();
  await waitForText(output, /Confirmed live/);
  buttons.find((b) => /Prove a safe repair/.test(b.textContent)).click();
  await waitForText(output, /Safe repair proved/);
  buttons.find((b) => /Use this repair as After/.test(b.textContent)).click();
  await waitForText(output, /Equivalent/);
});

await check('Regression Lab drops stale worker replies after a newer run', async () => {
  const beforeInput = document.createElement('textarea');
  const afterInput = document.createElement('textarea');
  const output = document.createElement('div');
  beforeInput.value = 'a';
  afterInput.value = 'b';
  const workers = [];
  const lab = setUpRegressionLab({
    beforeInput,
    afterInput,
    output,
    python: () => '3.14',
    javascript,
    pythonEngine: () => python,
    waitForPython: (cb) => { cb(python); return () => {}; },
    makeWorker: () => {
      const w = fakeWorker(() => {});
      workers.push(w);
      return w;
    },
  });
  lab.run({ now: true });
  lab.run({ now: true });
  workers[0].onmessage?.({ data: { diff: { status: 'wont-load', reason: 'STALE', categories: [] } } });
  workers[1].onmessage?.({ data: { diff: { status: 'equivalent', categories: [] } } });
  await new Promise((r) => setTimeout(r, 20));
  assert(/Equivalent/.test(output.textContent), output.textContent);
  assert(!/STALE/.test(output.textContent), 'stale reply must not render');
});

await check('hidden regression adds a necessary test and replays all five cases in real Python', async () => {
  resetCandidateView();
  const result = analyze('\\S', { python: '3.14' });
  presetCandidate(result.pattern, plantedCandidate(41));
  const box = candidateBox(result, () => python);
  document.body.append(box);
  try {
    await waitForText(box, /SPACE x 41/);
    await waitForText(box, /4\/4 existing checks pass/);
    const button = label => [...box.querySelectorAll('button')].find(b => b.textContent === label);
    button('Add the missing test').click();
    await waitForText(box, /4\/5 checks pass/);
    assert(box.textContent.includes('4 distinguishing inputs'), box.textContent);
    button('Replay all five in real Python').click();
    await waitForText(box, /25\/25 live answers/);
    button('Remove the missing test').click();
    await waitForText(box, /4\/4 existing checks pass/);
  } finally {
    resetCandidateView();
    box.remove();
  }
});

await check('hidden regression labels unavailable Python and withdraws disputed five-case exports', async () => {
  resetCandidateView();
  const result = analyze('\\S', { python: '3.14' });
  let engine = null;
  presetCandidate(result.pattern, plantedCandidate(32));
  const box = candidateBox(result, () => engine);
  document.body.append(box);
  try {
    await waitForText(box, /4\/4 existing checks pass/);
    const button = label => [...box.querySelectorAll('button')].find(b => b.textContent === label);
    button('Add the missing test').click();
    button('Replay all five in real Python').click();
    await waitForText(box, /Python 3.14 is unavailable/);
    engine = { minor: '3.14', check: async () => ({ loads: true, results: [false, false, false, false, false] }) };
    button('Replay all five in real Python').click();
    await waitForText(box, /Five-case exports withdrawn/);
    assert(!button('Copy five Python checks') && !button('Copy five JavaScript checks'), 'disputed exports remain');
    assert(box.querySelector('.challenge-table').style.display === 'none', 'disputed table remains');
  } finally {
    resetCandidateView();
    box.remove();
  }
});

const failed = results.filter((r) => !r.ok).length;
status.textContent = `${results.length - failed} passed, ${failed} failed, with ${python.name} and ${javascript.name}.`;
document.body.dataset.done = JSON.stringify({ passed: results.length - failed, failed });
