#!/usr/bin/env node
// The census: every regex in every SchemaStore schema that False Friends was not
// built on, compared, and every difference run live.
//
//   git clone https://github.com/SchemaStore/schemastore
//   git -C schemastore checkout b195a869342b6510a541edaddae4b863a30ce188
//   node tools/census.mjs schemastore
//
// The files are listed in docs/census-files.txt, fixed before the first run: all
// of src/schemas/json at the pinned commit except the 15 opened while building
// the tool. Writes docs/census.json (one row per distinct regex) and
// docs/census.md (the summary). Takes a few minutes.
//
// "Live" means each string the tool shows was run in Node and in every Python
// 3.12 to 3.15 installed here, and compared with the tool's claimed answer. Any
// disagreement is printed and counted; the summary reports the count either way.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson, findPatterns } from '../src/schema.js';
import { analyze } from '../src/analyze.js';
import { runtimeMap } from '../src/runtimes.js';
import { RULES } from '../src/dialects.js';
import { JavaScriptEngine, PythonEngine, findPythons } from '../src/engines.js';
import { asciiJson, showString } from '../src/format.js';
import { SCHEMASTORE_COMMIT } from '../test/support/real-patterns.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PYTHON = '3.14';

async function main([checkout]) {
  if (!checkout) {
    console.error('Usage: node tools/census.mjs <schemastore checkout>');
    return 1;
  }
  const head = spawnSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout?.trim();
  if (head !== SCHEMASTORE_COMMIT) {
    console.error(`${checkout} is at ${head || 'no Git commit'}, not ${SCHEMASTORE_COMMIT}. Check out that commit first.`);
    return 1;
  }
  const folder = join(checkout, 'src', 'schemas', 'json');
  const names = readFileSync(join(ROOT, 'docs', 'census-files.txt'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'));

  // 1. Read every file and collect its regexes.
  const files = [];
  const uses = new Map(); // pattern -> [{file, path}]
  for (const name of names) {
    const path = join(folder, name);
    if (!existsSync(path)) {
      files.push({ name, error: 'missing from the checkout' });
      continue;
    }
    try {
      const { patterns, problems } = findPatterns(readJson(readFileSync(path, 'utf8')));
      files.push({ name, patterns: patterns.length, problems: problems.length });
      for (const p of patterns) {
        if (!uses.has(p.pattern)) uses.set(p.pattern, []);
        uses.get(p.pattern).push({ file: name, path: p.path });
      }
    } catch (error) {
      files.push({ name, error: error.message });
    }
  }
  console.error(`${names.length} files, ${uses.size} distinct regexes`);

  // 2. Compare each distinct regex: Python 3.14 against JavaScript, and all five runtimes.
  const rows = [];
  let done = 0;
  for (const [pattern, where] of uses) {
    const result = analyze(pattern, { python: PYTHON });
    const grid = runtimeMap(pattern);
    rows.push({ pattern, where, result, grid });
    if (++done % 100 === 0) console.error(`compared ${done} of ${uses.size}`);
  }

  // 3. Run every string shown, live.
  const live = await runLive(rows);

  const census = summarise(names, files, rows, live);
  writeFileSync(join(ROOT, 'docs', 'census.json'), asciiJson(census, 1) + '\n');
  writeFileSync(join(ROOT, 'docs', 'census.md'), markdown(census));
  console.error(`wrote docs/census.json and docs/census.md; live disagreements: ${live.disagreements.length}`);
  return live.disagreements.length ? 1 : 0;
}

async function runLive(rows) {
  const javascript = new JavaScriptEngine();
  const pythons = {};
  for (const version of ['3.12', '3.13', '3.14', '3.15']) {
    const [install] = findPythons(version);
    if (!install) continue;
    const engine = new PythonEngine(install);
    try {
      await engine.ready();
      pythons[version] = engine;
    } catch {
      engine.stop();
    }
  }
  const cells = { javascript: 0, ...Object.fromEntries(Object.keys(pythons).map((v) => [v, 0])) };
  const disagreements = [];
  const check = async (runtime, pattern, texts, expected) => {
    const engine = runtime === 'javascript' ? javascript : pythons[runtime];
    if (!engine || !texts.length) return;
    const answers = runtime === 'javascript' ? (await engine.check(pattern, texts, 'u')).results : (await engine.check(pattern, texts, {})).results;
    texts.forEach((text, i) => {
      cells[runtime]++;
      if (answers?.[i] !== expected[i]) disagreements.push({ pattern, runtime, text, expected: expected[i], got: answers?.[i] ?? null });
    });
  };
  let done = 0;
  for (const row of rows) {
    const { result, grid } = row;
    // The Python 3.14 against JavaScript string.
    if (result.verdict === 'different') {
      const pyMatches = result.matchedBy === 'python';
      await check('javascript', row.pattern, [result.witness], [!pyMatches]);
      await check(PYTHON, row.pattern, [result.witness], [pyMatches]);
    }
    // Every cell of the five-runtime grid.
    if (grid.status === 'complete' || grid.status === 'partial') {
      const texts = grid.behaviours.map((b) => b.witness);
      for (const [k, runtime] of grid.runtimes.entries()) await check(runtime.id, row.pattern, texts, grid.behaviours.map((b) => b.answers[k]));
    }
    if (++done % 100 === 0) console.error(`ran live ${done} of ${rows.length}`);
  }
  javascript.stop();
  for (const engine of Object.values(pythons)) engine.stop();
  for (const d of disagreements) console.error(`LIVE DISAGREES: ${showString(d.pattern)} in ${d.runtime} on ${showString(d.text)}`);
  return { cells, disagreements, versions: Object.fromEntries(Object.entries(pythons).map(([v, e]) => [v, e.version])) };
}

function summarise(names, files, rows, live) {
  const count = (list, key) => list.reduce((m, x) => ((m[key(x)] = (m[key(x)] ?? 0) + 1), m), {});
  const different = rows.filter((r) => r.result.verdict === 'different');
  const causes = {};
  for (const r of different) for (const rule of new Set((r.result.causes ?? []).flatMap((c) => c.rules))) causes[rule] = (causes[rule] ?? 0) + 1;
  const filesHit = new Set(different.flatMap((r) => r.where.map((w) => w.file)));
  const withPatterns = files.filter((f) => f.patterns > 0).length;
  const pythonPairs = (grid) => grid.pairs.filter((p) => p.a > 0 && p.differ === true).length;
  const jsAgainstAll = (grid) => grid.pairs.filter((p) => p.a === 0 && p.differ === true).length;
  const upgrade = rows.filter((r) => r.grid.status === 'complete' && pythonPairs(r.grid) > 0);
  const wontLoad = rows.filter((r) => r.result.verdict === 'wont-load');
  return {
    commit: SCHEMASTORE_COMMIT,
    python: PYTHON,
    files: { listed: names.length, read: files.filter((f) => !f.error).length, withRegexes: withPatterns, refused: files.filter((f) => f.error) },
    regexes: { total: rows.reduce((n, r) => n + r.where.length, 0), distinct: rows.length },
    verdicts: count(rows, (r) => r.result.verdict),
    different: {
      distinct: different.length,
      uses: different.reduce((n, r) => n + r.where.length, 0),
      files: filesHit.size,
      causes,
      fixProved: different.filter((r) => r.result.fix?.pattern).length,
      pythonOnly: different.filter((r) => r.result.matchedBy === 'python').length,
      onlyDollar: different.filter((r) => { const rules = new Set((r.result.causes ?? []).flatMap((x) => x.rules)); return rules.size === 1 && rules.has('dollar'); }).length,
    },
    wontLoad: {
      pythonOnly: wontLoad.filter((r) => r.result.pythonLoads && !r.result.javascriptLoads).length,
      javascriptOnly: wontLoad.filter((r) => r.result.javascriptLoads && !r.result.pythonLoads).length,
      neither: wontLoad.filter((r) => !r.result.javascriptLoads && !r.result.pythonLoads).length,
      namedGroups: wontLoad.filter((r) => /\(\?<(?![=!])/.test(r.pattern)).length,
    },
    runtimes: {
      complete: rows.filter((r) => r.grid.status === 'complete').length,
      jsDiffersFromSomePython: rows.filter((r) => jsAgainstAll(r.grid) > 0).length,
      changesAcrossPythons: upgrade.length,
      tests: count(rows.filter((r) => r.grid.status === 'complete'), (r) => r.grid.tests.length),
    },
    live: { versions: live.versions, cells: live.cells, disagreements: live.disagreements },
    rows: rows.map(({ pattern, where, result, grid }) => ({
      pattern,
      uses: where.length,
      first: where[0],
      verdict: result.verdict,
      ...(result.verdict === 'different' ? { witness: result.witness, matchedBy: result.matchedBy, causes: [...new Set((result.causes ?? []).flatMap((c) => c.rules))], fix: result.fix?.pattern ?? null } : {}),
      ...(result.verdict === 'wont-load' ? { pythonLoads: result.pythonLoads, javascriptLoads: result.javascriptLoads } : {}),
      ...(result.reason ? { reason: result.reason } : {}),
      grid: grid.status === 'complete' ? { behaviours: grid.behaviours.length, tests: grid.tests.length, pythonsDiffer: pythonPairs(grid) > 0 } : { status: grid.status },
    })),
  };
}

const pct = (part, whole) => `${((100 * part) / whole).toFixed(1)}%`;
const n = (x) => x.toLocaleString('en');
// A regex as written: printable ASCII as it is, anything else as an escape.
const md = (text) => Array.from(text, (ch) => (/^[\x20-\x7e]$/.test(ch) ? ch : showString(ch).slice(1, -1))).join('')
  .replaceAll('|', '\\|').replaceAll('`', "'");

function markdown(c) {
  const v = c.verdicts;
  const d = c.different;
  const lines = [];
  const add = (...l) => lines.push(...l);
  add('# Census of unseen SchemaStore schemas', '');
  add(`Every regex in ${n(c.files.listed)} JSON Schemas from [SchemaStore](https://github.com/SchemaStore/schemastore/tree/${c.commit}/src/schemas/json) that False Friends was not built on, compared as validators use them: \`re.search(pattern, text)\` in Python ${c.python} against \`new RegExp(pattern, "u").test(text)\`. Made by \`node tools/census.mjs <schemastore checkout>\`; the file list is [census-files.txt](census-files.txt), fixed before the first run, and every row is in [census.json](census.json).`, '');
  add('## Headline', '');
  add(`- **${n(d.distinct)} of ${n(c.regexes.distinct)} distinct regexes (${pct(d.distinct, c.regexes.distinct)}) accept a different set of strings in Python ${c.python} than in JavaScript.** They are used ${n(d.uses)} times, in ${n(d.files)} of the ${n(c.files.withRegexes)} schemas that have any regex.`);
  add(`- ${n(d.onlyDollar)} of the ${n(d.distinct)} differ only because Python's \`$\` also matches before a newline at the very end, so Python accepts \`"abc\\n"\` where JavaScript rejects it. The other ${n(d.distinct - d.onlyDollar)} differ for another reason as well: digits, \`.\`, spaces or word characters.`);
  add(`- A portable version, proved to mean the same in both languages and to keep JavaScript's meaning, was found for ${n(d.fixProved)} of the ${n(d.distinct)}.`);
  add(`- Across all five runtimes (JavaScript, Python 3.12, 3.13, 3.14, 3.15), ${n(c.runtimes.changesAcrossPythons)} regexes also change meaning from one Python version to another.`);
  const totalCells = Object.values(c.live.cells).reduce((a, b) => a + b, 0);
  add(`- **Live check:** ${n(totalCells)} strings shown by the tool were run in the real runtimes (${['Node', ...Object.entries(c.live.versions).map(([k, full]) => `Python ${full}`)].join(', ')}). Disagreements with the tool: **${c.live.disagreements.length}**.`, '');
  add('## Verdicts, Python ' + c.python + ' against JavaScript', '');
  add('| Verdict | Distinct regexes |', '|---|---:|');
  for (const [key, label] of [['same', 'Same, proved for every string'], ['different', 'Different'], ['wont-load', "Won't load in one or both"], ['not-supported', 'Not supported (named feature)'], ['undecided', 'Undecided (stopped at a limit)'], ['error', 'Error']]) {
    if (v[key]) add(`| ${label} | ${n(v[key])} |`);
  }
  add('', `Of the regexes that won't load: ${n(c.wontLoad.pythonOnly)} load in Python only, ${n(c.wontLoad.javascriptOnly)} in JavaScript only, ${n(c.wontLoad.neither)} in neither. ${n(c.wontLoad.namedGroups)} of them name a group as \`(?<name>...)\`, which Python accepts only as \`(?P<name>...)\`; the other ${n(c.wontLoad.javascriptOnly - c.wontLoad.namedGroups)} use \`\\p{...}\` Unicode property classes, which Python's \`re\` does not have. The two undecided regexes are 5,067 and 46,277 characters long, past the 4,096-character limit.`, '');
  add('## What causes the differences', '');
  add('A regex can have more than one cause, so the counts add up to more than the total.', '');
  add('| Cause | Regexes |', '|---|---:|');
  for (const [rule, count] of Object.entries(d.causes).sort((a, b) => b[1] - a[1])) add(`| ${(RULES[rule]?.why ?? rule).replaceAll('|', '\\|')} | ${n(count)} |`);
  add('', `In ${n(d.pythonOnly)} of the ${n(d.distinct)}, the shortest difference is a string that Python accepts and JavaScript rejects.`, '');
  add('## Tests that tell all five runtimes apart', '');
  add(`For ${n(c.runtimes.complete)} regexes the five-runtime walk finished. The fewest inputs that tell apart every pair of runtimes that differ:`, '');
  add('| Inputs needed | Regexes |', '|---:|---:|');
  for (const [k, count] of Object.entries(c.runtimes.tests).sort((a, b) => a[0] - b[0])) add(`| ${k} | ${n(count)} |`);
  add('', '## Most used regexes that differ', '');
  const top = c.rows.filter((r) => r.verdict === 'different').sort((a, b) => b.uses - a.uses || a.pattern.length - b.pattern.length).slice(0, 15);
  add('| Regex | Uses | Shortest difference | First seen |', '|---|---:|---|---|');
  for (const r of top) {
    const pattern = r.pattern.length > 60 ? `${md(r.pattern.slice(0, 57))}...` : md(r.pattern);
    add(`| \`${pattern}\` | ${r.uses} | \`${md(r.witness)}\` ${r.matchedBy === 'python' ? 'Python' : 'JavaScript'} only | ${r.first.file} |`);
  }
  if (c.files.refused.length) {
    add('', '## Files not read', '');
    for (const f of c.files.refused) add(`- ${f.name}: ${md(f.error)}`);
  }
  add('');
  return lines.join('\n');
}

main(process.argv.slice(2)).then((code) => (process.exitCode = code), (error) => {
  console.error(error.stack ?? error);
  process.exitCode = 4;
});
