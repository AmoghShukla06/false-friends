#!/usr/bin/env node
// The history: every SchemaStore commit that changed a schema, from the first in
// 2014 to the commit the census reads, run through the same four-machine diff as
// --diff-schema. For each regex an edit changed, it asks: did Python and
// JavaScript agree before and disagree after (a regression), or the other way
// round (a repair)? Every new regex is analysed too, and every false friend in
// today's census is traced back to the commit that added it.
//
//   git clone https://github.com/SchemaStore/schemastore
//   git -C schemastore checkout b195a869342b6510a541edaddae4b863a30ce188
//   node tools/history.mjs schemastore
//
// Every string shown is run live in Node and Python 3.14 on the old and the new
// regex and compared with the claimed answers; the summary counts any
// contradiction. Writes docs/history.json and docs/history.md. Takes a few minutes.

import { writeFileSync, readFileSync, mkdtempSync, openSync, closeSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { readJson, findPatterns } from '../src/schema.js';
import { analyze } from '../src/analyze.js';
import { diffPatternPair } from '../src/diff-schema.js';
import { JavaScriptEngine, PythonEngine, findPythons } from '../src/engines.js';
import { asciiJson, showString } from '../src/format.js';
import { SCHEMASTORE_COMMIT } from '../test/support/real-patterns.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PYTHON = '3.14';
const FOLDER = 'src/schemas/json';
const ZERO = '0'.repeat(40);
const REPO = 'https://github.com/SchemaStore/schemastore';

function git(checkout, args, input) {
  // Standard input comes from a file: a large piped input can stall git on Windows.
  const folder = input === undefined ? null : mkdtempSync(join(tmpdir(), 'ff-history-'));
  const fd = folder ? openSync(join(folder, 'in'), 'w+') : null;
  if (fd !== null) {
    writeFileSync(fd, input);
    closeSync(fd);
  }
  const stdin = folder ? openSync(join(folder, 'in'), 'r') : 'pipe';
  const run = spawnSync('git', ['-C', checkout, ...args], {
    stdio: [stdin, 'pipe', 'pipe'], maxBuffer: 1 << 30, windowsHide: true,
    ...(input === undefined ? { encoding: 'utf8' } : {}),
  });
  if (folder) {
    closeSync(stdin);
    rmSync(folder, { recursive: true, force: true });
  }
  if (run.status !== 0) throw new Error(`git ${args[0]} failed: ${run.stderr}`);
  return run.stdout;
}

/** Every change to a schema file, oldest first: {commit, date, status, oldBlob, newBlob, file}. */
export function readLog(text) {
  const changes = [];
  let commit = null;
  let date = null;
  const commits = new Set();
  for (const line of text.split('\n')) {
    if (line.startsWith('C ')) {
      [, commit, date] = line.split(' ');
      continue;
    }
    if (!line.startsWith(':')) continue;
    const [meta, file] = line.split('\t');
    const [, , oldBlob, newBlob, status] = meta.split(' ');
    if (!file.endsWith('.json')) continue;
    commits.add(commit);
    changes.push({ commit, date, status: status[0], oldBlob, newBlob, file: file.slice(FOLDER.length + 1) });
  }
  return { changes, commits: commits.size };
}

/** The regexes of one schema text, by JSON pointer, or null if it does not read as a schema. */
function patternsOf(text) {
  try {
    const { patterns } = findPatterns(readJson(text));
    return new Map(patterns.map((p) => [p.path, p.pattern]));
  } catch {
    return null;
  }
}

/** Read every blob once with git cat-file --batch, keeping only its regexes. */
function readBlobs(checkout, ids) {
  const maps = new Map();
  const list = [...ids];
  for (let i = 0; i < list.length; i += 400) {
    const chunk = list.slice(i, i + 400);
    const out = git(checkout, ['cat-file', '--batch'], chunk.join('\n') + '\n');
    let at = 0;
    for (const id of chunk) {
      const eol = out.indexOf(10, at);
      const header = out.subarray(at, eol).toString('latin1').split(' ');
      if (header[1] !== 'blob') throw new Error(`git cat-file: ${header.join(' ')}`);
      const size = Number(header[2]);
      maps.set(id, patternsOf(out.subarray(eol + 1, eol + 1 + size).toString('utf8')));
      at = eol + 1 + size + 1;
    }
    if ((i / 400) % 5 === 0) console.error(`read ${Math.min(i + 400, list.length)} of ${list.length} file versions`);
  }
  return maps;
}

/** What each change did to its file's regexes: edited pointers and regexes new to the file. */
export function eventsOf(changes, maps) {
  const files = { added: 0, modified: 0, deleted: 0, unreadable: 0 };
  const edits = [];
  const births = [];
  for (const c of changes) {
    if (c.status === 'D') {
      files.deleted++;
      continue;
    }
    files[c.status === 'A' ? 'added' : 'modified']++;
    const before = c.oldBlob === ZERO ? new Map() : maps.get(c.oldBlob);
    const after = maps.get(c.newBlob);
    if (!before || !after) {
      files.unreadable++;
      continue;
    }
    const known = new Set(before.values());
    const where = { commit: c.commit, date: c.date, file: c.file };
    for (const [path, pattern] of after) {
      const old = before.get(path);
      if (old !== undefined && old !== pattern) edits.push({ ...where, path, before: old, after: pattern });
      if (!known.has(pattern)) births.push({ ...where, path, pattern, byEdit: old !== undefined });
    }
  }
  return { files, edits, births };
}

const DIFF_KEYS = ['newDisagreement', 'resolvedDisagreement', 'pythonChanged', 'javascriptChanged'];

/** Diff every distinct edited pair and analyse every distinct new regex, once each. */
function decide(edits, births) {
  const diffs = new Map();
  const verdicts = new Map();
  for (const e of edits) {
    const key = `${e.before}\u0000${e.after}`;
    if (diffs.has(key)) continue;
    diffs.set(key, diffPatternPair(e.before, e.after, { python: PYTHON }));
    if (diffs.size % 100 === 0) console.error(`diffed ${diffs.size} edits`);
  }
  const patterns = [...births.map((b) => b.pattern), ...edits.flatMap((e) => [e.before, e.after])];
  for (const pattern of patterns) {
    if (verdicts.has(pattern)) continue;
    const r = analyze(pattern, { python: PYTHON, explain: false });
    verdicts.set(pattern, { verdict: r.verdict, witness: r.witness, matchedBy: r.matchedBy, fix: r.fix?.pattern });
    if (verdicts.size % 500 === 0) console.error(`analysed ${verdicts.size} new regexes`);
  }
  return { diffs, verdicts };
}

async function startEngines() {
  const javascript = new JavaScriptEngine();
  const [install] = findPythons(PYTHON);
  if (!install) throw new Error(`Python ${PYTHON} is needed for the live replay`);
  const python = new PythonEngine(install);
  await python.ready();
  return { javascript, python };
}

/** Run one string on one regex in both engines; null when an engine fails or times out. */
async function run(engines, pattern, text) {
  try {
    const js = await engines.javascript.check(pattern, [text], 'u');
    const py = await engines.python.check(pattern, [text], {});
    if (!js.loads || !py.loads) return null;
    return { javascript: js.results[0], python: py.results[0] };
  } catch {
    return null;
  }
}

/** Replay every claimed string live; returns the tally and marks each finding. */
async function replay(diffs, verdicts) {
  const engines = await startEngines();
  const live = { strings: 0, agreed: 0, contradicted: [], unchecked: 0, python: engines.python.version };
  const tally = (ok, what) => {
    live.strings++;
    if (ok === null) live.unchecked++;
    else if (ok) live.agreed++;
    else live.contradicted.push(what);
    return ok;
  };
  for (const [key, diff] of diffs) {
    const [before, after] = key.split('\u0000');
    // The old regex loaded in one engine only; the new one loads in both and they split on this string.
    if (diff.loadStatus === 'resolved-load' && diff.witness !== undefined) {
      const got = await run(engines, after, diff.witness);
      const py = diff.matchedBy === 'python';
      diff.live = tally(got && got.python === py && got.javascript === !py, { after, witness: diff.witness });
    }
    for (const [category, f] of Object.entries(diff.findings ?? {})) {
      const [o, n] = [await run(engines, before, f.witness), await run(engines, after, f.witness)];
      const ok = o && n ? o.python === f.old.python && o.javascript === f.old.javascript
        && n.python === f.new.python && n.javascript === f.new.javascript : null;
      f.live = tally(ok, { before, after, category, witness: f.witness });
    }
  }
  for (const [pattern, v] of verdicts) {
    if (v.verdict !== 'different') continue;
    const got = await run(engines, pattern, v.witness);
    const py = v.matchedBy === 'python';
    v.live = tally(got && got.python === py && got.javascript === !py, { pattern, witness: v.witness });
  }
  engines.javascript.stop();
  engines.python.stop();
  return live;
}

/** Edits that turned a regex meaning the same in both languages into a false friend, or back. */
function transitions(edits, verdicts) {
  const of = (p) => verdicts.get(p)?.verdict;
  const pick = (from, to) => edits.filter((e) => of(e.before) === from && of(e.after) === to)
    .map((e) => ({ commit: e.commit, date: e.date, file: e.file, path: e.path, before: e.before, after: e.after,
      witness: verdicts.get(from === 'same' ? e.after : e.before).witness,
      matchedBy: verdicts.get(from === 'same' ? e.after : e.before).matchedBy,
      live: verdicts.get(from === 'same' ? e.after : e.before).live }));
  return { broke: pick('same', 'different'), fixed: pick('different', 'same') };
}

function countEdits(edits, diffs) {
  const out = { total: edits.length, distinct: diffs.size, equivalent: 0, changed: 0, undecided: 0,
    wontLoad: 0, notSupported: 0, ...Object.fromEntries(DIFF_KEYS.map((k) => [k, 0])) };
  for (const e of edits) {
    const d = diffs.get(`${e.before}\u0000${e.after}`);
    const status = { 'wont-load': 'wontLoad', 'not-supported': 'notSupported' }[d.status] ?? d.status;
    if (status in out) out[status]++;
    for (const c of d.categories ?? []) out[c]++;
  }
  return out;
}

/** The edits in one category, oldest first, each with its live replay. */
function rowsFor(category, edits, diffs) {
  return edits.filter((e) => diffs.get(`${e.before}\u0000${e.after}`).categories?.includes(category))
    .map((e) => {
      const diff = diffs.get(`${e.before}\u0000${e.after}`);
      const f = diff.findings[category] ?? findingOfLoad(diff);
      return { commit: e.commit, date: e.date, file: e.file, path: e.path, before: e.before, after: e.after,
        witness: f.witness, old: f.old, new: f.new, live: f.live ?? diff.live,
        ...(diff.oldLoadStatus ? { oldLoads: diff.oldLoadStatus } : {}) };
    });
}

/** A new disagreement where the old regex did not load in both engines: no old answers to show. */
export function findingOfLoad(diff) {
  const py = diff.matchedBy === 'python';
  return { witness: diff.witness, old: null, new: { python: py, javascript: !py } };
}

/** Trace each false friend in today's census to the commit that first added it. */
function blame(births, verdicts, censusRows, censusDate) {
  const first = new Map();
  for (const b of births) if (!first.has(b.pattern)) first.set(b.pattern, b);
  const friends = censusRows.filter((r) => r.verdict === 'different');
  const traced = [];
  for (const r of friends) {
    const b = first.get(r.pattern);
    if (!b) continue;
    const years = (Date.parse(censusDate) - Date.parse(b.date)) / (365.25 * 864e5);
    traced.push({ pattern: r.pattern, commit: b.commit, date: b.date, file: b.file, byEdit: b.byEdit,
      years: Number(years.toFixed(2)) });
  }
  traced.sort((x, y) => x.date.localeCompare(y.date) || x.pattern.localeCompare(y.pattern));
  const ages = traced.map((t) => t.years).sort((a, b) => a - b);
  return {
    falseFriends: friends.length, traced: traced.length,
    byEdit: traced.filter((t) => t.byEdit).length,
    medianYears: ages.length ? ages[ages.length >> 1] : null,
    olderThanFiveYears: ages.filter((y) => y > 5).length,
    oldest: traced[0] ?? null, rows: traced,
  };
}

function summarise(log, events, decided, live, census, censusDate, head) {
  const { files, edits, births } = events;
  const { diffs, verdicts } = decided;
  const newVerdicts = {};
  const born = new Set(births.map((b) => b.pattern));
  for (const [p, v] of verdicts) if (born.has(p)) newVerdicts[v.verdict] = (newVerdicts[v.verdict] ?? 0) + 1;
  const dates = log.changes.map((c) => c.date);
  return {
    commit: head, schemastore: SCHEMASTORE_COMMIT, python: PYTHON,
    from: dates[0], to: dates[dates.length - 1], commits: log.commits, files,
    edits: countEdits(edits, diffs),
    newRegexes: { total: births.length, distinct: born.size, verdicts: newVerdicts },
    ...transitions(edits, verdicts),
    live: { ...live, contradicted: live.contradicted.length, contradictions: live.contradicted },
    blame: blame(births, verdicts, census.rows, censusDate),
    regressions: rowsFor('newDisagreement', edits, diffs),
    repairs: rowsFor('resolvedDisagreement', edits, diffs),
  };
}

function cell(text, max = 60) {
  const shown = showString(text);
  return '`' + (shown.length > max ? shown.slice(0, max - 3) + '...' : shown).replaceAll('|', '\\|')
    .replaceAll('`', "'") + '`';
}

function markdown(h) {
  const e = h.edits;
  const b = h.blame;
  const row = (r) => `| [\`${r.commit.slice(0, 8)}\`](${REPO}/commit/${r.commit}) | ${r.date} | ${r.file} `
    + `| ${cell(r.before)} | ${cell(r.after)} | ${cell(r.witness, 20)} | ${r.live ? 'yes' : 'NO'} |`;
  return [
    '# SchemaStore history',
    '',
    `Every commit that changed a schema in [SchemaStore](${REPO}), from ${h.from} to ${h.to}`
      + ` ([\`${h.schemastore.slice(0, 8)}\`](${REPO}/commit/${h.schemastore}), the commit the census reads),`
      + ` compared with Python ${h.python} and JavaScript by \`--diff-schema\`'s four-machine walk.`,
    '',
    '| | Count |', '|---|---:|',
    `| Commits | ${h.commits.toLocaleString('en')} |`,
    `| Schema file changes (added, changed, removed) | ${h.files.added.toLocaleString('en')}, `
      + `${h.files.modified.toLocaleString('en')}, ${h.files.deleted.toLocaleString('en')} |`,
    `| Regex edits (distinct) | ${e.total.toLocaleString('en')} (${e.distinct.toLocaleString('en')}) |`,
    `| ... meaning unchanged in both languages | ${e.equivalent.toLocaleString('en')} |`,
    `| ... made Python and JavaScript disagree (regressions) | ${e.newDisagreement} |`,
    `| ... made them agree again (repairs) | ${e.resolvedDisagreement} |`,
    `| ... undecided, won't load, not supported | ${e.undecided}, ${e.wontLoad}, ${e.notSupported} |`,
    `| New regexes (distinct) | ${h.newRegexes.total.toLocaleString('en')} `
      + `(${h.newRegexes.distinct.toLocaleString('en')}) |`,
    `| ... a false friend from the day it was added | ${(h.newRegexes.verdicts.different ?? 0).toLocaleString('en')} |`,
    `| Edits that turned a regex meaning the same in both languages into a false friend | ${h.broke.length} |`,
    `| Edits that turned a false friend into a regex meaning the same in both | ${h.fixed.length} |`,
    `| Strings replayed live | ${h.live.strings.toLocaleString('en')}: ${h.live.agreed.toLocaleString('en')} agreed,`
      + ` ${h.live.contradicted} contradicted, ${h.live.unchecked} unchecked |`,
    '',
    '## How long the false friends have been there',
    '',
    `Of the ${b.falseFriends.toLocaleString('en')} false friends in the census, ${b.traced.toLocaleString('en')}`
      + ` were traced to the commit that first added them (${b.byEdit} by editing an older regex). The median one`
      + ` has been in SchemaStore ${b.medianYears} years; ${b.olderThanFiveYears} for more than five, the oldest`
      + ` since ${b.oldest?.date} (${b.oldest?.file}).`,
    '',
    `## Edits that made a portable regex a false friend (${h.broke.length})`,
    '',
    '| Commit | Date | File | Before | After | String | Matches in |', '|---|---|---|---|---|---|---|',
    ...h.broke.map((r) => `| [\`${r.commit.slice(0, 8)}\`](${REPO}/commit/${r.commit}) | ${r.date} | ${r.file} `
      + `| ${cell(r.before)} | ${cell(r.after)} | ${cell(r.witness, 20)} | ${r.matchedBy} only |`),
    '',
    `## Every edit that added a string Python and JavaScript disagree on (${h.regressions.length})`,
    '',
    '| Commit | Date | File | Before | After | String | Live |', '|---|---|---|---|---|---|---|',
    ...h.regressions.map(row),
    '',
    `## Every edit that removed one (${h.repairs.length})`,
    '',
    '| Commit | Date | File | Before | After | String | Live |', '|---|---|---|---|---|---|---|',
    ...h.repairs.map(row),
    '',
    'Made by `node tools/history.mjs <schemastore checkout>`. "Live" means the string was run on the old and new'
      + ' regex in Node and in Python, and each answer matched the claim.',
    '',
  ].join('\n');
}

async function main([checkout]) {
  if (!checkout) {
    console.error('Usage: node tools/history.mjs <schemastore checkout>');
    return 1;
  }
  if (git(checkout, ['rev-parse', 'HEAD']).trim() !== SCHEMASTORE_COMMIT) {
    console.error(`Check out ${SCHEMASTORE_COMMIT} in ${checkout} first.`);
    return 1;
  }
  const log = readLog(git(checkout, ['log', '--no-merges', '--reverse', '--format=C %H %cs', '--raw',
    '--no-abbrev', '--no-renames', '--', FOLDER]));
  const ids = new Set(log.changes.flatMap((c) => [c.oldBlob, c.newBlob]).filter((id) => id !== ZERO));
  const events = eventsOf(log.changes, readBlobs(checkout, ids));
  const decided = decide(events.edits, events.births);
  const live = await replay(decided.diffs, decided.verdicts);
  const census = JSON.parse(readFileSync(join(ROOT, 'docs', 'census.json'), 'utf8'));
  const censusDate = git(checkout, ['log', '-1', '--format=%cs', SCHEMASTORE_COMMIT]).trim();
  const head = spawnSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const history = summarise(log, events, decided, live, census, censusDate, head);
  writeFileSync(join(ROOT, 'docs', 'history.json'), asciiJson(history, 2) + '\n');
  writeFileSync(join(ROOT, 'docs', 'history.md'), markdown(history));
  console.error(`wrote docs/history.json and docs/history.md: ${history.edits.newDisagreement} regressions,`
    + ` ${history.edits.resolvedDisagreement} repairs, ${history.live.contradicted} live contradictions`);
  return history.live.contradicted ? 1 : 0;
}

// Run only as a script, so the tests can import readLog and eventsOf.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((code) => (process.exitCode = code), (error) => {
    console.error(error.stack ?? error);
    process.exitCode = 4;
  });
}
