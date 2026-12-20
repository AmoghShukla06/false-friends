#!/usr/bin/env node
// One-command judge demo: `npm run judge`. Runs 12 real checks in under 60 s and
// prints each line marked fresh, replayed or skipped (with the reason), then
// points to `npm run verify` for the full gate.
//
//   node tools/judge.mjs [--json]

import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/analyze.js';
import { analyzePair } from '../src/pair.js';
import { judgeCandidate } from '../src/candidate.js';
import { brokenVerdict } from '../src/sabotage.js';
import { reduceCounterexample } from '../src/reduce.js';
import { runtimeMap } from '../src/runtimes.js';
import { buildEvidence, digest } from '../src/evidence.js';
import { findPythons } from '../src/engines.js';
import { asciiJson, showString } from '../src/format.js';
import { runNativeCheck, structuredStrings } from './native-check.mjs';
import { judgeClaim } from './attack.mjs';
import { diffPatterns } from '../src/diff-schema.js';
import { HANDLE, HANDLE_ATTEMPTS } from '../web/examples.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CENSUS_PATH = join(ROOT, 'docs', 'census.json');
const REPLAY = join(ROOT, 'tools', 'replay.mjs');

function detectRuntimes() {
  const pythons = ['3.12', '3.13', '3.14', '3.15'].filter((v) => findPythons(v).next().value);
  return { node: process.version, pythons, version: pythons.includes('3.14') ? '3.14' : (pythons[0] ?? '3.14') };
}

const LIVE_HOW_TO_RUN = 'install Python 3.12-3.15 and unset FALSE_FRIENDS_RECORDED';

async function checkSabotageAndReduce(ver, hasLive) {
  const pyLong = '^(?#\\)(b|)prefix_middle_1234567890';
  const jsLong = '^b?prefix_middle_1234567890';
  const sabotaged = brokenVerdict(pyLong, { python: ver, js: jsLong }, 'comment-tokenizer');
  if (!hasLive) {
    return { kind: 'skipped', ok: true, detail: 'no live Python installed', howToRun: LIVE_HOW_TO_RUN };
  }
  const caught = await runNativeCheck(pyLong, jsLong, { python: ver });
  const red = await reduceCounterexample(pyLong, jsLong, async (cp, cj) => {
    const b = brokenVerdict(cp, { python: ver, js: cj }, 'comment-tokenizer');
    if (b.verdict !== 'same') return false;
    const strings = structuredStrings([cp, cj]).slice(0, 64);
    const r = await runNativeCheck(cp, cj, { python: ver, strings });
    return r.status === 'disagree' && r.witness !== undefined ? { witness: r.witness } : false;
  }, { maxSteps: 60, witness: caught.witness });
  return {
    kind: 'fresh',
    ok: sabotaged.verdict === 'same' && caught.status === 'disagree' && red.reducedLength < red.originalLength,
    detail: `caught ${JSON.stringify(caught.witness)}; reduced ${red.originalLength} -> ${red.reducedLength} chars`,
  };
}

async function checkTamperedEvidence() {
  const evDir = mkdtempSync(join(tmpdir(), 'ff-judge-ev-'));
  try {
    const ev = await buildEvidence(runtimeMap('^\\d+$', {}));
    ev.cases[0].expect.javascript = !ev.cases[0].expect.javascript;
    const { sha256: _old, ...body } = ev;
    ev.sha256 = await digest(body);
    const evPath = join(evDir, 'evidence.json');
    writeFileSync(evPath, asciiJson(ev, 2) + '\n', 'utf8');
    const replay = spawnSync(process.execPath, [REPLAY, evPath], { encoding: 'utf8', timeout: 20000 });
    return {
      ok: replay.status === 1,
      detail: `recomputed digest still rejected (exit ${replay.status})`,
    };
  } finally {
    rmSync(evDir, { recursive: true, force: true });
  }
}

