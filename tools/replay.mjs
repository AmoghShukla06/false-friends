#!/usr/bin/env node
// Replays an evidence.json file in the real runtimes, sharing no code with
// False Friends: only Node's own modules, plus a few lines of Python run in
// each installed Python. Copy this file and an evidence.json anywhere and run:
//
//   node replay.mjs evidence.json
//
// Every cell (input by runtime) is run for real and compared with the answer
// the file says that runtime gives.
//
// Exit codes:
//   0  every cell was run, and every answer matched
//   1  a cell disagreed, or the file is unusable, edited by hand, or has no cases
//   2  no cell disagreed, but some runtime is not installed here, so some cells
//      were not run: a runtime that is missing never counts as a pass

import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import vm from 'node:vm';

const FORMAT = 'false-friends-evidence/1';
const PYTHON_FUNCTIONS = new Set(['search', 'match', 'fullmatch']);
const PYTHON_FLAGS = new Set(['IGNORECASE', 'MULTILINE', 'DOTALL', 'ASCII']);
const MAX_CASES = 10000;

class Unusable extends Error {}

function main(argv) {
  if (argv.length !== 1 || argv[0] === '--help') {
    console.log('Usage: node replay.mjs evidence.json');
    return argv[0] === '--help' ? 0 : 1;
  }
  let evidence;
  try {
    evidence = load(argv[0]);
  } catch (error) {
    if (!(error instanceof Unusable)) throw error;
    console.log(`FAIL  ${error.message}`);
    return 1;
  }

  const inputs = evidence.cases.map((c) => String.fromCodePoint(...c.input));
  let failed = 0;
  let missing = 0;
  let passed = 0;
  console.log(`pattern  ${JSON.stringify(evidence.pattern)}`);
  for (const runtime of evidence.runtimes) {
    const run = runtime === 'javascript' ? runJavaScript(evidence, inputs) : runPython(runtime, evidence, inputs);
    if (run.unavailable) {
      missing += inputs.length;
      console.log(`SKIP  ${label(runtime)}: ${run.unavailable}; ${inputs.length} cells not run`);
      continue;
    }
    evidence.cases.forEach((c, i) => {
      const expected = c.expect[runtime];
      if (run.answers[i] === expected) {
        passed++;
        return;
      }
      failed++;
      const word = (answer) => (typeof answer === 'boolean' ? (answer ? 'match' : 'no match') : String(answer));
      const where = `${label(runtime)} on case ${i + 1}, input ${show(c.input)}`;
      console.log(`FAIL  ${where}: file says ${word(expected)}, real ${label(runtime)} gives ${word(run.answers[i])}`);
    });
    console.log(`ran   ${label(runtime)} (${run.version})`);
  }

  const total = inputs.length * evidence.runtimes.length;
  console.log(`${passed} of ${total} cells matched, ${failed} disagreed, ${missing} not run`);
  if (failed) return 1;
  return missing ? 2 : 0;
}

