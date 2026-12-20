// Composed attacks: seeded regexes built from the inputs an outside reviewer would try first (astral
// characters, negative lookarounds, longer lookbehinds, case folding with KELVIN SIGN and long s, JavaScript without u,
// multi-line, dot-all, match modes, Python-only syntax). Each is calculated by False Friends, and each
// claim is then judged by tools/native-check.mjs, which imports nothing from src/: every SAME is
// challenged on every short string over its letters plus their case partners, every shortest witness
// is replayed exactly, and every "won't load" claim is checked against what each engine really loads.
//
//   node tools/attack.mjs [--count 1000] [--seed 20261220] [--python 3.12,3.13,3.14,3.15] [--record]
//
// Exits 0 when no claim was contradicted, 1 when one was, 2 when nothing could be checked.

import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/analyze.js';
import { runNativeCheck } from './native-check.mjs';

export const DEFAULT_SEED = 20261220;
const RECORD = new URL('../docs/attack.json', import.meta.url);
const ch = (n) => String.fromCodePoint(n);
// Letters whose case partners differ between Python and JavaScript folding, astral letters, digits.
const LITERALS = ['a', 'k', 's', 'i', 'K', 'S', 'I', '0', '_', ' ', ch(0xdf), ch(0xe9), ch(0x17f), ch(0x212a),
  ch(0x130), ch(0x131), ch(0xb5), ch(0x3bc), ch(0x1e9e), ch(0x2126), ch(0x3a9), ch(0x660), ch(0x1f600),
  ch(0x10d40)];
const CLASSES = ['\\w', '\\W', '\\d', '\\D', '\\s', '\\S', '.', '[a-z]', '[^a-z]', '[A-Z]', '[k]', '[s-t]', '[\\w]',
  '[^\\W]', '[^a]', `[${ch(0x17f)}]`, `[${ch(0x1f600)}a]`];
const ASSERTIONS = ['\\b', '\\B', '^', '$'];
const LOOKS = ['(?=', '(?!', '(?<=', '(?<!'];
// Syntax one engine rejects, so that "won't load" claims are attacked too.
const ONE_SIDED = ['(?P<n>a)', '\\Z', '\\A', '\\p{L}', '(?<n>a)\\k<n>', '\\u{1F600}', '\\x{41}', '(?i:a)',
  '[[:alpha:]]'];
// Characters every challenge includes, whatever the pattern: the classic splitters.
const ALWAYS = ['\n', ch(0x212a), ch(0x17f), ch(0x1f600), ch(0x660), '_'];
const PARTNERS = { k: ['K', ch(0x212a)], s: ['S', ch(0x17f)], i: ['I', ch(0x130), ch(0x131)], [ch(0xdf)]: [ch(0x1e9e)],
  [ch(0xb5)]: [ch(0x3bc), ch(0x39c)], [ch(0x3a9)]: [ch(0x2126), ch(0x3c9)] };

