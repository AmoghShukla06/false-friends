// Mutation matrix consistency test and pure request-freshness guard test.
// Checks that docs/mutants.json covers every required mutation (including the
// 5 added in Task 2.4 and stale-async-page), records zero survivors, zero
// exclusions and zero errors, and matches the counts quoted in README.md.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isCurrent, createRequestGate } from '../src/freshness.js';
import { classifyRun, secondStage, runTests } from './support/mutation.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const REQUIRED = [
  'python-digit-ascii', 'python-dollar-off', 'unicode-partitions-merged', 'accepting-state-flipped',
  'witness-side-reversed', 'non-minimal-witness', 'fix-js-preservation-dropped',
  'comment-tokenizer-regression', 'budget-cut-reported-same', 'stale-async-page', 'tampered-evidence-digest',
  'diff-schema-ignores-load-failure', 'non-string-pattern-exit-0', 'diff-old-new-swapped',
  'live-confirmed-without-python', 'translation-changes-python',
];

test('mechanical mutation outcomes keep timeouts, abnormal exits and setup failures separate', () => {
  const assertion = "not ok 1 - named check\n  failureType: 'testCodeFailure'\n  code: 'ERR_ASSERTION'\n# fail 1";
  const base = { code: 1, signal: null, timedOut: false, output: assertion };
  assert.equal(classifyRun(base), 'killed');
  assert.equal(classifyRun({ ...base, timedOut: true }), 'timeout');
  assert.equal(classifyRun({ ...base, signal: 'SIGTERM' }), 'runner-error');
  assert.equal(classifyRun({ ...base, output: 'not ok 1 - missing fixture\n# fail 1' }), 'unclassified');
  const timeout = "not ok 1 - live engine\n  error: 'Python took longer than 1.5 seconds'\n# fail 1";
  assert.equal(classifyRun({ ...base, output: timeout }), 'timeout');
  assert.equal(classifyRun({ ...base, code: 0, output: '# pass 3\n# fail 0' }), 'survived');
  assert.equal(classifyRun({ ...base, code: 0, output: '# pass 0\n# fail 0' }), 'unclassified');
  assert.equal(secondStage('survived', 'timeout'), 'timeout');
  assert.equal(secondStage('survived', 'runner-error'), 'runner-error');
  assert.equal(secondStage('survived', 'killed'), 'killed-full');
});

test('mechanical mutation runner distinguishes real Node assertions from setup failures', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ff-mutation-classification-'));
  const path = join(dir, 'case.test.mjs');
  try {
    const prefix = "import {test} from 'node:test'; import assert from 'node:assert/strict';\n";
    writeFileSync(path, prefix + "test('named check',()=>assert.equal(1,1));\n");
    assert.equal(await runTests(dir, ['case.test.mjs'], 5000), 'survived');
    writeFileSync(path, prefix + "test('named check',()=>assert.equal(1,2));\n");
    assert.equal(await runTests(dir, ['case.test.mjs'], 5000), 'killed');
    writeFileSync(path, "import './missing-file.mjs';\n");
    assert.equal(await runTests(dir, ['case.test.mjs'], 5000), 'unclassified');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('freshness guard rejects stale async request ids after a newer request or cancel', () => {
  assert.equal(isCurrent(2, 2), true);
  assert.equal(isCurrent(1, 2), false);
  const gate = createRequestGate();
  const first = gate.next();
  assert.equal(gate.isCurrent(first), true);
  const second = gate.next();
  assert.equal(gate.isCurrent(first), false, 'older reply must be rejected');
  assert.equal(gate.isCurrent(second), true);
  gate.cancel();
  assert.equal(gate.isCurrent(second), false, 'cancelled reply must be rejected');
});

test('mutation matrix covers all required defects with zero survivors and matches README', () => {
  const report = JSON.parse(readFileSync(join(ROOT, 'docs', 'mutants.json'), 'utf8'));
  const ids = report.mutants.map((m) => m.id);
  for (const id of REQUIRED) assert.ok(ids.includes(id), `missing mutant ${id}`);
  assert.equal(report.counts.total, report.mutants.length);
  assert.equal(report.counts.detected, report.mutants.filter((m) => m.status === 'detected').length);
  assert.equal(report.counts.survived, 0);
  assert.equal(report.counts.excluded, 0);
  assert.equal(report.counts.error, 0);
  for (const m of report.mutants) {
    assert.ok(m.detector, `${m.id} must name its detector`);
    assert.ok(m.detail, `${m.id} must record its detail`);
  }
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const expected = `${report.counts.detected} detected, ${report.counts.survived} survived, `
    + `${report.counts.excluded} excluded`;
  assert.ok(readme.includes(expected), `README missing "${expected}"`);
});
