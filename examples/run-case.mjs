// Reproduce a public schema edit, prove a repair, and export a self-contained regression suite.
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, copyFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { JavaScriptEngine, PythonEngine } from '../src/engines.js';
import { asciiJson } from '../src/format.js';
import { distinctCases, selectCase, prepareCase, history } from './history-cases.mjs';
import { baselineB2 } from '../tools/repair-benchmark.mjs';

const cases = distinctCases();
const help = 'npm run case -- [--id dart-build|linutil-tabs | --index N | --all] [--out DIR] [--json]';

async function compare(engine, pattern, strings, expected) {
  const reply = await engine.check(pattern, strings);
  if (!reply.loads) return 'invalid';
  return reply.results.length === expected.length && reply.results.every((value, i) => value === expected[i])
    ? 'pass' : 'fail';
}

async function replayRow(row, javascript, python) {
  const inputs = row.inputs.map(input => input.text);
  const expected = row.inputs.map(input => input.expected);
  const native = {
    oldJS: await compare(javascript, row.before, inputs.slice(0, 1), [row.oldAnswer]),
    editedJS: await compare(javascript, row.after, inputs, expected),
    repairJS: await compare(javascript, row.repair, inputs, expected),
  };
  if (python) {
    native.oldPython = await compare(python, row.before, inputs.slice(0, 1), [row.oldAnswer]);
    native.editedPython = await compare(python, row.after, inputs.slice(0, 1), [row.pythonAfter]);
    native.repairPython = await compare(python, row.repair, inputs, expected);
  }
  const confirmed = Object.values(native).every(value => value === 'pass');
  // The baseline is a deliberately simple textual rewrite, as in the census.
  const baseline = baselineB2(row.after);
  const twoStepJS = await compare(javascript, baseline, inputs, expected);
  const twoStepPython = python ? await compare(python, baseline, inputs, expected) : 'unavailable';
  const strategies = {
    original: python ? await compare(python, row.after, inputs, expected) : 'unavailable',
    constantAccept: expected.every(Boolean) ? 'pass' : 'fail',
    constantReject: expected.every(value => !value) ? 'pass' : 'fail',
    twoStep: twoStepJS === 'pass' ? twoStepPython : twoStepJS,
    twoStepJS, twoStepPython,
  };
  return { ...row, status: confirmed ? (python ? 'verified' : 'js-only') : 'contradicted', native, strategies };
}

async function runRow(row, javascript, python) {
  try {
    const prepared = await prepareCase(row, javascript);
    if (prepared.status === 'load-transition' && !python) {
      return { ...prepared, status: 'load-transition-unchecked', reason: 'Python 3.14 unavailable' };
    }
    if (prepared.status === 'load-transition' && python) {
      const js = await javascript.check(row.before, [row.witness]);
      const py = await python.check(row.before, [row.witness]);
      const editedJS = await javascript.check(row.after, [row.witness]);
      const editedPy = await python.check(row.after, [row.witness]);
      const oldLoads = js.loads ? (py.loads ? 'both' : 'javascript') : (py.loads ? 'python' : 'neither');
      const confirmed = oldLoads === row.oldLoads && editedJS.loads && editedPy.loads
        && editedJS.results[0] === row.new.javascript && editedPy.results[0] === row.new.python;
      return { ...prepared, status: confirmed ? 'load-transition' : 'contradicted',
        oldLoads: { python: py.loads, javascript: js.loads } };
    }
    return prepared.status === 'proved' ? await replayRow(prepared, javascript, python) : prepared;
  } catch (error) {
    return { id: row.id, locations: row.locations, status: error.name === 'EngineTimeout' ? 'timeout' : 'error',
      reason: error.message };
  }
}

function exportCases(directory, rows) {
  if (!existsSync(directory)) mkdirSync(directory, { recursive: true });
  if (!statSync(directory).isDirectory() || readdirSync(directory).length) {
    throw Error('Output must be an empty directory');
  }
  const payload = { version: 1, python: '3.14', flags: 'u', historyRevision: history.schemastore, cases: rows };
  writeFileSync(join(directory, 'cases.json'), asciiJson(payload, 2) + '\n', { flag: 'wx' });
  for (const name of ['case-replay.mjs', 'case-replay.py']) {
    copyFileSync(new URL(name, import.meta.url), join(directory, name));
  }
}

