#!/usr/bin/env node
// Repair benchmark over the pinned SchemaStore census (all differing patterns in
// docs/census.json). Compares two plausible hand-rolled repair baselines against
// False Friends' automatic --fix repair:
//
//   B1            replace a terminal unescaped $ with (?![\s\S])
//   B2            B1, plus \d outside [...] becomes [0-9] and inside [...] becomes 0-9
//   falseFriends  the recorded automatic --fix repair in docs/census.json
//
// Every reported failure is replayed live in real Python and real JavaScript.
// Every False Friends repair is also validated live (original JS, rewritten JS,
// rewritten Python) over structure-aware strings from both patterns.
//
//   node tools/repair-benchmark.mjs           run and write docs/repair-benchmark.json
//   node tools/repair-benchmark.mjs --check   verify stored JSON without rewriting

import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyze, compareReadings } from '../src/analyze.js';
import { checkFix } from '../src/fix.js';
import { DEFAULT_SEARCH_LIMITS } from '../src/compare.js';
import { JavaScriptEngine, PythonEngine, findPythons } from '../src/engines.js';
import { structuredStrings } from './native-check.mjs';
import { asciiJson } from '../src/format.js';

const CENSUS_PATH = fileURLToPath(new URL('../docs/census.json', import.meta.url));
const OUT_PATH = fileURLToPath(new URL('../docs/repair-benchmark.json', import.meta.url));
const WORKED_PATTERN = '^\\d{4}-(0[1-9]|1[0-2])-01$';

/** B1: replace a terminal unescaped '$' (not inside a class) with '(?![\\s\\S])'. */
export function baselineB1(pattern) {
  let inClass = false;
  let end = -1;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\') { i++; continue; }
    if (inClass) {
      if (c === ']') inClass = false;
      continue;
    }
    if (c === '[') {
      inClass = true;
      if (pattern[i + 1] === '^') i++;
      if (pattern[i + 1] === ']') i++;
      continue;
    }
    if (c === '$') end = i;
  }
  if (end !== pattern.length - 1) return pattern;
  return pattern.slice(0, end) + '(?![\\s\\S])';
}

/** B2: B1, plus '\\d' outside character classes -> '[0-9]' and inside -> '0-9'. */
export function baselineB2(pattern) {
  const afterB1 = baselineB1(pattern);
  let out = '';
  let inClass = false;
  for (let i = 0; i < afterB1.length; i++) {
    const c = afterB1[i];
    if (c === '\\' && i + 1 < afterB1.length) {
      const next = afterB1[i + 1];
      if (next === 'd') out += inClass ? '0-9' : '[0-9]';
      else out += c + next;
      i++;
      continue;
    }
    if (inClass) {
      if (c === ']') inClass = false;
      out += c;
      continue;
    }
    if (c === '[') {
      inClass = true;
      out += c;
      if (afterB1[i + 1] === '^') out += afterB1[++i];
      if (afterB1[i + 1] === ']') out += afterB1[++i];
      continue;
    }
    out += c;
  }
  return out;
}

function blankCounts() {
  return {
    total: 0, passed: 0, failed: 0, wontLoad: 0, unsupported: 0, unresolved: 0,
    nativeConfirmedFailures: 0, nativeUnconfirmedFailures: 0,
  };
}

function classifyOutcome(checked) {
  if (checked.ok) return 'passed';
  const a = checked.agree?.verdict;
  const u = checked.javascriptUnchanged?.verdict;
  if (a === 'different' || u === 'different') return 'failed';
  if (a === 'wont-load' || u === 'wont-load') return 'wontLoad';
  if (a === 'not-supported' || u === 'not-supported') return 'unsupported';
  return 'unresolved';
}

