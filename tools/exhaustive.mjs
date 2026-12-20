#!/usr/bin/env node
// Exhaustive check over a stated finite domain (NOT a proof for all regexes).
//
// Grammar (version "exhaustive-v1"):
//   atoms:      a, A, 0, _, ., \d, \w, \s, \b, \B, [a-z], [^0-9], [a_], [^a], [\d_]
//   operators:  concatenation, alternation (incl. empty branches), ?, *, +, {0,2},
//               (?:...), (?=...), (?!...), short (?<=...) and (?<!...)
//   anchors:    ^, $, \Z (Python-only: must come out wont-load), (?![\s\S])
// Must-refuse:  inline flags (?i)a, (?m)a, (?i:a), comments (?#x)a, (?#\)a
// Alphabet:     a, A, 0, _, \n, \r, U+00E9, U+212A, U+017F, U+0660, U+2028, U+1F600
// Strings:      all strings of length 0..3 over the 12-character alphabet (1,885 strings)
//
//   node tools/exhaustive.mjs [--patterns 700] [--python 3.12,3.13,3.14,3.15] [--record]

import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/analyze.js';
import { translate } from '../src/translate.js';
import { JavaScriptEngine, PythonEngine, findPythons } from '../src/engines.js';
import { asciiJson } from '../src/format.js';

export const GRAMMAR_VERSION = 'exhaustive-v1';
export const MAX_LENGTH = 3;
export const DEFAULT_SEED = 20261221;
export const ALPHABET = [
  'a', 'A', '0', '_', '\n', '\r',
  String.fromCodePoint(0x00e9),
  String.fromCodePoint(0x212a),
  String.fromCodePoint(0x017f),
  String.fromCodePoint(0x0660),
  String.fromCodePoint(0x2028),
  String.fromCodePoint(0x1f600),
];
const ATOMS = ['a', 'A', '0', '_', '.', '\\d', '\\w', '\\s', '\\b', '\\B',
  '[a-z]', '[^0-9]', '[a_]', '[^a]', '[\\d_]'];
const CHAR_ATOMS = ['a', 'A', '0', '_', '.', '\\d', '\\w', '\\s', '[a-z]', '[^0-9]', '[a_]', '[^a]', '[\\d_]'];
const QUANTIFIERS = ['', '', '', '?', '*', '+', '{0,2}'];
const ANCHORS = ['^', '$', '\\Z', '(?![\\s\\S])'];
export const MUST_REFUSE = ['(?i)a', '(?m)a', '(?i:a)', '(?#x)a', '(?#\\)a'];
const OUT_PATH = fileURLToPath(new URL('../docs/exhaustive.json', import.meta.url));

