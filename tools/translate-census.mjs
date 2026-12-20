#!/usr/bin/env node
// The translation census: real patterns, translated with a proof, and each translation run live.
//
//   py -3.14 -I tools/stdlib-corpus.py docs/stdlib-patterns.json
//   node tools/translate-census.mjs
//
// Two corpora. Python to JavaScript: every regex literal in CPython's standard library
// (docs/stdlib-patterns.json), with its flags and call. JavaScript to Python: every SchemaStore
// pattern from the census (docs/census.json) that Python reads differently, cannot load, or that
// the census could not decide; JSON Schema patterns are ECMA-262 regexes, so their meaning is
// JavaScript's. Each translation is proved by src/translate.js, then run in Node and in Python
// 3.14 on the strings the proof built and on the probe strings; any disagreement is counted and
// printed. Writes docs/translate-census.json. Takes a few minutes.

import { readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { translate } from '../src/translate.js';
import { analyze } from '../src/analyze.js';
import { jsFlags } from '../src/options.js';
import { PROBES } from '../src/probes.js';
import { JavaScriptEngine, PythonEngine, findPythons } from '../src/engines.js';
import { asciiJson, showString } from '../src/format.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PYTHON = '3.14';
const readDoc = (name) => JSON.parse(readFileSync(join(ROOT, 'docs', name), 'utf8'));

/** Why a pattern has no translation, as a short key for the counts. */
export function reasonOf(report) {
  if (report.ok) return null;
  if (report.verdict === 'not-supported') return report.feature;
  const language = report.from === 'python' ? 'Python' : 'JavaScript';
  if (report.verdict === 'wont-load') return `the ${language} engine rejects it`;
  if (report.verdict === 'refused') return 'no form keeps the meaning (counterexample shown)';
  if (/limit is 4,096|over the 4,096/.test(report.refusal)) {
    return 'the exact translation is over 4,096 characters';
  }
  return 'the proof did not finish';
}

function stdlibJobs() {
  return readDoc('stdlib-patterns.json').patterns.map((row) => ({
    corpus: 'stdlib', pattern: row.pattern, file: row.file, call: row.call, flags: row.flags,
    unmapped: row.unmapped,
    options: { from: 'python', ...row.options, mode: row.call === 'compile' ? 'search' : row.call },
  }));
}

function schemaJobs() {
  const wanted = new Set(['different', 'wont-load', 'undecided']);
  return readDoc('census.json').rows.filter((row) => wanted.has(row.verdict)).map((row) => ({
    corpus: 'schemastore', pattern: row.pattern, file: row.first.file, before: row.verdict,
    options: { from: 'javascript' },
  }));
}

function translateJob(job) {
  if (job.unmapped) {
    const verbose = job.unmapped.every((flag) => flag === 're.X' || flag === 're.VERBOSE');
    const reason = verbose ? 'verbose mode (re.X)' : 'a flags argument that is not re flags joined by |';
    const row = { ...job, before: 'not-supported', result: 'not-supported', reason };
    delete row.options;
    delete row.unmapped;
    return row;
  }
  const { from, ...rest } = job.options;
  const before = job.before ?? analyze(job.pattern, { python: PYTHON, ...rest, verdictOnly: true }).verdict;
  const report = translate(job.pattern, { ...job.options, python: PYTHON });
  const row = { ...job, before, result: report.ok ? 'translated' : report.verdict };
  delete row.options;
  delete row.unmapped;
  if (report.ok) {
    Object.assign(row, { translation: report.translation, targetFlags: report.flags });
    row.changes = report.changes.length;
    row.report = report;
  } else {
    row.reason = reasonOf(report);
    if (report.witness !== undefined) row.witness = report.witness;
  }
  return row;
}

async function runLive(rows, engines) {
  let checked = 0;
  const disagreements = [];
  for (const row of rows.filter((r) => r.report)) {
    const report = row.report;
    delete row.report;
    const strings = [...new Set([...(report.samples ?? []), ...PROBES])];
    const fromPython = report.from === 'python';
    const [py, js] = fromPython ? [report.pattern, report.translation] : [report.translation, report.pattern];
    const flags = fromPython ? report.flags : jsFlags(report.config);
    const pyOptions = fromPython ? report.config : report.targetConfig;
    const [a, b] = await Promise.all([
      engines.python.check(py, strings, pyOptions), engines.javascript.check(js, strings, flags),
    ]);
    if (!a.loads || !b.loads) {
      disagreements.push({ pattern: row.pattern, problem: `an engine rejected it: ${a.error ?? b.error}` });
      continue;
    }
    const k = strings.findIndex((_, i) => a.results[i] !== b.results[i]);
    if (k >= 0) disagreements.push({ pattern: row.pattern, string: strings[k] });
    checked += strings.length;
    row.live = strings.length;
  }
  return { checked, disagreements };
}

function summary(rows) {
  const count = (key) => rows.reduce((acc, row) => ({ ...acc, [row[key]]: (acc[row[key]] ?? 0) + 1 }), {});
  const reasons = count('reason');
  delete reasons.undefined;
  return { total: rows.length, before: count('before'), results: count('result'), reasons };
}

/**
 * Write the census JSON atomically via a temporary file only when every corpus has zero
 * live disagreements and zero engine rejections. Leaves targetPath untouched on failure.
 */
export function writeCensusIfClean(out, targetPath = join(ROOT, 'docs', 'translate-census.json')) {
  const totalDisagreements = Object.values(out.corpora)
    .reduce((n, corpus) => n + (corpus.live?.disagreements?.length ?? 0), 0);
  if (totalDisagreements > 0) return { ok: false, totalDisagreements };
  const tmp = join(dirname(targetPath), `.translate-census.${process.pid}.tmp`);
  writeFileSync(tmp, asciiJson(out, 1) + '\n');
  try {
    renameSync(tmp, targetPath);
  } catch (error) {
    try { unlinkSync(tmp); } catch {}
    throw error;
  }
  return { ok: true, totalDisagreements: 0 };
}

async function main() {
  const [install] = findPythons(PYTHON);
  if (!install) {
    console.error(`Python ${PYTHON} is needed to run every translation live.`);
    return 1;
  }
  const engines = { python: await new PythonEngine(install).ready(), javascript: new JavaScriptEngine() };
  const out = { python: install.version, node: process.version, unicode: process.versions.unicode, corpora: {} };
  try {
    for (const [name, jobs] of [['stdlib', stdlibJobs()], ['schemastore', schemaJobs()]]) {
      const started = Date.now();
      const rows = jobs.map(translateJob);
      const live = await runLive(rows, engines);
      out.corpora[name] = { ...summary(rows), live, seconds: Math.round((Date.now() - started) / 1000), rows };
      console.log(name, JSON.stringify(summary(rows)));
      console.log(`  live: ${live.checked} answers, ${live.disagreements.length} disagree`);
      for (const d of live.disagreements) {
        console.log('  DISAGREE', showString(d.pattern), d.problem ?? showString(d.string));
      }
    }
  } finally {
    engines.python.stop();
    engines.javascript.stop();
  }
  const written = writeCensusIfClean(out);
  if (!written.ok) {
    console.error(`refused to replace docs/translate-census.json: ${written.totalDisagreements} live problem(s)`);
    return 1;
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exitCode = await main();
}
