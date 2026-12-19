#!/usr/bin/env node
// Command line: compare one regex in Python and JavaScript.
//
//   node src/cli.js '^\d+$'
//   node src/cli.js --file pattern.txt
//   echo '^\d+$' | node src/cli.js -
//
// Exit codes, so scripts and CI can use the answer:
//   0 SAME   1 DIFFERENT, or only one language loads it   2 NOT SUPPORTED or UNDECIDED
//   3 neither loads it, or the input itself is unusable    4 internal error

import { parseArgs } from 'node:util';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { nonDefault, jsFlags, pythonCall, javascriptCall } from './options.js';
import { analyze } from './analyze.js';
import { acrossVersions } from './versions.js';
import { runtimeMap } from './runtimes.js';
import { evidenceFiles, cannotExport } from './evidence.js';
import { scanSchema, SchemaError } from './schema.js';
import { availablePythonVersions, whyOf } from './dialects.js';
import { JavaScriptEngine, PythonEngine, findPythons } from './engines.js';
import { checkLive } from './live.js';
import { showString, asciiJson, codePoints, copyFormats, provedText } from './format.js';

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
  --json               print the result as JSON
  --no-live            skip the check in the real engines
  --help               show this help

Python means re.search(pattern, text). JavaScript means new RegExp(pattern, "u").test(text).
In PowerShell or bash, put the pattern in single quotes: '^\\d+$'.
If the pattern starts with "-", put -- before it: node src/cli.js -- '-a'

