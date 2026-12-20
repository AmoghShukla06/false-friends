// The command line's text output. Every report is a column of rows: a label
// padded to 15 characters, then the text. Nothing here computes an answer; it
// only words what src/analyze.js, src/versions.js, src/runtimes.js and
// src/schema.js found, and what the real engines said.

import { nonDefault, pythonCall, javascriptCall } from './options.js';
import { whyOf } from './dialects.js';
import { showString, codePoints, provedText, pythonString } from './format.js';
import { describeProofs } from './candidate.js';

export const VERDICT_WORDS = {
  same: 'SAME', different: 'DIFFERENT', 'wont-load': "WON'T LOAD",
  'not-supported': 'NOT SUPPORTED', undecided: 'UNDECIDED', error: 'ERROR',
};

// Refused for good: no public pattern measured for the plan uses them, and they
// would need a different kind of machine. Everything else refused is planned.
const NEVER_SUPPORTED = new Set(['backreferences']);

const LABEL_WIDTH = 15;

/** A list of rows, and a function that adds one. */
function rows() {
  const lines = [];
  const row = (label, text) => lines.push(`${label.padEnd(LABEL_WIDTH)}${text}`);
  return { lines, row, text: () => lines.join('\n') };
}

// ---- one pattern ---------------------------------------------------------------

/** The answer for one pattern. names maps a string to its characters' Unicode names. */
export function renderResult(result, names) {
  const nameOf = (text) => names?.get(text);
  const out = rows();
  if (result.pair) {
    // Two texts, one for each language (src/pair.js).
    out.row('for Python', shorten(result.pythonPattern));
    out.row('for JavaScript', shorten(result.javascriptPattern));
  } else {
    out.row('pattern', typeof result.pattern === 'string' ? shorten(result.pattern) : '(none)');
  }
  if (nonDefault(result.options)) {
    out.row('compared', `${pythonCall(result.options)} against ${javascriptCall(result.options)}`);
  }
  VERDICTS[result.verdict]?.(result, out.row, nameOf);
  if (result.live) renderLive(result, out.row);
  for (const note of result.notes ?? []) out.row('note', note);
  return out.text();
}

const VERDICTS = {
  same(result, row) {
    row('SAME', `Python ${result.python} and JavaScript agree on every string`);
    row('proof', result.proof === 'identical-reading'
      ? 'both languages read the pattern identically'
      : `every reachable pair of states checked (${result.states.toLocaleString('en')})`);
    if (provedText(result)) row('', provedText(result));
  },
  different(result, row, nameOf) {
    const py = `Python ${result.python}`;
    const [winner, loser] = result.matchedBy === 'python' ? [py, 'JavaScript'] : ['JavaScript', py];
    row('DIFFERENT', `${winner} matches, ${loser} does not`);
    row('shortest', describe(result.witness, nameOf(result.witness)));
    if (provedText(result)) row('', provedText(result));
    const [first, ...rest] = result.causes ?? [];
    if (first) row('why', reason(first, result.options));
    for (const cause of rest) {
      const real = cause.python !== cause.javascript;
      const who = cause.python ? py : 'JavaScript';
      const how = real ? `${who} only` : 'with the rules above switched';
      row('also', `${describe(cause.witness, nameOf(cause.witness))}  (${how})`);
      row('', reason(cause, result.options));
    }
    if (result.otherWay) {
      const who = result.otherWay.matchedBy === 'python' ? py : 'JavaScript';
      row('other way', `${describe(result.otherWay.witness, nameOf(result.otherWay.witness))}  (${who} only)`);
    }
    renderFix(result, row, nameOf);
  },
  'wont-load'(result, row) {
    if (result.input) {
      row("WON'T LOAD", result.input);
      return;
    }
    const loads = (flag) => (flag === null || flag === undefined ? 'not known' : flag ? 'loads it' : 'rejects it');
    const python = `Python ${result.python} ${loads(result.pythonLoads)}`;
    row("WON'T LOAD", `${python}, JavaScript ${loads(result.javascriptLoads)}`);
    if (result.pythonError) row('Python', result.pythonError);
    if (result.javascriptError) row('JavaScript', result.javascriptError);
  },
  'not-supported'(result, row) {
    const feature = capitalise(result.feature);
    row('NOT SUPPORTED', NEVER_SUPPORTED.has(result.feature)
      ? `${feature}: false-friends does not compare this feature, so it gives no verdict`
      : `${feature}: not supported yet, so no verdict is given`);
  },
  undecided(result, row) {
    row('UNDECIDED', `stopped: ${result.reason}`);
    if (result.checkedLength >= 0) {
      row('checked', `every string up to length ${result.checkedLength} gets the same answer`);
    }
  },
  error(result, row) {
    row('ERROR', result.error);
  },
};

