// Test 7: reading. The shared parser is the one place where a mistake could make
// both languages look alike and produce a wrong SAME, so it is checked three ways:
//   1. whether each pattern loads, against Python's re and V8;
//   2. the shape of what was read (its shortest and longest match, and its number
//      of groups), against Python's own parser, re._parser;
//   3. behaviour on the small-world strings, against both real engines.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { parse, PatternError, Unsupported, LimitReached } from '../src/parse.js';
import { python as pythonDialect, javascript as javascriptDialect } from '../src/dialects.js';
import { matcher } from '../src/backward.js';
import { Alphabet, setsOf } from '../src/machine.js';
import { showString } from '../src/format.js';
import { jsFlags } from '../src/options.js';
import { findPythons } from '../src/engines.js';
import { VERSION, NOTICE, LIVE, python, stopPython, recorded } from './support/python.js';
import { allStrings, decodeBits, SMALL_WORLD_CHARS } from './support/text.js';
import { randomPatterns } from './support/patterns.js';
import { SYNTAX_ROWS, READING_PATTERNS } from './support/reading-patterns.js';
import { differentialCases, DIFF_SEED } from './support/differential.js';

after(stopPython);

const STRINGS = allStrings(SMALL_WORLD_CHARS, 3);

function readStatus(pattern, dialect) {
  try {
    return { status: 'ok', ast: parse(pattern, dialect).ast };
  } catch (error) {
    if (error instanceof PatternError) return { status: 'error' };
    if (error instanceof Unsupported) return { status: 'unsupported' };
    if (error instanceof LimitReached) return { status: 'limit' };
    throw error;
  }
}

function realJavaScriptLoads(pattern) {
  try {
    new RegExp(pattern, 'u');
    return true;
  } catch {
    return false;
  }
}

/** Shortest and longest match length, worked out the way Python's getwidth() does. */
function widthOf(node) {
  switch (node.type) {
    case 'empty':
    case 'look':
    case 'assert':
      return [0, 0];
    case 'set':
      return [1, 1];
    case 'group':
      return widthOf(node.item);
    case 'seq':
      return node.items.map(widthOf).reduce(([a, b], [c, d]) => [a + c, b + d], [0, 0]);
    case 'alt': {
      const widths = node.items.map(widthOf);
      return [Math.min(...widths.map((w) => w[0])), Math.max(...widths.map((w) => w[1]))];
    }
    case 'repeat': {
      const [lo, hi] = widthOf(node.item);
      // Python: an unbounded repeat of something that can match a character is unbounded.
      const max = node.max === Infinity ? (hi > 0 ? Infinity : 0) : hi * node.max;
      return [lo * node.min, max];
    }
    default:
      throw new Error(node.type);
  }
}

function groupsOf(node) {
  let count = node.type === 'group' && node.capture ? 1 : 0;
  if (node.item) count += groupsOf(node.item);
  if (node.items) for (const item of node.items) count += groupsOf(item);
  return count;
}

const ALL = READING_PATTERNS;

test(NOTICE, () => {});

test('JavaScript: our reader loads exactly what V8 loads', () => {
  const dialect = javascriptDialect();
  for (const pattern of ALL) {
    const ours = readStatus(pattern, dialect).status;
    const real = realJavaScriptLoads(pattern);
    if (ours === 'unsupported' || ours === 'limit') continue; // makes no claim
    const why = `${showString(pattern)}: V8 ${real ? 'loads' : 'rejects'} it, our reader says ${ours}`;
    assert.equal(ours === 'ok', real, why);
  }
});

test(`Python ${VERSION}: our reader loads exactly what re loads, with the same shape as re._parser`, async () => {
  const py = await python();
  const record = py ? null : recorded('reading');
  if (!py) assert.ok(record, 'no live Python and no recorded answers');
  const dialect = pythonDialect(VERSION);
  let shapes = 0;
  for (const pattern of ALL) {
    const ours = readStatus(pattern, dialect);
    const real = py ? await py.check(pattern, []) : record[pattern];
    assert.ok(real, `${showString(pattern)} missing from recorded answers; run node test/record.js`);
    if (ours.status === 'unsupported' || ours.status === 'limit') continue;
    const why = `${showString(pattern)}: Python ${real.loads ? 'loads' : 'rejects'} it, our reader says ${ours.status}`;
    assert.equal(ours.status === 'ok', real.loads, why);
    if (ours.status !== 'ok') continue;
    const shape = py ? await py.shape(pattern) : record[pattern];
    const [lo, hi] = widthOf(ours.ast);
    assert.deepEqual([lo, hi === Infinity ? 'inf' : hi], shape.width, `${showString(pattern)}: width`);
    assert.equal(groupsOf(ours.ast), shape.groups, `${showString(pattern)}: groups`);
    shapes++;
  }
  assert.ok(shapes > 500, `${shapes} shapes compared`);
});