async function replayFailures(failures, py, js, version) {
  let confirmed = 0;
  let unconfirmed = 0;
  for (const f of failures) {
    if (f.kind === 'agree') {
      const [pr, jr] = await Promise.all([
        py.check(f.candidate, [f.witness], { python: version }),
        js.check(f.candidate, [f.witness], 'u'),
      ]);
      if (pr.loads && jr.loads && pr.results[0] !== jr.results[0]) confirmed++;
      else unconfirmed++;
    } else {
      const [orig, cand] = await Promise.all([
        js.check(f.original, [f.witness], 'u'),
        js.check(f.candidate, [f.witness], 'u'),
      ]);
      if (orig.loads && cand.loads && orig.results[0] !== cand.results[0]) confirmed++;
      else unconfirmed++;
    }
  }
  return { confirmed, unconfirmed };
}

async function validateRepairsLive(rows, py, js, version) {
  let patterns = 0;
  let pairs = 0;
  let disagreements = 0;
  let errors = 0;
  let origJsMatched = 0;
  let origJsRejected = 0;
  for (const row of rows) {
    if (!row.fix) continue;
    patterns++;
    const sample = structuredStrings([row.pattern, row.fix], 24);
    if (!sample.includes('')) sample.unshift('');
    if (typeof row.witness === 'string' && !sample.includes(row.witness)) sample.push(row.witness);
    const [origJs, fixJs, fixPy] = await Promise.all([
      js.check(row.pattern, sample, 'u'),
      js.check(row.fix, sample, 'u'),
      py.check(row.fix, sample, { python: version }),
    ]);
    if (!origJs.loads || !fixJs.loads || !fixPy.loads) { errors++; continue; }
    for (let i = 0; i < sample.length; i++) {
      pairs++;
      if (origJs.results[i]) origJsMatched++;
      else origJsRejected++;
      if (origJs.results[i] !== fixJs.results[i] || fixJs.results[i] !== fixPy.results[i]) disagreements++;
    }
  }
  return { patterns, pairs, disagreements, errors, origJsMatched, origJsRejected };
}

async function evaluateStrategy(name, fn, rows, version, py, js) {
  const all = blankCounts();
  const onlyDollar = blankCounts();
  const other = blankCounts();
  const failureRecords = [];

  for (const row of rows) {
    const isDollarOnly = row.causes.length === 1 && row.causes[0] === 'dollar';
    const bucket = isDollarOnly ? onlyDollar : other;
    const candidate = fn(row);
    all.total++;
    bucket.total++;
    if (!candidate) { all.unresolved++; bucket.unresolved++; continue; }
    const checked = checkFix(row.pattern, candidate, version, DEFAULT_SEARCH_LIMITS, { analyze, compareReadings });
    const status = classifyOutcome(checked);
    all[status]++;
    bucket[status]++;
    if (status === 'failed') {
      const agreeFail = checked.agree?.verdict === 'different';
      const rec = {
        strategy: name,
        isDollarOnly,
        original: row.pattern,
        candidate,
        kind: agreeFail ? 'agree' : 'unchanged',
        witness: agreeFail ? checked.agree.witness : checked.javascriptUnchanged.witness,
      };
      failureRecords.push(rec);
    }
  }

  for (const group of [false, true]) {
    const subset = failureRecords.filter((r) => r.isDollarOnly === group);
    const { confirmed, unconfirmed } = await replayFailures(subset, py, js, version);
    const target = group ? onlyDollar : other;
    target.nativeConfirmedFailures = confirmed;
    target.nativeUnconfirmedFailures = unconfirmed;
    all.nativeConfirmedFailures += confirmed;
    all.nativeUnconfirmedFailures += unconfirmed;
  }
  return { all, onlyDollar, other };
}

