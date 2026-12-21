// Replay exported case data directly in Node, with a deadline on the native process.
import { readFileSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

export function validate(payload) {
  assert.equal(payload.version, 1);
  assert.equal(payload.python, '3.14');
  assert.equal(payload.flags, 'u');
  assert.ok(Array.isArray(payload.cases) && payload.cases.length > 0);
  const ids = new Set();
  for (const row of payload.cases) {
    assert.ok(Number.isInteger(row.id) && row.id > 0 && !ids.has(row.id), 'invalid or duplicate case ID');
    ids.add(row.id);
    for (const name of ['before', 'after', 'repair']) assert.equal(typeof row[name], 'string');
    assert.equal(typeof row.oldAnswer, 'boolean');
    assert.equal(typeof row.pythonAfter, 'boolean');
    assert.equal(row.inputs.length, 2);
    for (const input of row.inputs) {
      assert.equal(typeof input.text, 'string');
      assert.equal(typeof input.expected, 'boolean');
    }
    assert.notEqual(row.inputs[0].text, row.inputs[1].text);
    assert.notEqual(row.inputs[0].expected, row.inputs[1].expected);
    assert.notEqual(row.pythonAfter, row.inputs[0].expected);
  }
}

export function replay(payload) {
  validate(payload);
  for (const row of payload.cases) {
    const before = new RegExp(row.before, 'u');
    const after = new RegExp(row.after, 'u');
    const repair = new RegExp(row.repair, 'u');
    assert.equal(before.test(row.inputs[0].text), row.oldAnswer, 'case ' + row.id + ' old witness');
    for (const input of row.inputs) {
      const label = 'case ' + row.id + ' input ' + JSON.stringify(input.text);
      assert.equal(after.test(input.text), input.expected, label + ' original');
      assert.equal(repair.test(input.text), input.expected, label + ' repair');
    }
  }
  return payload.cases.length * 2;
}

function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--worker') {
    try {
      console.log('JavaScript passed ' + replay(JSON.parse(readFileSync(args[1], 'utf8'))) + ' inputs');
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
    return;
  }
  const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--worker', args[0] ?? 'cases.json'],
    { encoding: 'utf8', timeout: 30000 });
  if (run.stdout) process.stdout.write(run.stdout);
  if (run.stderr) process.stderr.write(run.stderr);
  if (run.error || run.signal) console.error('Replay unavailable: ' + (run.error?.message ?? run.signal));
  process.exitCode = run.error || run.signal ? 2 : run.status ?? 2;
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) main();
