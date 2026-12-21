#!/usr/bin/env node
// Mutation matrix: plants 32 deliberate defects and records which check catches
// each one, whether any survived, and whether any is excluded (with reason).
//
// File-based mutations run strictly inside a disposable temp copy of src/, tools/
// and test/ (never touching the real checkout). In-process mutations run the real
// sabotage switch, judge contract, native challenge and replay checker directly.
//
//   node tools/mutants.mjs           run and write docs/mutants.json
//   node tools/mutants.mjs --check   verify stored docs/mutants.json

import { readFileSync, writeFileSync, cpSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync, execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brokenVerdict } from '../src/sabotage.js';
import { buildEvidence, digest } from '../src/evidence.js';
import { runtimeMap } from '../src/runtimes.js';
import { runNativeCheck } from './native-check.mjs';
import { judgeClaim } from './attack.mjs';
import { asciiJson } from '../src/format.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT_PATH = join(ROOT, 'docs', 'mutants.json');
const REPLAY = join(ROOT, 'tools', 'replay.mjs');
const VERSION = '3.14';

const CROSS = String.fromCodePoint(0x2716);

function firstFailure(output) {
  const lines = output.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const hit = lines.find((l) => l.startsWith('not ok ') || l.startsWith(`${CROSS} `) || l.startsWith('FAIL '));
  return (hit ?? lines[0] ?? 'failed').slice(0, 140);
}

function runInCopy(copyDir, relFile, target, replacement, testFiles) {
  const full = join(copyDir, relFile);
  const original = readFileSync(full, 'utf8');
  if (!original.includes(target)) {
    return { status: 'error', detail: `mutation anchor not found in ${relFile}` };
  }
  writeFileSync(full, original.replace(target, replacement), 'utf8');
  try {
    const run = spawnSync(process.execPath, ['--test', ...testFiles], {
      cwd: copyDir, encoding: 'utf8', timeout: 240000,
    });
    if (run.status === 0) return { status: 'survived', detail: `${testFiles.join(', ')} exited 0` };
    // A run that was killed or timed out proves nothing: only a failing test counts as a catch.
    const how = run.error?.code ?? run.signal ?? run.status;
    if (run.status !== 1) return { status: 'error', detail: `${testFiles.join(', ')}: ${how}` };
    return { status: 'detected', detector: testFiles[0], detail: firstFailure(run.stdout + run.stderr) };
  } finally {
    writeFileSync(full, original, 'utf8');
  }
}

async function runTamperedEvidenceMutant() {
  const evDir = mkdtempSync(join(tmpdir(), 'ff-mut-ev-'));
  try {
    const map = runtimeMap('^\\d+$', {});
    const ev = await buildEvidence(map);
    ev.cases[0].expect.javascript = !ev.cases[0].expect.javascript;
    const { sha256: _old, ...body } = ev;
    ev.sha256 = await digest(body);
    const evPath = join(evDir, 'evidence.json');
    writeFileSync(evPath, asciiJson(ev, 2) + '\n', 'utf8');
    const replay = spawnSync(process.execPath, [REPLAY, evPath], { encoding: 'utf8', timeout: 20000 });
    return {
      id: 'tampered-evidence-digest',
      label: 'Evidence digest recomputed after flipping an answer',
      expectedDetector: 'evidence replay',
      status: replay.status === 1 && /FAIL/.test(replay.stdout) ? 'detected' : 'survived',
      detector: 'tools/replay.mjs',
      detail: firstFailure(replay.stdout + replay.stderr),
    };
  } finally {
    rmSync(evDir, { recursive: true, force: true });
  }
}

async function runTranslationMutant() {
  const trBad = await judgeClaim(
    {
      verdict: 'translated',
      from: 'python',
      pattern: '^\\d+$',
      translation: '^[0-9]+$',
      config: { mode: 'search' },
      targetConfig: {},
    },
    '^\\d+$',
    { python: VERSION, mode: 'search' },
  );
  return {
    id: 'translation-changes-python',
    label: 'Translation drops strings Python accepts (Arabic-Indic zero)',
    expectedDetector: 'judge controls',
    status: trBad.status === 'contradicted' ? 'detected' : 'survived',
    detector: 'tools/attack.mjs judgeClaim',
    detail: trBad.detail !== undefined ? `contradicted on ${JSON.stringify(trBad.detail)}` : trBad.status,
  };
}