// What the real engines said about the strings above.
function renderLive(result, row) {
  const { live } = result;
  if (result.verdict === 'different' && live.javascriptResults) {
    const said = (answer) => (answer ? 'match' : 'no match');
    const python = live.pythonResults ? said(live.pythonResults[0]) : 'not run';
    row('run live', `JavaScript: ${said(live.javascriptResults[0])}    Python: ${python}`);
  }
  if (result.verdict === 'same' && live.checked) {
    row('run live', live.samplesAgree
      ? `${live.checked} strings built from the pattern: both engines agree`
      : `${live.checked} strings checked in JavaScript only`);
  }
  if (result.challenge) {
    const { checked, alphabet } = result.challenge;
    row('', `also challenged on ${checked} strings over ${alphabet.length} characters by the real engines`);
  }
  if (live.fix) {
    const engines = live.fix.python ? 'both engines agree' : 'checked in JavaScript only';
    row('', `portable version: ${live.fix.checked} strings, ${engines}, JavaScript answers as before`);
  }
  for (const note of live.notes) row('note', note);
  row('engines', [live.python, live.javascript].filter(Boolean).join(', '));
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
  row('proof', `Python ${result.python} and JavaScript agree on it, and JavaScript's meaning is unchanged`);
  if (typeof fix.pythonStops === 'string') {
    const stops = describe(fix.pythonStops, nameOf(fix.pythonStops));
    row('Python stops', `${stops}  (shortest string it no longer matches)`);
  }
  if (typeof fix.pythonStarts === 'string') {
    row('Python starts', `${describe(fix.pythonStarts, nameOf(fix.pythonStarts))}  (shortest string it now matches)`);
  }
}

/** The folders --tests wrote, one per row. */
// ---- your own fix ----------------------------------------------------------------

// ---- translation ------------------------------------------------------------------

const LANGUAGE = { python: 'Python', javascript: 'JavaScript' };

/** A translation (src/translate.js): the proved text and how to use it, or why there is none. */
export function renderTranslation(report) {
  const out = rows();
  const source = report.from === 'python' ? `Python ${report.python}` : 'JavaScript';
  const target = report.to === 'python' ? `Python ${report.python}` : 'JavaScript';
  out.row('pattern', `${shorten(report.pattern)}  (${source})`);
  if (!report.ok) {
    const label = {
      'wont-load': "WON'T LOAD", 'not-supported': 'NOT SUPPORTED', undecided: 'UNDECIDED', error: 'ERROR',
    };
    out.row(label[report.verdict] ?? 'REFUSED', report.refusal);
    if (report.witness !== undefined) {
      const who = report.matchedBy === 'source' ? `${source} only` : `the attempt in ${target} only`;
      out.row('shortest', `${showString(report.witness)}  (${who})`);
    }
    return out.text();
  }
  out.row('TRANSLATED', `${LANGUAGE[report.to]}, keeping ${source}'s meaning`);
  // Python targets print as Python string literals so astral escapes round-trip cleanly.
  const plain = (text) => (/^[\x20-\x7e]*$/.test(text) ? text : showString(text));
  const shown = report.to === 'python' ? pythonString(report.translation) : plain(report.translation);
  out.row('translation', shown);
  const useSuffix = report.to === 'python' ? '  (translation above is a Python literal)' : '';
  out.row('use', `${report.call}${useSuffix}`);
  report.changes.forEach((c, k) => {
    out.row(k === 0 ? 'changed' : '', `${shorten(c.before)} -> ${shorten(c.after)}`);
    out.row('', `  ${c.why}`);
  });
  out.row('proof', `the pattern in ${source} and the translation in ${target} agree on every string`);
  if (provedText(report.proof)) out.row('', provedText(report.proof));
  if (report.live) {
    if (report.live.disagree === false) {
      out.row('run live', `${report.live.checked} strings: ${report.live.python} and ${report.live.javascript} agree`);
    } else if (report.live.note) {
      out.row('run live', report.live.note);
    }
  }
  for (const note of report.notes ?? []) out.row('note', note);
  return out.text();
}

