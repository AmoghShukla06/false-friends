#!/usr/bin/env node
// One-command scorecard: `npm run verify`.
//
// Runs every test file in its named section, plus the checks that are not test
// files (generated images, benchmark CLI, take-away test replay, and every row
// of the README's "Try to break it" table). Prints an ASCII table and ends with
// RESULT: ok or RESULT: FAILED, plus one line naming what is not covered here.
//
// A section that collects zero checks fails. Skipped checks caused by a missing
// Python are shown and allowed; any failure or zero-check section exits 1.
//
//   node tools/verify.mjs           run every section and extra check
//   node tools/verify.mjs --quick   skip the slowest sections (says which)
//   node tools/verify.mjs --json    print JSON instead of the ASCII table
//   node tools/verify.mjs --list    print sections and files; run nothing

import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPythons } from '../src/engines.js';
import { availablePythonVersions } from '../src/dialects.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TEST_DIR = join(ROOT, 'test');

export const NOT_COVERED = 'Not covered here: the page in a browser (open /test/browser.html after npm start),'
  + ' Windows and macOS (CI on a public repo),'
  + ' the full census rerun (needs a SchemaStore checkout: node tools/census.mjs).';

// Every test/*.test.js file must appear in exactly one section.
export const SECTIONS = [
  {
    name: 'precision',
    files: [
      'answer-key.test.js',
      'every-character.test.js',
      'small-world.test.js',
      'long-strings.test.js',
      'two-methods.test.js',
      'break-it.test.js',
      'reading.test.js',
    ],
  },
  { name: 'hostile', files: ['hostile-input.test.js', 'threats.test.js', 'deterministic.test.js'] },
  { name: 'fuzz', files: ['fuzz.test.js'] },
  {
    name: 'runtimes',
    files: ['runtimes.test.js', 'upgrades.test.js', 'versions.test.js', 'options.test.js', 'legacy.test.js'],
  },
  { name: 'fix', files: ['fix.test.js'] },
  { name: 'translate', files: ['translate.test.js', 'pairs.test.js'] },
  {
    name: 'evidence',
    files: [
      'evidence.test.js', 'native-check.test.js', 'judge-controls.test.js', 'live-replay.test.js',
      'structured-strings.test.js',
      'reduce.test.js', 'mutants.test.js', 'exhaustive.test.js', 'release.test.js',
    ],
  },
  { name: 'schemas', files: ['schema.test.js', 'diff-schema.test.js', 'history.test.js'] },
  { name: 'benchmark', files: ['benchmark.test.js', 'repair-benchmark.test.js'] },
  {
    name: 'docs',
    files: [
      'readme.test.js', 'style.test.js', 'plain-source.test.js', 'typecheck.test.js',
      'vendor.test.js', 'verify.test.js', 'pages.test.js',
    ],
  },
];

export const EXTRA_CHECKS = ['media', 'bench-cli', 'replay', 'break-it'];
export const QUICK_SKIP = ['precision', 'fuzz', 'bench-cli'];
export const NUMBERED_TESTS = 20;
const BREAK_IT_TIMEOUT_MS = 5000;
const SCORECARD_PATH = join(ROOT, 'docs', 'scorecard.json');

/** Check that every test/*.test.js belongs to exactly one section and exists. */
export function checkSectionCoverage(sections, filesOnDisk) {
  const seen = new Map();
  const duplicates = [];
  const unknown = [];
  const disk = new Set(filesOnDisk);
  for (const section of sections) {
    for (const file of section.files) {
      if (!disk.has(file)) unknown.push(`${section.name}: ${file}`);
      if (seen.has(file)) duplicates.push(`${file} (${seen.get(file)}, ${section.name})`);
      else seen.set(file, section.name);
    }
  }
  const missing = filesOnDisk.filter((file) => !seen.has(file)).sort();
  return { missing, duplicates, unknown };
}

/** A section passes only when it ran at least one check and had zero failures. */
export function sectionOk(section) {
  return section.checks > 0 && section.failed === 0;
}

/** True only on a committed, clean git checkout. */
export function canRecord(git) {
  return Boolean(git?.commit) && git.dirty === false;
}

