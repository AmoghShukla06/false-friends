#!/usr/bin/env node
// Command line: compare one regex in Python and JavaScript.
//
//   node src/cli.js '^\d+$'
//   node src/cli.js --file pattern.txt
//   echo '^\d+$' | node src/cli.js -
//   node src/cli.js --schema my.schema.json
//   node src/cli.js '^\d+$' --fix-candidate '^[0-9]+(?![\s\S])'
//
// Exit codes, so scripts and CI can use the answer:
//   0 SAME   1 DIFFERENT, or only one language loads it   2 NOT SUPPORTED or UNDECIDED
//   3 neither loads it, or the input itself is unusable    4 internal error
//
// This file reads the arguments and runs one command. The answers come from
// src/analyze.js and its neighbours; the wording from src/render-text.js; the
// checks in real engines from src/cli-live.js.

import { parseArgs } from 'node:util';
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { analyze } from './analyze.js';
import { analyzePair } from './pair.js';
import { acrossVersions } from './versions.js';
import { runtimeMap } from './runtimes.js';
import { evidenceFiles, cannotExport } from './evidence.js';
import { scanSchema, SchemaError, SCHEMA_LIMITS } from './schema.js';
import { diffSchemas, schemaDiffExitCode } from './diff-schema.js';
import { availablePythonVersions } from './dialects.js';
import { findPythons } from './engines.js';
import { asciiJson, copyFormats } from './format.js';
import {
  checkPatternLive, unicodeNames, checkVersionsLive, checkRuntimesLive, checkSchemaLive, checkSchemaDiffLive,
  checkTranslationLive, applyTranslationLive, checkPairInJavaScript,
} from './cli-live.js';
import { translate } from './translate.js';
import { judgeCandidate } from './candidate.js';
import { jsFlags } from './options.js';
import { showString } from './format.js';
import {
  renderResult, renderVersions, renderRuntimes, renderSchema, renderSchemaDiff, renderTestsWritten,
  renderCandidate, renderTranslation, SCHEMA_ORDER,
} from './render-text.js';

const USAGE = `false-friends: does this regex mean the same in Python and JavaScript?

Usage
  node src/cli.js [options] <pattern>
  node src/cli.js [options] --file <path>     read the pattern from a file
  node src/cli.js [options] -                 read the pattern from standard input
  node src/cli.js                             ask for a pattern

Options
  --python <version>   Python version to compare: ${availablePythonVersions().join(', ')}
                       (default: the installed Python, if one of these)
  --ignore-case, -i    Python re.I and JavaScript i
  --multiline, -m      Python re.M and JavaScript m
  --dotall, -s         Python re.S and JavaScript s
  --ascii              Python re.ASCII
  --no-u               JavaScript legacy syntax and UTF-16 code units
  --mode <operation>   Python search (default), match or fullmatch
  --versions           also answer for every Python version, and show what
                       changes on each upgrade
  --runtimes           also compare JavaScript and every Python at once, and
                       give the fewest inputs that tell them all apart
  --tests <folder>     write the --runtimes inputs as tests: evidence.json,
                       test_regex.py and regex.test.mjs. Check them in the
                       real runtimes with: node tools/replay.mjs <folder>/evidence.json
  --schema <file>      check every regex in a JSON Schema: each "pattern" value
                       and "patternProperties" key, as validators use them
  --diff-schema <old> <new>
                       find cross-language regressions between two schemas
  --fix-candidate <p>  check your own portable version of the pattern: it must
                       mean the same in both languages and keep JavaScript's
                       meaning (exit 0 accepted, 1 refused, 2 unresolved,
                       3 unusable original, 4 engine conflict)
  --js <pattern>       compare two texts of one rule: the pattern argument is
                       read as Python, this one as JavaScript
  --translate <way>    python-to-js or js-to-python: the same meaning in the
                       other language, shown only once it is proved
  --json               print the result as JSON
  --no-live            skip the check in the real engines
  --help               show this help

Python means re.search(pattern, text). JavaScript means new RegExp(pattern, "u").test(text).
In PowerShell or bash, put the pattern in single quotes: '^\\d+$'.
If the pattern starts with "-", put -- before it: node src/cli.js -- '-a'

Exit codes by mode:
  one pattern, --js    0 SAME, 1 DIFFERENT or one loads, 2 NOT SUPPORTED or
                       UNDECIDED, 3 neither loads or bad input, 4 error
  --translate          0 TRANSLATED, 1 REFUSED, 2 NOT SUPPORTED or UNDECIDED,
                       3 bad source or input, 4 contradiction or proof error
  --fix-candidate      0 ACCEPTED, 1 REFUSED, 2 unresolved/unsupported,
                       3 unusable original or input, 4 engine conflict
  --schema             0 all SAME, 1 any DIFFERENT/one-loads, 4 any error,
                       3 any neither-loads, 2 any remaining non-SAME
  --diff-schema        0 no regressions, 1 new disagreement or added diff,
                       2 undecided/unsupported, 3 bad file or added neither-loads,
                       4 engine disagreement or error
  --runtimes           same exit code as the primary pair; inspect grid rows`;

