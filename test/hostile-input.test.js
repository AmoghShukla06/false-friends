// Test 5: hostile input. Empty, malformed, huge and ambiguous input, the brief's
// four words, each give a clear message and a documented exit code, never a crash.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/analyze.js';
import { compareMachines } from '../src/compare.js';
import { parse } from '../src/parse.js';
import { python, javascript } from '../src/dialects.js';
import { Alphabet, Machine, setsOf, buildMachine } from '../src/machine.js';
import { checkPairInJavaScript } from '../src/cli-live.js';

const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const raw = String.raw;

/** Run the CLI; resolves with its exit code and output, never rejects. */
function cli(args, { input, timeout = 30000 } = {}) {
  return new Promise((resolve) => {
    const options = { encoding: 'utf8', timeout, maxBuffer: 1 << 24 };
    const child = execFile(process.execPath, [CLI, ...args], options, (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stdout, stderr, killed: error?.killed });
    });
    if (input !== undefined) child.stdin.end(input);
    else child.stdin.end();
  });
}

function assertNoCrash(run, label) {
  assert.ok(!run.killed, `${label}: timed out`);
  const crashed = /internal error|TypeError|RangeError|at file:/.test(run.stderr + run.stdout);
  assert.ok(!crashed, `${label} crashed:\n${run.stderr}${run.stdout}`);
  assert.ok([0, 1, 2, 3].includes(run.code), `${label}: exit code ${run.code}\n${run.stderr}`);
}

const nested = (depth) => '('.repeat(depth) + 'a' + ')'.repeat(depth);

// [label, CLI arguments, stdin, expected exit code, text the output must contain]
const CASES = [
  // Empty
  ['empty pattern', ['--', ''], undefined, 0, 'empty'],
  ['only spaces', ['--', '   '], undefined, 0, 'only spaces'],
  ['empty group', ['()'], undefined, 0, 'SAME'],
  ['empty alternative', ['a|'], undefined, 0, 'SAME'],
  ['empty standard input', ['-'], '', 0, 'empty'],
  // Malformed
  ['unclosed class', ['['], undefined, 3, "WON'T LOAD"],
  ['unclosed group', ['('], undefined, 3, "WON'T LOAD"],
  ['double repeat', ['a**'], undefined, 3, 'multiple repeat'],
  ['trailing backslash', ['a\\'], undefined, 3, "WON'T LOAD"],
  ['invalid UTF-8', ['-'], Buffer.from([0x61, 0xff, 0xfe]), 3, 'not valid UTF-8'],
  ['null byte', ['-'], 'a' + String.fromCharCode(0) + 'b', 0, 'SAME'],
  ['unknown option', ['--frobnicate', 'a'], undefined, 3, '--help'],
  ['two patterns', ['a', 'b'], undefined, 3, 'single quotes'],
  ['unknown Python version', ['--python', '2.7', 'a'], undefined, 3, 'not supported'],
  ['missing file', ['--file', 'no/such/file.txt'], undefined, 3, 'no such file'],
  ['a folder given as --file', ['--file', 'src'], undefined, 3, 'that is a folder, not a file'],
  ['--tests onto an existing file', ['--tests', 'package.json', '^[0-9]+$'], undefined, 3, 'already there'],
  ['--tests through a file', ['--tests', 'package.json/out', '^[0-9]+$'], undefined, 3, 'part of that path is a file'],
  // Huge
  ['5,000 characters', ['-'], 'a'.repeat(5000), 2, 'longer than 4,096'],
  ['100,000 characters', ['-'], 'a'.repeat(100000), 3, 'limit is 65,536'],
  // Real Python gives up with a RecursionError, so live it is WON'T LOAD;
  // without Python the tool stops at its nesting limit and says UNDECIDED.
  ['10,000 nested groups', ['-'], nested(10000), null, ["WON'T LOAD", 'UNDECIDED']],
  ['enormous repeat', ['a{999999999}'], undefined, 2, 'repeat count'],
  // Ambiguous
  ['regex literal with slashes', ['-'], raw`/^\d+$/`, null, 'regex literal'],
  ['literal with flags', ['-'], '/x/i', null, 'flags'],
  ['pasted newline in an argument', ['a\n'], undefined, null, 'ends with a newline'],
  ['newline from a pipe is removed', ['-'], 'abc\n', 0, 'newline at the end of the input was removed'],
  ['catastrophic backtracking', [raw`(a+)+$`], undefined, 1, 'DIFFERENT'],
];

