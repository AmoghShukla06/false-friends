// Mechanical mutation testing of the proof core: every operator and literal the rules below can
// change is a candidate mutant; a seeded, evenly spaced sample is run, each in its own copy of the
// repository, against a fast set of test files with recorded Python answers, and a mutant those miss
// against the whole suite. A mutant is killed when a run fails or exceeds the time limit.
// Nothing in src/ of this checkout is touched.
//
//   node test/support/mutation.mjs --list                 count the sites per file
//   node test/support/mutation.mjs --sample 400 --jobs 4  run a sample, write docs/mutation.json

import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const FILES = ['parse.js', 'charset.js', 'machine.js', 'backward.js', 'pair.js', 'compare.js',
  'interior.js', 'case.js', 'fix.js', 'candidate.js', 'dialects.js'];
export const TESTS = ['answer-key', 'pairs', 'reading', 'small-world', 'fix', 'translate']
  .map((n) => `test/${n}.test.js`);
const LIMIT_MS = 120000;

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

function runTests(dir, files) {
  return new Promise((done) => {
    const child = spawn(process.execPath, ['--test', ...files], {
      cwd: dir, env: { ...process.env, FALSE_FRIENDS_RECORDED: '1' }, stdio: 'ignore',
    });
    const timer = setTimeout(() => child.kill(), LIMIT_MS);
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      done(signal ? 'timeout' : code === 0 ? 'survived' : 'killed');
    });
  });
}

async function worker(queue, results) {
  const dir = mkdtempSync(join(tmpdir(), 'ff-mutant-'));
  cpSync(root, dir, { recursive: true, filter: (p) => !/[\\/](\.git|node_modules|docs[\\/]video)([\\/]|$)/.test(p) });
  for (let next = queue.shift(); next; next = queue.shift()) {
    const path = join(dir, 'src', next.file);
    const original = readFileSync(path, 'utf8');
    writeFileSync(path, original.slice(0, next.at) + next.to + original.slice(next.at + next.from.length));
    // A mutant the fast files miss is run against the whole suite before it counts as a survivor.
    let outcome = await runTests(dir, TESTS);
    if (outcome === 'survived') {
      outcome = (await runTests(dir, ['test/*.test.js'])) === 'survived' ? 'survived' : 'killed-full';
    }
    writeFileSync(path, original);
    results.push({ ...next, outcome });
    process.stdout.write(`${results.length} ${next.file}:${next.line} ${next.from} -> ${next.to} ${outcome}\n`);
  }
  rmSync(dir, { recursive: true, force: true });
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
  const queue = sample(all, n).slice(skip); // --skip resumes a stopped run
  const results = [];
  const started = Date.now();
  await Promise.all(Array.from({ length: jobs }, () => worker(queue, results)));
  results.sort((a, b) => a.file.localeCompare(b.file) || a.at - b.at);
  const count = (o) => results.filter((r) => r.outcome === o).length;
  const report = {
    sites: all.length, sampled: results.length, killed: count('killed'), killedByFullSuite: count('killed-full'),
    timeout: count('timeout'),
    survived: count('survived'), tests: TESTS, seconds: Math.round((Date.now() - started) / 1000),
    survivors: results.filter((r) => r.outcome === 'survived')
      .map(({ file, line, from, to }) => ({ file, line, from, to })),
  };
  writeFileSync(join(root, 'docs', 'mutation.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`killed ${report.sampled - report.survived} of ${report.sampled}; ${report.survived} survived`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
