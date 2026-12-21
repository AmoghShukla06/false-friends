// Mechanical mutation testing of the proof core: every operator and literal the rules below can
// change is a candidate mutant; a seeded, evenly spaced sample is run, each in its own copy of the
// repository, against a fast set of test files with recorded Python answers, and a mutant those miss
// against the whole suite. Only an identified test assertion failure counts as a detection.
// Timeouts, unexpected exits and setup failures have their own outcomes.
// Nothing in src/ of this checkout is touched.
//
//   node test/support/mutation.mjs --list                 count the sites per file
//   node test/support/mutation.mjs --baseline-only       test an unmodified scratch copy
//   node test/support/mutation.mjs --sample 400 --jobs 4  run a sample, write docs/mutation-retest.json

import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, relative, sep } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FILES = ['parse.js', 'charset.js', 'machine.js', 'backward.js', 'pair.js', 'compare.js',
  'interior.js', 'case.js', 'fix.js', 'candidate.js', 'dialects.js'];
export const TESTS = ['deterministic', 'answer-key', 'pairs', 'reading', 'small-world', 'fix', 'translate']
  .map((n) => `test/${n}.test.js`);
const LIMIT_MS = 240000;

// Operator swaps. Longest first, so '===' is never read as '=='.
const SWAPS = [
  ['===', '!=='], ['!==', '==='], ['<=', '<'], ['>=', '>'], ['&&', '||'], ['||', '&&'],
  ['<', '<='], ['>', '>='], ['true', 'false'], ['false', 'true'], ['+ 1', '- 1'], ['- 1', '+ 1'],
];

/** The source with every comment, string and template text blanked, so no mutant lands inside them. */
export function codeMask(text) {
  const out = text.split('');
  let i = 0;
  const blank = (from, to) => { for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = ' '; };
  while (i < text.length) {
    const two = text.slice(i, i + 2);
    if (two === '//') {
      const end = text.indexOf('\n', i) < 0 ? text.length : text.indexOf('\n', i);
      blank(i, end);
      i = end;
    }
    else if (two === '/*') { const end = text.indexOf('*/', i + 2) + 2; blank(i, end); i = end; }
    else if (text[i] === '\'' || text[i] === '"' || text[i] === '`') {
      const quote = text[i];
      let k = i + 1;
      while (k < text.length && text[k] !== quote) k += text[k] === '\\' ? 2 : 1;
      blank(i, k + 1);
      i = k + 1;
    } else i++;
  }
  return out.join('');
}

/** Every mutant site in one file: { file, at, from, to, line }. */
export function sites(file) {
  const text = readFileSync(join(root, 'src', file), 'utf8');
  const code = codeMask(text);
  const found = [];
  const taken = new Set();
  for (const [from, to] of SWAPS) {
    const word = /^\w+$/.test(from);
    let at = code.indexOf(from);
    while (at >= 0) {
      const before = code[at - 1] ?? ' ';
      const after = code[at + from.length] ?? ' ';
      const whole = word ? !/\w/.test(before) && !/\w/.test(after)
        : !/[=!<>&|]/.test(before) && !/[=!<>&|]/.test(after) && !(from === '>' && before === '=');
      if (whole && !taken.has(at)) {
        taken.add(at);
        found.push({ file, at, from, to, line: text.slice(0, at).split('\n').length });
      }
      at = code.indexOf(from, at + 1);
    }
  }
  return found.sort((a, b) => a.at - b.at);
}

/** An evenly spaced sample of n sites across all files, the same every run. */
export function sample(all, n) {
  if (n >= all.length) return all;
  return Array.from({ length: n }, (_, k) => all[Math.floor((k * all.length) / n)]);
}

export function classifyRun({ code, signal, timedOut, output, error }) {
  if (timedOut) return 'timeout';
  if (error || signal || code === null) return 'runner-error';
  const pass = /# pass (\d+)/m.exec(output);
  const fail = /# fail (\d+)/m.exec(output);
  if (code === 0 && Number(pass?.[1]) > 0 && Number(fail?.[1]) === 0) return 'survived';
  if (/failureType: ['"]?testTimeoutFailure|error:.*(?:timed out|took longer than|ETIMEDOUT)/i.test(output)) {
    return 'timeout';
  }
  if (code === 1 && Number(fail?.[1]) > 0 && /code: ['"]ERR_ASSERTION['"]/.test(output)
      && /failureType: ['"]testCodeFailure['"]/.test(output)) return 'killed';
  return 'unclassified';
}

export function secondStage(first, full) {
  if (first !== 'survived') return first;
  return full === 'killed' ? 'killed-full' : full;
}

export function runTests(dir, files, limit = LIMIT_MS) {
  return new Promise((done) => {
    const env = { ...process.env, FALSE_FRIENDS_RECORDED: '1' };
    delete env.NODE_TEST_CONTEXT;
    const child = spawn(process.execPath, ['--test', '--test-reporter=tap', '--test-concurrency=1', ...files], {
      cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let error;
    let timedOut = false;
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8').on('data', text => { output += text; });
    }
    child.on('error', err => { error = err.message; });
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, limit);
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      done(classifyRun({ code, signal, timedOut, output, error }));
    });
  });
}

/**
 * The files git tracks, and their folders, or null outside a git checkout. A scratch copy holds only
 * these, so it matches a fresh clone: a local untracked file cannot fail a check that CI never sees.
 */
export function trackedPaths(dir = root) {
  let listed;
  try {
    listed = execFileSync('git', ['ls-files', '-z'], { cwd: dir, encoding: 'utf8' }).split('\0').filter(Boolean);
  } catch {
    return null;
  }
  const paths = new Set(listed);
  for (const file of listed) {
    for (let at = file.lastIndexOf('/'); at > 0; at = file.lastIndexOf('/', at - 1)) paths.add(file.slice(0, at));
  }
  return paths;
}

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'ff-mutant-'));
  const tracked = trackedPaths();
  cpSync(root, dir, { recursive: true, filter: (p) => {
    const path = relative(root, p).split(sep).join('/');
    if (/(^|\/)(\.git|node_modules)(\/|$)/.test(path)) return false;
    return !path || !tracked || tracked.has(path);
  } });
  return dir;
}