/** Read and check the file: its shape, and that its digest still matches. */
function load(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    throw new Unusable(`cannot read ${path}: ${error.code === 'ENOENT' ? 'no such file' : error.message}`);
  }
  let evidence;
  try {
    evidence = JSON.parse(text);
  } catch (error) {
    throw new Unusable(`${path} is not valid JSON: ${error.message}`);
  }
  const fail = (why) => {
    throw new Unusable(`${path}: ${why}`);
  };
  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) fail('not an evidence file');
  if (evidence.format !== FORMAT) {
    fail(`format is ${JSON.stringify(evidence.format)}, expected ${JSON.stringify(FORMAT)}`);
  }
  if (typeof evidence.pattern !== 'string') fail('pattern is not a string');
  if (typeof evidence.javascript?.flags !== 'string' || !/^[dgimsuvy]*$/.test(evidence.javascript.flags)) {
    fail('javascript.flags is missing or not regex flags');
  }
  if (!PYTHON_FUNCTIONS.has(evidence.python?.function)) fail('python.function must be search, match or fullmatch');
  if (!Array.isArray(evidence.python.flags) || !evidence.python.flags.every((f) => PYTHON_FLAGS.has(f))) {
    fail('python.flags must name re flags');
  }
  if (!Array.isArray(evidence.runtimes) || evidence.runtimes.length === 0) fail('no runtimes listed');
  for (const r of evidence.runtimes) {
    if (r !== 'javascript' && !/^3\.\d{1,2}$/.test(r)) fail(`unknown runtime ${JSON.stringify(r)}`);
  }
  if (!Array.isArray(evidence.cases) || evidence.cases.length === 0) fail('no cases: an empty test proves nothing');
  if (evidence.cases.length > MAX_CASES) fail(`more than ${MAX_CASES} cases`);
  evidence.cases.forEach((c, i) => {
    // Unicode scalar values only: a lone surrogate is not a character either language can be given.
    const codePoint = (n) => Number.isInteger(n) && n >= 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff);
    if (!Array.isArray(c?.input) || !c.input.every(codePoint)) {
      fail(`case ${i + 1}: input must be a list of Unicode scalar values (no lone surrogates)`);
    }
    for (const r of evidence.runtimes) {
      if (typeof c.expect?.[r] !== 'boolean') fail(`case ${i + 1}: no answer for ${r}`);
    }
  });
  const { sha256, ...body } = evidence;
  const actual = createHash('sha256').update(canonical(body)).digest('hex');
  if (sha256 !== actual) fail('the contents do not match its sha256, so it was edited after it was made');
  return evidence;
}

// The same key order the maker used: every object's keys sorted.
function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Node's own RegExp, in a separate context with a time limit. */
function runJavaScript(evidence, inputs) {
  const context = vm.createContext({ pattern: evidence.pattern, flags: evidence.javascript.flags, inputs });
  try {
    const code = 'const r = new RegExp(pattern, flags); inputs.map((s) => r.test(s))';
    const answers = vm.runInContext(code, context, { timeout: 10000 });
    return { answers: Array.from(answers), version: `Node ${process.versions.node}` };
  } catch (error) {
    return { answers: inputs.map(() => `an error: ${error.message}`), version: `Node ${process.versions.node}` };
  }
}

const PYTHON = `
import json, re, sys
job = json.loads(sys.stdin.read())
flags = 0
for name in job["flags"]:
    flags |= getattr(re, name)
try:
    regex = re.compile(job["pattern"], flags)
    find = getattr(regex, job["function"])
    answers = [find("".join(map(chr, codes))) is not None for codes in job["inputs"]]
except Exception as error:
    answers = ["an error: %s" % error] * len(job["inputs"])
print(json.dumps({"version": sys.version.split()[0], "answers": answers}))
`;

/** One Python version, found the usual ways, run once for all inputs. */
function runPython(version, evidence, inputs) {
  const job = JSON.stringify({
    pattern: evidence.pattern,
    flags: evidence.python.flags,
    function: evidence.python.function,
    inputs: evidence.cases.map((c) => c.input),
  });
  const commands = [['py', [`-${version}`]], [`python${version}`, []], ['python3', []], ['python', []]];
  for (const [command, args] of commands) {
    const options = { input: job, encoding: 'utf8', timeout: 30000, windowsHide: true };
    const run = spawnSync(command, [...args, '-I', '-c', PYTHON], options);
    if (run.status !== 0 || !run.stdout) continue;
    let reply;
    try {
      reply = JSON.parse(run.stdout);
    } catch {
      continue;
    }
    // python3 or python may be some other version: use it only if it is this one.
    if (reply.version.split('.').slice(0, 2).join('.') !== version) continue;
    return { answers: reply.answers, version: `Python ${reply.version}` };
  }
  return { unavailable: 'not installed here' };
}

const label = (runtime) => (runtime === 'javascript' ? 'JavaScript' : `Python ${runtime}`);
const codePointName = (n) => `U+${n.toString(16).toUpperCase().padStart(4, '0')}`;
const show = (codes) => (codes.length ? codes.map(codePointName).join(' ') : '(empty string)');

process.exitCode = main(process.argv.slice(2));
