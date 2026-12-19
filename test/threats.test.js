// Supporting suite: the protections docs/THREATS.md claims, each checked here rather than by review.
// The page never writes HTML and never talks to a server it was not loaded from; a stray re.py in the
// working folder cannot replace Python's re; the local server refuses paths outside the repository.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { connect } from 'node:net';
import { fileURLToPath } from 'node:url';
import { VERSION, LIVE } from './support/python.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

function filesIn(folder, extension) {
  return readdirSync(join(ROOT, folder), { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(extension))
    .map((entry) => join(entry.parentPath ?? entry.path, entry.name));
}

test('the page never writes HTML, evaluates code, or opens a network connection of its own', () => {
  const page = [...filesIn('web', '.js'), join(ROOT, 'index.html')];
  const code = [...page, ...filesIn('src', '.js')];
  const forbidden = new RegExp([String.raw`\.innerHTML\b`, String.raw`\.outerHTML\b`, 'insertAdjacentHTML',
    String.raw`document\.write`, String.raw`\beval\(`, String.raw`new Function\(`, 'XMLHttpRequest',
    'new WebSocket', 'sendBeacon', 'new EventSource'].join('|'));
  for (const file of code) {
    const text = readFileSync(file, 'utf8');
    assert.doesNotMatch(text, forbidden, file);
  }
  // The only fetch on the page loads the Python helper from this same site, by a relative URL.
  for (const file of page) {
    for (const [call] of readFileSync(file, 'utf8').matchAll(/\bfetch\([^)]*\)/g)) {
      assert.doesNotMatch(call, /https?:|\/\//, `${file}: ${call}`);
    }
  }
});

test('a stray re.py in the working folder cannot replace Python\'s re', (t) => {
  if (!LIVE) return t.skip('needs an installed Python');
  const folder = mkdtempSync(join(tmpdir(), 'ff-stray-'));
  try {
    // If Python imported this, every regex would raise and the live check would fail loudly.
    writeFileSync(join(folder, 're.py'), 'raise SystemExit("the stray re.py was imported")\n');
    writeFileSync(join(folder, 'sitecustomize.py'), 'raise SystemExit("sitecustomize.py was imported")\n');
    const run = spawnSync(process.execPath, [join(ROOT, 'src/cli.js'), '--python', VERSION, '^\\d+$'], {
      cwd: folder, encoding: 'utf8', timeout: 60000, env: { ...process.env, PYTHONPATH: folder },
    });
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stdout, /^run live {7}JavaScript: no match {4}Python: match$/m);
    assert.doesNotMatch(run.stdout + run.stderr, /was imported/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

function rawGet(port, path) {
  // A raw request, so the path reaches the server exactly as written: HTTP clients would tidy "..".
  return new Promise((resolve, reject) => {
    const request = `GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`;
    const socket = connect(port, '127.0.0.1', () => socket.write(request));
    let reply = '';
    socket.on('data', (chunk) => (reply += chunk));
    socket.on('close', () => resolve(Number(/^HTTP\/1\.1 (\d+)/.exec(reply)?.[1])));
    socket.on('error', reject);
  });
}

test('the local server refuses every path outside the repository', async () => {
  const port = 20000 + Math.floor(Math.random() * 20000);
  const server = spawn(process.execPath, [join(ROOT, 'serve.js')], { env: { ...process.env, PORT: String(port) } });
  try {
    await new Promise((resolve, reject) => {
      server.stdout.on('data', (chunk) => String(chunk).includes('running at') && resolve());
      server.on('exit', (code) => reject(new Error(`serve.js exited with ${code}`)));
    });
    assert.equal(await rawGet(port, '/index.html'), 200);
    // Plain "/../" is resolved by the URL parser before the check, so it stays inside the repository.
    // Encoded slashes survive the parser and are the real escape attempt: each must get 403.
    for (const path of ['/..%2f..%2fpackage.json', '/..%2f..%2f..%2fWindows%2fwin.ini', '/..%5c..%5cpackage.json',
      '/%2e%2e%2f%2e%2e%2fpackage.json', '/web/..%2f..%2f..%2fpackage.json']) {
      assert.equal(await rawGet(port, path), 403, path);
    }
  } finally {
    server.kill();
  }
});
