// P1-3: mutation matrix consistency test. Checks that docs/mutants.json covers
// every required mutation, records zero survivors and zero errors, and matches
// the counts quoted in README.md.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const REQUIRED = [
  'python-digit-ascii', 'python-dollar-off', 'unicode-partitions-merged', 'accepting-state-flipped',
  'witness-side-reversed', 'non-minimal-witness', 'fix-js-preservation-dropped',
  'comment-tokenizer-regression', 'budget-cut-reported-same', 'stale-async-page', 'tampered-evidence-digest',
];

test('mutation matrix covers all required defects with zero survivors and matches README', () => {
  const report = JSON.parse(readFileSync(join(ROOT, 'docs', 'mutants.json'), 'utf8'));
  const ids = report.mutants.map((m) => m.id);
  for (const id of REQUIRED) assert.ok(ids.includes(id), `missing mutant ${id}`);
  assert.equal(report.counts.total, report.mutants.length);
  assert.equal(report.counts.detected, report.mutants.filter((m) => m.status === 'detected').length);
  assert.equal(report.counts.survived, 0);
  assert.equal(report.counts.excluded, report.mutants.filter((m) => m.status === 'excluded').length);
  assert.equal(report.counts.error, 0);
  for (const m of report.mutants) {
    assert.ok(m.detector, `${m.id} must name its detector`);
    assert.ok(m.detail, `${m.id} must record its detail or exclusion reason`);
  }
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const expected = `${report.counts.detected} detected, ${report.counts.survived} survived, `
    + `${report.counts.excluded} excluded`;
  assert.ok(readme.includes(expected), `README missing "${expected}"`);
});
