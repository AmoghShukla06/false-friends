// Select historical edits and find a second, opposite-outcome control using native JavaScript.
import { readFileSync } from 'node:fs';
import { analyze } from '../src/analyze.js';
import { judgeCandidate } from '../src/candidate.js';

export const history = JSON.parse(readFileSync(new URL('../docs/history.json', import.meta.url), 'utf8'));

export function distinctCases(rows = history.regressions) {
  const groups = new Map();
  for (const row of rows) {
    const key = JSON.stringify([row.before, row.after]);
    const locations = groups.get(key)?.locations ?? [];
    locations.push({ commit: row.commit, file: row.file, path: row.path });
    groups.set(key, { ...row, locations });
  }
  return [...groups.values()].map((row, index) => ({ ...row, id: index + 1 }));
}

export const common = ['', '0', '1', 'A', 'a', 'a.b', 'v1.0.0', '0.0.0', '_', '-', ' ', '\t', '\n', '\r',
  '\u00a0', '\ufeff', '\u0660', 'a\n', 'user@example.org', 'https://example.org'];

export function controlProbes(witness) {
  const chars = [...witness];
  const variants = chars.flatMap((_, i) => ['', '0', 'a', 'A'].map(value =>
    chars.slice(0, i).join('') + value + chars.slice(i + 1).join('')));
  return [...new Set([witness, ...common, witness.trim(), witness.replace(/[\u0660-\u0669]/gu, '0'),
    witness.replace(/[^\x20-\x7e]/gu, 'a'), witness + '\n', 'a' + witness, witness + 'a', ...variants])].slice(0, 128);
}

export function selectCase(cases, id, index) {
  if (index !== undefined) return cases.find(row => row.id === Number(index));
  if (id === 'dart-build') return cases.find(row =>
    row.file === 'dart-build.json' && row.commit.startsWith('7244add')
    && row.path === '/definitions/builderKey/pattern');
  if (id === 'linutil-tabs') return cases.find(row => row.file === 'linutil-tabs.json');
  return undefined;
}

export async function prepareCase(row, javascript) {
  if (row.old === null) return { id: row.id, status: 'load-transition', locations: row.locations };
  const base = { id: row.id, locations: row.locations, before: row.before, after: row.after };
  const probes = controlProbes(row.witness);
  const reply = await javascript.check(row.after, probes, 'u');
  if (!reply.loads || reply.results[0] !== row.new.javascript) throw Error('Recorded JavaScript witness disagrees');
  const controlIndex = reply.results.findIndex(value => value !== reply.results[0]);
  if (controlIndex < 0) return { ...base, status: 'no-control' };
  const repair = analyze(row.after, { python: '3.14' }).fix?.pattern;
  if (typeof repair !== 'string') return { ...base, status: 'no-repair' };
  const proof = judgeCandidate(row.after, repair, { python: '3.14' });
  return {
    ...base, status: proof.ok ? 'proved' : 'unproved', repair,
    proof: { agree: proof.proofs?.agree?.verdict, unchanged: proof.proofs?.javascriptUnchanged?.verdict },
    inputs: [{ text: row.witness, expected: row.new.javascript }, {
      text: probes[controlIndex], expected: reply.results[controlIndex],
    }], oldAnswer: row.old.javascript, pythonAfter: row.new.python,
  };
}