/** The verdict on a hand-written portable version, proof by proof (src/candidate.js). */
export function renderCandidate(report) {
  const out = rows();
  out.row('pattern', shorten(report.original));
  out.row('candidate', shorten(report.candidate));
  if (report.refusal) {
    const label = { 'not-supported': 'NOT SUPPORTED', undecided: 'UNDECIDED' }[report.originalVerdict] ?? 'REFUSED';
    out.row(label, report.refusal);
    for (const note of report.notes ?? []) out.row('note', note);
    return out.text();
  }
  const verdict = report.ok ? 'it passes both proofs: a safe portable version' : report.reason;
  const unsure = report.undecided ? 'UNDECIDED' : report.undecidable ? 'NOT SUPPORTED' : null;
  const head = report.ok ? 'ACCEPTED' : unsure ?? 'REFUSED';
  out.row(head, verdict);
  const proofs = describeProofs(report);
  out.row('proof 1', proofs.agree);
  out.row('proof 2', proofs.unchanged);
  for (const line of report.live?.lines ?? []) out.row('run live', line);
  for (const note of report.live?.notes ?? []) out.row('note', note);
  for (const note of report.notes ?? []) out.row('note', note);
  if (report.live?.engines) out.row('engines', report.live.engines);
  if (!report.ok && report.suggested && report.suggested !== report.candidate) {
    out.row('try instead', `${report.suggested}  (passes both proofs)`);
  }
  return out.text();
}

export function renderTestsWritten(paths) {
  return `${'tests written'.padEnd(LABEL_WIDTH)}${paths.join(`\n${' '.repeat(LABEL_WIDTH)}`)}`;
}

// ---- every Python version ------------------------------------------------------

/** The answer for every Python version, then what changes on each upgrade. */
export function renderVersions(report) {
  const out = rows();
  report.versions.forEach((v, k) => {
    const who = v.verdict === 'different'
      ? `  ${showString(v.witness)}, ${v.matchedBy === 'python' ? 'Python' : 'JavaScript'} only`
      : '';
    const unicode = v.unicode.replace(/\.0$/, '');
    const verdict = VERDICT_WORDS[v.verdict] ?? v.verdict;
    out.row(k === 0 ? 'every version' : '', `Python ${v.python} (Unicode ${unicode})  ${verdict}${who}`);
  });
  report.changes.forEach((c, k) => {
    const label = k === 0 ? 'upgrades' : '';
    const step = `${c.from} to ${c.to}`;
    if (c.verdict === 'same') out.row(label, `${step}: same meaning, proved for every string`);
    else if (c.verdict === 'different') {
      out.row(label, `${step}: changes. ${describe(c.witness, c.names)} matches only in ${c.matchedBy}`);
      if (c.live) {
        const said = (v) => (c.live[v] === null ? 'not installed' : c.live[v] ? 'match' : 'no match');
        out.row('', `run live: Python ${c.from}: ${said(c.from)}    Python ${c.to}: ${said(c.to)}`);
      }
    } else if (c.verdict === 'wont-load') {
      out.row(label, `${step}: ${c.loadsIn ? `loads only in ${c.loadsIn}` : 'neither loads it'}`);
    } else out.row(label, `${step}: ${VERDICT_WORDS[c.verdict] ?? c.verdict}${c.reason ? `, ${c.reason}` : ''}`);
  });
  return out.text();
}

// ---- every runtime at once -----------------------------------------------------

const short = (runtime) => (runtime.id === 'javascript' ? 'JS' : runtime.id);

