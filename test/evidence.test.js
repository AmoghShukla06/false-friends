// Test 14: tests you can take away (src/evidence.js) and the independent checker
// (tools/replay.mjs). The checker is copied alone into an empty folder with the
// evidence file, so it can only use what it carries itself.
//
//   - Exported files pass in the real runtimes: the checker, the node:test file,
//     and the unittest file in the installed Python.
//   - Every kind of damage fails: a flipped answer, a changed pattern, a hand
//     edit, an empty case list, a broken file. A runtime that is not installed
//     is reported as not run (exit 2), never as a pass.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, copyFileSync, writeFileSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runtimeMap } from '../src/runtimes.js';
import { buildEvidence, evidenceFiles, digest, evidenceJson } from '../src/evidence.js';
import { findPythons } from '../src/engines.js';
import { VERSION, LIVE } from './support/python.js';
import { REAL_PATTERNS } from './support/real-patterns.js';

const REPLAY = fileURLToPath(new URL('../tools/replay.mjs', import.meta.url));
const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const folders = [];
after(() => folders.forEach((f) => rmSync(f, { recursive: true, force: true })));
const raw = String.raw;

/** An empty folder holding only the checker. */
function sandbox() {
  const folder = mkdtempSync(join(tmpdir(), 'ff-replay-'));
  folders.push(folder);
  copyFileSync(REPLAY, join(folder, 'replay.mjs'));
  return folder;
}

// Without NODE_TEST_CONTEXT, which this test runner sets: with it, a nested
// node --test reports to this run instead of setting its own exit code.
const { NODE_TEST_CONTEXT, ...ENV } = process.env;

function run(command, args, cwd) {
  return new Promise((resolve) => {
    execFile(command, args, { cwd, env: ENV, encoding: 'utf8', timeout: 120000 }, (error, stdout, stderr) => {
      resolve({ code: error ? (error.code ?? 1) : 0, stdout, stderr });
    });
  });
}

/** Write evidence (re-sealed with a fresh digest unless told not to) and replay it. */
async function replay(evidence, { reseal = true, text } = {}) {
  const folder = sandbox();
  if (reseal) {
    const { sha256, ...body } = evidence;
    evidence = { ...body, sha256: await digest(body) };
  }
  writeFileSync(join(folder, 'evidence.json'), text ?? evidenceJson(evidence));
  return run(process.execPath, ['replay.mjs', 'evidence.json'], folder);
}

const rule = (file, path) => REAL_PATTERNS.find((r) => r.file.includes(file) && r.path.includes(path)).pattern;
const CASES = [
  [raw`^\d+$`, {}],
  [rule('pubspec', 'versionConstraint/oneOf/2'), {}],
  [raw`^[\w\-.]+$`, {}],
  [raw`^CVE-\d{4}-\d{4,7}$`, {}],
  ['abc', {}],
  [raw`^(?=.*[A-Z])(?=.*\d).{8,}$`, {}],
  [raw`\bcaf\u00e9\b`, { ignoreCase: true }],
  [raw`^\w+$`, { multiline: true, mode: 'fullmatch' }],
  [raw`^.$`, { legacy: true }],
  [raw`^\d$`, { ascii: true, dotAll: true, mode: 'match' }],
];

test('exported evidence passes the independent checker in every installed runtime', async () => {
  for (const [pattern, options] of CASES) {
    const evidence = await buildEvidence(runtimeMap(pattern, options));
    assert.ok(evidence.cases.length > 0, `${pattern}: no cases`);
    const result = await replay(evidence, { reseal: false });
    const where = `${pattern} ${JSON.stringify(options)}\n${result.stdout}${result.stderr}`;
    assert.ok([0, 2].includes(result.code), `exit ${result.code}: ${where}`);
    assert.doesNotMatch(result.stdout, /^FAIL/m, where);
    assert.match(result.stdout, /^ran {3}JavaScript/m, where);
    if (LIVE) assert.match(result.stdout, new RegExp(`^ran {3}Python ${VERSION.replace('.', '\\.')}`, 'm'), where);
  }
});

test('the exported node:test and unittest files pass, and are plain ASCII', async () => {
  for (const [pattern, options] of CASES) {
    const folder = sandbox();
    const files = await evidenceFiles(runtimeMap(pattern, options));
    for (const [name, text] of Object.entries(files)) {
      assert.match(text, /^[\x20-\x7e\n]*$/, `${name} for ${pattern} is not plain ASCII`);
      writeFileSync(join(folder, name), text);
    }
    const js = await run(process.execPath, ['--test', 'regex.test.mjs'], folder);
    assert.equal(js.code, 0, `${pattern}: ${js.stdout}`);
    if (LIVE) {
      const [install] = findPythons(VERSION);
      const py = await run(install.command, [...install.args, 'test_regex.py'], folder);
      assert.equal(py.code, 0, `${pattern}: ${py.stderr}`);
      assert.match(py.stderr, /^OK/m);
    }
  }
});