async function runInProcessMutants() {
  const results = [];

  const d1 = brokenVerdict('^\\d+(?![\\s\\S])', { python: VERSION }, 'digit');
  const d1Check = d1.verdict === 'same'
    ? await runNativeCheck('^\\d+(?![\\s\\S])', '^\\d+(?![\\s\\S])', { python: VERSION })
    : null;
  results.push({
    id: 'python-digit-ascii',
    label: 'Python \\d read as ASCII',
    expectedDetector: 'native challenge',
    status: d1Check?.status === 'disagree' ? 'detected' : 'survived',
    detector: 'tools/native-check.mjs',
    detail: d1Check?.witness !== undefined ? `disagree on ${JSON.stringify(d1Check.witness)}` : String(d1Check?.status),
  });

  const d2 = brokenVerdict('^[0-9]+$', { python: VERSION }, 'dollar');
  const d2Check = d2.verdict === 'same'
    ? await runNativeCheck('^[0-9]+$', '^[0-9]+$', { python: VERSION })
    : null;
  results.push({
    id: 'python-dollar-off',
    label: 'Python final-newline rule off',
    expectedDetector: 'differential test',
    status: d2Check?.status === 'disagree' ? 'detected' : 'survived',
    detector: 'test/break-it.test.js + tools/native-check.mjs',
    detail: d2Check?.witness !== undefined ? `disagree on ${JSON.stringify(d2Check.witness)}` : String(d2Check?.status),
  });

  const zero = String.fromCodePoint(0x0660);
  const side = await judgeClaim(
    { verdict: 'different', witness: zero, matchedBy: 'javascript' },
    '^\\d+$',
    { python: VERSION, mode: 'search' },
    { skipMinimality: true },
  );
  results.push({
    id: 'witness-side-reversed',
    label: 'Witness side reversed (matchedBy)',
    expectedDetector: 'judge controls',
    status: side.status === 'contradicted' ? 'detected' : 'survived',
    detector: 'tools/attack.mjs judgeClaim',
    detail: side.detail ?? side.status,
  });

  const nonMin = await judgeClaim(
    { verdict: 'different', witness: zero + zero, matchedBy: 'python' },
    '^\\d+$',
    { python: VERSION, mode: 'search' },
  );
  results.push({
    id: 'non-minimal-witness',
    label: 'Non-minimal witness returned',
    expectedDetector: 'minimality check',
    status: nonMin.status === 'contradicted' ? 'detected' : 'survived',
    detector: 'tools/attack.mjs checkMinimality',
    detail: nonMin.detail ?? nonMin.status,
  });

  const d8 = brokenVerdict('^(?#\\)(b|)1234', { python: VERSION, js: '^b?1234' }, 'comment-tokenizer');
  const d8Check = d8.verdict === 'same'
    ? await runNativeCheck('^(?#\\)(b|)1234', '^b?1234', { python: VERSION })
    : null;
  results.push({
    id: 'comment-tokenizer-regression',
    label: 'Comment-tokenizer regression (first ) ends (?#...))',
    expectedDetector: 'structure-aware challenge',
    status: d8Check?.status === 'disagree' ? 'detected' : 'survived',
    detector: 'tools/native-check.mjs structuredStrings',
    detail: d8Check?.witness !== undefined ? `disagree on ${JSON.stringify(d8Check.witness)}` : String(d8Check?.status),
  });

  results.push(await runTranslationMutant());
  results.push(await runTamperedEvidenceMutant());
  return results;
}

function makeTempCopy() {
  const dir = mkdtempSync(join(tmpdir(), 'ff-mutants-'));
  for (const name of ['src', 'tools', 'test', 'package.json']) {
    cpSync(join(ROOT, name), join(dir, name), { recursive: true });
  }
  return dir;
}