test('generated patterns behave like both real engines on the small-world strings', async () => {
  const py = await python();
  const record = py ? null : recorded('reading');
  const pyDialect = pythonDialect(VERSION);
  const jsDialect = javascriptDialect();
  let compared = 0;
  for (const pattern of [...SYNTAX_ROWS, ...randomPatterns(3000)]) {
    const pr = readStatus(pattern, pyDialect);
    const jr = readStatus(pattern, jsDialect);
    if (pr.status === 'ok') {
      const machine = matcher(pr.ast, pyDialect, new Alphabet(setsOf(pr.ast, pyDialect)));
      const real = py ? (await py.check(pattern, STRINGS)).results : decodeBits(record[pattern].bits, STRINGS.length);
      STRINGS.forEach((s, k) => {
        assert.equal(machine.matches(s), real[k], `Python: ${showString(pattern)} on ${showString(s)}`);
      });
      compared++;
    }
    if (jr.status === 'ok') {
      const machine = matcher(jr.ast, jsDialect, new Alphabet(setsOf(jr.ast, jsDialect)));
      const regex = new RegExp(pattern, 'u');
      STRINGS.forEach((s) => {
        assert.equal(machine.matches(s), regex.test(s), `JavaScript: ${showString(pattern)} on ${showString(s)}`);
      });
      compared++;
    }
  }
  assert.ok(compared > 1000, `${compared} readings compared`);
});

const PY_DIFF_BATCH = `
import json, re, sys, warnings
jobs = json.load(sys.stdin)
out = []
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    for j in jobs:
        flags = re.I if j["options"].get("ignoreCase") else 0
        r = re.compile(j["pattern"], flags)
        out.append([r.search(s) is not None for s in j["inputs"]])
json.dump(out, sys.stdout)
`;

function runPythonDiffBatch(jobs) {
  if (!LIVE || jobs.length === 0) return null;
  const install = findPythons(VERSION).next().value;
  if (!install) return null;
  const run = spawnSync(install.command, [...install.args, '-I', '-X', 'utf8', '-c', PY_DIFF_BATCH], {
    input: JSON.stringify(jobs), encoding: 'utf8', maxBuffer: 1 << 24, timeout: 30000, windowsHide: true,
  });
  assert.equal(run.status, 0, run.stderr || String(run.error));
  return JSON.parse(run.stdout);
}

test('per-side differential: 64 seeded lookbehind, negated property and boundary cases match each engine', (t) => {
  const cases = differentialCases(DIFF_SEED);
  assert.equal(cases.length, 64);
  const seen = {
    js: Object.fromEntries(['lookbehind-alt', 'neg-property', 'boundary'].map((f) => [f, { pos: 0, neg: 0 }])),
    py: Object.fromEntries(['lookbehind-alt', 'boundary'].map((f) => [f, { pos: 0, neg: 0 }])),
  };
  let jsChecks = 0;
  let pyChecks = 0;
  for (const c of cases) {
    if (!c.javascript) continue;
    const dialect = javascriptDialect(c.options);
    const { ast } = parse(c.pattern, dialect);
    const machine = matcher(ast, dialect, new Alphabet(setsOf(ast, dialect)));
    const regex = new RegExp(c.pattern, jsFlags(c.options));
    for (const s of c.inputs) {
      const real = regex.test(s);
      seen.js[c.family][real ? 'pos' : 'neg']++;
      const where = `seed=${DIFF_SEED} side=js pattern=${showString(c.pattern)} `
        + `input=${showString(s)} options=${JSON.stringify(c.options)}`;
      assert.equal(machine.matches(s), real, where);
      jsChecks++;
    }
  }
  for (const [family, hits] of Object.entries(seen.js)) {
    assert.ok(hits.pos > 0 && hits.neg > 0, `JS ${family} needs both pos and neg: ${JSON.stringify(hits)}`);
  }

  const pyJobs = cases.filter((c) => c.python);
  const pyAnswers = runPythonDiffBatch(pyJobs);
  let pyOmitted = 0;
  if (pyAnswers) {
    pyJobs.forEach((c, idx) => {
      const dialect = pythonDialect(VERSION, c.options);
      const { ast } = parse(c.pattern, dialect);
      const machine = matcher(ast, dialect, new Alphabet(setsOf(ast, dialect)));
      c.inputs.forEach((s, k) => {
        const real = pyAnswers[idx][k];
        seen.py[c.family][real ? 'pos' : 'neg']++;
        const where = `seed=${DIFF_SEED} side=python pattern=${showString(c.pattern)} `
          + `input=${showString(s)} options=${JSON.stringify(c.options)}`;
        assert.equal(machine.matches(s), real, where);
        pyChecks++;
      });
    });
    for (const [family, hits] of Object.entries(seen.py)) {
      assert.ok(hits.pos > 0 && hits.neg > 0, `Python ${family} needs both pos and neg: ${JSON.stringify(hits)}`);
    }
  } else {
    pyOmitted = pyJobs.reduce((n, c) => n + c.inputs.length, 0);
  }
  t.diagnostic(`seed=${DIFF_SEED} cases=64 jsChecks=${jsChecks} pyChecks=${pyChecks} pyOmitted=${pyOmitted}`);
});

