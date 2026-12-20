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

import { readFileSync, writeFileSync } from 'node:fs';
import { asciiJson } from '../src/format.js';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { analyze } from '../src/analyze.js';
import { translate } from '../src/translate.js';
import { runNativeCheck, runNativeOne, enumerateStrings, stringCount, structuredStrings } from './native-check.mjs';
import { reduceCounterexample } from '../src/reduce.js';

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
const ALWAYS = ['\n', ch(0x212a), ch(0x17f), ch(0x1f600), ch(0x660), '_', '1', '0'];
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

function makeHeldoutFamily(rnd, family, python) {
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const tail = pick(['a', 'b', '0', 'ab', '1234', 'x']);
  const base = { python, ignoreCase: false, multiline: false, dotAll: false, legacy: false, mode: 'search' };
  if (family === 0) {
    // 1. Python comments with escaped delimiters inside alternation.
    const c = pick([`(?#\\)(a|)${tail}`, `(?#\\\\)${tail}`, `(?#a\\)${tail}`, `(?#\\))`]);
    return { pattern: `^(?:${c}|${tail})`, options: base };
  }
  if (family === 1) {
    // 2. Non-ASCII and decomposed group names.
    const name = pick([`caf${ch(0x00e9)}`, `e${ch(0x0301)}`, `a${ch(0x200c)}`, `n${ch(0x0308)}`, `a${ch(0x30fb)}`]);
    return { pattern: `(?P<${name}>${pick(['a', '\\d', tail])})`, options: base };
  }
  if (family === 2) {
    // 3. Lookbehind with astral characters under JavaScript without u.
    const astral = pick([ch(0x1f600), ch(0x10d40), `[${ch(0x1f600)}a]`]);
    return {
      pattern: `${pick(['(?<=', '(?<!'])}${astral})${pick(['a', '0', '.'])}`,
      options: { ...base, legacy: true, ignoreCase: rnd() < 0.3 },
    };
  }
  if (family === 3) {
    // 4. Case-insensitive matching with Unicode \b.
    const letter = pick([ch(0x017f), ch(0x212a), ch(0x00e9), ch(0x0130), ch(0x0131), 'k', 's']);
    return {
      pattern: `\\b${letter}${pick(['', 'a', '+'])}\\b`,
      options: { ...base, ignoreCase: true, legacy: rnd() < 0.3 },
    };
  }
  if (family === 4) {
    // 5. Negative lookahead with the final newline under multi-line.
    const head = pick(['^', '', 'a', '\\w+']);
    const look = pick(['(?!.*\\n$)', '(?!\\n$)', '(?!$)', '(?!.*\\r?$)']);
    return { pattern: `${head}${look}${pick(['.*', 'a', '$', ''])}`, options: { ...base, multiline: true } };
  }
  if (family === 5) {
    // 6. Empty alternatives inside nested repeats.
    const inner = pick(['(|a)', '(a|)', '(a||b)', '(|\\d)']);
    return { pattern: `^(?:${inner}+)${pick(['*', '+', '?'])}${pick(['$', '', 'a'])}`, options: base };
  }
  // 7. Unsupported syntax mixed with malformed syntax (classification order).
  const pat = pick(['(a)\\1(', '(?i)[z-a]', '(?<n>a)\\k<n>(', '(?#unclosed\\', '(?(1)a|b)[', '\\p{L}[']);
  return { pattern: pat, options: base };
}