Exit codes: 0 SAME, 1 DIFFERENT (or only one language loads it), 2 NOT SUPPORTED or
UNDECIDED, 3 neither language loads it (or the input is unusable), 4 internal error.`;

// Refused for good: no public pattern measured for the plan uses them, and they
// would need a different kind of machine. Everything else refused is planned.
const NEVER_SUPPORTED = new Set(['backreferences', 'lookbehind']);

const EXIT = { same: 0, different: 1, 'not-supported': 2, undecided: 2, error: 4 };

class InputError extends Error {}

async function main(argv) {
  let options;
  try {
    const parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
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
        json: { type: 'boolean', default: false },
        'no-live': { type: 'boolean', default: false },
        file: { type: 'string' },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
    options = { ...parsed.values, positionals: parsed.positionals };
  } catch (error) {
    throw new InputError(`${error.message}\nIf your pattern starts with "-", put -- before it. Run with --help for usage.`);
  }
  if (options.help) {
    process.stdout.write(USAGE + '\n');
    return 0;
  }

  if (options.schema !== undefined) return checkSchema(options);
  const { pattern, notes } = await readPattern(options);
  const version = await choosePython(options.python);
  if (!['search', 'match', 'fullmatch'].includes(options.mode)) throw new InputError('Use --mode search, match or fullmatch.');
  const config = { ignoreCase: options['ignore-case'], multiline: options.multiline, dotAll: options.dotall,
    ascii: options.ascii, legacy: options['no-u'], mode: options.mode };
  let result = analyze(pattern, { python: version.version, ...config });
  result.notes = [...notes, ...(result.notes ?? [])];
  if (options.versions) {
    result.versions = acrossVersions(pattern, config);
    if (!options['no-live']) await checkVersionsLive(pattern, result.versions, config);
  }
  if (options.tests !== undefined && !options.tests.trim()) throw new InputError('Give a folder after --tests, such as --tests out.');
  if (options.runtimes || options.tests) {
    result.runtimes = runtimeMap(pattern, config);
    if (!options['no-live']) await checkRuntimesLive(pattern, result.runtimes, config);
  }

  let python = null;
  let javascript = null;
  if (!options['no-live']) {
    javascript = new JavaScriptEngine();
    python = version.install ? new PythonEngine(version.install) : null;
    try {
      if (python) await python.ready();
    } catch {
      python = null;
    }
    result = await checkLive(result, { javascript, python });
    if (!python) result.live.notes.push(`Python ${version.version} is not installed here, so Python was not checked live.`);
  }

  if (options.tests) {
    const problem = cannotExport(result.runtimes);
    if (problem) {
      result.notes.push(problem);
    } else {
      const folder = resolve(options.tests);
      mkdirSync(folder, { recursive: true });
      const files = await evidenceFiles(result.runtimes);
      for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
      result.testsWritten = Object.keys(files).map((name) => join(folder, name));
    }
  }

  if (options.json) {
    process.stdout.write(asciiJson(forJson(result), 2) + '\n');
  } else {
    const names = python && result.verdict === 'different' ? await safeNames(python, result) : null;
    const extra = (result.versions ? '\n' + renderVersions(result.versions) : '') + (result.runtimes ? '\n' + renderRuntimes(result.runtimes) : '');
    const written = result.testsWritten ? `\n${'tests written'.padEnd(15)}${result.testsWritten.join(`\n${' '.repeat(15)}`)}` : '';
    process.stdout.write(render(result, names) + extra + written + '\n');
  }
  python?.stop();
  javascript?.stop();
  return exitCode(result);
}

async function readPattern(options) {
  const notes = [];
  const positionals = options.positionals;
  if (options.file !== undefined) {
    if (positionals.length) throw new InputError('Give a pattern or --file, not both.');
    let bytes;
    try {
      bytes = readFileSync(options.file);
    } catch (error) {
      throw new InputError(`Cannot read ${options.file}: ${error.code === 'ENOENT' ? 'no such file' : error.message}`);
    }
    return stripFinalNewline(decode(bytes, options.file), notes);
  }
  if (positionals.length > 1) {
    throw new InputError(`Expected one pattern but got ${positionals.length}. Put the whole pattern in single quotes.`);
  }
  if (positionals.length === 1 && positionals[0] !== '-') return { pattern: positionals[0], notes };
  if (positionals[0] === '-' || !process.stdin.isTTY) {
    const chunks = [];
    for await (const chunk of process.stdin) chunks.push(chunk);
    return stripFinalNewline(decode(Buffer.concat(chunks), 'standard input'), notes);
  }
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  const answer = await new Promise((resolve) => rl.question('Pattern to compare: ', resolve));
  rl.close();
  return { pattern: answer, notes };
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

// Unicode names, from real Python, for every string the output shows.
async function safeNames(python, result) {
  try {
    const texts = [result.witness, ...(result.causes ?? []).slice(1).map((c) => c.witness)];
    if (result.otherWay) texts.push(result.otherWay.witness);
    for (const text of [result.fix?.pythonStops, result.fix?.pythonStarts]) if (typeof text === 'string') texts.push(text);
    const names = await Promise.all(texts.map((t) => python.names(t)));
    return new Map(texts.map((text, k) => [text, names[k]]));
  } catch {
    return null;
  }
}

// Every string that changes meaning on an upgrade is run in both Pythons, when
// both are installed here. Each answer is real Python's, never the tool's.
async function checkVersionsLive(pattern, report, config) {
  const engines = new Map();
  const engineFor = async (version) => {
    if (!engines.has(version)) {
      const [install] = findPythons(version);
      let engine = install ? new PythonEngine(install) : null;
      try {
        if (engine) await engine.ready();
      } catch {
        engine = null;
      }
      engines.set(version, engine);
    }
    return engines.get(version);
  };
  for (const change of report.changes) {
    if (change.verdict !== 'different') continue;
    change.live = {};
    for (const version of [change.from, change.to]) {
      const engine = await engineFor(version);
      change.live[version] = engine ? (await engine.check(pattern, [change.witness], config)).results?.[0] ?? null : null;
      // The newer Python knows the newer characters' names.
      if (engine && version === change.to) change.names = await engine.names(change.witness).catch(() => undefined);
    }
  }
  for (const engine of engines.values()) engine?.stop();
}

// Every input in the grid is run in Node and in each Python installed here.
// live[k][i] is runtime k's real answer on input i, or null if not run.
async function checkRuntimesLive(pattern, report, config) {
  if (!report.behaviours.length) return;
  const texts = report.behaviours.map((b) => b.witness);
  report.live = report.runtimes.map(() => null);
  const javascript = new JavaScriptEngine();
  try {
    report.live[0] = (await javascript.check(pattern, texts, jsFlags(config))).results ?? null;
  } finally {
    javascript.stop();
  }
  for (let k = 1; k < report.runtimes.length; k++) {
    const [install] = findPythons(report.runtimes[k].id);
    if (!install) continue;
    const engine = new PythonEngine(install);
    try {
      await engine.ready();
      report.live[k] = (await engine.check(pattern, texts, config)).results ?? null;
    } catch {
      report.live[k] = null;
    } finally {
      engine.stop();
    }
  }
}

const RUNTIME_WORDS = { 'wont-load': "WON'T LOAD", 'not-supported': 'NOT SUPPORTED', undecided: 'UNDECIDED', error: 'ERROR' };

/** One column per runtime, one row per input from the fewest set. */
function renderRuntimes(report) {
  const lines = [];
  const row = (label, text) => lines.push(`${label.padEnd(15)}${text}`);
  const short = (r) => (r.id === 'javascript' ? 'JS' : r.id);
  if (report.status !== 'complete' && report.status !== 'partial') {
    row('every runtime', `${RUNTIME_WORDS[report.status] ?? report.status}${report.reason ? `: ${report.reason}` : ''}`);
    return lines.join('\n');
  }
  const differing = report.pairs.filter((p) => p.differ === true).length;
  if (differing === 0 && report.status === 'complete') {
    row('every runtime', `${report.runtimes.map(short).join(', ')}: the same answer for every string, proved`);
    return lines.join('\n');
  }
  row('every runtime', report.fewest
    ? `${report.tests.length} input${report.tests.length === 1 ? '' : 's'} tell apart all ${differing} pairs of runtimes that differ (of ${report.pairs.length}); no fewer can`
    : `stopped (${report.reason}): this list may be incomplete, and is not claimed to be the fewest`);
  row('', `${'input'.padEnd(28)}${report.runtimes.map((r) => short(r).padEnd(6)).join('')}`);
  for (const i of report.tests) {
    const b = report.behaviours[i];
    const cells = b.answers.map((a, k) => {
      const real = report.live?.[k]?.[i];
      const mark = real === undefined || real === null ? ' ' : real === a ? '*' : '!';
      return `${a ? 'yes' : 'no'}${mark}`.padEnd(6);
    }).join('');
    const shown = showString(b.witness);
    row('', `${(shown.length > 26 ? `${shown.slice(0, 23)}...` : shown).padEnd(28)}${cells}`);
  }
  if (report.live) row('', '* run live here and agreed    ! run live here and DISAGREED');
  const same = report.pairs.filter((p) => p.differ === false).map((p) => `${short(report.runtimes[p.a])} = ${short(report.runtimes[p.b])}`);
  if (same.length) row('same always', same.join(', '));
  return lines.join('\n');
}

const VERSION_WORDS = { same: 'SAME', different: 'DIFFERENT', 'wont-load': "WON'T LOAD", 'not-supported': 'NOT SUPPORTED', undecided: 'UNDECIDED', error: 'ERROR' };

/** The answer for every Python version, then what changes on each upgrade. */
function renderVersions(report) {
  const lines = [];
  const row = (label, text) => lines.push(`${label.padEnd(15)}${text}`);
  report.versions.forEach((v, k) => {
    const who = v.verdict === 'different' ? `  ${showString(v.witness)}, ${v.matchedBy === 'python' ? 'Python' : 'JavaScript'} only` : '';
    row(k === 0 ? 'every version' : '', `Python ${v.python} (Unicode ${v.unicode.replace(/\.0$/, '')})  ${VERSION_WORDS[v.verdict] ?? v.verdict}${who}`);
  });
  report.changes.forEach((c, k) => {
    const label = k === 0 ? 'upgrades' : '';
    const step = `${c.from} to ${c.to}`;
    if (c.verdict === 'same') row(label, `${step}: same meaning, proved for every string`);
    else if (c.verdict === 'different') {
      row(label, `${step}: changes. ${describe(c.witness, c.names)} matches only in ${c.matchedBy}`);
      if (c.live) {
        const said = (v) => (c.live[v] === null ? 'not installed' : c.live[v] ? 'match' : 'no match');
        row('', `run live: Python ${c.from}: ${said(c.from)}    Python ${c.to}: ${said(c.to)}`);
      }
    } else if (c.verdict === 'wont-load') row(label, `${step}: ${c.loadsIn ? `loads only in ${c.loadsIn}` : 'neither loads it'}`);
    else row(label, `${step}: ${VERSION_WORDS[c.verdict] ?? c.verdict}${c.reason ? `, ${c.reason}` : ''}`);
  });
  return lines.join('\n');
}

// ---- text output -------------------------------------------------------------

function render(result, names) {
  const nameOf = (text) => names?.get(text);
  const lines = [];
  const row = (label, text) => lines.push(`${label.padEnd(15)}${text}`);
  const py = `Python ${result.python}`;
  row('pattern', typeof result.pattern === 'string' ? shorten(result.pattern) : '(none)');

  if (nonDefault(result.options)) {
    const o = result.options;
    row('compared', `${pythonCall(o)} against ${javascriptCall(o)}`);
  }
  switch (result.verdict) {
    case 'same':
      row('SAME', `${py} and JavaScript agree on every string`);
      row('proof', result.proof === 'identical-reading' ? 'both languages read the pattern identically' : `every reachable pair of states checked (${result.states.toLocaleString('en')})`);
      if (provedText(result)) row('', provedText(result));
      break;
    case 'different': {
      const [winner, loser] = result.matchedBy === 'python' ? [py, 'JavaScript'] : ['JavaScript', py];
      row('DIFFERENT', `${winner} matches, ${loser} does not`);
      row('shortest', describe(result.witness, nameOf(result.witness)));
      if (provedText(result)) row('', provedText(result));
      const [first, ...rest] = result.causes ?? [];
      if (first) row('why', reason(first, result.options));
      rest.forEach((cause) => {
        const real = cause.python !== cause.javascript;
        const who = cause.python ? py : 'JavaScript';
        row('also', `${describe(cause.witness, nameOf(cause.witness))}  (${real ? `${who} only` : 'with the rules above switched'})`);
        row('', reason(cause, result.options));
      });
      if (result.otherWay) {
        const who = result.otherWay.matchedBy === 'python' ? py : 'JavaScript';
        row('other way', `${describe(result.otherWay.witness, nameOf(result.otherWay.witness))}  (${who} only)`);
      }
      renderFix(result, row, nameOf);
      break;
    }
    case 'wont-load': {
      if (result.input) {
        row("WON'T LOAD", result.input);
        break;
      }
      const loads = (flag) => (flag === null || flag === undefined ? 'not known' : flag ? 'loads it' : 'rejects it');
      row("WON'T LOAD", `${py} ${loads(result.pythonLoads)}, JavaScript ${loads(result.javascriptLoads)}`);
      if (result.pythonError) row('Python', result.pythonError);
      if (result.javascriptError) row('JavaScript', result.javascriptError);
      break;
    }
    case 'not-supported':
      row('NOT SUPPORTED', NEVER_SUPPORTED.has(result.feature)
        ? `${capitalise(result.feature)}: false-friends does not compare this feature, so it gives no verdict`
        : `${capitalise(result.feature)}: not supported yet, so no verdict is given`);
      break;
    case 'undecided':
      row('UNDECIDED', `stopped: ${result.reason}`);
      if (result.checkedLength >= 0) row('checked', `every string up to length ${result.checkedLength} gets the same answer`);
      break;
    case 'error':
      row('ERROR', result.error);
      break;
  }

  if (result.live) {
    const live = result.live;
    if (result.verdict === 'different' && live.javascriptResults) {
      const pyText = live.pythonResults ? (live.pythonResults[0] ? 'match' : 'no match') : 'not run';
      row('run live', `JavaScript: ${live.javascriptResults[0] ? 'match' : 'no match'}    Python: ${pyText}`);
    }
    if (result.verdict === 'same' && live.checked) {
      row('run live', live.samplesAgree ? `${live.checked} strings built from the pattern: both engines agree` : `${live.checked} strings checked in JavaScript only`);
    }
    if (live.fix) {
      row('', `portable version: ${live.fix.checked} strings, ${live.fix.python ? 'both engines agree' : 'checked in JavaScript only'}, JavaScript answers as before`);
    }
    for (const note of live.notes) row('note', note);
    row('engines', [live.python, live.javascript].filter(Boolean).join(', '));
  }
  for (const note of result.notes ?? []) row('note', note);
  return lines.join('\n');
}

// The portable version, with ^ under each changed part when it is shown as typed.
function renderFix(result, row, nameOf) {
  const { fix } = result;
  if (!fix) {
    if (result.noFix) row('portable', `none. ${result.noFix}`);
    return;
  }
  const shown = shorten(fix.pattern);
  row('portable', shown);
  if (shown === fix.pattern) {
    const marks = Array(fix.pattern.length).fill(' ');
    for (const change of fix.changes) marks.fill('^', change.newStart, change.newEnd);
    row('', marks.join('').trimEnd());
  }
  row('proof', `${`Python ${result.python}`} and JavaScript agree on it, and JavaScript's meaning is unchanged`);
  if (typeof fix.pythonStops === 'string') row('Python stops', `${describe(fix.pythonStops, nameOf(fix.pythonStops))}  (shortest string it no longer matches)`);
  if (typeof fix.pythonStarts === 'string') row('Python starts', `${describe(fix.pythonStarts, nameOf(fix.pythonStarts))}  (shortest string it now matches)`);
}

