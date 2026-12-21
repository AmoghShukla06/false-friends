// The live replays the CLI runs after an answer, called directly: every string a
// report shows is run in real Node and real Python, and a planted wrong answer is
// caught as a disagreement rather than passed as confirmed.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findPythons } from '../src/engines.js';
import { scanSchema } from '../src/schema.js';
import { runtimeMap } from '../src/runtimes.js';
import { acrossVersions } from '../src/versions.js';
import { diffSchemas } from '../src/diff-schema.js';
import {
  checkSchemaLive, checkRuntimesLive, checkVersionsLive, checkSchemaDiffLive,
} from '../src/cli-live.js';
import { VERSION, LIVE } from './support/python.js';

const skip = !LIVE && 'needs a real Python';
const version = () => ({ version: VERSION, install: findPythons(VERSION).next().value });

const SCHEMA = JSON.stringify({
  properties: {
    id: { pattern: '^\\d+$' },
    code: { pattern: '[A-Z]{3}' },
    word: { pattern: '^\\w+$' },
  },
});

test('schema replay: every DIFFERENT string agrees with both real engines', { skip }, async () => {
  const report = scanSchema(SCHEMA, { python: VERSION });
  await checkSchemaLive(report, version());
  const different = report.rows.filter((r) => r.result.verdict === 'different');
  assert.ok(different.length >= 2);
  for (const row of different) {
    assert.equal(row.live.agrees, true, `${row.pattern} on ${JSON.stringify(row.result.witness)}`);
    assert.equal(row.live.python, row.result.matchedBy === 'python');
  }
  assert.equal(report.rows.find((r) => r.pattern === '[A-Z]{3}').live, undefined);
});

test('schema replay: a planted wrong side is caught as a disagreement', { skip }, async () => {
  const report = scanSchema(SCHEMA, { python: VERSION });
  const row = report.rows.find((r) => r.pattern === '^\\d+$');
  row.result.matchedBy = row.result.matchedBy === 'python' ? 'javascript' : 'python';
  await checkSchemaLive(report, version());
  assert.equal(row.live.agrees, false);
});

test('schema replay with nothing DIFFERENT starts no engine and marks nothing', async () => {
  const report = scanSchema(JSON.stringify({ properties: { a: { pattern: '^[a-z]+\\Z' } } }), { python: '3.14' });
  await checkSchemaLive(report, { version: '3.14', install: undefined });
  assert.equal(report.rows[0].live, undefined);
});

test('runtime grid replay: each runtime answers every row the way the grid says', { skip }, async () => {
  const pattern = '^\\w+$';
  const report = runtimeMap(pattern);
  await checkRuntimesLive(pattern, report, {});
  assert.ok(report.behaviours.length >= 2);
  const k = report.runtimes.findIndex((r) => r.id === VERSION);
  for (const runtime of [0, k]) {
    assert.ok(report.live[runtime], `runtime ${runtime} ran`);
    report.behaviours.forEach((b, i) => assert.equal(report.live[runtime][i], b.answers[runtime], b.witness));
  }
});

test('version replay: a string that changes meaning on an upgrade is run in both Pythons', async (t) => {
  if (!LIVE) return t.skip('needs real Python runtimes');
  const pattern = '^\\w+$';
  const report = acrossVersions(pattern);
  const changed = report.changes.filter((c) => c.verdict === 'different');
  assert.ok(changed.length >= 1, JSON.stringify(report.changes).slice(0, 200));
  const needed = [...new Set(changed.flatMap((c) => [c.from, c.to]))];
  const missing = needed.filter((v) => !findPythons(v).next().value);
  if (missing.length) return t.skip(`needs Python ${missing.join(', ')}`);
  await checkVersionsLive(pattern, report, {});
  for (const change of changed) {
    assert.equal(typeof change.live[change.from], 'boolean', `${change.from} ran`);
    assert.equal(typeof change.live[change.to], 'boolean', `${change.to} ran`);
    assert.notEqual(change.live[change.from], change.live[change.to], JSON.stringify(change.witness));
  }
});

test('schema diff replay: a regression and its suggested repair are confirmed live', { skip }, async () => {
  const old = JSON.stringify({ properties: { id: { pattern: '^[0-9]+$' } } });
  const now = JSON.stringify({ properties: { id: { pattern: '^\\d+$' } } });
  const report = diffSchemas(old, now, { python: VERSION });
  const entry = report.entries.find((e) => e.categories?.includes('newDisagreement'));
  assert.ok(entry, JSON.stringify(report.summary));
  await checkSchemaDiffLive(report, version());
  assert.equal(entry.live.agrees, true, JSON.stringify(entry.live));
  assert.equal(entry.live.partial, false);
  assert.equal(entry.live.findings.newDisagreement.agrees, true);
});