function buildWorkedExample(rows, version) {
  const row = rows.find((r) => r.pattern === WORKED_PATTERN);
  if (!row) throw new Error(`Worked example not found in census: ${WORKED_PATTERN}`);
  const b1 = baselineB1(row.pattern);
  const b2 = baselineB2(row.pattern);
  const check = (cand) => checkFix(row.pattern, cand, version, DEFAULT_SEARCH_LIMITS, { analyze, compareReadings });
  const c1 = check(b1);
  const c2 = check(b2);
  const cf = check(row.fix);
  return {
    pattern: row.pattern,
    file: row.first.file,
    path: row.first.path,
    uses: row.uses,
    causes: row.causes,
    b1: { candidate: b1, ok: c1.ok, witness: c1.agree?.witness ?? c1.javascriptUnchanged?.witness ?? null },
    b2: { candidate: b2, ok: c2.ok, witness: c2.agree?.witness ?? c2.javascriptUnchanged?.witness ?? null },
    falseFriends: { candidate: row.fix, ok: cf.ok },
  };
}

async function runBenchmark() {
  const census = JSON.parse(readFileSync(CENSUS_PATH, 'utf8'));
  const rows = census.rows.filter((r) => r.verdict === 'different');
  const version = census.python;
  const install = findPythons(version).next().value;
  if (!install) throw new Error(`Python ${version} is required to replay benchmark failures live.`);

  const py = new PythonEngine(install);
  const js = new JavaScriptEngine();
  try {
    await py.ready();
    const b1 = await evaluateStrategy('b1', (r) => baselineB1(r.pattern), rows, version, py, js);
    const b2 = await evaluateStrategy('b2', (r) => baselineB2(r.pattern), rows, version, py, js);
    const ff = await evaluateStrategy('falseFriends', (r) => r.fix, rows, version, py, js);
    const nativeValidation = await validateRepairsLive(rows, py, js, version);
    const workedExample = buildWorkedExample(rows, version);
    const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
    return {
      commit,
      censusCommit: census.commit,
      python: version,
      node: process.version,
      differentPatterns: rows.length,
      onlyDollarPatterns: rows.filter((r) => r.causes.length === 1 && r.causes[0] === 'dollar').length,
      otherPatterns: rows.filter((r) => !(r.causes.length === 1 && r.causes[0] === 'dollar')).length,
      strategies: { b1, b2, falseFriends: ff },
      nativeValidation,
      workedExample,
    };
  } finally {
    py.stop();
    js.stop();
  }
}

async function main() {
  const checkOnly = process.argv.includes('--check');
  if (checkOnly) {
    const stored = JSON.parse(readFileSync(OUT_PATH, 'utf8'));
    if (stored.nativeValidation.disagreements !== 0 || stored.nativeValidation.errors !== 0) {
      throw new Error('Stored repair benchmark has validation disagreements or errors.');
    }
    for (const [name, s] of Object.entries(stored.strategies)) {
      if (s.all.nativeUnconfirmedFailures !== 0) {
        throw new Error(`${name} has unconfirmed failures in stored repair benchmark.`);
      }
    }
    console.log('repair-benchmark.json ok');
    return;
  }
  const report = await runBenchmark();
  writeFileSync(OUT_PATH, `${asciiJson(report, 2)}\n`, 'utf8');
  console.log(`patterns=${report.differentPatterns} onlyDollar=${report.onlyDollarPatterns}`
    + ` other=${report.otherPatterns}`);
  for (const [name, s] of Object.entries(report.strategies)) {
    console.log(`${name.padEnd(13)} all: passed=${s.all.passed} failed=${s.all.failed}`
      + ` (confirmed=${s.all.nativeConfirmedFailures}) otherPassed=${s.other.passed}/${s.other.total}`
      + ` otherFailed=${s.other.failed}`);
  }
  const v = report.nativeValidation;
  console.log(`nativeValidation: patterns=${v.patterns} pairs=${v.pairs} disagreements=${v.disagreements}`
    + ` errors=${v.errors} matched=${v.origJsMatched} rejected=${v.origJsRejected}`);
  console.log(`workedExample: file=${report.workedExample.file} b1.ok=${report.workedExample.b1.ok}`
    + ` b2.ok=${report.workedExample.b2.ok} ff.ok=${report.workedExample.falseFriends.ok}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