// The string, then the names of any characters that are hard to recognise.
// \n, \r and \t are left out: their escapes already say what they are.
function describe(text, names) {
  const shown = showString(text);
  if (text === '') return `${shown}  (the empty string)`;
  const labels = codePoints(text).map((code, k) => (names?.[k] ? `${code} ${names[k]}` : code));
  const unusual = Array.from(text)
    .map((c, k) => {
      const code = c.codePointAt(0);
      const plain = (code >= 0x20 && code <= 0x7e) || code === 0x0a || code === 0x0d || code === 0x09;
      return plain ? null : labels[k];
    })
    .filter(Boolean);
  return unusual.length ? `${shown}  ${[...new Set(unusual)].join(', ')}` : shown;
}

// A 100,000-character pattern would bury the verdict, so show its start only.
// A pattern of printable ASCII is shown exactly as typed. Anything else, including
// a leading or trailing space, is shown escaped and quoted so nothing can hide.
function shorten(pattern) {
  const chars = Array.from(pattern);
  const show = (text) => (/^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(text) ? text : showString(text));
  if (chars.length <= 200) return show(pattern);
  return `${show(chars.slice(0, 60).join(''))}... (${chars.length.toLocaleString('en')} characters)`;
}

function reason(cause, options) {
  if (!cause.rules.length) return 'Several rules together cause this; no single rule or pair explains it.';
  return cause.rules.map((rule) => whyOf(rule, options)).join(' ');
}