/** One column per runtime, one row per input from the fewest set. */
export function renderRuntimes(report) {
  const out = rows();
  if (report.status !== 'complete' && report.status !== 'partial') {
    const status = VERDICT_WORDS[report.status] ?? report.status;
    out.row('every runtime', `${status}${report.reason ? `: ${report.reason}` : ''}`);
    return out.text();
  }
  const differing = report.pairs.filter((p) => p.differ === true).length;
  if (differing === 0 && report.status === 'complete') {
    out.row('every runtime', `${report.runtimes.map(short).join(', ')}: the same answer for every string, proved`);
    return out.text();
  }
  const inputs = `${report.tests.length} input${report.tests.length === 1 ? '' : 's'}`;
  out.row('every runtime', report.fewest
    ? `${inputs} tell apart all ${differing} pairs of runtimes that differ (of ${report.pairs.length}); no fewer can`
    : `stopped (${report.reason}): this list may be incomplete, and is not claimed to be the fewest`);
  out.row('', `${'input'.padEnd(28)}${report.runtimes.map((r) => short(r).padEnd(6)).join('')}`);
  for (const i of report.tests) out.row('', gridRow(report, i));
  if (report.live) out.row('', '* run live here and agreed    ! run live here and DISAGREED');
  const same = report.pairs.filter((p) => p.differ === false)
    .map((p) => `${short(report.runtimes[p.a])} = ${short(report.runtimes[p.b])}`);
  if (same.length) out.row('same always', same.join(', '));
  return out.text();
}

// One input: its string, then yes or no per runtime, marked * or ! when run live.
function gridRow(report, i) {
  const behaviour = report.behaviours[i];
  const cells = behaviour.answers.map((answer, k) => {
    const real = report.live?.[k]?.[i];
    const mark = real === undefined || real === null ? ' ' : real === answer ? '*' : '!';
    return `${answer ? 'yes' : 'no'}${mark}`.padEnd(6);
  }).join('');
  const shown = showString(behaviour.witness);
  return `${(shown.length > 26 ? `${shown.slice(0, 23)}...` : shown).padEnd(28)}${cells}`;
}

// ---- whole schemas -------------------------------------------------------------

export const SCHEMA_ORDER = ['different', 'wont-load', 'error', 'not-supported', 'undecided', 'same'];

/** Every distinct regex in a schema, worst first. */
export function renderSchema(file, version, report) {
  const out = rows();
  const patterns = `${report.patterns} pattern${report.patterns === 1 ? '' : 's'}`;
  out.row('schema', `${file}: ${patterns}, ${report.distinct} distinct`);
  out.row('compared', `re.search(pattern, text) in Python ${version} against new RegExp(pattern, "u").test(text)`);
  const counts = SCHEMA_ORDER.filter((v) => report.counts[v]).map((v) => `${VERDICT_WORDS[v]} ${report.counts[v]}`);
  out.row('verdicts', counts.join('    ') || 'no patterns');
  for (const problem of report.problems) out.row('INVALID', `${problem.path}: ${problem.message}`);
  for (const entry of report.rows) {
    out.lines.push('');
    schemaEntry(entry, version, out.row);
  }
  return out.text();
}

/** Cross-language schema diff, regressions first. */
export function renderSchemaDiff(oldFile, newFile, report) {
  const out = rows();
  out.row('diff', `${oldFile} -> ${newFile}  (Python ${report.python})`);
  const s = report.summary;
  const parts = [];
  if (s.newDisagreement) parts.push(`regressions ${s.newDisagreement}`);
  if (s.resolvedDisagreement) parts.push(`resolved ${s.resolvedDisagreement}`);
  if (s.loadFixed) parts.push(`now loads in both ${s.loadFixed}`);
  if (s.pythonChanged) parts.push(`Python changed ${s.pythonChanged}`);
  if (s.javascriptChanged) parts.push(`JavaScript changed ${s.javascriptChanged}`);
  if (s.added) parts.push(`added ${s.added}`);
  if (s.removed) parts.push(`removed ${s.removed}`);
  if (s.undecided) parts.push(`undecided ${s.undecided}`);
  if (s.wontLoad) parts.push(`won't load ${s.wontLoad}`);
  if (s.notSupported) parts.push(`not supported ${s.notSupported}`);
  if (s.unchanged) parts.push(`unchanged ${s.unchanged}`);
  out.row('summary', parts.join(', ') || 'no patterns');
  for (const p of report.problems) out.row('INVALID', `${p.side} ${p.path}: ${p.message}`);
  for (const entry of report.entries) {
    if (entry.status === 'unchanged' || entry.status === 'equivalent') continue;
    out.lines.push('');
    schemaDiffEntry(entry, out.row);
  }
  return out.text();
}