/** @type {import('node:util').ParseArgsOptionsConfig} */
const OPTIONS = {
  python: { type: 'string' },
  'ignore-case': { type: 'boolean', short: 'i' },
  multiline: { type: 'boolean', short: 'm' },
  dotall: { type: 'boolean', short: 's' },
  ascii: { type: 'boolean' },
  'no-u': { type: 'boolean' },
  mode: { type: 'string', default: 'search' },
  versions: { type: 'boolean', default: false },
  runtimes: { type: 'boolean', default: false },
  tests: { type: 'string' },
  schema: { type: 'string' },
  'diff-schema': { type: 'string' },
  'fix-candidate': { type: 'string' },
  js: { type: 'string' },
  translate: { type: 'string' },
  json: { type: 'boolean', default: false },
  'no-live': { type: 'boolean', default: false },
  file: { type: 'string' },
  help: { type: 'boolean', short: 'h', default: false },
};

const EXIT = { same: 0, different: 1, 'not-supported': 2, undecided: 2, error: 4 };

class InputError extends Error {}

async function main(argv) {
  let options;
  try {
    const parsed = parseArgs({ args: argv, allowPositionals: true, options: OPTIONS });
    options = { ...parsed.values, positionals: parsed.positionals };
  } catch (error) {
    const hint = 'If your pattern starts with "-", put -- before it. Run with --help for usage.';
    throw new InputError(`${/** @type {Error} */ (error).message}\n${hint}`);
  }
  if (options.help) {
    process.stdout.write(USAGE + '\n');
    return 0;
  }
  if (options['diff-schema'] !== undefined) return checkDiffSchema(options);
  return options.schema === undefined ? checkPattern(options) : checkSchema(options);
}

// ---- one pattern ---------------------------------------------------------------

async function checkPattern(options) {
  const { pattern, notes } = await readPattern(options);
  const version = await choosePython(options.python);
  if (!['search', 'match', 'fullmatch'].includes(options.mode)) {
    throw new InputError('Use --mode search, match or fullmatch.');
  }
  if (options.tests !== undefined && !options.tests.trim()) {
    throw new InputError('Give a folder after --tests, such as --tests out.');
  }
  const live = !options['no-live'];
  const config = {
    ignoreCase: options['ignore-case'], multiline: options.multiline, dotAll: options.dotall,
    ascii: options.ascii, legacy: options['no-u'], mode: options.mode,
  };
  if (options.translate !== undefined) return checkTranslate(pattern, options, version, config, notes);
  if (options.js !== undefined) return checkPair(pattern, options, version, config, notes);
  if (options['fix-candidate'] !== undefined) return checkCandidate(pattern, options, version, config, notes);

  let result = analyze(pattern, { python: version.version, ...config });
  result.notes = [...notes, ...(result.notes ?? [])];
  if (options.versions) {
    result.versions = acrossVersions(pattern, config);
    if (live) await checkVersionsLive(pattern, result.versions, config);
  }
  if (options.tests) checkTestsFolder(options.tests);
  if (options.runtimes || options.tests) {
    result.runtimes = runtimeMap(pattern, config);
    if (live) await checkRuntimesLive(pattern, result.runtimes, config);
  }
  /** @type {Awaited<ReturnType<typeof checkPatternLive>> | null} */
  let engines = null;
  if (live) {
    engines = await checkPatternLive(result, version);
    result = engines.result;
  }
  if (options.tests) {
    try {
      await writeTests(result, options.tests);
    } catch (error) {
      engines?.stop(); // live engine workers would otherwise keep the process running
      throw error;
    }
  }

  if (options.json) {
    process.stdout.write(asciiJson(forJson(result), 2) + '\n');
  } else {
    const names = engines?.python && result.verdict === 'different' ? await unicodeNames(engines.python, result) : null;
    const parts = [renderResult(result, names)];
    if (result.versions) parts.push(renderVersions(result.versions));
    if (result.runtimes) parts.push(renderRuntimes(result.runtimes));
    if (result.testsWritten) parts.push(renderTestsWritten(result.testsWritten));
    process.stdout.write(parts.join('\n') + '\n');
  }
  engines?.stop();
  return exitCode(result);
}