const TOK_SEED = 20261220;
const TOK_COUNT = 600;
const TOK_ALPHA = ['\\', '(', ')', '#', '?', '[', ']', 'P', '<', '>', '{', '}', ',', '=', '!', ':', 'a', 'b', '0', '1'];
const TOK_STRINGS = ['', 'a', 'b', '0', '1', 'ab', 'ba', 'a0', '1a', 'aba', 'b1', 'a1b'];
const PY_TOK_BATCH = [
  'import json, re, sys',
  'data = json.load(sys.stdin)',
  'out = []',
  'for p in data["patterns"]:',
  '  try: rx = re.compile(p)',
  '  except re.error: out.append(None); continue',
  '  out.append([bool(rx.search(s)) for s in data["strings"]])',
  'json.dump(out, sys.stdout)',
].join('\n');

function tokRandom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tokPatterns(count, seed) {
  const rnd = tokRandom(seed);
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const out = [];
  for (let i = 0; i < count; i++) {
    const len = 1 + Math.floor(rnd() * 8);
    let p = '';
    for (let j = 0; j < len; j++) p += pick(TOK_ALPHA);
    out.push(p);
  }
  return out;
}

test(`tokenizer differential: ${TOK_COUNT} seeded syntax-heavy patterns match re on load and matching`, (t) => {
  if (!LIVE) return t.skip('live Python required for tokenizer differential');
  const [install] = findPythons(VERSION);
  if (!install) return t.skip(`Python ${VERSION} not installed`);
  const patterns = tokPatterns(TOK_COUNT, TOK_SEED);
  const run = spawnSync(install.command, [...install.args, '-I', '-X', 'utf8', '-c', PY_TOK_BATCH], {
    input: JSON.stringify({ patterns, strings: TOK_STRINGS }),
    encoding: 'utf8',
    maxBuffer: 1 << 24,
  });
  assert.equal(run.status, 0, run.stderr || String(run.error));
  const real = JSON.parse(run.stdout);
  const dialect = pythonDialect(VERSION);
  let loaded = 0;
  let skipped = 0;
  for (let i = 0; i < patterns.length; i++) {
    const p = patterns[i];
    const parsed = readStatus(p, dialect);
    if (parsed.status === 'unsupported' || parsed.status === 'limit') {
      skipped++;
      continue;
    }
    const modelLoads = parsed.status === 'ok';
    const pyLoads = real[i] !== null;
    assert.equal(modelLoads, pyLoads, `seed=${TOK_SEED} i=${i} pattern=${showString(p)}`);
    if (!modelLoads) continue;
    loaded++;
    const machine = matcher(parsed.ast, dialect, new Alphabet(setsOf(parsed.ast, dialect)));
    for (let k = 0; k < TOK_STRINGS.length; k++) {
      assert.equal(machine.matches(TOK_STRINGS[k]), real[i][k],
        `seed=${TOK_SEED} pattern=${showString(p)} input=${showString(TOK_STRINGS[k])}`);
    }
  }
  t.diagnostic(`seed=${TOK_SEED} patterns=${TOK_COUNT} loaded=${loaded} skipped=${skipped} mismatches=0`);
});
