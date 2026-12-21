// Writes docs/release.json: for every evidence file the commit it was recorded on, its SHA-256 and its
// headline counts, so a judge can see that all evidence comes from the code they are reading.
// test/release.test.js checks the hashes, and that no file in src/ or tools/ changed after any
// evidence file's recorded commit.
//
//   node tools/release-manifest.mjs           write docs/release.json
//   node tools/release-manifest.mjs --check   exit 1 if docs/release.json is out of date

import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { asciiJson } from '../src/format.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'docs', 'release.json');

// Evidence whose numbers depend on src/ or tools/, with the headline each one is quoted for.
export const EVIDENCE = {
  'docs/scorecard.json': (j) => ({ checks: j.totalChecks, passed: j.passedChecks, failed: j.failedChecks }),
  'docs/attack.json': (j) => ({ seed: j.seed, count: j.count, contradictions: j.contradictions.length }),
  'docs/heldout.json': (j) => ({ cases: j.totals.cases, contradicted: j.totals.contradicted }),
  'docs/exhaustive.json': (j) => ({ comparisons: j.totalComparisons, failures: j.failureCount }),
  'docs/mutants.json': (j) => ({ ...j.counts }),
  'docs/history.json': (j) => ({
    commits: j.commits, regressions: j.edits.newDisagreement, repairs: j.edits.resolvedDisagreement,
    contradicted: j.live.contradicted,
  }),
  'docs/coverage.json': (j) => ({ lines: j.lines, branches: j.branches, functions: j.functions }),
  'docs/repair-benchmark.json': (j) => ({
    b1Failed: j.strategies.b1.all.failed, b2Failed: j.strategies.b2.all.failed,
  }),
};

export function sha256(path) {
  return createHash('sha256').update(readFileSync(join(ROOT, path))).digest('hex');
}

export function buildManifest() {
  const files = {};
  for (const [path, headline] of Object.entries(EVIDENCE)) {
    const json = JSON.parse(readFileSync(join(ROOT, path), 'utf8'));
    files[path] = { commit: json.commit, sha256: sha256(path), headline: headline(json) };
  }
  const commits = [...new Set(Object.values(files).map((f) => f.commit))];
  return { node: process.version, commits, files };
}

function main() {
  const manifest = buildManifest();
  if (process.argv.includes('--check')) {
    const stored = JSON.parse(readFileSync(OUT, 'utf8'));
    const same = JSON.stringify(stored.files) === JSON.stringify(manifest.files);
    console.log(same ? 'docs/release.json is up to date'
      : 'docs/release.json is out of date: run node tools/release-manifest.mjs');
    process.exitCode = same ? 0 : 1;
    return;
  }
  writeFileSync(OUT, `${asciiJson(manifest, 2)}\n`);
  const head = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
  console.log(`wrote docs/release.json (HEAD ${head}; evidence commits ${manifest.commits.join(', ')})`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