function mulberry32(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Enumerate all strings over `alphabet` up to length `maxLen` (breadth-first). */
export function domainStrings(alphabet = ALPHABET, maxLen = MAX_LENGTH) {
  const out = [''];
  let layer = [''];
  for (let len = 1; len <= maxLen; len++) {
    const next = [];
    for (const p of layer) {
      for (const ch of alphabet) {
        const s = p + ch;
        next.push(s);
        out.push(s);
      }
    }
    layer = next;
  }
  return out;
}

/** Deterministic list of patterns from the exhaustive-v1 grammar. */
export function generateGrammarPatterns(count = 700, seed = DEFAULT_SEED) {
  const rnd = mulberry32(seed);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const seen = new Set();
  const patterns = [];
  const add = (p) => { if (!seen.has(p) && patterns.length < count) { seen.add(p); patterns.push(p); } };

  // Seed core single-atom and anchored forms first so every construct appears.
  for (const a of ATOMS) {
    add(a);
    add(`^${a}$`);
    add(`^${a}(?![\\s\\S])`);
  }
  for (const a of CHAR_ATOMS) {
    add(`(?<=${a})a`);
    add(`(?<!${a})a`);
    add(`(?=${a})a`);
    add(`(?!${a})a`);
    add(`${a}\\Z`);
  }
  const makePiece = () => {
    const r = rnd();
    if (r < 0.45) return pick(ATOMS) + pick(QUANTIFIERS);
    if (r < 0.6) return pick(ANCHORS);
    if (r < 0.72) return `${pick(['(?=', '(?!'])}${pick(CHAR_ATOMS)})${pick(['', '?'])}`;
    if (r < 0.84) return `${pick(['(?<=', '(?<!'])}${pick(CHAR_ATOMS)})`;
    return `(?:${pick(ATOMS)}${rnd() < 0.5 ? `|${rnd() < 0.25 ? '' : pick(ATOMS)}` : ''})${pick(QUANTIFIERS)}`;
  };
  let guard = 0;
  while (patterns.length < count && guard++ < count * 20) {
    const parts = 1 + Math.floor(rnd() * 3);
    let pat = '';
    if (rnd() < 0.45) pat += '^';
    for (let i = 0; i < parts; i++) pat += makePiece();
    if (rnd() < 0.45) pat += pick(['$', '(?![\\s\\S])', '\\Z']);
    add(pat);
  }
  return patterns;
}

function checkRefusals(version) {
  const failures = [];
  for (const pattern of MUST_REFUSE) {
    const r = analyze(pattern, { python: version, explain: false, fix: false });
    if (r.verdict !== 'not-supported' && r.verdict !== 'wont-load') {
      failures.push({ kind: 'refusal', version, pattern, verdict: r.verdict });
    }
  }
  return failures;
}

async function checkOnePattern(pattern, version, strings, py, js) {
  const res = analyze(pattern, { python: version, explain: false });
  const tr = translate(pattern, { from: 'python', python: version });
  const failures = [];
  let comparisons = 0;
  let checkedFixes = 0;
  let checkedTranslations = 0;

  if (pattern.includes('\\Z') && res.verdict !== 'wont-load') {
    failures.push({ kind: 'z-anchor', version, pattern, verdict: res.verdict });
    return { comparisons, failures, checkedFixes, checkedTranslations, verdict: res.verdict };
  }
  if (res.verdict === 'same' || res.verdict === 'different') {
    const [pr, jr] = await Promise.all([
      py.check(pattern, strings, {}),
      js.check(pattern, strings, 'u'),
    ]);
    if (!pr.loads || !jr.loads) {
      failures.push({ kind: 'load', version, pattern, verdict: res.verdict, pyLoads: pr.loads, jsLoads: jr.loads });
      return { comparisons, failures, checkedFixes, checkedTranslations, verdict: res.verdict };
    }
    comparisons += strings.length;
    if (res.verdict === 'same') {
      const bad = strings.findIndex((_, i) => pr.results[i] !== jr.results[i]);
      if (bad >= 0) {
        failures.push({ kind: 'false-same', version, pattern, witness: strings[bad] });
      }
    } else {
      const w = res.witness;
      const [pw, jw] = await Promise.all([py.check(pattern, [w], {}), js.check(pattern, [w], 'u')]);
      const wantPy = res.matchedBy === 'python';
      if (!pw.loads || !jw.loads || pw.results[0] !== wantPy || jw.results[0] !== !wantPy) {
        failures.push({ kind: 'bad-witness', version, pattern, witness: w, matchedBy: res.matchedBy });
      }
      const wLen = Array.from(w).length;
      const shorter = strings.findIndex((s, i) => Array.from(s).length < wLen && pr.results[i] !== jr.results[i]);
      if (shorter >= 0) {
        failures.push({ kind: 'non-minimal', version, pattern, witness: w, shorter: strings[shorter] });
      }
      if (res.fix?.pattern) {
        checkedFixes++;
        const [fpy, fjs] = await Promise.all([
          py.check(res.fix.pattern, strings, {}),
          js.check(res.fix.pattern, strings, 'u'),
        ]);
        comparisons += strings.length;
        const badFix = !fpy.loads || !fjs.loads
          ? 0
          : strings.findIndex((_, i) => fpy.results[i] !== fjs.results[i] || fjs.results[i] !== jr.results[i]);
        if (badFix >= 0) {
          failures.push({ kind: 'bad-fix', version, pattern, fix: res.fix.pattern, witness: strings[badFix] });
        }
      }
    }
    if (tr.ok && tr.verdict === 'translated') {
      checkedTranslations++;
      const tjs = await js.check(tr.translation, strings, tr.flags ?? 'u');
      comparisons += strings.length;
      const badTr = !tjs.loads ? 0 : strings.findIndex((_, i) => tjs.results[i] !== pr.results[i]);
      if (badTr >= 0) {
        failures.push({ kind: 'bad-translation', version, pattern, translation: tr.translation,
          witness: strings[badTr] });
      }
    }
  }
  return { comparisons, failures, checkedFixes, checkedTranslations, verdict: res.verdict };
}

/** Run the exhaustive domain check for one Python version. */
export async function runVersion(version, patterns, strings) {
  const install = findPythons(version).next().value;
  if (!install) return { version, skipped: true, reason: `Python ${version} not installed` };
  const py = new PythonEngine(install);
  const js = new JavaScriptEngine();
  const started = Date.now();
  const counts = {};
  const failures = checkRefusals(version);
  let comparisons = 0;
  let fixes = 0;
  let translations = 0;
  try {
    await py.ready();
    for (const pattern of patterns) {
      const r = await checkOnePattern(pattern, version, strings, py, js);
      counts[r.verdict] = (counts[r.verdict] ?? 0) + 1;
      comparisons += r.comparisons;
      fixes += r.checkedFixes;
      translations += r.checkedTranslations;
      failures.push(...r.failures);
    }
  } finally {
    py.stop();
    js.stop();
  }
  return {
    version,
    patterns: patterns.length,
    comparisons,
    fixes,
    translations,
    verdicts: counts,
    failures,
    seconds: Number(((Date.now() - started) / 1000).toFixed(1)),
  };
}

async function main(argv) {
  const { values } = parseArgs({ args: argv, options: {
    patterns: { type: 'string' },
    python: { type: 'string' },
    seed: { type: 'string' },
    record: { type: 'boolean' },
  } });
  const count = Number(values.patterns ?? 700);
  const seed = Number(values.seed ?? DEFAULT_SEED);
  const versions = values.python
    ? values.python.split(',')
    : ['3.12', '3.13', '3.14', '3.15'].filter((v) => findPythons(v).next().value);
  const patterns = generateGrammarPatterns(count, seed);
  const strings = domainStrings();
  const perVersion = {};
  const allFailures = [];
  let totalComparisons = 0;
  for (const version of versions) {
    const res = await runVersion(version, patterns, strings);
    perVersion[version] = res;
    if (!res.skipped) {
      totalComparisons += res.comparisons;
      allFailures.push(...res.failures);
      console.log(`Python ${version}: ${res.patterns} patterns, ${res.comparisons.toLocaleString('en')} comparisons,`
        + ` ${res.fixes} fixes, ${res.translations} translations, ${res.failures.length} failures (${res.seconds} s)`);
    } else {
      console.log(`Python ${version}: SKIPPED (${res.reason})`);
    }
  }
  const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  const record = {
    commit,
    grammarVersion: GRAMMAR_VERSION,
    seed,
    node: process.version,
    alphabet: ALPHABET.map((c) => `U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`),
    maxLength: MAX_LENGTH,
    stringCount: strings.length,
    patternCount: patterns.length,
    mustRefuse: MUST_REFUSE,
    perVersion,
    totalComparisons,
    failureCount: allFailures.length,
    failures: allFailures,
  };
  if (values.record) {
    writeFileSync(OUT_PATH, `${asciiJson(record, 2)}\n`, 'utf8');
    console.log('wrote docs/exhaustive.json');
  }
  console.log(`Total: ${totalComparisons.toLocaleString('en')} comparisons, ${allFailures.length} failures.`);
  if (allFailures.length > 0) process.exitCode = 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
