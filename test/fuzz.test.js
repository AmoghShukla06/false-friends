// Seeded fuzzing: runs thousands of random regexes through analyze() and checks a
// slice through the CLI. Default count is 2,000 patterns (20,000 with FALSE_FRIENDS_FULL=1).
//
// Every pattern must never throw, must return a known verdict, must name a reason
// for refusals, must stay within a generous time bound, and every DIFFERENT witness
// must match the claimed side in real JavaScript (and real Python when installed).
// Every SAME pattern must get one answer from both real engines on a set of probe strings.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyze, VERDICTS } from '../src/analyze.js';
import { showString } from '../src/format.js';
import { findPythons } from '../src/engines.js';
import { VERSION, LIVE } from './support/python.js';
import { fuzzPatterns, DEFAULT_SEED } from './support/fuzz.js';
import { PROBES } from '../src/probes.js';

const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const FULL = process.env.FALSE_FRIENDS_FULL === '1';
const SEED = Number(process.env.FALSE_FRIENDS_FUZZ_SEED) || DEFAULT_SEED;
const COUNT = FULL ? 20000 : 2000;
const CLI_COUNT = 100;
// analyze() runs a few work-limited walks (verdict, cross-check, optional reverse,
// causes, and fix proofs); 15 s of CPU for one call would mean a hang.
const MAX_CALL_MS = 15000;

const PYTHON_BATCH = `
import json, re, sys, warnings
data = json.load(sys.stdin)
out = []
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    for p, s in data:
        try:
            r = re.compile(p)
            out.append(r.search(s) is not None)
        except Exception as err:
            out.append("ERROR: %s" % err)
json.dump(out, sys.stdout)
`;

// Strings that split Python and JavaScript in the census, plus their neighbours. A SAME pattern must get
// the same answer from both real engines on every one of them.

function checkSameOnProbes(sames, t) {
  const pairs = sames.flatMap((pattern) => PROBES.map((text) => [pattern, text]));
  const python = checkPythonWitnesses(pairs);
  pairs.forEach(([pattern, text], k) => {
    const js = new RegExp(pattern, 'u').test(text);
    if (python) {
      const where = `seed=${SEED} pattern=${showString(pattern)} string=${showString(text)}`;
      assert.equal(python[k], js, `${where}: SAME, but Python says ${python[k]} and JavaScript ${js}`);
    }
  });
  const how = python ? `JS and Python ${VERSION} live` : 'JS only (recorded mode)';
  t.diagnostic(`same=${sames.length} patterns x ${PROBES.length} probe strings agree in ${how}`);
}

function checkPythonWitnesses(pairs) {
  if (!LIVE || pairs.length === 0) return null;
  const install = findPythons(VERSION).next().value;
  if (!install) return null;
  const run = spawnSync(install.command, [...install.args, '-X', 'utf8', '-I', '-c', PYTHON_BATCH], {
    input: JSON.stringify(pairs), encoding: 'utf8', maxBuffer: 1 << 24, timeout: 60000, windowsHide: true,
  });
  assert.equal(run.status, 0, `Python batch failed: ${run.stderr || run.error}`);
  return JSON.parse(run.stdout);
}

test('seeded fuzz: analyze() never throws, stays bounded, and witnesses match live engines', (t) => {
  const patterns = fuzzPatterns(COUNT, SEED);
  const counts = Object.fromEntries(VERDICTS.map((v) => [v, 0]));
  const diffs = [];
  const sames = [];
  let maxMs = 0;
  let slowest = '';
  for (let i = 0; i < patterns.length; i++) {
    const pattern = patterns[i];
    const where = `seed=${SEED} index=${i} pattern=${showString(pattern)}`;
    // CPU time of this process, so other programs (or parallel test files) cannot inflate it.
    const t0 = process.cpuUsage();
    const result = analyze(pattern, { python: VERSION });
    const used = process.cpuUsage(t0);
    const dt = Math.round((used.user + used.system) / 1000);
    if (dt > maxMs) {
      maxMs = dt;
      slowest = pattern.slice(0, 60);
    }
    assert.ok(dt <= MAX_CALL_MS, `${where}: took ${dt}ms of CPU (limit ${MAX_CALL_MS}ms)`);
    assert.ok(VERDICTS.includes(result.verdict), `${where}: unexpected verdict ${result.verdict}`);
    counts[result.verdict]++;
    if (result.verdict === 'same') sames.push(pattern);
    if (result.verdict === 'not-supported') assert.ok(result.feature, `${where}: missing feature`);
    if (result.verdict === 'undecided') assert.ok(result.reason, `${where}: missing reason`);
    if (result.verdict === 'different') {
      const jsMatches = new RegExp(pattern, 'u').test(result.witness);
      const expectJs = result.matchedBy === 'javascript';
      assert.equal(jsMatches, expectJs, `${where}: JS witness ${showString(result.witness)} disagreed`);
      diffs.push({ where, pattern, witness: result.witness, matchedBy: result.matchedBy });
    }
  }
  const pyAnswers = checkPythonWitnesses(diffs.map((d) => [d.pattern, d.witness]));
  if (pyAnswers) {
    diffs.forEach((d, k) => {
      const expectPy = d.matchedBy === 'python';
      assert.equal(pyAnswers[k], expectPy, `${d.where}: Python witness ${showString(d.witness)} disagreed`);
    });
  }
  checkSameOnProbes(sames, t);
  const pyLabel = pyAnswers ? `Python ${VERSION} live` : 'Python skipped (recorded mode)';
  t.diagnostic(`seed=${SEED} patterns=${patterns.length} verdicts=${JSON.stringify(counts)}`);
  const detail = `witnesses=${diffs.length} checked in JS live + ${pyLabel}`;
  t.diagnostic(`${detail}; maxCall=${maxMs}ms (${showString(slowest)})`);
});

function runCli(pattern) {
  return new Promise((resolve) => {
    const useStdin = pattern.includes('\0');
    const args = useStdin
      ? [CLI, '--python', VERSION, '--no-live', '-']
      : [CLI, '--python', VERSION, '--no-live', '--', pattern];
    const child = execFile(process.execPath, args, { encoding: 'utf8', timeout: 15000 }, (err, stdout, stderr) => {
      resolve({ code: err ? err.code : 0, stdout, stderr, killed: err?.killed });
    });
    child.stdin.end(useStdin ? pattern : undefined);
  });
}

test('seeded fuzz: 100 random patterns through the CLI exit 0 to 3 with no stack trace', async () => {
  const patterns = fuzzPatterns(CLI_COUNT, SEED + 1);
  const poolSize = 6;
  let next = 0;
  async function worker() {
    while (next < patterns.length) {
      const i = next++;
      const pattern = patterns[i];
      const run = await runCli(pattern);
      const where = `seed=${SEED + 1} index=${i} pattern=${showString(pattern)}`;
      assert.ok(!run.killed, `${where}: CLI timed out`);
      assert.ok([0, 1, 2, 3].includes(run.code), `${where}: exit ${run.code}\n${run.stderr}`);
      assert.doesNotMatch(run.stderr + run.stdout, /internal error|TypeError|RangeError|at file:/, where);
    }
  }
  await Promise.all(Array.from({ length: poolSize }, worker));
});