for (const [label, args, input, code, expected] of CASES) {
  test(`hostile input: ${label}`, async () => {
    const run = await cli(args, { input });
    assertNoCrash(run, label);
    if (code !== null) assert.equal(run.code, code, `${label}: exit code\n${run.stdout}${run.stderr}`);
    const output = run.stdout + run.stderr;
    const options = [expected].flat();
    assert.ok(options.some((e) => output.includes(e)), `${label}: expected "${options.join('" or "')}" in\n${output}`);
    assert.ok(output.length < 5000, `${label}: output is too long to read`);
  });
}

test('hostile input: --file reads the pattern and drops one final newline', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'false-friends-'));
  try {
    const file = join(dir, 'pattern.txt');
    writeFileSync(file, raw`^\d+$` + '\r\n');
    const run = await cli(['--file', file]);
    assertNoCrash(run, '--file');
    assert.equal(run.code, 1);
    assert.match(run.stdout, /DIFFERENT/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('hostile input: --json prints parseable ASCII JSON', async () => {
  const run = await cli(['--json', raw`^\w+$`]);
  assertNoCrash(run, '--json');
  for (const c of run.stdout) assert.ok(c.charCodeAt(0) < 0x80, 'non-ASCII in JSON output');
  const result = JSON.parse(run.stdout);
  assert.equal(result.verdict, 'different');
  assert.equal(result.witness.codePointAt(0), 0xaa);
});

test('hostile input: --versions on the command line, text and JSON', async () => {
  const json = await cli(['--versions', '--no-live', '--json', raw`^\d+$`]);
  assertNoCrash(json, '--versions --json');
  const report = JSON.parse(json.stdout).versions;
  const changes = report.changes.map((c) => `${c.from}>${c.to} ${c.verdict}`);
  assert.deepEqual(changes, ['3.12>3.13 same', '3.13>3.14 different', '3.14>3.15 different']);
  const text = await cli(['--versions', '--no-live', raw`^\d+$`]);
  assertNoCrash(text, '--versions');
  assert.match(text.stdout, /every version  Python 3\.12 \(Unicode 15\.0\)  DIFFERENT/);
  assert.match(text.stdout, /3\.13 to 3\.14: changes\. .*U\+10D40.* matches only in 3\.14/);
  for (const bad of ['(', '(?<=a)b', 'a'.repeat(5000)]) {
    assertNoCrash(await cli(['--versions', '--no-live', bad]), `--versions ${bad.slice(0, 10)}`);
  }
});

test('hostile input: --runtimes on the command line, text and JSON', async () => {
  const json = await cli(['--runtimes', '--no-live', '--json', raw`^\d+$`]);
  assertNoCrash(json, '--runtimes --json');
  const report = JSON.parse(json.stdout).runtimes;
  assert.equal(report.status, 'complete');
  const rows = report.tests.map((i) => report.behaviours[i].answers.map(Number).join(''));
  assert.deepEqual(rows, ['00001', '00011', '01111']);
  const text = await cli(['--runtimes', '--no-live', raw`^\d+$`]);
  assertNoCrash(text, '--runtimes');
  const summary = /every runtime  3 inputs tell apart all 9 pairs of runtimes that differ \(of 10\); no fewer can/;
  assert.match(text.stdout, summary);
  assert.match(text.stdout, /same always    3\.12 = 3\.13/);
  const refused = await cli(['--runtimes', '--no-live', '(?<=\\bab)c']);
  assert.match(refused.stdout, /every runtime  NOT SUPPORTED: lookbehind with an anchor or lookaround inside/);
  for (const bad of ['(', '\\', '[', 'a'.repeat(5000), '']) {
    assertNoCrash(await cli(['--runtimes', '--no-live', bad]), `--runtimes ${bad.slice(0, 10)}`);
  }
});

test('hostile input: analyze() never throws, whatever it is given', () => {
  const inputs = [
    undefined, null, 42, {}, [], 'a'.repeat(5000), nested(100),
    raw`\u{110000}`, String.fromCharCode(0xdc00) + 'a',
  ];
  for (const input of inputs) {
    const result = analyze(input);
    assert.ok(['same', 'different', 'wont-load', 'not-supported', 'undecided'].includes(result.verdict), String(input));
  }
});

test('hostile input: a lone surrogate in the pattern is refused by name', () => {
  const lone = String.fromCharCode(0xd800);
  const result = analyze('a' + lone);
  assert.equal(result.verdict, 'not-supported');
  assert.match(result.feature, /surrogate/);
});

test('D05: proof-2 JS replay runs in a killable worker and recovers after a timeout', async () => {
  const stalled = await checkPairInJavaScript(raw`(a+)+$`, 'a', 'a'.repeat(40) + 'b', 'u');
  assert.equal(stalled.original, 'timed out');
  assert.equal(stalled.candidate, 'matches');
  const healthy = await checkPairInJavaScript('a', 'b', 'a', 'u');
  assert.deepEqual(healthy, { original: 'matches', candidate: 'no match' });
});

test('D12: pipe and --file share the 65,536-byte limit and decode split UTF-8 chunks', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ff-bytes-'));
  try {
    const exact = Buffer.alloc(65536, 0x61);
    const over = Buffer.alloc(65537, 0x61);
    const exactFile = join(dir, 'exact.txt');
    const overFile = join(dir, 'over.txt');
    writeFileSync(exactFile, exact);
    writeFileSync(overFile, over);

    const pipeExact = await cli(['--no-live', '-'], { input: exact });
    const fileExact = await cli(['--no-live', '--file', exactFile]);
    assert.equal(pipeExact.code, 2, pipeExact.stderr);
    assert.equal(fileExact.code, 2, fileExact.stderr);
    assert.match(pipeExact.stdout, /longer than 4,096/);
    assert.match(fileExact.stdout, /longer than 4,096/);

    const pipeOver = await cli(['--no-live', '-'], { input: over });
    const fileOver = await cli(['--no-live', '--file', overFile]);
    assert.equal(pipeOver.code, 3, pipeOver.stderr);
    assert.equal(fileOver.code, 3, fileOver.stderr);
    assert.match(pipeOver.stderr, /65,536/);
    assert.match(fileOver.stderr, /65,536/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }

  // Split a 4-byte UTF-8 character across two separate stdin writes.
  const smiley = Buffer.from(String.fromCodePoint(0x1f600), 'utf8');
  const split = await new Promise((resolve) => {
    const child = execFile(process.execPath, [CLI, '--no-live', '-'], { encoding: 'utf8', timeout: 10000 },
      (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr }));
    child.stdin.write(smiley.subarray(0, 2));
    setTimeout(() => child.stdin.end(smiley.subarray(2)), 20);
  });
  assert.equal(split.code, 0, split.stderr);
  assert.match(split.stdout, /^SAME\b/m);
});

test('resource limits: state budget cut-off returns undecided, never same', () => {
  const py = python('3.14');
  const js = javascript();
  const pa = parse('^(a|b)*c$', py).ast;
  const ja = parse('^(a|b)*c$', js).ast;
  const alphabet = new Alphabet([...setsOf(pa, py), ...setsOf(ja, js)]);
  const pm = buildMachine(Machine, pa, py, alphabet);
  const jm = buildMachine(Machine, ja, js, alphabet);
  const cut = compareMachines(pm, jm, { states: 2, work: 64_000_000 });
  assert.equal(cut.verdict, 'undecided');
  assert.match(cut.reason, /states/);
});

test('resource limits: each limit holds at exactly N and refuses N + 1 by name; the next pattern is unaffected', () => {
  const nest = (depth) => '('.repeat(depth) + 'a' + ')'.repeat(depth);
  const edges = [
    ['pattern length', 'a'.repeat(4096), 'a'.repeat(4097), 'the pattern is longer than 4,096 characters'],
    ['repeat count', 'a{1000}', 'a{1001}', 'a repeat count is above 1,000'],
    ['nesting', nest(64), nest(65), 'groups are nested more than 64 deep'],
  ];
  for (const [label, atLimit, overLimit, reason] of edges) {
    assert.equal(analyze(atLimit, { python: '3.14', explain: false }).verdict, 'same', `${label}: at the limit`);
    const over = analyze(overLimit, { python: '3.14', explain: false });
    assert.deepEqual([over.verdict, over.reason], ['undecided', reason], `${label}: one past it`);
    // A refusal leaves nothing behind: the next request gets its full answer.
    const next = analyze('^\\d+$', { python: '3.14', explain: false });
    assert.deepEqual([next.verdict, next.witness, next.matchedBy], ['different', '\u0660', 'python'], label);
  }
});