const FILE_MUTANTS = [
  {
    id: 'unicode-partitions-merged',
    label: 'Unicode partitions wrongly merged (U+0660 dropped from Python 3.14 digit)',
    expectedDetector: 'character oracle',
    file: 'src/tables/python-3.14.js',
    target: '48, 58, 1632, 1642,',
    replacement: '48, 58,',
    tests: ['test/every-character.test.js'],
  },
  {
    id: 'accepting-state-flipped',
    label: 'An accepting state flipped in Machine.acceptsAtEnd',
    expectedDetector: 'small world',
    file: 'src/machine.js',
    target: 'return state.matched || this.closure(state, END).has(this.accept);',
    replacement: 'return !(state.matched || this.closure(state, END).has(this.accept));',
    tests: ['test/small-world.test.js'],
  },
  {
    id: 'fix-js-preservation-dropped',
    label: 'JavaScript preservation proof dropped from checkFix',
    expectedDetector: 'rewrite test',
    file: 'src/fix.js',
    target: "if (unchanged.verdict !== 'same') return { ok: false, "
      + 'reason: unchangedFailure(unchanged), ...proofs };',
    replacement: '// mutated: preservation check dropped',
    tests: ['test/fix.test.js'],
  },
  {
    id: 'budget-cut-reported-same',
    label: 'State budget cut-off reported as SAME instead of UNDECIDED',
    expectedDetector: 'resource-limit test',
    file: 'src/compare.js',
    target: 'if (seen.size >= limits.states) {\n'
      + "        const reason = `more than ${limits.states.toLocaleString('en')} states`;\n"
      + "        return { verdict: 'undecided', checkedLength: entry.depth - 1, reason, ...count(seen, meter) };",
    replacement: "if (seen.size >= limits.states) {\n        return { verdict: 'same', states: seen.size };",
    tests: ['test/hostile-input.test.js'],
  },
  {
    id: 'stale-async-page',
    label: 'Stale async answer accepted by freshness guard after a newer request',
    expectedDetector: 'freshness guard test',
    file: 'src/freshness.js',
    target: 'return requestId === currentId;',
    replacement: 'return true;',
    tests: ['test/mutants.test.js'],
  },
  {
    id: 'diff-schema-ignores-load-failure',
    label: '--diff-schema ignores a changed pattern load failure',
    expectedDetector: 'schema diff exit contract test',
    file: 'src/diff-schema.js',
    target: "const changedLoadOne = (e) => e.loadStatus === 'new-one-side' || e.loadStatus === 'switched-side';",
    replacement: 'const changedLoadOne = () => false;',
    tests: ['test/diff-schema.test.js'],
  },
  {
    id: 'non-string-pattern-exit-0',
    label: 'Non-string pattern in schema exits 0 instead of 3',
    expectedDetector: 'schema structural problem test',
    file: 'src/cli.js',
    target: "if (problems.length > 0 || results.some((r) => r.verdict === 'wont-load')) return 3;",
    replacement: "if (results.some((r) => r.verdict === 'wont-load')) return 3;",
    tests: ['test/schema.test.js'],
  },
  {
    id: 'diff-old-new-swapped',
    label: 'Old and new swapped in 4-machine diff walk',
    expectedDetector: 'schema diff predicate test',
    file: 'src/diff-schema.js',
    target: 'newDisagreement: ([po, jo, pn, jn]) => pn !== jn && po === jo,',
    replacement: 'newDisagreement: ([po, jo, pn, jn]) => po !== jo && pn === jn,',
    tests: ['test/diff-schema.test.js'],
  },
  {
    id: 'live-confirmed-without-python',
    label: 'Diff live replay claims confirmed when Python is unavailable',
    expectedDetector: 'diff live replay control test',
    file: 'src/cli-live.js',
    target: 'partial: needPy && !python,',
    replacement: 'partial: false,',
    tests: ['test/judge-controls.test.js'],
  },
  {
    id: 'python-dollar-like-javascript',
    label: "Python's $ stops matching before a final newline",
    expectedDetector: 'answer key',
    file: 'src/dialects.js',
    target: "dollar: config.multiline ? 'endLinePy' : 'endOrFinalNewline',",
    replacement: "dollar: config.multiline ? 'endLinePy' : 'end',",
    tests: ['test/answer-key.test.js'],
  },
  {
    id: 'javascript-dot-line-terminators',
    label: "JavaScript's . matches U+2028 and U+2029",
    expectedDetector: 'every-character oracle',
    file: 'src/dialects.js',
    target: 'dot: config.dotAll ? CharSet.all() : JS_LINE_TERMINATORS.complement(),',
    replacement: 'dot: config.dotAll ? CharSet.all() : CharSet.of(10).complement(),',
    tests: ['test/every-character.test.js'],
  },
  {
    id: 'python-ascii-flag-ignored-for-digits',
    label: 'Python re.ASCII ignored for \\d',
    expectedDetector: 'flag tests',
    file: 'src/dialects.js',
    target: 'digit: config.ascii ? JS_DIGIT : CharSet.fromBounds(table.digit),',
    replacement: 'digit: CharSet.fromBounds(table.digit),',
    tests: ['test/options.test.js'],
  },
  {
    id: 'javascript-ignore-case-dropped',
    label: 'JavaScript i flag ignored',
    expectedDetector: 'flag tests',
    file: 'src/dialects.js',
    target: 'const groups = config.ignoreCase ? (config.legacy ? javascriptLegacyGroups() : caseGroups()) : null;',
    replacement: 'const groups = null;',
    tests: ['test/options.test.js'],
  },
  {
    id: 'lower-z-in-every-python',
    label: '\\z accepted before Python 3.14',
    expectedDetector: 'version tests',
    file: 'src/parse.js',
    target: "if (!this.dialect.lowerZ) throw this.error('bad escape \\\\z', start);",
    replacement: '// mutated: \\z accepted everywhere',
    tests: ['test/versions.test.js'],
  },
  {
    id: 'search-skips-first-group',
    label: 'The pair walk never tries the first character group',
    expectedDetector: 'small world',
    file: 'src/compare.js',
    target: 'for (let group = 0; group < groupCount; group++) {',
    replacement: 'for (let group = 1; group < groupCount; group++) {',
    tests: ['test/small-world.test.js'],
  },
  {
    id: 'walk-stops-when-one-side-matched',
    label: 'The pair walk stops when either side has matched, not both',
    expectedDetector: 'small world',
    file: 'src/compare.js',
    target: 'if (entry.sa.matched && entry.sb.matched) continue;',
    replacement: 'if (entry.sa.matched || entry.sb.matched) continue;',
    tests: ['test/small-world.test.js'],
  },
  {
    id: 'work-budget-cut-reported-same',
    label: 'Work budget cut-off reported as SAME instead of UNDECIDED',
    expectedDetector: 'determinism test',
    file: 'src/compare.js',
    target: 'if (meter.work > limits.work) {\n'
      + '      const reason = workReason(limits);\n'
      + "      return { verdict: 'undecided', checkedLength: entry.depth - 1, reason, ...count(seen, meter) };",
    replacement: "if (meter.work > limits.work) {\n      return { verdict: 'same', ...count(seen, meter) };",
    tests: ['test/deterministic.test.js'],
  },
  {
    id: 'fix-agreement-proof-dropped',
    label: 'Proof 1 (Python and JavaScript agree on the fix) dropped from checkFix',
    expectedDetector: 'rewrite test',
    file: 'src/fix.js',
    target: "if (agree.verdict !== 'same') return { ok: false, reason: agreeFailure(result, version), ...proofs };",
    replacement: '// mutated: agreement proof dropped',
    tests: ['test/fix.test.js'],
  },
  {
    id: 'translation-without-proof',
    label: 'A translation is offered even when its proof fails',
    expectedDetector: 'translation tests',
    file: 'src/translate.js',
    target: "if (proof.verdict === 'same') {",
    replacement: 'if (true) {',
    tests: ['test/translate.test.js'],
  },
  {
    id: 'diff-repair-predicate-wrong',
    label: '--diff-schema calls every old disagreement a repair',
    expectedDetector: 'schema diff predicate test',
    file: 'src/diff-schema.js',
    target: 'resolvedDisagreement: ([po, jo, pn, jn]) => po !== jo && pn === jn,',
    replacement: 'resolvedDisagreement: ([po, jo]) => po !== jo,',
    tests: ['test/diff-schema.test.js'],
  },
  {
    id: 'schema-skips-pattern-properties',
    label: 'Schema scan skips patternProperties keys',
    expectedDetector: 'schema tests',
    file: 'src/schema.js',
    target: "add(key, [...keys, 'patternProperties', key], 'patternProperties');",
    replacement: '// mutated: patternProperties keys skipped',
    tests: ['test/schema.test.js'],
  },
  {
    id: 'different-exits-0',
    label: 'The CLI exits 0 on DIFFERENT',
    expectedDetector: 'break-it rows',
    file: 'src/cli.js',
    target: "const EXIT = { same: 0, different: 1,",
    replacement: "const EXIT = { same: 0, different: 0,",
    tests: ['test/break-it.test.js'],
  },
  {
    id: 'python-not-isolated',
    label: "Python started without -I, so a stray re.py can replace Python's re",
    expectedDetector: 'threat test',
    file: 'src/engines.js',
    target: "const child = spawn(this.command, [...this.args, '-X', 'utf8', '-I', '-u', HELPER], {",
    replacement: "const child = spawn(this.command, [...this.args, '-X', 'utf8', '-u', HELPER], {",
    tests: ['test/threats.test.js'],
  },
  {
    id: 'reverse-lookbehind-inverted',
    label: 'Right-to-left machine reads a one-character lookbehind backwards',
    expectedDetector: 'two-method cross-check',
    file: 'src/backward.js',
    target: "case 'after': return !first && this.maskFor(test.set)[left] === 1;",
    replacement: "case 'after': return !first && this.maskFor(test.set)[left] !== 1;",
    tests: ['test/two-methods.test.js'],
  },
  {
    id: 'history-misses-new-regexes',
    label: 'The history study counts no regex as new to a file',
    expectedDetector: 'history test',
    file: 'tools/history.mjs',
    target: 'if (!known.has(pattern)) births.push(',
    replacement: 'if (known.has(pattern)) births.push(',
    tests: ['test/history.test.js'],
  },
];

