#!/usr/bin/env node
// Runs the pre-registered held-out attack protocol (docs/heldout-protocol.md)
// across all five seeds and all installed Pythons, writing docs/heldout.json.
// Never reseeds or drops failures. Every unchecked claim keeps its exact reason.
//
//   node tools/heldout.mjs [--seeds 31415927,...] [--count 1000] [--record]

import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { runAttack } from './attack.mjs';
import { findPythons } from '../src/engines.js';
import { asciiJson } from '../src/format.js';

export const HELDOUT_SEEDS = [31415927, 27182819, 16180339, 42424243, 98765431];
export const HELDOUT_COUNT = 1000;
const OUT_PATH = fileURLToPath(new URL('../docs/heldout.json', import.meta.url));

async function main(argv) {
  const { values } = parseArgs({ args: argv, options: {
    seeds: { type: 'string' },
    count: { type: 'string' },
    python: { type: 'string' },
    record: { type: 'boolean' },
  } });
  const seeds = values.seeds ? values.seeds.split(',').map(Number) : HELDOUT_SEEDS;
  const count = Number(values.count ?? HELDOUT_COUNT);
  const pythons = values.python
    ? values.python.split(',')
    : ['3.12', '3.13', '3.14', '3.15'].filter((v) => findPythons(v).next().value);
  const started = Date.now();
  const perSeed = {};
  const contradictions = [];
  const uncheckedDetails = [];
  const totals = {
    cases: 0, agreed: 0, contradicted: 0, unchecked: 0,
    fixesAgreed: 0, fixesContradicted: 0, fixesUnchecked: 0,
    translationsAgreed: 0, translationsContradicted: 0, translationsUnchecked: 0,
  };

  for (const seed of seeds) {
    const t0 = Date.now();
    const summary = await runAttack({ count, seed, pythons, heldout: true });
    const secs = Number(((Date.now() - t0) / 1000).toFixed(1));
    perSeed[String(seed)] = { seconds: secs, pythons: summary.pythons };
    for (const [py, row] of Object.entries(summary.pythons)) {
      totals.cases += count;
      totals.agreed += row.agreed;
      totals.contradicted += row.contradicted;
      totals.unchecked += row.unchecked;
      totals.fixesAgreed += row.fixesAgreed;
      totals.fixesContradicted += row.fixesContradicted;
      totals.fixesUnchecked += row.fixesUnchecked;
      totals.translationsAgreed += row.translationsAgreed;
      totals.translationsContradicted += row.translationsContradicted;
      totals.translationsUnchecked += row.translationsUnchecked;
      console.log(`seed ${seed} Python ${py}: agreed=${row.agreed} contradicted=${row.contradicted}`
        + ` unchecked=${row.unchecked} fix=${row.fixesAgreed}/${row.fixesContradicted}/${row.fixesUnchecked}`
        + ` tr=${row.translationsAgreed}/${row.translationsContradicted}/${row.translationsUnchecked}`);
    }
    for (const c of summary.contradictions) contradictions.push({ seed, ...c });
    for (const u of summary.uncheckedDetails) uncheckedDetails.push({ seed, ...u });
    console.log(`seed ${seed} done in ${secs} s`);
  }

  const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  const report = {
    commit,
    protocol: 'docs/heldout-protocol.md',
    node: process.version,
    pythons,
    seeds,
    countPerSeedPerPython: count,
    durationSeconds: Number(((Date.now() - started) / 1000).toFixed(1)),
    totals,
    perSeed,
    contradictions,
    uncheckedDetails,
  };
  if (values.record) {
    writeFileSync(OUT_PATH, `${asciiJson(report, 2)}\n`, 'utf8');
    console.log('wrote docs/heldout.json');
  }
  console.log(`Total: ${totals.cases} cases, ${totals.agreed} agreed, ${totals.contradicted} contradicted,`
    + ` ${totals.unchecked} unchecked, fixes=${totals.fixesAgreed}/${totals.fixesContradicted}/`
    + `${totals.fixesUnchecked}, tr=${totals.translationsAgreed}/${totals.translationsContradicted}/`
    + `${totals.translationsUnchecked} (${report.durationSeconds} s)`);
  if (contradictions.length > 0) return 1;
  if (totals.unchecked + totals.fixesUnchecked + totals.translationsUnchecked > 0) return 2;
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