// ---- translation -------------------------------------------------------------------

function hasOption(options, name) {
  return OPTIONS[name]?.type === 'boolean' ? Boolean(options[name]) : options[name] !== undefined;
}

const WAYS = new Map([['python-to-js', 'python'], ['js-to-python', 'javascript']]);
const TRANSLATE_EXIT = { translated: 0, refused: 1, 'not-supported': 2, undecided: 2, 'wont-load': 3, error: 4 };

// Exit 0 translated and proved, 1 refused with a string the best attempt gets wrong, 2 a feature
// not supported or a proof that did not finish, 3 the source does not load, 4 the real engines
// contradict the proof.
async function checkTranslate(pattern, options, version, config, notes = []) {
  const from = WAYS.get(options.translate);
  if (!from) throw new InputError('Use --translate python-to-js or --translate js-to-python.');
  const other = ['js', 'fix-candidate', 'versions', 'runtimes', 'tests'].find((o) => hasOption(options, o));
  if (other) throw new InputError(`--translate takes one pattern; it does not go with --${other}.`);
  if (from === 'javascript' && config.mode !== 'search') {
    throw new InputError('--mode is the Python operation, so it goes with python-to-js only.');
  }
  if (from === 'javascript' && config.ascii) {
    throw new InputError('--ascii is a Python flag, so it goes with python-to-js only.');
  }
  if (from === 'python' && config.legacy) {
    throw new InputError('--no-u is JavaScript syntax; it goes with js-to-python.');
  }
  let report = translate(pattern, { from, python: version.version, ...config });
  report.notes = [...notes, ...(report.notes ?? [])];
  if (report.ok && !options['no-live']) {
    const live = await checkTranslationLive(report, version);
    report = applyTranslationLive(report, live);
  }
  if (options.json) process.stdout.write(asciiJson(report, 2) + '\n');
  else process.stdout.write(renderTranslation(report) + '\n');
  return TRANSLATE_EXIT[report.verdict] ?? 4;
}

// ---- two texts of one rule -------------------------------------------------------

// The pattern argument is the Python text and --js the JavaScript text. The exit codes are those
// of one pattern.
async function checkPair(pattern, options, version, config, notes = []) {
  const other = ['fix-candidate', 'versions', 'runtimes', 'tests'].find((o) => hasOption(options, o));
  if (other) throw new InputError(`--js compares two texts; it does not go with --${other}.`);
  let result = analyzePair(pattern, options.js, { python: version.version, ...config });
  result.notes = [...notes, ...(result.notes ?? [])];
  /** @type {Awaited<ReturnType<typeof checkPatternLive>> | null} */
  let engines = null;
  if (!options['no-live']) {
    engines = await checkPatternLive(result, version);
    result = engines.result;
  }
  if (options.json) {
    process.stdout.write(asciiJson(forJson(result), 2) + '\n');
  } else {
    const names = engines?.python && result.verdict === 'different' ? await unicodeNames(engines.python, result) : null;
    process.stdout.write(renderResult(result, names) + '\n');
  }
  engines?.stop();
  return exitCode(result);
}

// Refuses a --tests path that can never be a folder, before any engine starts: an existing file, or
// a path that runs through a file.
function checkTestsFolder(folderName) {
  let path = resolve(folderName);
  for (;;) {
    /** @type {import('node:fs').Stats | null} */
    let stats = null;
    try {
      stats = statSync(path);
    } catch (error) {
      if (/** @type {NodeJS.ErrnoException} */ (error).code !== 'ENOENT') {
        throw new InputError(`Cannot write the tests to ${folderName}: ${fileProblem(error)}`);
      }
    }
    if (stats) {
      if (stats.isDirectory()) return;
      const problem = path === resolve(folderName) ? { code: 'EEXIST' } : { code: 'ENOTDIR' };
      throw new InputError(`Cannot write the tests to ${folderName}: ${fileProblem(problem)}`);
    }
    const parent = dirname(path);
    if (parent === path) return;
    path = parent;
  }
}

