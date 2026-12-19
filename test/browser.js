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
  transfer.items.add(new File(['{"pattern":"(?<=ab)c"}'], 'lookbehind.json'));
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
  assert(row.cells[2].textContent === 'lookbehind longer than one character', row.textContent);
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

const failed = results.filter((r) => !r.ok).length;
status.textContent = `${results.length - failed} passed, ${failed} failed, with ${python.name} and ${javascript.name}.`;
document.body.dataset.done = JSON.stringify({ passed: results.length - failed, failed });