function makeRow(id, label, kind, ok, detail, howToRun) {
  return { id, label, kind, ok, detail, ...(howToRun ? { howToRun } : {}) };
}

// The page's tour step 3 and Regression Lab, run here without a browser. Three hand-written fixes of a
// real SchemaStore handle: one fails "languages agree", one fails "JavaScript kept", one passes both.
function checkTriesAndRegression(ver) {
  const words = HANDLE_ATTEMPTS.map(({ candidate }) => {
    const { ok, proofs = {} } = judgeCandidate(HANDLE, candidate, { python: ver });
    return [proofs.agree?.verdict === 'same', proofs.javascriptUnchanged?.verdict === 'same', ok];
  });
  const want = [[false, true, false], [true, false, false], [true, true, true]];
  const yes = (row) => row.map((b) => (b ? 'y' : 'n')).join('');
  const tries = {
    ok: JSON.stringify(words) === JSON.stringify(want),
    detail: `${HANDLE}: agree/kept/safe = ${words.map(yes).join(', ')} (want nyn, ynn, yyy)`,
  };
  const before = '^[0-9]{4}-(0[1-9]|1[0-2])-01(?![\\s\\S])';
  const after = '^\\d{4}-(0[1-9]|1[0-2])-01$';
  const diff = diffPatterns(before, after, { python: ver });
  const found = diff.findings?.newDisagreement;
  const repaired = diff.suggestedFix ? diffPatterns(before, diff.suggestedFix, { python: ver }) : null;
  const regression = {
    ok: Boolean(found) && found.new.python && !found.new.javascript && repaired?.status === 'equivalent',
    detail: `${after}: new disagreement on ${found ? showString(found.witness) : 'none'};`
      + ` suggested fix -> ${repaired?.status}`,
  };
  return { tries, regression };
}

// Checks 10 to 12: the fixed comment-parsing false SAME, the three tries and the Regression Lab.
async function addLastChecks(add, ver, hasLive) {
  const d1 = analyzePair('^(?#\\)(b|)1234', '^b?1234', { python: ver });
  if (!hasLive) {
    add(10, 'Fixed comment-parsing false SAME stays DIFFERENT', 'fresh',
      d1.verdict === 'different' && d1.witness === 'b1234',
      `${d1.verdict} on ${JSON.stringify(d1.witness)} (${d1.matchedBy} only; live skipped)`);
  } else {
    const live = await runNativeCheck('^(?#\\)(b|)1234', '^b?1234', { python: ver, strings: [d1.witness] });
    add(10, 'Fixed comment-parsing false SAME stays DIFFERENT', 'fresh',
      d1.verdict === 'different' && d1.witness === 'b1234' && live.status === 'disagree',
      `${d1.verdict} on ${JSON.stringify(d1.witness)} (${d1.matchedBy} only, live confirmed)`);
  }
  const { tries, regression } = checkTriesAndRegression(ver);
  add(11, 'Two proofs, three tries', 'fresh', tries.ok, tries.detail);
  add(12, 'Regression caught and repaired', 'fresh', regression.ok, regression.detail);
}