function random(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makePattern(rnd) {
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const atom = () => (rnd() < 0.45 ? pick(LITERALS) : pick(CLASSES));
  const quant = () => pick(['', '', '', '?', '*', '+', '{1,2}', '{2}']);
  const piece = (depth) => {
    const r = rnd();
    if (r < 0.03) return pick(ONE_SIDED);
    if (r < 0.45) return atom() + quant();
    if (r < 0.6) return pick(ASSERTIONS);
    if (r < 0.72) return pick(LOOKS) + atom() + ')';
    // Longer lookbehinds: two or three parts, a fixed repeat, or alternatives of one width.
    if (r < 0.85) return pick(['(?<=', '(?<!']) + pick([atom() + atom(), atom() + atom() + atom(), `${atom()}{2}`,
      `${pick(LITERALS)}${atom()}|${atom()}${pick(LITERALS)}`]) + ')';
    if (depth < 2) return `(?:${seq(depth + 1)}${rnd() < 0.4 ? `|${seq(depth + 1)}` : ''})${quant()}`;
    return atom();
  };
  const seq = (depth = 0) => {
    let out = '';
    for (let n = 1 + Math.floor(rnd() * 3); n > 0; n--) out += piece(depth);
    return out;
  };
  return seq();
}

/** count seeded attacks for one Python version: [{ pattern, options }]. */
export function attackPatterns(count, seed = DEFAULT_SEED, python = '3.14') {
  const rnd = random(seed);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const out = [];
  for (let i = 0; i < count; i++) {
    const pattern = makePattern(rnd);
    out.push({
      pattern,
      options: {
        python, ignoreCase: rnd() < 0.5, multiline: rnd() < 0.25, dotAll: rnd() < 0.25, legacy: rnd() < 0.3,
        mode: pick(['search', 'search', 'match', 'fullmatch']),
      },
    });
  }
  return out;
}

/** The challenge characters for a pattern: its letters, their case partners and the classic splitters. */
export function challengeAlphabet(pattern, limit = 12) {
  const out = [];
  const add = (c) => { if (Array.from(c).length === 1 && !out.includes(c)) out.push(c); };
  ALWAYS.forEach(add);
  for (const c of Array.from(pattern)) {
    if (/[\\[\](){}?*+|^$.=!<>:,-]/.test(c)) continue;
    add(c);
    add(c.toUpperCase());
    add(c.toLowerCase());
    (PARTNERS[c.toLowerCase()] ?? []).forEach(add);
  }
  return out.slice(0, limit);
}

/** Judge one claim with the independent native check. Returns 'agreed', 'contradicted' or 'unchecked'. */
export async function judgeClaim(result, pattern, options) {
  if (result.verdict === 'same') {
    const alphabet = challengeAlphabet(pattern).join('');
    const k = Array.from(alphabet).length <= 7 ? 4 : 3;
    const r = await runNativeCheck(pattern, pattern, { ...options, alphabet, k, maxCount: 6000 });
    const status = { agreed: 'agreed', disagree: 'contradicted' }[r.status] ?? 'unchecked';
    return { kind: 'same', status, detail: r.status === 'disagree' ? r.witness ?? r.reason : r.reason };
  }
  if (result.verdict === 'different' && typeof result.witness === 'string') {
    const r = await runNativeCheck(pattern, pattern, { ...options, strings: [result.witness] });
    const status = { disagree: 'agreed', agreed: 'contradicted' }[r.status] ?? 'unchecked';
    return { kind: 'different', status, detail: result.witness };
  }
  // A side the tool declines to read (null) is not claimed; at least one side must be.
  const claimed = [result.pythonLoads, result.javascriptLoads].filter((v) => typeof v === 'boolean');
  if (result.verdict === 'wont-load' && claimed.length > 0) {
    const r = await runNativeCheck(pattern, pattern, { ...options, strings: [] });
    if (typeof r.pythonLoads !== 'boolean' && r.status !== 'agreed') return { kind: 'wont-load', status: 'unchecked' };
    const py = r.pythonLoads ?? !r.bothReject;
    const js = r.javascriptLoads ?? !r.bothReject;
    const same = (typeof result.pythonLoads !== 'boolean' || py === result.pythonLoads)
      && (typeof result.javascriptLoads !== 'boolean' || js === result.javascriptLoads);
    return { kind: 'wont-load', status: same ? 'agreed' : 'contradicted', detail: `python ${py}, javascript ${js}` };
  }
  return { kind: result.verdict, status: 'skipped' };
}

/** Run count attacks per Python version and judge every claim. */
export async function runAttack({ count = 1000, seed = DEFAULT_SEED, pythons = ['3.14'], onDone } = {}) {
  const summary = { seed, count, pythons: {}, contradictions: [] };
  for (const [index, python] of pythons.entries()) {
    const row = { same: 0, different: 0, 'wont-load': 0, other: 0, agreed: 0, contradicted: 0, unchecked: 0 };
    for (const { pattern, options } of attackPatterns(count, seed + index, python)) {
      const result = analyze(pattern, options);
      const verdict = await judgeClaim(result, pattern, options);
      row[verdict.kind in row ? verdict.kind : 'other']++;
      if (verdict.status !== 'skipped') row[verdict.status]++;
      if (verdict.status === 'contradicted') summary.contradictions.push({ pattern, options, ...verdict });
    }
    summary.pythons[python] = row;
    onDone?.(python, row);
  }
  return summary;
}

function installedPythons() {
  return ['3.12', '3.13', '3.14', '3.15'].filter((v) => {
    try {
      execFileSync('py', [`-${v}`, '-I', '-c', 'pass'], { stdio: 'ignore', timeout: 20000 });
      return true;
    } catch {
      return false;
    }
  });
}

async function main(argv) {
  const { values } = parseArgs({ args: argv, options: {
    count: { type: 'string' }, seed: { type: 'string' }, python: { type: 'string' }, record: { type: 'boolean' },
  } });
  const count = Number(values.count ?? 1000);
  const seed = Number(values.seed ?? DEFAULT_SEED);
  const pythons = values.python ? values.python.split(',') : installedPythons();
  const started = Date.now();
  const summary = await runAttack({ count, seed, pythons, onDone: (python, row) => {
    console.log(`Python ${python}  same ${row.same}  different ${row.different}  won't load ${row['wont-load']}`
      + `  other ${row.other}  |  agreed ${row.agreed}  contradicted ${row.contradicted}  unchecked ${row.unchecked}`);
  } });
  for (const c of summary.contradictions) console.log('CONTRADICTED', JSON.stringify(c));
  const checked = Object.values(summary.pythons).reduce((n, row) => n + row.agreed + row.contradicted, 0);
  console.log(`${checked} claims judged by the native engines, ${summary.contradictions.length} contradicted,`
    + ` ${((Date.now() - started) / 1000).toFixed(1)} s.`);
  if (values.record) {
    const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
    writeFileSync(RECORD, `${JSON.stringify({ commit, node: process.version, ...summary }, null, 2)}\n`);
    console.log('wrote docs/attack.json');
  }
  if (summary.contradictions.length > 0) return 1;
  return checked > 0 ? 0 : 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