/** Distill a completed verify report into docs/scorecard.json. */
export function scorecardFromReport(report, sectionsDef = SECTIONS) {
  const testSectionNames = new Set(sectionsDef.map((s) => s.name));
  const testFiles = sectionsDef.reduce((n, s) => n + s.files.length, 0);
  const totalTests = report.sections
    .filter((s) => testSectionNames.has(s.name))
    .reduce((n, s) => n + s.checks, 0);
  const sectionMap = Object.fromEntries(report.sections.map((s) => [s.name, {
    checks: s.checks,
    passed: s.passed,
    failed: s.failed,
    skipped: s.skipped,
    seconds: Number((s.durationMs / 1000).toFixed(1)),
    ...(s.notes?.length ? { notes: s.notes } : {}),
  }]));
  return {
    commit: report.meta.commit,
    recordedAt: new Date().toISOString(),
    node: report.meta.node,
    pythons: report.meta.pythons ?? [],
    full: Boolean(report.meta.full),
    numberedTests: NUMBERED_TESTS,
    testFiles,
    totalTests,
    totalChecks: report.totals.checks,
    passedChecks: report.totals.passed,
    failedChecks: report.totals.failed,
    skippedCount: report.totals.skipped,
    skippedChecks: report.skippedChecks ?? [],
    durationSeconds: Number((report.totals.durationMs / 1000).toFixed(1)),
    ok: report.ok,
    sections: sectionMap,
  };
}

/** Suggest what would make a skipped check run. */
export function howToRunSkip(reason = '') {
  const py = /Python (3\.\d+)/.exec(reason);
  if (py) return `needs Python ${py[1]}: py -${py[1]}`;
  if (/no (?:live )?Python|live Python/i.test(reason)) {
    return 'install Python 3.12-3.15 and unset FALSE_FRIENDS_RECORDED';
  }
  if (/scorecard|verify --record/i.test(reason)) return 'run npm run verify (without --record)';
  if (/FALSE_FRIENDS_FULL|full/i.test(reason)) return 'set FALSE_FRIENDS_FULL=1';
  if (/Unicode 17/i.test(reason)) return 'run on Node 24+ (Unicode 17.0)';
  return 'resolve the skip condition above';
}

