#!/usr/bin/env node
// Benchmark: would ordinary hand-written tests have caught these false friends?
//
// The census (docs/census.json) holds every distinct regex in SchemaStore. For each one that both
// engines load, this runs three hand-written test lists in the real engines: Python re.search and
// JavaScript new RegExp(pattern, "u").test, the comparison the census uses. A list "catches" a
// pattern when some string in it gets a different answer from the two engines.
//
//   node tools/benchmark.mjs            run it and write docs/benchmark.json
//   node tools/benchmark.mjs --check    run it and fail if docs/benchmark.json differs
//
// Two numbers come out for each list:
//   caught   of the patterns proved DIFFERENT (every one confirmed live in the census), how many
//            the list exposes. False Friends finds all of them, with the shortest string.
//   flagged  of the patterns proved SAME, how many the list finds a difference in. Any at all
//            would mean a wrong proof, so this half checks the tool, not the lists.
//
// The lists were written as a developer would write them, before any count was taken, and are
// kept here exactly as run. Characters outside ASCII are given as code points.

import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { findPythons } from '../src/engines.js';
import { asciiJson } from '../src/format.js';

const ROOT = new URL('../', import.meta.url);
const OUT = new URL('docs/benchmark.json', ROOT);
const chars = (...codes) => String.fromCodePoint(...codes);

// Strings a developer would try for a field validated by a regex.
const ORDINARY = ['', '0', '1', 'a', 'a1', 'abc', 'test', '123', 'true', 'false', '-1', '0.0.0',
  'example.com', 'x@y.z', '/', ' '];
// The same, each also with a newline at the end: the case people learn about from a bug report.
const NEWLINES = [...ORDINARY, ...ORDINARY.map((s) => s + '\n')];
// And a careful tester's Unicode and control characters.
const UNICODE = [...NEWLINES,
  chars(0xe9), chars(0xdf), chars(0x130), chars(0x212a), chars(0xa0), chars(0x2028), '\t', '\r',
  '\r\n', chars(0x0b), chars(0x0c), chars(0x660), chars(0x1f600), 'a\nb', 'caf' + chars(0xe9), chars(0xaa)];

export const LISTS = { ordinary: ORDINARY, 'ordinary + newline': NEWLINES, 'ordinary + newline + Unicode': UNICODE };

// Each pattern is compiled once; each string gets a yes or no. A pattern Python rejects gets null.
const PYTHON = `
import json, re, sys
data = json.load(sys.stdin)
out = []
for p in data["patterns"]:
    try:
        r = re.compile(p)
    except Exception:
        out.append(None)
        continue
    out.append([r.search(s) is not None for s in data["strings"]])
json.dump(out, sys.stdout)
`;

function pythonAnswers(install, patterns, strings) {
  const run = spawnSync(install.command, [...install.args, '-X', 'utf8', '-I', '-c', PYTHON], {
    input: JSON.stringify({ patterns, strings }), encoding: 'utf8', maxBuffer: 1 << 28, timeout: 600000,
  });
  if (run.status !== 0) throw new Error(`Python failed: ${run.stderr || run.error}`);
  return JSON.parse(run.stdout);
}

function javascriptAnswers(patterns, strings) {
  return patterns.map((p) => {
    try {
      const regex = new RegExp(p, 'u');
      return strings.map((s) => regex.test(s));
    } catch {
      return null;
    }
  });
}

/** Runs every list on the given census rows; returns, per list, the indices of rows it splits. */
export function splitRows(install, rows) {
  const strings = UNICODE;
  const patterns = rows.map((r) => r.pattern);
  const py = pythonAnswers(install, patterns, strings);
  const js = javascriptAnswers(patterns, strings);
  const result = {};
  for (const [name, list] of Object.entries(LISTS)) {
    const upTo = list.length;
    result[name] = [];
    rows.forEach((_, i) => {
      if (!py[i] || !js[i]) return;
      for (let k = 0; k < upTo; k++) {
        if (py[i][k] !== js[i][k]) {
          result[name].push(i);
          return;
        }
      }
    });
  }
  return result;
}

// A ten-line linter, the cheap alternative a reviewer suggests: flag any pattern that uses a part
// whose meaning differs between the languages somewhere: \d \w \s \b or their capitals anywhere,
// or an unescaped `$` or `.` outside a class. It gives no string and no fix, and it cannot tell a
// pattern where the part is harmless from one where it splits the languages.
export function naiveLint(pattern) {
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\') {
      if ('dwsbDWSB'.includes(pattern[i + 1] ?? '')) return true;
      i++;
    } else if (inClass) {
      if (c === ']') inClass = false;
    } else if (c === '[') {
      inClass = true;
      // A `]` first in a class is a literal in Python; skip it so it does not end the class.
      if (pattern[i + 1] === '^') i++;
      if (pattern[i + 1] === ']') i++;
    } else if (c === '$' || c === '.') {
      return true;
    }
  }
  return false;
}

export function benchmark(install) {
  const census = JSON.parse(readFileSync(new URL('docs/census.json', ROOT), 'utf8'));
  const rows = census.rows.filter((r) => r.verdict === 'different' || r.verdict === 'same');
  const split = splitRows(install, rows);
  const lists = {};
  for (const [name, list] of Object.entries(LISTS)) {
    const hits = split[name].map((i) => rows[i]);
    const caught = hits.filter((r) => r.verdict === 'different');
    lists[name] = {
      strings: list.length,
      caught: caught.length,
      missed: census.verdicts.different - caught.length,
      flagged: hits.filter((r) => r.verdict === 'same').length,
    };
  }
  return {
    census: { commit: census.commit, python: census.python },
    compared: 're.search(pattern, text) against new RegExp(pattern, "u").test(text)',
    different: census.verdicts.different,
    same: census.verdicts.same,
    lists,
    linter: lintRows(rows, census.verdicts.different),
  };
}

function lintRows(rows, different) {
  const flagged = rows.filter((r) => naiveLint(r.pattern));
  const caught = flagged.filter((r) => r.verdict === 'different').length;
  return {
    rule: 'flag \\d \\w \\s \\b or a capital anywhere, or an unescaped $ or . outside a class',
    caught,
    missed: different - caught,
    falseAlarms: flagged.filter((r) => r.verdict === 'same').length,
  };
}

async function main(args) {
  const census = JSON.parse(readFileSync(new URL('docs/census.json', ROOT), 'utf8'));
  const install = findPythons(census.python).next().value;
  if (!install) {
    console.error(`Python ${census.python} is needed: the census was made with it.`);
    return 3;
  }
  const result = benchmark(install);
  const report = asciiJson(result, 2) + '\n';
  if (args.includes('--check')) {
    if (readFileSync(OUT, 'utf8') === report) return 0;
    console.error('docs/benchmark.json is out of date: run node tools/benchmark.mjs');
    return 1;
  }
  writeFileSync(OUT, report);
  for (const [name, list] of Object.entries(result.lists)) {
    console.log(`${name.padEnd(30)} ${String(list.strings).padStart(3)} strings: caught ${list.caught}`
      + ` of ${result.different}, flagged ${list.flagged} of ${result.same} proved same`);
  }
  return 0;
}

if (process.argv[1]?.endsWith('benchmark.mjs')) {
  process.exitCode = await main(process.argv.slice(2));
}
