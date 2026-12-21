#!/usr/bin/env node
// Line, branch and function coverage of src/ by the whole test suite, measured
// with Node's own coverage (no packages), and written to docs/coverage.json.
//
//   node tools/coverage.mjs           measure and write docs/coverage.json
//   npm run coverage                  the same
//
// Coverage counts code run by the test processes, including the CLI runs they
// start; code that only runs in the browser page (web/) is checked by
// test/browser.html instead and is not counted here.

import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { asciiJson } from '../src/format.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** The numbers in Node's coverage table: {files: {name: {lines, branches, functions}}, all}. */
export function readTable(output) {
  const files = {};
  let all = null;
  for (const line of output.split(/\r?\n/)) {
    const cells = line.replace(/^\D*?(?=[a-z])/i, '').split('|').map((c) => c.trim());
    if (cells.length < 4 || !/^\d+\.\d+$/.test(cells[1] ?? '')) continue;
    const [name, lines, branches, functions] = cells;
    const row = { lines: Number(lines), branches: Number(branches), functions: Number(functions) };
    if (name === 'all files') all = row;
    else if (name.endsWith('.js')) files[name] = row;
  }
  return { files, all };
}

function main() {
  const run = spawnSync(process.execPath, ['--test', '--experimental-test-coverage',
    '--test-coverage-include=src/**', 'test/*.test.js'], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28, windowsHide: true,
    env: { ...process.env, FALSE_FRIENDS_RECORDING: '1' },
  });
  const { files, all } = readTable(run.stdout);
  if (!all) {
    console.error('no coverage table in the test output');
    return 4;
  }
  const passed = /^\S+ fail 0$/m.test(run.stdout);
  const commit = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
  const report = { commit, node: process.version, testsPassed: passed, ...all, files };
  writeFileSync(join(ROOT, 'docs', 'coverage.json'), asciiJson(report, 2) + '\n');
  console.log(`src/ coverage: ${all.lines}% of lines, ${all.branches}% of branches, ${all.functions}% of functions`
    + `${passed ? '' : ' (some tests failed)'}; wrote docs/coverage.json`);
  return passed ? 0 : 1;
}

// Run only as a script, so the tests can import readTable.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main();
}