async function runMatrix() {
  const started = Date.now();
  const inProc = await runInProcessMutants();
  const copyDir = makeTempCopy();
  let fileMutants;
  try {
    fileMutants = FILE_MUTANTS.map((def) => {
      const outcome = runInCopy(copyDir, def.file, def.target, def.replacement, def.tests);
      return {
        id: def.id,
        label: def.label,
        expectedDetector: def.expectedDetector,
        ...outcome,
      };
    });
  } finally {
    rmSync(copyDir, { recursive: true, force: true });
  }

  const order = [
    'python-digit-ascii', 'python-dollar-off', 'unicode-partitions-merged', 'accepting-state-flipped',
    'witness-side-reversed', 'non-minimal-witness', 'fix-js-preservation-dropped',
    'comment-tokenizer-regression', 'budget-cut-reported-same', 'stale-async-page', 'tampered-evidence-digest',
    'diff-schema-ignores-load-failure', 'non-string-pattern-exit-0', 'diff-old-new-swapped',
    'live-confirmed-without-python', 'translation-changes-python',
    ...FILE_MUTANTS.slice(9).map((m) => m.id),
  ];
  const byId = new Map([...inProc, ...fileMutants].map((m) => [m.id, m]));
  const mutants = order.map((id) => byId.get(id));
  const counts = {
    total: mutants.length,
    detected: mutants.filter((m) => m.status === 'detected').length,
    survived: mutants.filter((m) => m.status === 'survived').length,
    excluded: mutants.filter((m) => m.status === 'excluded').length,
    error: mutants.filter((m) => m.status === 'error').length,
  };
  const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  return {
    commit,
    node: process.version,
    python: VERSION,
    durationSeconds: Number(((Date.now() - started) / 1000).toFixed(1)),
    counts,
    mutants,
  };
}

async function main() {
  if (process.argv.includes('--check')) {
    const stored = JSON.parse(readFileSync(OUT_PATH, 'utf8'));
    if (stored.counts.survived > 0 || stored.counts.error > 0) {
      throw new Error(`mutants.json has ${stored.counts.survived} survived, ${stored.counts.error} errors`);
    }
    console.log('mutants.json ok');
    return;
  }
  const report = await runMatrix();
  writeFileSync(OUT_PATH, `${asciiJson(report, 2)}\n`, 'utf8');
  for (const m of report.mutants) {
    console.log(`${m.status.padEnd(9)} ${m.id.padEnd(30)} ${m.detector ?? m.expectedDetector}`);
  }
  const c = report.counts;
  console.log(`${c.total} mutants: ${c.detected} detected, ${c.survived} survived, ${c.excluded} excluded`
    + ` (${report.durationSeconds} s)`);
  if (c.survived > 0 || c.error > 0) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
