// The evidence a judge reads was made by the code a judge reads. docs/release.json names, for each
// evidence file, the commit it was recorded on and its SHA-256. These tests check the hashes, and
// that nothing in src/ or tools/ changed after any of those commits, so no number in the README can
// come from older code. Without git history (a ZIP download or a shallow clone) the second check is
// skipped by name. While `npm run verify -- --record` or `npm run coverage` runs the whole suite to
// write docs/scorecard.json or docs/coverage.json, those two entries are left out: a record being
// written by this run cannot already be listed with its own hash.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { EVIDENCE, buildManifest } from '../tools/release-manifest.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const manifest = JSON.parse(readFileSync(join(ROOT, 'docs', 'release.json'), 'utf8'));
const git = (...args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
const recording = process.env.FALSE_FRIENDS_RECORDING === '1';
const checked = (files) => Object.fromEntries(Object.entries(files)
  .filter(([path]) => !(recording && ['docs/scorecard.json', 'docs/coverage.json'].includes(path))));

test('docs/release.json lists every evidence file with its current hash and recorded commit', () => {
  assert.deepEqual(Object.keys(manifest.files).sort(), Object.keys(EVIDENCE).sort());
  assert.deepEqual(checked(manifest.files), checked(buildManifest().files), 'run node tools/release-manifest.mjs');
});

const history = existsSync(join(ROOT, '.git'))
  && Object.values(manifest.files).every((f) => git('cat-file', '-e', `${f.commit}^{commit}`).status === 0);

test('no file in src/ or tools/ changed after any evidence was recorded', {
  skip: history ? false : 'needs the git history of the evidence commits (not a ZIP download or a shallow clone)',
}, () => {
  for (const [path, { commit }] of Object.entries(checked(manifest.files))) {
    const changed = git('diff', '--name-only', commit, 'HEAD', '--', 'src', 'tools').stdout.trim();
    assert.equal(changed, '', `${path} was recorded on ${commit}; changed since: ${changed.split('\n').join(', ')}`);
  }
});