// The --runtimes inputs as three test files, or a note saying why there are none.
async function writeTests(result, folderName) {
  const problem = cannotExport(result.runtimes);
  if (problem) {
    result.notes.push(problem);
    return;
  }
  const folder = resolve(folderName);
  const cannotWrite = (error) => new InputError(`Cannot write the tests to ${folderName}: ${fileProblem(error)}`);
  // The folder first, so a bad path is refused before any engine runs.
  try {
    mkdirSync(folder, { recursive: true });
  } catch (error) {
    throw cannotWrite(error);
  }
  const files = await evidenceFiles(result.runtimes);
  try {
    for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  } catch (error) {
    throw cannotWrite(error);
  }
  result.testsWritten = Object.keys(files).map((name) => join(folder, name));
}

function forJson(result) {
  const out = { ...result };
  if (out.samples) {
    out.samplesChecked = out.live?.checked ?? 0;
    delete out.samples;
  }
  if (out.fix) {
    const { samples, ...fix } = out.fix;
    out.fix = { ...fix, copy: copyFormats(fix.pattern, result.options) };
  }
  return out;
}

function exitCode(result) {
  if (result.verdict === 'wont-load') {
    if (result.pythonLoads || result.javascriptLoads) return 1;
    return result.pythonLoads === false ? 3 : 2; // null: Python's answer is not known
  }
  return EXIT[result.verdict] ?? 4;
}

// ---- whole schemas -------------------------------------------------------------

const PATTERN_ONLY = [
  'ignore-case', 'multiline', 'dotall', 'ascii', 'no-u', 'runtimes', 'versions', 'fix-candidate', 'js', 'translate',
];

async function checkSchema(options) {
  if (options.positionals.length || options.file) {
    throw new InputError('Give --schema on its own, not with a pattern or --file.');
  }
  if (PATTERN_ONLY.some((o) => hasOption(options, o)) || options.mode !== 'search' || hasOption(options, 'tests')) {
    throw new InputError('A JSON Schema fixes how its patterns are used: re.search(pattern, text) against '
      + 'new RegExp(pattern, "u").test(text). Only --python, --json and --no-live go with --schema.');
  }
  const text = decode(readBytes(options.schema, SCHEMA_LIMITS.bytes), options.schema);
  const version = await choosePython(options.python);
  let report;
  try {
    report = scanSchema(text, { python: version.version });
  } catch (error) {
    if (error instanceof SchemaError) throw new InputError(`${options.schema}: ${error.message}`);
    throw error;
  }
  report.rows.sort((a, b) => SCHEMA_ORDER.indexOf(a.result.verdict) - SCHEMA_ORDER.indexOf(b.result.verdict));
  if (!options['no-live']) await checkSchemaLive(report, version);

  if (options.json) {
    const rows = report.rows.map(({ pattern, paths, result, live }) => ({
      pattern, paths, ...pick(result), ...(live ? { live } : {}),
    }));
    const { patterns, distinct, counts, problems } = report;
    const out = { schema: options.schema, python: version.version, patterns, distinct, counts, problems, rows };
    process.stdout.write(asciiJson(out, 2) + '\n');
  } else {
    process.stdout.write(renderSchema(options.schema, version.version, report) + '\n');
  }
  if (report.rows.some((r) => r.live && !r.live.agrees)) return 4;
  return schemaExitCode(report.rows.map((r) => r.result), report.problems);
}