function capitalise(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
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

// ---- whole schemas -------------------------------------------------------------

const SCHEMA_ORDER = ['different', 'wont-load', 'error', 'not-supported', 'undecided', 'same'];

async function checkSchema(options) {
  if (options.positionals.length || options.file) throw new InputError('Give --schema on its own, not with a pattern or --file.');
  const changed = ['ignore-case', 'multiline', 'dotall', 'ascii', 'no-u', 'runtimes', 'versions'].filter((o) => options[o]);
  if (changed.length || options.mode !== 'search' || options.tests) {
    throw new InputError('A JSON Schema fixes how its patterns are used: re.search(pattern, text) against new RegExp(pattern, "u").test(text). Only --python, --json and --no-live go with --schema.');
  }
  let text;
  try {
    text = readFileSync(options.schema);
  } catch (error) {
    throw new InputError(`Cannot read ${options.schema}: ${error.code === 'ENOENT' ? 'no such file' : error.message}`);
  }
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(text);
  } catch {
    throw new InputError(`${options.schema} is not valid UTF-8 text.`);
  }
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
    const rows = report.rows.map(({ pattern, paths, result, live }) => ({ pattern, paths, ...pick(result), ...(live ? { live } : {}) }));
    process.stdout.write(asciiJson({ schema: options.schema, python: version.version, patterns: report.patterns, distinct: report.distinct, counts: report.counts, problems: report.problems, rows }, 2) + '\n');
  } else {
    process.stdout.write(renderSchema(options.schema, version.version, report) + '\n');
  }
  const verdicts = report.rows.map((r) => r.result.verdict);
  if (verdicts.includes('different') || report.rows.some((r) => r.result.verdict === 'wont-load' && (r.result.pythonLoads || r.result.javascriptLoads))) return 1;
  if (verdicts.includes('error')) return 4;
  return verdicts.some((v) => v !== 'same' && v !== 'wont-load') ? 2 : 0;
}