/** Held-out generator combining all seven targeted families with composed attacks. */
export function heldoutPatterns(count, seed, python = '3.14') {
  const rnd = random(seed);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const out = [];
  for (let i = 0; i < count; i++) {
    if (i % 2 === 0) out.push(makeHeldoutFamily(rnd, Math.floor(i / 2) % 7, python));
    else {
      out.push({
        pattern: makePattern(rnd),
        options: {
          python, ignoreCase: rnd() < 0.5, multiline: rnd() < 0.25, dotAll: rnd() < 0.25, legacy: rnd() < 0.3,
          mode: pick(['search', 'search', 'match', 'fullmatch']),
        },
      });
    }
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

const MINIMALITY_MAX_COUNT = 50000;

function minimalityAlphabet(pattern, witness) {
  const out = challengeAlphabet(pattern, 12);
  for (const c of Array.from(witness)) {
    if (!out.includes(c)) out.push(c);
  }
  return out;
}

async function checkMinimality(pattern, witness, options, nativeCheck) {
  const maxLen = Array.from(witness).length - 1;
  if (maxLen < 0) return { status: 'checked', checked: 0, scope: 'empty witness' };
  const alphabet = minimalityAlphabet(pattern, witness);
  const total = stringCount(alphabet.length, maxLen);
  if (total > MINIMALITY_MAX_COUNT) {
    return { status: 'unchecked', checked: 0, scope: `${total} shorter strings exceeds ${MINIMALITY_MAX_COUNT}` };
  }
  const shorter = enumerateStrings(alphabet, maxLen, MINIMALITY_MAX_COUNT);
  const r = await nativeCheck(pattern, pattern, { ...options, strings: shorter, maxCount: MINIMALITY_MAX_COUNT });
  if (r.status === 'incomplete' || r.status === 'invalid') {
    return { status: 'unchecked', checked: 0, scope: r.reason ?? r.error ?? 'incomplete' };
  }
  if (r.status === 'disagree') {
    return { status: 'contradicted', checked: shorter.length, detail: r.witness ?? r.reason };
  }
  return { status: 'checked', checked: shorter.length, scope: `all ${shorter.length} strings < len ${maxLen + 1}` };
}

// Short strings over the challenge alphabet, plus strings built from both patterns' structure, so a split
// that needs a long literal (such as "b1234") is reached too.
function judgeStrings(patterns) {
  const alphabet = challengeAlphabet(patterns.join('')).join('');
  const k = Array.from(alphabet).length <= 7 ? 4 : 3;
  const strings = enumerateStrings(Array.from(alphabet), k, 6000);
  const seen = new Set(strings);
  for (const s of structuredStrings(patterns)) {
    if (!seen.has(s)) {
      seen.add(s);
      strings.push(s);
    }
  }
  if (!seen.has('')) strings.unshift('');
  return strings;
}

async function judgeFixClaim(result, pattern, options, hooks) {
  const nativeCheck = hooks.nativeCheck ?? runNativeCheck;
  const nativeOne = hooks.nativeOne ?? runNativeOne;
  const candidate = result.fix?.pattern ?? result.candidate;
  const strings = judgeStrings([pattern, candidate]);
  const r = await nativeCheck(candidate, candidate, { ...options, strings, maxCount: strings.length });
  if (r.status === 'incomplete' || r.status === 'invalid') {
    return { kind: 'fixed', status: 'unchecked', detail: r.reason ?? r.error };
  }
  if (r.bothReject || r.pythonLoads === false || r.javascriptLoads === false) {
    return { kind: 'fixed', status: 'contradicted', detail: 'candidate failed to load in at least one engine' };
  }
  if (r.status === 'disagree') {
    return { kind: 'fixed', status: 'contradicted', detail: r.witness ?? r.reason };
  }
  const [origJs, fixJs] = await Promise.all([
    nativeOne('javascript', pattern, options, strings),
    nativeOne('javascript', candidate, options, strings),
  ]);
  if (origJs.status !== 'ok' || fixJs.status !== 'ok') {
    return { kind: 'fixed', status: 'unchecked', detail: origJs.reason ?? fixJs.reason };
  }
  if (!origJs.loads || !fixJs.loads) {
    return { kind: 'fixed', status: 'contradicted', detail: 'original or candidate rejected by JavaScript' };
  }
  for (let i = 0; i < strings.length; i++) {
    if (origJs.results[i] !== fixJs.results[i]) {
      return { kind: 'fixed', status: 'contradicted', detail: strings[i] };
    }
  }
  return { kind: 'fixed', status: 'agreed', checked: strings.length };
}

async function judgeTranslateClaim(result, options, hooks) {
  const nativeOne = hooks.nativeOne ?? runNativeOne;
  const fromPython = result.from === 'python';
  const [pyPattern, jsPattern] = fromPython
    ? [result.pattern, result.translation]
    : [result.translation, result.pattern];
  const strings = judgeStrings([pyPattern, jsPattern]);
  const pyOpts = fromPython ? { ...options, ...(result.config ?? {}) } : { ...options, ...(result.targetConfig ?? {}) };
  const jsOpts = fromPython ? { ...(result.targetConfig ?? {}), legacy: false } : { ...(result.config ?? {}) };
  const [py, js] = await Promise.all([
    nativeOne('python', pyPattern, pyOpts, strings),
    nativeOne('javascript', jsPattern, jsOpts, strings),
  ]);
  if (py.status !== 'ok' || js.status !== 'ok') {
    return { kind: 'translated', status: 'unchecked', detail: py.reason ?? js.reason };
  }
  if (!py.loads || !js.loads) {
    return { kind: 'translated', status: 'contradicted', detail: `loads: python ${py.loads}, js ${js.loads}` };
  }
  for (let i = 0; i < strings.length; i++) {
    if (py.results[i] !== js.results[i]) {
      return { kind: 'translated', status: 'contradicted', detail: strings[i] };
    }
  }
  return { kind: 'translated', status: 'agreed', checked: strings.length };
}

async function judgeDifferentClaim(result, pattern, options, hooks) {
  const nativeCheck = hooks.nativeCheck ?? runNativeCheck;
  const r = await nativeCheck(pattern, pattern, { ...options, strings: [result.witness] });
  if (r.status === 'incomplete' || r.status === 'invalid') {
    return { kind: 'different', status: 'unchecked', detail: r.reason ?? r.error };
  }
  if (r.bothReject || r.pythonLoads === false || r.javascriptLoads === false) {
    return { kind: 'different', status: 'contradicted', detail: 'DIFFERENT claimed when an engine rejects syntax' };
  }
  if (r.status === 'agreed' || r.witness === undefined) {
    return { kind: 'different', status: 'contradicted', detail: result.witness };
  }
  if (result.matchedBy === 'python' && !(r.pythonAnswer === true && r.javascriptAnswer === false)) {
    return { kind: 'different', status: 'contradicted', detail: `matchedBy python wrong on ${result.witness}` };
  }
  if (result.matchedBy === 'javascript' && !(r.javascriptAnswer === true && r.pythonAnswer === false)) {
    return { kind: 'different', status: 'contradicted', detail: `matchedBy javascript wrong on ${result.witness}` };
  }
  if (hooks.skipMinimality) return { kind: 'different', status: 'agreed', detail: result.witness };
  const min = await checkMinimality(pattern, result.witness, options, nativeCheck);
  if (min.status === 'contradicted') {
    return { kind: 'different', status: 'contradicted', minimality: 'contradicted',
      detail: `non-minimal witness; shorter split: ${min.detail}` };
  }
  return { kind: 'different', status: 'agreed', minimality: min.status, minimalityScope: min.scope,
    detail: result.witness };
}

/** Judge one claim with the independent native check. Returns 'agreed', 'contradicted', 'unchecked' or 'skipped'. */
export async function judgeClaim(result, pattern, options, hooks = {}) {
  const nativeCheck = hooks.nativeCheck ?? runNativeCheck;
  if (result.verdict === 'same') {
    const alphabet = challengeAlphabet(pattern).join('');
    const k = Array.from(alphabet).length <= 7 ? 4 : 3;
    const r = await nativeCheck(pattern, pattern, { ...options, alphabet, k, maxCount: 6000 });
    if (r.status === 'incomplete' || r.status === 'invalid') {
      return { kind: 'same', status: 'unchecked', detail: r.reason ?? r.error };
    }
    if (r.bothReject || r.pythonLoads === false || r.javascriptLoads === false) {
      return { kind: 'same', status: 'contradicted', detail: 'SAME claimed when at least one engine rejects syntax' };
    }
    if (r.status === 'disagree') {
      return { kind: 'same', status: 'contradicted', detail: r.witness ?? r.reason };
    }
    return { kind: 'same', status: 'agreed', checked: r.checked };
  }
  if (result.verdict === 'different' && typeof result.witness === 'string') {
    return judgeDifferentClaim(result, pattern, options, hooks);
  }
  if (result.verdict === 'fixed') return judgeFixClaim(result, pattern, options, hooks);
  if (result.verdict === 'translated') return judgeTranslateClaim(result, options, hooks);
  const claimed = [result.pythonLoads, result.javascriptLoads].filter((v) => typeof v === 'boolean');
  if (result.verdict === 'wont-load' && claimed.length > 0) {
    const r = await nativeCheck(pattern, pattern, { ...options, strings: [] });
    if (r.status === 'incomplete' || r.status === 'invalid' || typeof r.pythonLoads !== 'boolean') {
      return { kind: 'wont-load', status: 'unchecked', detail: r.reason ?? r.error };
    }
    const py = r.pythonLoads;
    const js = r.javascriptLoads;
    const same = (typeof result.pythonLoads !== 'boolean' || py === result.pythonLoads)
      && (typeof result.javascriptLoads !== 'boolean' || js === result.javascriptLoads);
    return { kind: 'wont-load', status: same ? 'agreed' : 'contradicted', detail: `python ${py}, javascript ${js}` };
  }
  return { kind: result.verdict, status: 'skipped' };
}

/** Run count attacks per Python version and judge every claim (plus fixes and translations). */
export async function runAttack({
  count = 1000, seed = DEFAULT_SEED, pythons = ['3.14'], onDone, hooks = {}, heldout = false,
} = {}) {
  const gen = heldout ? heldoutPatterns : attackPatterns;
  const summary = { seed, count, heldout, pythons: {}, contradictions: [], uncheckedDetails: [] };
  for (const [index, python] of pythons.entries()) {
    const row = {
      same: 0, different: 0, 'wont-load': 0, other: 0,
      agreed: 0, contradicted: 0, unchecked: 0,
      minimalityChecked: 0, minimalityUnchecked: 0,
      fixesAgreed: 0, fixesContradicted: 0, fixesUnchecked: 0,
      translationsAgreed: 0, translationsContradicted: 0, translationsUnchecked: 0,
    };
    for (const { pattern, options } of gen(count, seed + index, python)) {
      const result = analyze(pattern, options);
      const verdict = await judgeClaim(result, pattern, options, hooks);
      row[verdict.kind in row ? verdict.kind : 'other']++;
      if (verdict.status !== 'skipped') row[verdict.status]++;
      if (verdict.status === 'unchecked') {
        summary.uncheckedDetails.push({ python, pattern, options, kind: verdict.kind, reason: verdict.detail });
      }
      if (verdict.minimality === 'checked') row.minimalityChecked++;
      if (verdict.minimality === 'unchecked') row.minimalityUnchecked++;
      if (verdict.status === 'contradicted') {
        const reduction = await reduceCounterexample(pattern, pattern, async (py) => {
          const again = analyze(py, options);
          if (again.verdict !== result.verdict) return false;
          const j = await judgeClaim(again, py, options, { ...hooks, skipMinimality: true });
          return j.status === 'contradicted' ? { witness: j.detail } : false;
        }, { maxSteps: 100, witness: verdict.detail });
        summary.contradictions.push({ pattern, options, ...verdict, reduction });
      }
      if (result.verdict === 'different' && result.fix) {
        const fv = await judgeClaim({ verdict: 'fixed', fix: result.fix }, pattern, options, hooks);
        if (fv.status === 'agreed') row.fixesAgreed++;
        else if (fv.status === 'unchecked') {
          row.fixesUnchecked++;
          summary.uncheckedDetails.push({ python, pattern, options, kind: 'fixed', reason: fv.detail });
        } else if (fv.status === 'contradicted') {
          row.fixesContradicted++;
          summary.contradictions.push({ pattern, options, ...fv });
        }
      }
      {
        const tr = translate(pattern, { from: 'python', ...options });
        if (tr.ok && tr.verdict === 'translated') {
          const tv = await judgeClaim(tr, pattern, options, hooks);
          if (tv.status === 'agreed') row.translationsAgreed++;
          else if (tv.status === 'unchecked') {
            row.translationsUnchecked++;
            summary.uncheckedDetails.push({ python, pattern, options, kind: 'translated', reason: tv.detail });
          } else if (tv.status === 'contradicted') {
            row.translationsContradicted++;
            summary.contradictions.push({ pattern, options, ...tv });
          }
        }
      }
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

async function settleRecordedUnchecked(timeoutMs = 60000) {
  const stored = JSON.parse(readFileSync(RECORD, 'utf8'));
  const target = `[s-t]*(?:(?:[${ch(0x1f600)}a]k)?[^a-z]*_*|\\d*\\B(?!${ch(0x10d40)}))+0`;
  const list = attackPatterns(stored.count, stored.seed + 3, '3.15');
  const index = list.findIndex((c) => c.pattern === target && c.options.mode === 'fullmatch');
  if (index < 0) throw new Error('Recorded unchecked case not found in seed');
  const { pattern, options } = list[index];
  const tr = translate(pattern, { from: 'python', ...options });
  if (!tr.ok || tr.verdict !== 'translated') {
    throw new Error(`Expected translated result, got ${tr.verdict}`);
  }
  const verdict = await judgeTranslateClaim(tr, options, {
    nativeOne: (lang, pat, opts, strings) =>
      runNativeOne(lang, pat, { ...opts, pyTimeoutMs: timeoutMs, jsTimeoutMs: timeoutMs }, strings),
  });
  stored.settled = {
    timeoutMs,
    result: verdict.status,
    python: '3.15',
    index,
    pattern,
    options,
    ...(verdict.checked !== undefined ? { checked: verdict.checked } : {}),
    ...(verdict.detail !== undefined ? { detail: verdict.detail } : {}),
  };
  writeFileSync(RECORD, `${asciiJson(stored, 2)}\n`, 'utf8');
  console.log(`settled case ${index} (Python 3.15, ${timeoutMs} ms): ${verdict.status}`
    + (verdict.detail ? ` (${verdict.detail})` : ` (${verdict.checked} strings)`));
  return verdict.status === 'contradicted' ? 1 : 0;
}

async function main(argv) {
  const { values } = parseArgs({ args: argv, options: {
    count: { type: 'string' }, seed: { type: 'string' }, python: { type: 'string' },
    record: { type: 'boolean' }, strict: { type: 'boolean' }, settle: { type: 'boolean' },
  } });
  if (values.settle) return settleRecordedUnchecked(60000);
  const count = Number(values.count ?? 1000);
  const seed = Number(values.seed ?? DEFAULT_SEED);
  const pythons = values.python ? values.python.split(',') : installedPythons();
  const started = Date.now();
  const summary = await runAttack({ count, seed, pythons, onDone: (python, row) => {
    console.log(`Python ${python}  same ${row.same}  different ${row.different}  won't load ${row['wont-load']}`
      + `  other ${row.other}  |  agreed ${row.agreed}  contradicted ${row.contradicted}  unchecked ${row.unchecked}`
      + `  |  fixes ${row.fixesAgreed} agreed ${row.fixesContradicted} contradicted ${row.fixesUnchecked} unchecked`
      + `  |  translations ${row.translationsAgreed} agreed ${row.translationsContradicted} contradicted`
      + ` ${row.translationsUnchecked} unchecked`);
  } });
  for (const c of summary.contradictions) console.log('CONTRADICTED', JSON.stringify(c));
  const checked = Object.values(summary.pythons).reduce((n, row) => n + row.agreed + row.contradicted, 0);
  // Strict mode fails on any claim left unchecked: verdicts, fixes and translations alike.
  const unchecked = Object.values(summary.pythons)
    .reduce((n, row) => n + row.unchecked + row.fixesUnchecked + row.translationsUnchecked, 0);
  console.log(`${checked} claims judged by the native engines, ${summary.contradictions.length} contradicted,`
    + ` ${unchecked} unchecked, ${((Date.now() - started) / 1000).toFixed(1)} s.`);
  if (values.record) {
    const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
    writeFileSync(RECORD, `${JSON.stringify({ commit, node: process.version, ...summary }, null, 2)}\n`);
    console.log('wrote docs/attack.json');
  }
  if (summary.contradictions.length > 0) return 1;
  if (values.strict && unchecked > 0) return 2;
  return checked > 0 ? 0 : 2;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