async function checkDiffSchema(options) {
  const other = ['schema', 'js', 'translate', 'fix-candidate', 'versions', 'runtimes', 'tests', 'file']
    .find((o) => hasOption(options, o));
  if (other) throw new InputError(`--diff-schema takes two schema files; it does not go with --${other}.`);
  if (options.positionals.length !== 1 || !options['diff-schema'].trim() || !options.positionals[0].trim()) {
    throw new InputError('Use --diff-schema <old.json> <new.json>.');
  }
  const oldFile = options['diff-schema'];
  const newFile = options.positionals[0];
  const oldText = decode(readBytes(oldFile, SCHEMA_LIMITS.bytes), oldFile);
  const newText = decode(readBytes(newFile, SCHEMA_LIMITS.bytes), newFile);
  const version = await choosePython(options.python);
  let report;
  try {
    report = diffSchemas(oldText, newText, { python: version.version });
  } catch (error) {
    if (error instanceof SchemaError) throw new InputError(error.message);
    throw error;
  }
  if (!options['no-live']) await checkSchemaDiffLive(report, version);
  if (options.json) {
    process.stdout.write(asciiJson({ old: oldFile, new: newFile, ...report }, 2) + '\n');
  } else {
    process.stdout.write(renderSchemaDiff(oldFile, newFile, report) + '\n');
  }
  if (report.entries.some((e) => e.live && !e.live.agrees)) return 4;
  return schemaDiffExitCode(report);
}

const SCHEMA_FIELDS = ['verdict', 'witness', 'matchedBy', 'reason', 'proof', 'pythonLoads', 'javascriptLoads',
  'pythonError', 'javascriptError', 'feature'];

function pick(result) {
  const out = Object.fromEntries(SCHEMA_FIELDS.filter((k) => result[k] !== undefined).map((k) => [k, result[k]]));
  if (result.fix?.pattern) out.fix = result.fix.pattern;
  return out;
}

// The worst answer decides: a difference, then an internal error, then a regex
// that could not be decided.
// A schema passes (0) only if every rule means the same in both languages. A rule neither engine can
// load is broken, not portable, so it fails the run with 3, the single-pattern code for "both reject it".
function schemaExitCode(results, problems = []) {
  const loadsInOne = (r) => r.verdict === 'wont-load' && (r.pythonLoads || r.javascriptLoads);
  if (results.some((r) => r.verdict === 'different' || loadsInOne(r))) return 1;
  if (results.some((r) => r.verdict === 'error')) return 4;
  if (problems.length > 0 || results.some((r) => r.verdict === 'wont-load')) return 3;
  return results.some((r) => r.verdict !== 'same') ? 2 : 0;
}

// ---- your own fix ----------------------------------------------------------------

// Exit 0 if the candidate passes both proofs, 1 if a proof fails, 2 if a proof did not finish or a
// pattern uses a feature not supported yet (the original or the candidate), 3 if there is nothing
// to prove (JavaScript cannot load the original), 4 if a real engine
// contradicts the calculation.
async function checkCandidate(pattern, options, version, config, notes = []) {
  if (['versions', 'runtimes', 'tests'].some((o) => hasOption(options, o))) {
    throw new InputError('--fix-candidate goes with one pattern, not with --versions, --runtimes or --tests.');
  }
  const report = judgeCandidate(pattern, options['fix-candidate'], { python: version.version, config });
  report.notes = [...notes, ...(report.notes ?? [])];
  if (!options['no-live'] && report.proofs) report.live = await candidateLive(report, version, config);
  if (options.json) process.stdout.write(asciiJson(report, 2) + '\n');
  else process.stdout.write(renderCandidate(report) + '\n');
  if (report.live?.disagree) return 4;
  if (report.undecidable) return 2;
  if (report.refusal) return 3;
  if (report.ok) return 0;
  return report.undecided ? 2 : 1;
}

// The strings behind each proof, run in the real engines: the original and the candidate in
// JavaScript on proof 2's string, and the candidate in both languages as for any pattern.
async function candidateLive(report, version, config) {
  const lines = [];
  const unchanged = report.proofs.javascriptUnchanged;
  if (unchanged.verdict === 'different') {
    const { original: before, candidate: after } = await checkPairInJavaScript(
      report.original, report.candidate, unchanged.witness, jsFlags(config),
    );
    lines.push(`JavaScript on ${showString(unchanged.witness)}: original ${before}, candidate ${after}`);
  }
  const analysis = analyze(report.candidate, { ...config, python: version.version, explain: false });
  if (analysis.verdict !== 'same' && analysis.verdict !== 'different') return { lines };
  const engines = await checkPatternLive(analysis, version);
  engines.stop();
  const { live } = engines.result;
  const disagree = engines.result.verdict === 'error';
  if (disagree) lines.push(`THE ENGINES DISAGREE WITH THE CALCULATION: ${engines.result.error}`);
  else if (analysis.verdict === 'different' && live.javascriptResults) {
    const said = (answer) => (answer ? 'match' : 'no match');
    const python = live.pythonResults ? said(live.pythonResults[0]) : 'not run';
    lines.push(`candidate on ${showString(analysis.witness)}: JavaScript ${said(live.javascriptResults[0])},`
      + ` Python ${python}`);
  } else if (live.checked) {
    lines.push(`candidate on ${live.checked} strings built from it: `
      + (live.samplesAgree ? 'both engines agree' : 'checked in JavaScript only'));
  }
  return { lines, notes: live.notes, engines: [live.python, live.javascript].filter(Boolean).join(', '), disagree };
}

