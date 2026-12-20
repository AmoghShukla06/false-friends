// P1-1: repair benchmark consistency test. Verifies docs/repair-benchmark.json sums,
// live-confirmation invariants, the worked example from SchemaStore, and that README.md
// quotes the exact measured numbers from the stored JSON.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { baselineB1, baselineB2 } from '../tools/repair-benchmark.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const REPORT = JSON.parse(readFileSync(join(ROOT, 'docs', 'repair-benchmark.json'), 'utf8'));

test('repair benchmark: sums hold, every failure is confirmed live, and validation is clean', () => {
  assert.equal(REPORT.differentPatterns, 1085);
  assert.equal(REPORT.onlyDollarPatterns + REPORT.otherPatterns, REPORT.differentPatterns);
  for (const [name, strat] of Object.entries(REPORT.strategies)) {
    for (const [group, c] of Object.entries(strat)) {
      const sum = c.passed + c.failed + c.wontLoad + c.unsupported + c.unresolved;
      assert.equal(sum, c.total, `${name}.${group} sum`);
      assert.equal(c.nativeConfirmedFailures, c.failed, `${name}.${group} confirmed`);
      assert.equal(c.nativeUnconfirmedFailures, 0, `${name}.${group} unconfirmed`);
    }
    assert.equal(strat.onlyDollar.total + strat.other.total, strat.all.total, `${name} split`);
  }
  assert.equal(REPORT.nativeValidation.patterns, 1085);
  assert.ok(REPORT.nativeValidation.pairs > 20000);
  assert.equal(REPORT.nativeValidation.disagreements, 0);
  assert.equal(REPORT.nativeValidation.errors, 0);
  assert.equal(REPORT.strategies.falseFriends.all.passed, 1085);
  assert.equal(REPORT.strategies.falseFriends.other.passed, REPORT.otherPatterns);
});

test('repair benchmark: baselines match worked example and README quotes stored numbers', () => {
  const ex = REPORT.workedExample;
  assert.equal(baselineB1(ex.pattern), ex.b1.candidate);
  assert.equal(baselineB2(ex.pattern), ex.b2.candidate);
  assert.equal(ex.b1.ok, false);
  assert.equal(ex.b2.ok, true);
  assert.equal(ex.falseFriends.ok, true);

  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const b1Fail = REPORT.strategies.b1.all.failed.toLocaleString('en');
  const b2Fail = REPORT.strategies.b2.all.failed.toLocaleString('en');
  const b2Other = REPORT.strategies.b2.other.passed.toLocaleString('en');
  const ffPass = REPORT.strategies.falseFriends.all.passed.toLocaleString('en');
  const pairs = REPORT.nativeValidation.pairs.toLocaleString('en');
  assert.ok(readme.includes(`**${b1Fail}** confirmed failures`), `B1 failures ${b1Fail}`);
  assert.ok(readme.includes(`**${b2Fail}** confirmed failures`), `B2 failures ${b2Fail}`);
  assert.ok(readme.includes(`(${b2Other} of ${REPORT.otherPatterns} fixed)`), `B2 other ${b2Other}`);
  assert.ok(readme.includes(`verified repair for all **${ffPass}**`), `FF pass ${ffPass}`);
  assert.ok(readme.includes(`${pairs} pattern/input pairs`), `pairs ${pairs}`);
  assert.ok(readme.includes(ex.file), `worked example file ${ex.file}`);
});