async function baseline() {
  const dir = scratch();
  try {
    return { fast: await runTests(dir, TESTS), full: await runTests(dir, ['test/*.test.js']) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function worker(queue, results) {
  const dir = scratch();
  for (let next = queue.shift(); next; next = queue.shift()) {
    const path = join(dir, 'src', next.file);
    const original = readFileSync(path, 'utf8');
    writeFileSync(path, original.slice(0, next.at) + next.to + original.slice(next.at + next.from.length));
    // A mutant the fast files miss is run against the whole suite before it counts as a survivor.
    let outcome = await runTests(dir, TESTS);
    if (outcome === 'survived') {
      outcome = secondStage(outcome, await runTests(dir, ['test/*.test.js']));
    }
    writeFileSync(path, original);
    results.push({ ...next, outcome });
    process.stdout.write(`${results.length} ${next.file}:${next.line} ${next.from} -> ${next.to} ${outcome}\n`);
  }
  rmSync(dir, { recursive: true, force: true });
}

/** The "i/k" of --shard, as numbers. */
function shardOf(args) {
  const [i, k] = args[args.indexOf('--shard') + 1].split('/').map(Number);
  const valid = Number.isInteger(i) && Number.isInteger(k) && i >= 0 && i < k;
  if (!valid) throw new Error('--shard takes i/k with 0 <= i < k');
  return [i, k];
}

async function main() {
  const args = process.argv.slice(2);
  const all = FILES.flatMap(sites);
  if (args.includes('--list')) {
    for (const file of FILES) console.log(file, all.filter((s) => s.file === file).length);
    return console.log('total', all.length);
  }
  const n = Number(args[args.indexOf('--sample') + 1]) || 200;
  const jobs = Number(args[args.indexOf('--jobs') + 1]) || 4;
  const skip = args.includes('--skip') ? Number(args[args.indexOf('--skip') + 1]) : 0;
  // --retest <file> runs only the sites it lists, one "file:line from to" per line, such as the
  // timeouts of an earlier run; its report goes to docs/mutation-timeouts.json.
  const listFile = args.includes('--retest') ? args[args.indexOf('--retest') + 1] : null;
  const wanted = listFile ? new Set(readFileSync(listFile, 'utf8').split(/\r?\n/).filter(Boolean)) : null;
  const queue = wanted ? all.filter((s) => wanted.has(`${s.file}:${s.line} ${s.from} ${s.to}`))
    : sample(all, n).slice(skip) // --skip resumes a stopped run
      // --shard i/k keeps every k-th site from the i-th, so k CI jobs split one sample between them.
      .filter((_, index) => !args.includes('--shard') || index % shardOf(args)[1] === shardOf(args)[0]);
  if (wanted) console.log(`retesting ${queue.length} of ${wanted.size} listed sites`);
  const results = [];
  const started = Date.now();
  const baselineResult = await baseline();
  if (baselineResult.fast !== 'survived' || baselineResult.full !== 'survived') {
    console.error('Baseline did not pass: ' + JSON.stringify(baselineResult));
    process.exitCode = 2;
    return;
  }
  if (args.includes('--baseline-only')) return console.log(JSON.stringify(baselineResult));
  await Promise.all(Array.from({ length: jobs }, () => worker(queue, results)));
  results.sort((a, b) => a.file.localeCompare(b.file) || a.at - b.at);
  const count = (o) => results.filter((r) => r.outcome === o).length;
  const report = {
    sites: all.length, sampled: results.length, killed: count('killed'), killedByFullSuite: count('killed-full'),
    timeout: count('timeout'), runnerError: count('runner-error'), unclassified: count('unclassified'),
    baseline: baselineResult, results,
    survived: count('survived'), tests: TESTS, seconds: Math.round((Date.now() - started) / 1000),
    survivors: results.filter((r) => r.outcome === 'survived')
      .map(({ file, line, from, to }) => ({ file, line, from, to })),
  };
  const shard = args.includes('--shard') ? '-shard-' + shardOf(args).join('-of-') : '';
  const out = wanted ? 'mutation-timeouts.json' : 'mutation-retest' + shard + '.json';
  writeFileSync(join(root, 'docs', out), JSON.stringify(report, null, 2) + '\n');
  console.log(`detected ${report.killed + report.killedByFullSuite} of ${report.sampled} attempts, `
    + `${report.survived} survived, ${report.timeout} timed out, `
    + `${report.runnerError + report.unclassified} unresolved`);
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) await main();