function pick(result) {
  const keep = ['verdict', 'witness', 'matchedBy', 'reason', 'proof', 'pythonLoads', 'javascriptLoads', 'pythonError', 'javascriptError', 'feature'];
  const out = Object.fromEntries(keep.filter((k) => result[k] !== undefined).map((k) => [k, result[k]]));
  if (result.fix?.pattern) out.fix = result.fix.pattern;
  return out;
}

// Every DIFFERENT string is run in real Python and real JavaScript.
async function checkSchemaLive(report, version) {
  const different = report.rows.filter((r) => r.result.verdict === 'different');
  if (!different.length) return;
  const javascript = new JavaScriptEngine();
  const python = version.install ? new PythonEngine(version.install) : null;
  try {
    if (python) await python.ready().catch(() => null);
    for (const row of different) {
      const { witness } = row.result;
      const js = (await javascript.check(row.pattern, [witness])).results?.[0];
      const py = python ? (await python.check(row.pattern, [witness], {})).results?.[0] : null;
      const expected = row.result.matchedBy === 'python';
      row.live = { javascript: js, python: py, agrees: js === !expected && (py === null || py === expected) };
    }
  } finally {
    python?.stop();
    javascript.stop();
  }
}

const SCHEMA_WORDS = { same: 'SAME', different: 'DIFFERENT', 'wont-load': "WON'T LOAD", 'not-supported': 'NOT SUPPORTED', undecided: 'UNDECIDED', error: 'ERROR' };