// Plain words for the four kinds of change; the JSON keeps the camelCase keys.
const DIFF_WORDS = {
  newDisagreement: 'new disagreement', resolvedDisagreement: 'resolved disagreement',
  pythonChanged: 'Python changed', javascriptChanged: 'JavaScript changed',
};

function schemaDiffEntry(entry, row) {
  const label = entry.categories?.includes('newDisagreement') ? 'REGRESSION'
    : entry.status === 'resolved' ? 'RESOLVED'
      : entry.status === 'added' ? `ADDED (${VERDICT_WORDS[entry.verdict] ?? entry.verdict})`
        : entry.status === 'removed' ? 'REMOVED'
          : entry.status === 'undecided' ? 'UNDECIDED'
            : entry.status === 'wont-load' ? "WON'T LOAD"
              : entry.status === 'not-supported' ? 'NOT SUPPORTED'
                : 'CHANGED';
  row(label, entry.path);
  if (entry.before !== undefined && entry.before !== null) row('', `before: ${shorten(entry.before)}`);
  if (entry.after !== undefined && entry.after !== null) row('', `after:  ${shorten(entry.after)}`);
  if (entry.findings) {
    for (const [cat, f] of Object.entries(entry.findings)) {
      const state = (s) => `py=${s.python ? 'yes' : 'no'}, js=${s.javascript ? 'yes' : 'no'}`;
      row('', `${DIFF_WORDS[cat] ?? cat}: ${describe(f.witness)}  (before: ${state(f.old)}; after: ${state(f.new)})`);
    }
  }
  if ((entry.status === 'added' || entry.loadStatus === 'resolved-load') && entry.witness !== undefined) {
    row('', `witness: ${describe(entry.witness)} (${entry.matchedBy} only)`);
  }
  if (entry.live) {
    const msg = !entry.live.agrees
      ? 'run live: ENGINE DISAGREEMENT'
      : entry.live.partial ? `run live: ${entry.live.note ?? 'partial'}` : 'run live: engines confirm';
    row('', msg);
  }
  if (entry.reason ?? entry.feature) row('', entry.reason ?? entry.feature);
  if (entry.suggestedFix) row('', `portable: ${shorten(entry.suggestedFix)}`);
}

function schemaEntry({ pattern, paths, result, live }, version, row) {
  row(VERDICT_WORDS[result.verdict] ?? result.verdict, shorten(pattern));
  row('', `at ${paths[0]}${paths.length > 1 ? ` (and ${paths.length - 1} more)` : ''}`);
  if (result.verdict === 'different') {
    const where = result.matchedBy === 'python' ? `Python ${version}` : 'JavaScript';
    row('', `${describe(result.witness)} matches only in ${where}`);
    if (live) {
      const python = live.python === null ? 'JavaScript agrees (Python not installed here)' : 'both engines agree';
      row('', live.agrees ? `run live: ${python}` : 'run live: THE ENGINES DISAGREE WITH THIS');
    }
    if (result.fix?.pattern) row('', `portable: ${shorten(result.fix.pattern)}`);
  } else if (result.verdict === 'wont-load') {
    const where = result.pythonLoads ? 'Python only' : result.javascriptLoads ? 'JavaScript only' : 'neither';
    row('', `loads in ${where}`);
  } else if (result.reason ?? result.feature) {
    row('', result.reason ?? result.feature);
  }
}

// ---- small helpers -------------------------------------------------------------

// The string, then the names of any characters that are hard to recognise.
// \n, \r and \t are left out: their escapes already say what they are.
export function describe(text, names) {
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
export function shorten(pattern) {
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
