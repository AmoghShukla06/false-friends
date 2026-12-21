// Negative controls for the independent attack judge (tools/attack.mjs).
// Every planted false claim MUST be contradicted; missing runtimes and timeouts
// MUST be unchecked (never agreed); and --strict must exit non-zero on any
// unchecked claim.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { judgeClaim, runAttack } from '../tools/attack.mjs';
import { evaluateSchemaDiffLive } from '../src/cli-live.js';
import { JavaScriptEngine, PythonEngine, findPythons } from '../src/engines.js';
import { renderSchemaDiff } from '../src/render-text.js';
import { LIVE, VERSION } from './support/python.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const BS = '\\';


/** A live check that ran out of time under load says "unchecked": ask again, at most three times. */
async function judged(claim, pattern, options) {
  let report;
  for (let attempt = 0; attempt < 3; attempt++) {
    report = await judgeClaim(claim, pattern, options);
    if (report.status !== 'unchecked') break;
  }
  return report;
}

test('negative control: SAME when both engines reject syntax is contradicted', async (t) => {
  if (!LIVE) return t.skip('live Python required');
  const r = await judged({ verdict: 'same' }, '(', { python: VERSION });
  assert.equal(r.status, 'contradicted');
});

test('negative control: DIFFERENT when one engine cannot load is contradicted', async (t) => {
  if (!LIVE) return t.skip('live Python required');
  const claim = { verdict: 'different', witness: 'bar', matchedBy: 'python' };
  const r = await judged(claim, `${BS}Afoo`, { python: VERSION });
  assert.equal(r.status, 'contradicted');
});

test('negative control: correct witness with reversed matchedBy is contradicted', async (t) => {
  if (!LIVE) return t.skip('live Python required');
  const zero = String.fromCodePoint(0x0660);
  const claim = { verdict: 'different', witness: zero, matchedBy: 'javascript' };
  const r = await judged(claim, `^${BS}d+$`, { python: VERSION });
  assert.equal(r.status, 'contradicted');
  assert.match(r.detail, /matchedBy javascript wrong/);
});

test('negative control: wrong witness accepted by both or rejected by both is contradicted', async (t) => {
  if (!LIVE) return t.skip('live Python required');
  const bothYes = await judged({ verdict: 'different', witness: '0', matchedBy: 'python' }, `^${BS}d+$`,
    { python: VERSION });
  assert.equal(bothYes.status, 'contradicted');
  const bothNo = await judged({ verdict: 'different', witness: 'x', matchedBy: 'python' }, `^${BS}d+$`,
    { python: VERSION });
  assert.equal(bothNo.status, 'contradicted');
});

test('negative control: non-minimal witness inside enumerable range is contradicted', async (t) => {
  if (!LIVE) return t.skip('live Python required');
  const zero = String.fromCodePoint(0x0660);
  const claim = { verdict: 'different', witness: zero + zero, matchedBy: 'python' };
  const r = await judged(claim, `^${BS}d+$`, { python: VERSION });
  assert.equal(r.status, 'contradicted');
  assert.equal(r.minimality, 'contradicted');
});

test('negative control: rewrite dropping or adding JS-accepted strings is contradicted', async (t) => {
  if (!LIVE) return t.skip('live Python required');
  const end = `(?![${BS}s${BS}S])`;
  const drops = await judged({ verdict: 'fixed', fix: { pattern: `^0${end}` } }, `^${BS}d$`,
    { python: VERSION });
  assert.equal(drops.status, 'contradicted');
  const adds = await judged({ verdict: 'fixed', fix: { pattern: `^[0-9]*${end}` } }, `^${BS}d+$`,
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
  const r = await judged(tr, '', { python: VERSION });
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

test('negative control: diff live replay catches corruption in every category and marks missing Python partial',
  async (t) => {
    const zero = String.fromCodePoint(0x0660);
    const js = new JavaScriptEngine();
    const pyInstall = LIVE ? findPythons(VERSION).next().value : null;
    const py = pyInstall ? new PythonEngine(pyInstall) : null;
    try {
      if (py) await py.ready();
      const missingPyReport = {
        python: VERSION,
        summary: { newDisagreement: 1 },
        problems: [],
        entries: [{
          path: '/pattern',
          before: '^[0-9]+(?![\\s\\S])',
          after: '^\\d+$',
          findings: {
            newDisagreement: { witness: zero, old: { python: false, javascript: false },
              new: { python: true, javascript: false } },
          },
        }],
      };
      await evaluateSchemaDiffLive(missingPyReport, { version: VERSION }, { javascript: js, python: null });
      assert.equal(missingPyReport.entries[0].live.agrees, true);
      assert.equal(missingPyReport.entries[0].live.partial, true);
      assert.match(missingPyReport.entries[0].live.note, new RegExp(`partial: Python ${VERSION} not available`));
      const rendered = renderSchemaDiff('a.json', 'b.json', missingPyReport);
      assert.match(rendered, /partial: Python/);
      assert.doesNotMatch(rendered, /engines confirm/);

      if (!py) return t.skip('live Python required for full diff replay negative controls');
      const cases = [
        ['resolvedDisagreement', {
          path: '/p', before: '^\\d+$', after: '^[0-9]+(?![\\s\\S])',
          findings: { resolvedDisagreement: { witness: zero, old: { python: false, javascript: false },
            new: { python: false, javascript: false } } },
        }],
        ['pythonChanged', {
          path: '/p', before: '^a(?![\\s\\S])', after: '^b(?![\\s\\S])',
          findings: { pythonChanged: { witness: 'a', old: { python: false, javascript: true },
            new: { python: false, javascript: false } } },
        }],
        ['javascriptChanged', {
          path: '/p', before: '^a(?![\\s\\S])', after: '^b(?![\\s\\S])',
          findings: { javascriptChanged: { witness: 'a', old: { python: true, javascript: false },
            new: { python: false, javascript: false } } },
        }],
        ['added DIFFERENT', {
          path: '/p', status: 'added', after: '^\\d+$', verdict: 'different',
          witness: zero, matchedBy: 'javascript',
        }],
        ['suggestedFix broken', {
          path: '/p', status: 'changed', after: '^\\d+$', suggestedFix: '^0(?![\\s\\S])',
        }],
      ];
      for (const [label, entry] of cases) {
        const rep = { python: VERSION, summary: {}, problems: [], entries: [entry] };
        await evaluateSchemaDiffLive(rep, { version: VERSION }, { javascript: js, python: py });
        assert.equal(entry.live.agrees, false, `${label} must disagree`);
      }
    } finally {
      py?.stop();
      js.stop();
    }
  });