function summarize(rows) {
  const counts = {};
  const strategies = {};
  const firstFailure = {};
  for (const row of rows) {
    counts[row.status] = (counts[row.status] ?? 0) + 1;
    for (const [name, status] of Object.entries(row.strategies ?? {})) {
      const stat = strategies[name] ??= {};
      stat[status] = (stat[status] ?? 0) + 1;
      if (status === 'fail' || status === 'invalid') firstFailure[name] ??= row.id;
    }
  }
  return { cases: rows.length, counts, strategies, firstFailure };
}

function printCase(row, python, output) {
  const source = row.locations[0];
  const witness = row.inputs[0];
  const label = text => JSON.stringify(text) + ' [' + [...text].map(char =>
    'U+' + char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')).join(' ') + ']';
  console.log('Source: https://github.com/SchemaStore/schemastore/commit/' + source.commit);
  console.log(source.file + ' ' + source.path);
  console.log('Before: ' + row.before, '\nAfter: ' + row.after, '\nRepair: ' + row.repair);
  console.log('Witness: ' + label(witness.text), '\nControl: ' + label(row.inputs[1].text));
  console.log('Witness        JS / Python ' + (python?.version ?? '(unavailable)'));
  console.log('Old:           ' + row.oldAnswer + ' / ' + (python ? row.oldAnswer : 'unchecked'));
  console.log('Edited:        ' + witness.expected + ' / ' + (python ? row.pythonAfter : 'unchecked'));
  console.log('Repaired:      ' + witness.expected + ' / ' + (python ? witness.expected : 'unchecked'));
  console.log('Control expected: ' + row.inputs[1].expected + ' | replay: ' + row.status);
  console.log('Proofs: agreement=' + row.proof.agree + ', JavaScript meaning preserved=' + row.proof.unchanged);
  if (output) console.log('Replay from export directory: node case-replay.mjs cases.json'
    + ' / python case-replay.py cases.json');
}

async function main() {
  const { values, positionals } = parseArgs({ options: {
    id: { type: 'string' }, index: { type: 'string' }, all: { type: 'boolean' },
    out: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean' },
  }, allowPositionals: true });
  if (values.help) return console.log(help);
  if (positionals.length || [values.id, values.index, values.all].filter(v => v !== undefined).length > 1) {
    throw Error(help);
  }
  if (values.index !== undefined && !/^[1-9][0-9]*$/.test(values.index)) {
    throw Error('Index must be a positive integer');
  }
  const selected = values.all ? cases : [selectCase(cases, values.id ?? 'dart-build', values.index)];
  if (selected.some(row => !row)) throw Error('Unknown case. Use --id dart-build, --id linutil-tabs or --index 1-162.');
  const javascript = new JavaScriptEngine();
  const python = process.env.FALSE_FRIENDS_RECORDED === '1' ? null : await PythonEngine.start('3.14');
  const rows = [];
  try {
    for (const row of selected) rows.push(await runRow(row, javascript, python));
  } finally {
    javascript.stop();
    python?.stop();
  }
  const summary = summarize(rows);
  const ready = rows.filter(row => row.status === 'verified' || row.status === 'js-only');
  const accepted = ['verified', 'js-only', 'load-transition', 'load-transition-unchecked'];
  const complete = rows.every(row => accepted.includes(row.status)) && ready.length;
  if (values.out && complete) exportCases(values.out, ready);
  if (values.json) {
    const git = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: new URL('..', import.meta.url), encoding: 'utf8' });
    console.log(asciiJson({
      toolRevision: git.status === 0 ? git.stdout.trim() : null,
      historyRevision: history.schemastore, node: process.version, python: python?.version ?? null, summary, rows,
    }, 2));
  }
  else if (rows.length === 1 && ready.length) {
    printCase(ready[0], python, values.out);
  } else console.log(JSON.stringify(summary, null, 2));
  process.exitCode = !complete ? 1 : python ? 0 : 2;
}

main().catch(error => { console.error(error.message); process.exitCode = 2; });