test('a flipped answer fails, naming the exact cell', async () => {
  const evidence = await buildEvidence(runtimeMap(raw`^\d+$`));
  const flipped = structuredClone(evidence);
  flipped.cases[2].expect.javascript = !flipped.cases[2].expect.javascript;
  const result = await replay(flipped);
  assert.equal(result.code, 1, result.stdout);
  const line = /^FAIL {2}JavaScript on case 3, input U\+0660: file says match, real JavaScript gives no match$/m;
  assert.match(result.stdout, line);

  // The exported JavaScript test fails the same way.
  const folder = sandbox();
  const files = await evidenceFiles(runtimeMap(raw`^\d+$`));
  writeFileSync(join(folder, 'regex.test.mjs'), files['regex.test.mjs'].replace('[[0x660], false]', '[[0x660], true]'));
  assert.notEqual((await run(process.execPath, ['--test', 'regex.test.mjs'], folder)).code, 0);
});

test('a changed pattern fails, even with a fresh digest', async () => {
  const evidence = await buildEvidence(runtimeMap(raw`^\d+$`));
  const result = await replay({ ...evidence, pattern: '^.+$' });
  assert.equal(result.code, 1, result.stdout);
  assert.match(result.stdout, /^FAIL {2}JavaScript on case 1/m);
});

test('a hand edit without a fresh digest is caught before anything runs', async () => {
  const evidence = await buildEvidence(runtimeMap(raw`^\d+$`));
  const edited = structuredClone(evidence);
  edited.cases[0].expect['3.15'] = false;
  const result = await replay(edited, { reseal: false });
  assert.equal(result.code, 1);
  assert.match(result.stdout, /edited after it was made/);
  assert.doesNotMatch(result.stdout, /^ran/m);
});

test('a runtime that is not installed is "not run", never a pass', async () => {
  const evidence = await buildEvidence(runtimeMap(raw`^\d+$`));
  const extra = structuredClone(evidence);
  extra.runtimes.push('3.99');
  extra.cases.forEach((c) => (c.expect['3.99'] = c.expect['3.15']));
  const result = await replay(extra);
  assert.equal(result.code, 2, result.stdout);
  assert.match(result.stdout, /^SKIP {2}Python 3\.99: not installed here; 3 cells not run$/m);
});

test('an empty case list, and broken files, fail with a clear message', async () => {
  const evidence = await buildEvidence(runtimeMap(raw`^\d+$`));
  const broken = [
    [{ ...evidence, cases: [] }, /no cases: an empty test proves nothing/],
    [{ ...evidence, format: 'something-else' }, /format is "something-else"/],
    [{ ...evidence, runtimes: ['ruby'] }, /unknown runtime "ruby"/],
    [
      { ...evidence, cases: [{ input: [0x110000], expect: evidence.cases[0].expect }] },
      /input must be a list of Unicode scalar values/,
    ],
    [
      { ...evidence, cases: [{ input: [0xd800], expect: evidence.cases[0].expect }] },
      /input must be a list of Unicode scalar values \(no lone surrogates\)/,
    ],
    [{ ...evidence, cases: [{ input: [0x30], expect: { javascript: true } }] }, /no answer for 3\.12/],
    [{ ...evidence, python: { ...evidence.python, function: 'eval' } }, /python\.function must be/],
    [{ ...evidence, python: { ...evidence.python, flags: ['__import__'] } }, /python\.flags must name re flags/],
  ];
  for (const [bad, message] of broken) {
    const result = await replay(bad);
    assert.equal(result.code, 1, result.stdout);
    assert.match(result.stdout, message);
  }
  for (const text of ['', '{', '[]', 'null', '"x"']) {
    const result = await replay(evidence, { text });
    assert.equal(result.code, 1, `${JSON.stringify(text)}: ${result.stdout}`);
    assert.match(result.stdout, /^FAIL/m);
  }
  const folder = sandbox();
  const missing = await run(process.execPath, ['replay.mjs', 'nothing.json'], folder);
  assert.equal(missing.code, 1);
  assert.match(missing.stdout, /no such file/);
});

test('the checker uses only Node built-ins: nothing from this project', () => {
  const source = readFileSync(REPLAY, 'utf8');
  const imports = [...source.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
  assert.ok(imports.length > 0);
  for (const name of imports) assert.match(name, /^node:/, `replay.mjs imports ${name}`);
  assert.doesNotMatch(source, /import\(/);
});

test('--tests on the command line writes the three files, or nothing with a reason', async () => {
  const folder = sandbox();
  const out = join(folder, 'out');
  const written = await run(process.execPath, [CLI, '--no-live', '--tests', out, raw`^\d+$`], folder);
  assert.equal(written.code, 1, written.stderr); // DIFFERENT, as usual for this pattern
  for (const name of ['evidence.json', 'test_regex.py', 'regex.test.mjs']) assert.ok(existsSync(join(out, name)), name);
  assert.match(written.stdout, /^tests written {2}/m);

  const refusedFolder = join(folder, 'refused');
  const refused = await run(process.execPath, [CLI, '--no-live', '--tests', refusedFolder, '(?<=\\bab)c'], folder);
  const feature = 'lookbehind with an anchor or lookaround inside';
  const lead = 'No tests to write: the pattern uses a feature the comparison does not cover';
  const why = new RegExp(`${lead} \\(${feature}\\)\\.`);
  assert.match(refused.stdout, why);
  assert.ok(!existsSync(refusedFolder));
  const empty = await run(process.execPath, [CLI, '--no-live', '--tests', ' ', 'a'], folder);
  assert.equal(empty.code, 3);
  assert.match(empty.stderr + empty.stdout, /Give a folder after --tests/);
});