function renderSchema(file, version, report) {
  const lines = [];
  const row = (label, text) => lines.push(`${label.padEnd(15)}${text}`);
  row('schema', `${file}: ${report.patterns} pattern${report.patterns === 1 ? '' : 's'}, ${report.distinct} distinct`);
  row('compared', `re.search(pattern, text) in Python ${version} against new RegExp(pattern, "u").test(text)`);
  row('verdicts', SCHEMA_ORDER.filter((v) => report.counts[v]).map((v) => `${SCHEMA_WORDS[v]} ${report.counts[v]}`).join('    ') || 'no patterns');
  for (const problem of report.problems) row('note', `${problem.path}: ${problem.message}`);
  for (const r of report.rows) {
    const { result } = r;
    lines.push('');
    row(SCHEMA_WORDS[result.verdict] ?? result.verdict, shorten(r.pattern));
    row('', `at ${r.paths[0]}${r.paths.length > 1 ? ` (and ${r.paths.length - 1} more)` : ''}`);
    if (result.verdict === 'different') {
      row('', `${describe(result.witness)} matches only in ${result.matchedBy === 'python' ? `Python ${version}` : 'JavaScript'}`);
      if (r.live) row('', r.live.agrees ? `run live: ${r.live.python === null ? 'JavaScript agrees (Python not installed here)' : 'both engines agree'}` : 'run live: THE ENGINES DISAGREE WITH THIS');
      if (result.fix?.pattern) row('', `portable: ${shorten(result.fix.pattern)}`);
    } else if (result.verdict === 'wont-load') {
      row('', result.pythonLoads ? 'loads in Python only' : result.javascriptLoads ? 'loads in JavaScript only' : 'loads in neither');
    } else if (result.verdict !== 'same' && result.reason) row('', result.reason);
  }
  return lines.join('\n');
}

function exitCode(result) {
  if (result.verdict === 'wont-load') {
    if (result.pythonLoads || result.javascriptLoads) return 1;
    return result.pythonLoads === false ? 3 : 2; // null: Python's answer is not known
  }
  return EXIT[result.verdict] ?? 4;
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
      process.stderr.write(`false-friends: internal error: ${error.stack ?? error}\nPlease report this with the pattern you used.\n`);
      process.exitCode = 4;
    }
  },
);