// ---- reading input -------------------------------------------------------------

async function readPattern(options) {
  const notes = [];
  const positionals = options.positionals;
  if (options.file !== undefined) {
    if (positionals.length) throw new InputError('Give a pattern or --file, not both.');
    return stripFinalNewline(decode(readBytes(options.file, MAX_PATTERN_FILE), options.file), notes);
  }
  if (positionals.length > 1) {
    throw new InputError(`Expected one pattern but got ${positionals.length}. Put the whole pattern in single quotes.`);
  }
  if (positionals.length === 1 && positionals[0] !== '-') return { pattern: positionals[0], notes };
  if (positionals[0] === '-' || !process.stdin.isTTY) {
    const chunks = [];
    let total = 0;
    for await (const chunk of process.stdin) {
      total += chunk.length;
      if (total > MAX_PATTERN_FILE) {
        throw new InputError(`standard input is more than ${MAX_PATTERN_FILE.toLocaleString('en-US')} bytes;`
          + ` the limit is ${MAX_PATTERN_FILE.toLocaleString('en-US')}.`);
      }
      chunks.push(chunk);
    }
    return stripFinalNewline(decode(Buffer.concat(chunks), 'standard input'), notes);
  }
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  const answer = await new Promise((done) => rl.question('Pattern to compare: ', done));
  rl.close();
  return { pattern: answer, notes };
}

// A pattern is at most 4,096 characters, so a pattern file over 64 KiB is never needed.
const MAX_PATTERN_FILE = 64 * 1024;

// Checks the size before reading, so a huge file is refused without being loaded.
function readBytes(path, maxBytes) {
  try {
    const size = statSync(path).size;
    if (size > maxBytes) throw new InputError(`${path} is ${size.toLocaleString('en-US')} bytes; the limit is `
      + `${maxBytes.toLocaleString('en-US')}.`);
    return readFileSync(path);
  } catch (error) {
    if (error instanceof InputError) throw error;
    throw new InputError(`Cannot read ${path}: ${fileProblem(error)}`);
  }
}

// One plain sentence for the file errors people meet, the system's own words for the rest.
function fileProblem(error) {
  const words = {
    ENOENT: 'no such file or folder',
    EEXIST: 'a file with that name is already there',
    ENOTDIR: 'part of that path is a file, not a folder',
    EISDIR: 'that is a folder, not a file',
    EACCES: 'permission denied',
    EPERM: 'permission denied',
  };
  return words[error.code] ?? error.message;
}

// Text editors and `echo` add one newline at the end of a file or pipe. It is
// almost never meant as part of the pattern, so drop exactly one and say so.
function stripFinalNewline(text, notes) {
  const match = /\r?\n$/.exec(text);
  if (!match) return { pattern: text, notes };
  notes.push('One newline at the end of the input was removed. To match a newline, write \\n in the pattern.');
  return { pattern: text.slice(0, -match[0].length), notes };
}

function decode(bytes, source) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new InputError(`${source} is not valid UTF-8 text.`);
  }
}

async function choosePython(requested) {
  const known = availablePythonVersions();
  if (requested !== undefined) {
    if (!known.includes(requested)) {
      throw new InputError(`Python ${requested} is not supported. Choose one of: ${known.join(', ')}.`);
    }
    const [install] = findPythons(requested);
    return { version: requested, install };
  }
  const install = findPythons().find((found) => known.includes(found.minor));
  return { version: install ? install.minor : known[0], install };
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    if (error instanceof InputError) {
      process.stderr.write(`false-friends: ${error.message}\n`);
      process.exitCode = 3;
    } else {
      const detail = error.stack ?? error;
      process.stderr.write(`false-friends: internal error: ${detail}\nPlease report this with the pattern you used.\n`);
      process.exitCode = 4;
    }
  },
);