/** Parse Node's TAP output (with summary lines, skip details, and per-test fallback). */
export function parseTap(tapText, exitCode = 0) {
  const lines = tapText.replace(/\r\n/g, '\n').split('\n');
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  let todo = 0;
  let firstFailure = null;
  const summary = {};
  const notes = [];
  const skippedItems = [];
  for (const line of lines) {
    const stat = /^# (tests|pass|fail|cancelled|skipped|todo|duration_ms) ([0-9.]+)$/.exec(line);
    if (stat) {
      summary[stat[1]] = Number(stat[2]);
      continue;
    }
    if (/^# (seed=|witnesses=|\d+ (?:random )?patterns x )/.test(line)) {
      notes.push(oneLine(line.slice(2), 160));
      continue;
    }
    const testLine = /^(not ok|ok) \d+ - (.+)$/.exec(line);
    if (!testLine) continue;
    const [, status, rest] = testLine;
    const skipMatch = /^(.*?) # SKIP\s*(.*)$/.exec(rest);
    if (skipMatch) {
      skipped++;
      const reason = oneLine(skipMatch[2] || 'skipped', 160);
      skippedItems.push({ name: oneLine(skipMatch[1], 160), reason, howToRun: howToRunSkip(reason) });
    } else if (/# TODO\b/.test(rest)) todo++;
    else if (status === 'ok') passed++;
    else {
      failed++;
      firstFailure ??= rest.trim();
    }
  }
  const hasSummary = summary.tests !== undefined;
  const tests = hasSummary ? summary.tests : passed + failed + skipped + todo;
  const outPass = hasSummary ? (summary.pass ?? 0) : passed;
  const outFail = hasSummary ? (summary.fail ?? 0) + (summary.cancelled ?? 0) : failed;
  const outSkip = hasSummary ? (summary.skipped ?? 0) : skipped;
  const outTodo = hasSummary ? (summary.todo ?? 0) : todo;
  const durationMs = summary.duration_ms ?? 0;
  const finalFail = exitCode !== 0 && outFail === 0 ? 1 : outFail;
  if (finalFail > 0 && !firstFailure) {
    firstFailure = tests === 0 ? `exit ${exitCode} with zero checks` : `exit ${exitCode}`;
  }
  return {
    checks: tests,
    passed: outPass,
    failed: finalFail,
    skipped: outSkip,
    todo: outTodo,
    durationMs,
    firstFailure: firstFailure ? oneLine(firstFailure) : null,
    notes,
    skippedItems,
  };
}

/** Parse the "## Try to break it" markdown table from README.md. */
export function parseBreakItTable(markdown) {
  const parts = markdown.split('## Try to break it\n');
  if (parts.length < 2) return [];
  const block = parts[1].split('\n## ')[0];
  const rows = [];
  for (const line of block.split('\n')) {
    if (!line.startsWith('| `node src/cli.js ')) continue;
    const cells = line.split(/(?<!\\)\|/).slice(1, -1).map((c) => c.trim().replaceAll('\\|', '|'));
    if (cells.length < 3) continue;
    const cmdMatch = /^`node src\/cli\.js (.+)`$/.exec(cells[0]);
    const quotes = [...cells[1].matchAll(/`([^`]+)`/g)].map((m) => m[1]);
    const doubleMatch = quotes.length ? null : /"([^"]+)"/.exec(cells[1]);
    const exit = Number(cells[2]);
    if (!cmdMatch || !Number.isInteger(exit)) continue;
    const args = [...cmdMatch[1].matchAll(/'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2]);
    const expected = quotes.length ? quotes : [doubleMatch ? doubleMatch[1] : cells[1]];
    rows.push({ command: cmdMatch[0].slice(1, -1), args, verdict: expected[0], expected, exit });
  }
  return rows;
}

/** Parse tools/replay.mjs stdout and exit status into scorecard counts. */
export function parseReplayOutput(stdout, status) {
  const summary = /^(\d+) of (\d+) cells matched, (\d+) disagreed, (\d+) not run$/m.exec(stdout);
  if (!summary) {
    const first = stdout.trim().split('\n')[0] || `replay exited ${status}`;
    return { checks: 0, passed: 0, failed: 1, skipped: 0, firstFailure: oneLine(first) };
  }
  const matched = Number(summary[1]);
  const total = Number(summary[2]);
  const disagreed = Number(summary[3]);
  const missing = Number(summary[4]);
  const failLine = /^FAIL\s+(.+)$/m.exec(stdout);
  const failed = disagreed || (status === 1 ? 1 : 0);
  const firstFailure = failLine ? oneLine(failLine[1]) : (failed ? `exit ${status}` : null);
  return { checks: total, passed: matched, failed, skipped: missing, firstFailure };
}

/** Build the report object and totals shared by ASCII and JSON output. */
export function buildReport(sections, meta = {}) {
  const totals = { checks: 0, passed: 0, failed: 0, skipped: 0, durationMs: 0 };
  const skippedChecks = [];
  for (const s of sections) {
    totals.checks += s.checks;
    totals.passed += s.passed;
    totals.failed += s.failed;
    totals.skipped += s.skipped;
    totals.durationMs += s.durationMs;
    if (s.skippedItems?.length) skippedChecks.push(...s.skippedItems);
  }
  const ok = sections.length > 0 && sections.every(sectionOk);
  return { meta, sections, totals, skippedChecks, ok, notCovered: NOT_COVERED };
}

/** Render the scorecard as ASCII text only. */
export function formatReport(report) {
  const { meta, sections, totals, ok, notCovered } = report;
  const pyText = meta.recorded
    ? 'recorded answers'
    : (meta.pythons?.length ? `Python ${meta.pythons.join(', ')}` : 'recorded answers (no Python found)');
  const tree = meta.dirty === null || meta.dirty === undefined
    ? 'unknown tree'
    : (meta.dirty ? 'uncommitted changes' : 'clean');
  const lines = [
    `Node ${meta.node} | ${pyText} | commit ${meta.commit ?? 'unknown'} (${tree})`,
  ];
  if (meta.quickSkipped?.length) lines.push(`--quick skipped: ${meta.quickSkipped.join(', ')}`);
  const col = (value, width) => String(value).padStart(width);
  const nameCol = (value) => String(value).padEnd(11);
  lines.push(
    `${nameCol('section')} ${col('checks', 6)} ${col('passed', 6)} ${col('failed', 6)}`
      + ` ${col('skipped', 7)} ${col('time', 7)}  first failure`,
  );
  for (const s of sections) {
    const secs = `${(s.durationMs / 1000).toFixed(1)}s`;
    const note = sectionOk(s)
      ? (s.note ?? '')
      : (s.firstFailure ?? (s.checks === 0 ? 'zero checks collected' : `failed (${s.failed})`));
    const tail = note ? `  ${oneLine(note, 72)}` : '';
    lines.push(
      `${nameCol(s.name)} ${col(s.checks, 6)} ${col(s.passed, 6)} ${col(s.failed, 6)}`
        + ` ${col(s.skipped, 7)} ${col(secs, 7)}${tail}`,
    );
  }
  const totalSecs = `${(totals.durationMs / 1000).toFixed(1)}s`;
  lines.push(
    `${nameCol('total')} ${col(totals.checks, 6)} ${col(totals.passed, 6)} ${col(totals.failed, 6)}`
      + ` ${col(totals.skipped, 7)} ${col(totalSecs, 7)}`,
  );
  lines.push(`RESULT: ${ok ? 'ok' : 'FAILED'}`);
  if (report.skippedChecks?.length) {
    lines.push('Skipped:');
    for (const s of report.skippedChecks) {
      lines.push(`  - ${s.name}: ${s.reason} (${s.howToRun})`);
    }
  }
  lines.push(notCovered);
  return lines.join('\n');
}

function oneLine(text, max = 120) {
  const clean = String(text).replace(/[^\x20-\x7e]/g, ' ').replace(/\s+/g, ' ').trim();
  return clean.length > max ? clean.slice(0, max - 3) + '...' : clean;
}

function childEnv(full, record) {
  const { NODE_TEST_CONTEXT, ...env } = process.env;
  if (full) env.FALSE_FRIENDS_FULL = '1';
  // A record run is writing the scorecard the README is checked against, so that one check waits for the next run.
  if (record) env.FALSE_FRIENDS_RECORDING = '1';
  return env;
}

function gitMeta() {
  const commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  const status = spawnSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' });
  if (commit.status !== 0 || status.status !== 0) return { commit: null, dirty: null };
  return { commit: commit.stdout.trim(), dirty: Boolean(status.stdout.trim()) };
}

function findInstalledPythons() {
  if (process.env.FALSE_FRIENDS_RECORDED === '1') return { recorded: true, pythons: [], list: [] };
  const known = new Set(availablePythonVersions());
  const list = [...findPythons()].filter((p) => known.has(p.minor));
  return { recorded: false, pythons: list.map((p) => p.version), list };
}

function runTestSection(section, env) {
  const started = Date.now();
  const paths = section.files.map((f) => join('test', f));
  const run = spawnSync(process.execPath, ['--test', '--test-reporter=tap', ...paths], {
    cwd: ROOT,
    env,
    encoding: 'utf8',
    maxBuffer: 1 << 26,
    timeout: 300000,
  });
  const parsed = parseTap(run.stdout || '', run.status ?? 1);
  if (run.error) {
    return {
      name: section.name, checks: parsed.checks, passed: parsed.passed,
      failed: Math.max(1, parsed.failed), skipped: parsed.skipped,
      durationMs: Date.now() - started, firstFailure: oneLine(run.error.message),
    };
  }
  return {
    name: section.name,
    checks: parsed.checks,
    passed: parsed.passed,
    failed: parsed.failed,
    skipped: parsed.skipped,
    durationMs: Date.now() - started,
    firstFailure: parsed.firstFailure,
    ...(parsed.notes?.length ? { notes: parsed.notes } : {}),
    ...(parsed.skippedItems?.length ? { skippedItems: parsed.skippedItems } : {}),
  };
}

function runMediaCheck(env) {
  const started = Date.now();
  const run = spawnSync(process.execPath, ['tools/make-media.mjs', '--check'], {
    cwd: ROOT, env, encoding: 'utf8', timeout: 60000,
  });
  const ok = run.status === 0;
  return {
    name: 'media', checks: 1, passed: ok ? 1 : 0, failed: ok ? 0 : 1, skipped: 0,
    durationMs: Date.now() - started,
    firstFailure: ok ? null : oneLine(run.stderr || run.stdout || `exit ${run.status}`),
  };
}

function runBenchmarkCheck(env, pythons) {
  const started = Date.now();
  const census = JSON.parse(readFileSync(join(ROOT, 'docs/census.json'), 'utf8'));
  const hasPython = !pythons.recorded && pythons.list.some((p) => p.minor === census.python);
  if (!hasPython) {
    const reason = `Python ${census.python} not available`;
    return {
      name: 'bench-cli', checks: 1, passed: 0, failed: 0, skipped: 1,
      durationMs: Date.now() - started, firstFailure: null,
      note: `skipped: ${reason}`,
      skippedItems: [{ name: 'bench-cli', reason, howToRun: howToRunSkip(reason) }],
    };
  }
  const run = spawnSync(process.execPath, ['tools/benchmark.mjs', '--check'], {
    cwd: ROOT, env, encoding: 'utf8', timeout: 120000,
  });
  const ok = run.status === 0;
  return {
    name: 'bench-cli', checks: 1, passed: ok ? 1 : 0, failed: ok ? 0 : 1, skipped: 0,
    durationMs: Date.now() - started,
    firstFailure: ok ? null : oneLine(run.stderr || run.stdout || `exit ${run.status}`),
  };
}

function runReplayCheck(env) {
  const started = Date.now();
  const folder = mkdtempSync(join(tmpdir(), 'ff-verify-replay-'));
  try {
    const exp = spawnSync(
      process.execPath,
      ['src/cli.js', '--python', '3.14', '--no-live', '--tests', folder, '^\\d+$'],
      { cwd: ROOT, env, encoding: 'utf8', input: '', timeout: 20000 },
    );
    const evidencePath = join(folder, 'evidence.json');
    if (exp.status !== 1 || !existsSync(evidencePath)) {
      return {
        name: 'replay', checks: 0, passed: 0, failed: 1, skipped: 0,
        durationMs: Date.now() - started,
        firstFailure: oneLine(exp.stderr || `export exited ${exp.status}`),
      };
    }
    const replay = spawnSync(process.execPath, ['tools/replay.mjs', evidencePath], {
      cwd: ROOT, env, encoding: 'utf8', timeout: 60000,
    });
    const parsed = parseReplayOutput(replay.stdout || '', replay.status ?? 1);
    const note = parsed.skipped > 0 && parsed.failed === 0 ? `${parsed.skipped} cells skipped (missing Python)` : null;
    const skippedItems = parsed.skipped > 0
      ? [{
        name: 'replay',
        reason: `${parsed.skipped} cells not run (missing Python)`,
        howToRun: 'install Python 3.12-3.15 and unset FALSE_FRIENDS_RECORDED',
      }]
      : [];
    return { name: 'replay', ...parsed, durationMs: Date.now() - started, note, skippedItems };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

function runBreakItCheck(env) {
  const started = Date.now();
  const rows = parseBreakItTable(readFileSync(join(ROOT, 'README.md'), 'utf8'));
  if (rows.length === 0) {
    return {
      name: 'break-it', checks: 0, passed: 0, failed: 1, skipped: 0,
      durationMs: Date.now() - started,
      firstFailure: 'no rows found under "## Try to break it" in README.md',
    };
  }
  let passed = 0;
  let failed = 0;
  let firstFailure = null;
  for (const row of rows) {
    const args = row.args.includes('--no-live') ? row.args : ['--no-live', ...row.args];
    const run = spawnSync(process.execPath, ['src/cli.js', ...args], {
      cwd: ROOT, env, encoding: 'utf8', input: '', timeout: BREAK_IT_TIMEOUT_MS,
    });
    const output = (run.stdout || '') + (run.stderr || '');
    const timedOut = run.error?.code === 'ETIMEDOUT';
    const expected = row.expected ?? [row.verdict];
    const missing = expected.find((text) => !output.includes(text));
    const ok = !timedOut && run.status === row.exit && !missing;
    if (ok) passed++;
    else {
      failed++;
      const why = timedOut
        ? `timeout >${BREAK_IT_TIMEOUT_MS / 1000}s`
        : (run.status !== row.exit ? `exit ${run.status}, expected ${row.exit}` : `missing "${missing}"`);
      firstFailure ??= `${row.command}: ${why}`;
    }
  }
  return {
    name: 'break-it', checks: rows.length, passed, failed, skipped: 0,
    durationMs: Date.now() - started, firstFailure: firstFailure ? oneLine(firstFailure) : null,
  };
}

function listSections() {
  const filesOnDisk = readdirSync(TEST_DIR).filter((f) => f.endsWith('.test.js')).sort();
  const coverage = checkSectionCoverage(SECTIONS, filesOnDisk);
  for (const s of SECTIONS) console.log(`${s.name.padEnd(11)} ${s.files.join(', ')}`);
  console.log(`${'extra'.padEnd(11)} ${EXTRA_CHECKS.join(', ')}`);
  if (coverage.missing.length || coverage.duplicates.length || coverage.unknown.length) {
    if (coverage.missing.length) console.error(`missing: ${coverage.missing.join(', ')}`);
    if (coverage.duplicates.length) console.error(`duplicates: ${coverage.duplicates.join(', ')}`);
    if (coverage.unknown.length) console.error(`unknown: ${coverage.unknown.join(', ')}`);
    return 1;
  }
  return 0;
}

function main(argv) {
  if (argv.includes('--list')) return listSections();
  const quick = argv.includes('--quick');
  const full = argv.includes('--full');
  const record = argv.includes('--record');
  const asJson = argv.includes('--json');
  const git = gitMeta();
  if (record && !canRecord(git)) {
    console.error('verify --record requires a clean, committed git tree.');
    return 3;
  }
  const filesOnDisk = readdirSync(TEST_DIR).filter((f) => f.endsWith('.test.js')).sort();
  const coverage = checkSectionCoverage(SECTIONS, filesOnDisk);
  const env = childEnv(full, record);
  const pythons = findInstalledPythons();
  const skipSet = new Set(quick ? QUICK_SKIP : []);
  const results = [];

  if (coverage.missing.length || coverage.duplicates.length || coverage.unknown.length) {
    const parts = [];
    if (coverage.missing.length) parts.push(`unassigned: ${coverage.missing.join(', ')}`);
    if (coverage.duplicates.length) parts.push(`duplicate: ${coverage.duplicates.join(', ')}`);
    if (coverage.unknown.length) parts.push(`missing file: ${coverage.unknown.join(', ')}`);
    results.push({
      name: 'coverage', checks: 0, passed: 0, failed: 1, skipped: 0,
      durationMs: 0, firstFailure: oneLine(parts.join('; ')),
    });
  }
  for (const section of SECTIONS) {
    if (!skipSet.has(section.name)) results.push(runTestSection(section, env));
  }
  results.push(runMediaCheck(env));
  if (!skipSet.has('bench-cli')) results.push(runBenchmarkCheck(env, pythons));
  results.push(runReplayCheck(env));
  results.push(runBreakItCheck(env));

  const report = buildReport(results, {
    node: process.version,
    recorded: pythons.recorded,
    pythons: pythons.pythons,
    commit: git.commit,
    dirty: git.dirty,
    full,
    quick,
    quickSkipped: [...skipSet],
  });
  console.log(asJson ? JSON.stringify(report, null, 2) : formatReport(report));
  if (record && report.ok) {
    const card = scorecardFromReport(report, SECTIONS);
    writeFileSync(SCORECARD_PATH, JSON.stringify(card, null, 2) + '\n');
    console.log('wrote docs/scorecard.json');
  }
  return report.ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2));
}
