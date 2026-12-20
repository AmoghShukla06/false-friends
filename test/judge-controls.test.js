// Negative controls for the independent attack judge (tools/attack.mjs).
// Every planted false claim MUST be contradicted; missing runtimes and timeouts
// MUST be unchecked (never agreed); and --strict must exit non-zero on any
// unchecked claim.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { judgeClaim, runAttack } from '../tools/attack.mjs';
import { LIVE, VERSION } from './support/python.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const BS = '\\';

test('negative control: SAME when both engines reject syntax is contradicted', async (t) => {
  if (!LIVE) return t.skip('live Python required');
  const r = await judgeClaim({ verdict: 'same' }, '(', { python: VERSION });
  assert.equal(r.status, 'contradicted');
});

test('negative control: DIFFERENT when one engine cannot load is contradicted', async (t) => {
  if (!LIVE) return t.skip('live Python required');
  const claim = { verdict: 'different', witness: 'bar', matchedBy: 'python' };
  const r = await judgeClaim(claim, `${BS}Afoo`, { python: VERSION });
  assert.equal(r.status, 'contradicted');
});

test('negative control: correct witness with reversed matchedBy is contradicted', async (t) => {
  if (!LIVE) return t.skip('live Python required');
  const zero = String.fromCodePoint(0x0660);
  const claim = { verdict: 'different', witness: zero, matchedBy: 'javascript' };
  const r = await judgeClaim(claim, `^${BS}d+$`, { python: VERSION });
  assert.equal(r.status, 'contradicted');
  assert.match(r.detail, /matchedBy javascript wrong/);
});

test('negative control: wrong witness accepted by both or rejected by both is contradicted', async (t) => {
  if (!LIVE) return t.skip('live Python required');
  const bothYes = await judgeClaim({ verdict: 'different', witness: '0', matchedBy: 'python' }, `^${BS}d+$`,
    { python: VERSION });
  assert.equal(bothYes.status, 'contradicted');
  const bothNo = await judgeClaim({ verdict: 'different', witness: 'x', matchedBy: 'python' }, `^${BS}d+$`,
    { python: VERSION });
  assert.equal(bothNo.status, 'contradicted');
});

test('negative control: non-minimal witness inside enumerable range is contradicted', async (t) => {
  if (!LIVE) return t.skip('live Python required');
  const zero = String.fromCodePoint(0x0660);
  const claim = { verdict: 'different', witness: zero + zero, matchedBy: 'python' };
  const r = await judgeClaim(claim, `^${BS}d+$`, { python: VERSION });
  assert.equal(r.status, 'contradicted');
  assert.equal(r.minimality, 'contradicted');
});

test('negative control: rewrite dropping or adding JS-accepted strings is contradicted', async (t) => {
  if (!LIVE) return t.skip('live Python required');
  const end = `(?![${BS}s${BS}S])`;
  const drops = await judgeClaim({ verdict: 'fixed', fix: { pattern: `^0${end}` } }, `^${BS}d$`,
    { python: VERSION });
  assert.equal(drops.status, 'contradicted');
  const adds = await judgeClaim({ verdict: 'fixed', fix: { pattern: `^[0-9]*${end}` } }, `^${BS}d+$`,
    { python: VERSION });
  assert.equal(adds.status, 'contradicted');
});

test('negative control: translation failing on the empty string is contradicted', async (t) => {
  if (!LIVE) return t.skip('live Python required');
  const tr = {
    verdict: 'translated',
    from: 'python',
    pattern: '',
    translation: '[^]',
    config: { mode: 'search' },
    targetConfig: {},
  };
  const r = await judgeClaim(tr, '', { python: VERSION });
  assert.equal(r.status, 'contradicted');
  assert.equal(r.detail, '');
});

test('negative control: missing runtime and timeout yield unchecked, never agreed', async () => {
  const missing = await judgeClaim({ verdict: 'same' }, 'a', { python: '2.7' }, {
    nativeCheck: async () => ({ status: 'incomplete', reason: 'Python 2.7 not found' }),
  });
  assert.equal(missing.status, 'unchecked');
  const timedOut = await judgeClaim({ verdict: 'different', witness: 'a', matchedBy: 'python' }, 'a',
    { python: VERSION }, {
      nativeCheck: async () => ({ status: 'incomplete', reason: 'JavaScript timed out (1500 ms)' }),
    });
  assert.equal(timedOut.status, 'unchecked');
});

test('negative control: --strict exits non-zero when any claim is unchecked', () => {
  const run = spawnSync(
    process.execPath,
    ['tools/attack.mjs', '--count', '5', '--python', VERSION, '--strict'],
    { cwd: ROOT, encoding: 'utf8', timeout: 20000, env: { ...process.env, FALSE_FRIENDS_RECORDED: '1' } },
  );
  assert.notEqual(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /unchecked [1-9]/);
});

test('negative control: fixes and translations whose engines time out are counted unchecked', async () => {
  const incomplete = async () => ({ status: 'incomplete', reason: 'timed out' });
  const summary = await runAttack({ count: 40, pythons: ['3.14'],
    hooks: { nativeCheck: incomplete, nativeOne: incomplete } });
  const row = summary.pythons['3.14'];
  assert.equal(row.agreed + row.fixesAgreed + row.translationsAgreed, 0, 'nothing may be agreed without an engine');
  assert.ok(row.fixesUnchecked > 0, `fixes unchecked ${row.fixesUnchecked}`);
  assert.ok(row.translationsUnchecked > 0, `translations unchecked ${row.translationsUnchecked}`);
  assert.equal(summary.contradictions.length, 0);
});
