// The local copy of Pyodide is exactly the published package: every file matches
// the SHA-256 recorded when it was fetched (see vendor/pyodide/README.md).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

const FOLDER = new URL('../vendor/pyodide/', import.meta.url);

test('every vendored Pyodide file matches its recorded SHA-256, and nothing else is there', () => {
  const sums = readFileSync(new URL('SHA256SUMS', FOLDER), 'utf8').trim().split('\n').map((line) => {
    const [, hash, name] = line.match(/^([0-9a-f]{64}) [ *](.+)$/);
    return { hash, name };
  });
  for (const { hash, name } of sums) {
    const actual = createHash('sha256').update(readFileSync(new URL(name, FOLDER))).digest('hex');
    assert.equal(actual, hash, name);
  }
  const listed = new Set([...sums.map((s) => s.name), 'SHA256SUMS', 'README.md']);
  assert.deepEqual(readdirSync(FOLDER).filter((name) => !listed.has(name)), []);
});

test('the vendored Pyodide is the version the page and the 3.14 table were made with', () => {
  const lock = JSON.parse(readFileSync(new URL('pyodide-lock.json', FOLDER), 'utf8'));
  const pkg = JSON.parse(readFileSync(new URL('package.json', FOLDER), 'utf8'));
  assert.equal(pkg.version, '314.0.8');
  assert.equal(lock.info.python, '3.14.2');
});