async function runChecks() {
  const started = Date.now();
  const rt = detectRuntimes();
  const hasLive = rt.pythons.length > 0 && process.env.FALSE_FRIENDS_RECORDED !== '1';
  const ver = rt.version;
  const rows = [];
  const add = (...args) => rows.push(makeRow(...args));

  add(1, 'Runtimes detected', 'fresh', true,
    `Node ${rt.node}; Python ${rt.pythons.length ? rt.pythons.join(', ') : 'none installed'}`);

  const census = JSON.parse(readFileSync(CENSUS_PATH, 'utf8'));
  const sample = census.rows.find((r) => r.verdict === 'different' && r.pattern === '^\\d{4}-(0[1-9]|1[0-2])-01$');
  const censusRes = analyze(sample.pattern, { python: ver });
  add(2, 'Real census disagreement', 'fresh', censusRes.verdict === 'different',
    `${sample.first.file}: ${sample.pattern} -> ${censusRes.verdict} (${JSON.stringify(censusRes.witness)})`);

  if (!hasLive) {
    add(3, 'Shortest witness + minimality', 'skipped', true, 'no live Python installed', LIVE_HOW_TO_RUN);
  } else {
    const dig = analyze('^\\d+$', { python: ver });
    const judged = await judgeClaim(dig, '^\\d+$', { python: ver, mode: 'search' });
    add(3, 'Shortest witness + minimality', 'fresh',
      judged.status === 'agreed' && judged.minimality === 'checked',
      `${judged.status}, minimality=${judged.minimality} (${judged.minimalityScope})`);
  }

  const goodFix = judgeCandidate('^\\d+$', '^[0-9]+(?![\\s\\S])', { python: ver });
  add(4, 'Portable repair proved', 'fresh', goodFix.ok === true, '^[0-9]+(?![\\s\\S]) accepted by both proofs');

  const badFix = judgeCandidate('^\\d+$', '^0(?![\\s\\S])', { python: ver });
  add(5, 'Wrong repair refused', 'fresh', badFix.ok === false && Boolean(badFix.reason), badFix.reason ?? 'refused');

  const sab = await checkSabotageAndReduce(ver, hasLive);
  add(6, 'Sabotage caught + reduced', sab.kind, sab.ok, sab.detail, sab.howToRun);

  if (!hasLive) {
    add(7, 'Judge controls catch false claims', 'skipped', true, 'no live Python installed', LIVE_HOW_TO_RUN);
  } else {
    const z = String.fromCodePoint(0x0660);
    const planted = await Promise.all([
      judgeClaim({ verdict: 'different', witness: z, matchedBy: 'javascript' }, '^\\d+$', { python: ver }),
      judgeClaim({ verdict: 'different', witness: z + z, matchedBy: 'python' }, '^\\d+$', { python: ver }),
      judgeClaim({ verdict: 'different', witness: 'bar', matchedBy: 'python' }, '\\Afoo', { python: ver }),
      judgeClaim({ verdict: 'same' }, '(', { python: ver }),
    ]);
    const caughtCount = planted.filter((r) => r.status === 'contradicted').length;
    add(7, 'Judge controls catch false claims', 'fresh', caughtCount === 4,
      `${caughtCount}/4 planted false claims contradicted`);
  }

  const ev = await checkTamperedEvidence();
  add(8, 'Tampered evidence rejected', 'fresh', ev.ok, ev.detail);

  const unsup = analyze('(a)\\1', { python: ver });
  add(9, 'Unsupported input refused by name', 'fresh',
    unsup.verdict === 'not-supported' && /backreferences/i.test(unsup.feature ?? ''),
    `${unsup.verdict}: ${unsup.feature}`);

  await addLastChecks(add, ver, hasLive);

  return {
    node: rt.node,
    pythons: rt.pythons,
    durationSeconds: Number(((Date.now() - started) / 1000).toFixed(1)),
    failed: rows.filter((r) => !r.ok).length,
    skipped: rows.filter((r) => r.kind === 'skipped').length,
    checks: rows,
  };
}

async function main() {
  const report = await runChecks();
  if (process.argv.includes('--json')) {
    console.log(asciiJson(report, 2));
  } else {
    for (const r of report.checks) {
      const mark = r.ok ? (r.kind === 'skipped' ? 'SKIP' : 'PASS') : 'FAIL';
      const how = r.howToRun ? ` (to run: ${r.howToRun})` : '';
      console.log(`${String(r.id).padStart(2)}. ${mark}  [${r.kind.padEnd(7)}] ${r.label}: ${r.detail}${how}`);
    }
    console.log(`\n${report.checks.length} checks, ${report.failed} failed, ${report.skipped} skipped`
      + ` in ${report.durationSeconds} s. Full gate: npm run verify`);
  }
  if (report.failed > 0) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
