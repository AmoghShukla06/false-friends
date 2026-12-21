// Standalone bounded native-engine challenge for a Python/JavaScript regex pair.
// Imports only Node built-ins so it can be copied away from this repository and run
// directly against real Python and Node. It can disprove agreement by finding a
// counterexample in the finite set checked; it never prints SAME and never proves
// agreement beyond that set.
//
// Exits: 0 bounded agreement, 1 counterexample (or load mismatch), 2 incomplete,
// 3 invalid request.

import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

export const DEFAULT_MAX_COUNT = 5000;
const DEFAULT_K = 4;
const AUTO_ALPHA_LIMIT = 8;
const JS_TIMEOUT_MS = 1500;
const PY_TIMEOUT_MS = 3000;
const SUPPORTED_MODES = ['search', 'match', 'fullmatch'];
const META = new Set('^$.*+?()[]{}|\\');

const SENTINELS = [
  String.fromCodePoint(0x1f600),
  '\n',
  String.fromCodePoint(0x0660),
  '0',
  String.fromCodePoint(0x00aa),
  ' ',
  '\r',
  String.fromCodePoint(0x001c),
];

// The worker must load whatever module type the parent process defaults to (a caller may run with
// --input-type=module, which workers inherit), so it reaches worker_threads without require when it can.
const JS_WORKER = `
const threads = globalThis.process.getBuiltinModule?.('node:worker_threads') ?? require('node:worker_threads');
const { parentPort, workerData } = threads;
const { pattern, flags, strings } = workerData;
try {
  const re = new RegExp(pattern, flags);
  parentPort.postMessage({ loads: true, results: strings.map((s) => re.test(s)) });
} catch (error) {
  parentPort.postMessage({ loads: false, error: String(error && error.message || error) });
}
`;

const PY_SCRIPT = `
import json, re, sys
data = json.load(sys.stdin)
flags = 0
if data.get('ignoreCase'): flags |= re.I
if data.get('multiline'): flags |= re.M
if data.get('dotAll'): flags |= re.S
if data.get('ascii'): flags |= re.A
mode = data.get('mode', 'search')
try:
    rx = re.compile(data['pattern'], flags)
except re.error as exc:
    json.dump({'loads': False, 'version': sys.version.split()[0], 'error': str(exc)}, sys.stdout)
    sys.exit(0)
out = [bool(getattr(rx, mode)(s)) for s in data['strings']]
json.dump({'loads': True, 'version': sys.version.split()[0], 'results': out}, sys.stdout)
`;

function decodeEscape(chars, index) {
  const next = chars[index + 1];
  if (next === undefined) return null;
  if (next === 'n') return { char: '\n', end: index + 1 };
  if (next === 'r') return { char: '\r', end: index + 1 };
  if (next === 't') return { char: '\t', end: index + 1 };
  if (next === 'x' && /^[0-9a-fA-F]{2}$/.test(chars.slice(index + 2, index + 4).join(''))) {
    const code = parseInt(chars.slice(index + 2, index + 4).join(''), 16);
    return { char: String.fromCodePoint(code), end: index + 3 };
  }
  if (next === 'u' && chars[index + 2] === '{') {
    const close = chars.indexOf('}', index + 3);
    const hex = close > index + 3 ? chars.slice(index + 3, close).join('') : '';
    if (/^[0-9a-fA-F]{1,6}$/.test(hex)) {
      const code = parseInt(hex, 16);
      if (code <= 0x10ffff) return { char: String.fromCodePoint(code), end: close };
    }
  }
  if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(chars.slice(index + 2, index + 6).join(''))) {
    const code = parseInt(chars.slice(index + 2, index + 6).join(''), 16);
    if (code < 0xd800 || code > 0xdfff) return { char: String.fromCodePoint(code), end: index + 5 };
  }
  if (next === 'U' && /^[0-9a-fA-F]{8}$/.test(chars.slice(index + 2, index + 10).join(''))) {
    const code = parseInt(chars.slice(index + 2, index + 10).join(''), 16);
    if (code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)) {
      return { char: String.fromCodePoint(code), end: index + 9 };
    }
  }
  if (META.has(next)) return { char: next, end: index + 1 };
  return { char: null, end: index + 1 };
}

function addNeighbor(out, code) {
  for (const c of [code, code - 1, code + 1]) {
    if (c >= 0 && c <= 0x10ffff && (c < 0xd800 || c > 0xdfff)) out.push(String.fromCodePoint(c));
  }
}

/** Transparent lexical scan: pattern literals alternating with sentinels, then range-endpoint neighbors. */
export function scanAlphabet(patterns) {
  const literals = [];
  const endpoints = [];
  for (const text of patterns) {
    const chars = Array.from(text);
    let inClass = false;
    for (let k = 0; k < chars.length; k++) {
      const c = chars[k];
      if (c === '\\') {
        const dec = decodeEscape(chars, k);
        if (!dec) break;
        k = dec.end;
        if (dec.char) (inClass ? endpoints : literals).push(dec.char);
        continue;
      }
      if (inClass) {
        if (c === ']') {
          inClass = false;
        } else if (c !== '-' && c !== '^') {
          endpoints.push(c);
          if (chars[k + 1] === '-' && chars[k + 2] && chars[k + 2] !== ']') {
            addNeighbor(endpoints, c.codePointAt(0));
            const right = chars[k + 2] === '\\' ? decodeEscape(chars, k + 2) : { char: chars[k + 2], end: k + 2 };
            if (right?.char) addNeighbor(endpoints, right.char.codePointAt(0));
            k = right ? right.end : k + 2;
          }
        }
        continue;
      }
      if (c === '[') inClass = true;
      else if (c === '(' && chars[k + 1] === '?') {
        if (chars[k + 2] === '<' && (chars[k + 3] === '=' || chars[k + 3] === '!')) k += 3;
        else if (chars[k + 2] === '=' || chars[k + 2] === '!' || chars[k + 2] === ':') k += 2;
        else k += 1;
      } else if (!META.has(c)) {
        literals.push(c);
      }
    }
  }
  const seen = new Set();
  const pick = [];
  const add = (ch) => {
    if (!seen.has(ch)) {
      seen.add(ch);
      pick.push(ch);
    }
  };
  // Alternate pattern literals with sentinels, so that a literal-heavy pattern
  // still meets an astral character, a newline and an Arabic-Indic digit inside
  // the first AUTO_ALPHA_LIMIT characters.
  const unique = [...new Set(literals)].filter((ch) => !SENTINELS.includes(ch));
  for (let i = 0; i < Math.max(unique.length, SENTINELS.length); i++) {
    if (i < unique.length) add(unique[i]);
    if (i < SENTINELS.length) add(SENTINELS[i]);
  }
  for (const ch of endpoints) add(ch);
  return pick;
}

// Characters that fold to a letter in one engine's case-insensitive matching and not in the other's,
// keyed by that letter in lower case: KELVIN SIGN, LONG S, dotted and dotless I, CAPITAL SHARP S, MICRO SIGN,
// ANGSTROM SIGN and OHM SIGN.
const FOLD_PARTNERS = new Map([
  ['k', [0x212a]], ['s', [0x17f]], ['i', [0x130, 0x131]], [String.fromCodePoint(0xdf), [0x1e9e]],
  [String.fromCodePoint(0xb5), [0x3bc]], [String.fromCodePoint(0xe5), [0x212b]],
  [String.fromCodePoint(0x3c9), [0x2126]],
]);

/** For a case-insensitive check: the alphabet plus up to extra fold partners of its letters. */
export function withFoldPartners(alphabet, extra = 4) {
  const out = [...alphabet];
  for (const ch of alphabet) {
    for (const code of FOLD_PARTNERS.get(ch.toLowerCase()) ?? []) {
      const partner = String.fromCodePoint(code);
      if (out.length < alphabet.length + extra && !out.includes(partner)) out.push(partner);
    }
  }
  return out;
}

export function stringCount(alphabetSize, maxLen) {
  let total = 0;
  let power = 1;
  for (let len = 0; len <= maxLen; len++) {
    total += power;
    power *= alphabetSize;
  }
  return total;
}

export function enumerateStrings(alphabet, maxLen, maxCount = DEFAULT_MAX_COUNT) {
  const count = stringCount(alphabet.length, maxLen);
  if (count > maxCount) {
    throw new RangeError(`string count ${count} exceeds limit ${maxCount} (alphabet ${alphabet.length}, k=${maxLen})`);
  }
  const result = [''];
  let layer = [''];
  for (let len = 1; len <= maxLen; len++) {
    const next = [];
    for (const prefix of layer) {
      for (const ch of alphabet) {
        const s = prefix + ch;
        next.push(s);
        result.push(s);
      }
    }
    layer = next;
  }
  return result;
}

const DEFAULT_STRUCTURED_MAX = 3000;
const CLASS_SAMPLES = {
  d: ['0', '9', String.fromCodePoint(0x0660), String.fromCodePoint(0x06f0), String.fromCodePoint(0xff10), 'a'],
  D: ['a', ' ', String.fromCodePoint(0x0660), '0'],
  w: ['a', '0', '_', String.fromCodePoint(0x00aa), String.fromCodePoint(0x00e9), '-'],
  W: ['-', ' ', String.fromCodePoint(0x00aa), 'a'],
  s: [' ', '\t', '\n', '\r', String.fromCodePoint(0x001c), String.fromCodePoint(0xfeff), 'a'],
  S: ['a', String.fromCodePoint(0x001c), String.fromCodePoint(0xfeff), ' '],
  dot: ['a', '\n', '\r', String.fromCodePoint(0x2028), String.fromCodePoint(0x2029), String.fromCodePoint(0x1f600)],
};
const ANCHOR_TAILS = ['\n', '\r\n', '\r', String.fromCodePoint(0x2028), String.fromCodePoint(0x2029)];
const UNICODE_SWAPS = [
  ['0', String.fromCodePoint(0x0660)],
  ['0', String.fromCodePoint(0x06f0)],
  ['0', String.fromCodePoint(0xff10)],
  ['k', String.fromCodePoint(0x212a)],
  ['s', String.fromCodePoint(0x017f)],
  ['i', String.fromCodePoint(0x0130)],
  ['i', String.fromCodePoint(0x0131)],
  [String.fromCodePoint(0x00df), String.fromCodePoint(0x1e9e)],
];

function miniClassSamples(chars, start) {
  const out = [];
  let i = start + 1;
  if (chars[i] === '^') i++;
  while (i < chars.length && chars[i] !== ']') {
    if (chars[i] === '\\' && i + 1 < chars.length) {
      const dec = decodeEscape(chars, i);
      const next = chars[i + 1];
      if (CLASS_SAMPLES[next]) out.push(...CLASS_SAMPLES[next]);
      else if (dec?.char) out.push(dec.char);
      i = dec ? dec.end + 1 : i + 2;
      continue;
    }
    const ch = chars[i];
    if (chars[i + 1] === '-' && i + 2 < chars.length && chars[i + 2] !== ']') {
      const lo = ch.codePointAt(0);
      const hi = chars[i + 2].codePointAt(0);
      addNeighbor(out, lo);
      addNeighbor(out, hi);
      i += 3;
      continue;
    }
    out.push(ch);
    i++;
  }
  if (!out.length) out.push('a');
  return { node: { t: 'set', samples: [...new Set(out)].slice(0, 8) }, next: Math.min(i + 1, chars.length) };
}

function miniQuantifier(chars, i) {
  const c = chars[i];
  if (c === '?') return { min: 0, max: 1, next: i + 1 };
  if (c === '*') return { min: 0, max: 2, next: i + 1 };
  if (c === '+') return { min: 1, max: 3, next: i + 1 };
  if (c === '{') {
    const m = /^\{(\d*)(?:,(\d*))?\}/.exec(chars.slice(i, i + 16).join(''));
    if (m && (m[1] || m[2])) {
      const min = m[1] ? Math.min(Number(m[1]), 6) : 0;
      const max = m[2] === undefined ? min : (m[2] ? Math.min(Number(m[2]), 6) : Math.min(min + 2, 6));
      return { min, max, next: i + m[0].length };
    }
  }
  return null;
}

function parseMini(text, naiveComment) {
  const chars = Array.from(text);
  let i = 0;
  const parseSeq = () => {
    const items = [];
    while (i < chars.length && chars[i] !== '|' && chars[i] !== ')') {
      const c = chars[i];
      if (c === '^' || c === '$') { i++; continue; }
      /** @type {Record<string, any> | null} */
      let node = null;
      if (c === '.') { node = { t: 'set', samples: CLASS_SAMPLES.dot }; i++; }
      else if (c === '[') { const r = miniClassSamples(chars, i); node = r.node; i = r.next; }
      else if (c === '\\') {
        const next = chars[i + 1];
        if (next === 'b' || next === 'B' || next === 'A' || next === 'Z' || next === 'z') { i += 2; continue; }
        const dec = decodeEscape(chars, i);
        if (CLASS_SAMPLES[next]) node = { t: 'set', samples: CLASS_SAMPLES[next] };
        else if (dec?.char) node = { t: 'lit', v: dec.char };
        i = dec ? dec.end + 1 : i + 2;
      } else if (c === '(') {
        i++;
        let skip = false;
        let look = false;
        if (chars[i] === '?') {
          i++;
          const k = chars[i++];
          if (k === '#') {
            while (i < chars.length) {
              const ch = chars[i++];
              if (!naiveComment && ch === '\\') i++;
              else if (ch === ')') break;
            }
            skip = true;
          } else if (k === '=' || k === '!') { look = true; }
          else if (k === '<') {
            if (chars[i] === '=' || chars[i] === '!') { i++; look = true; }
            else { while (i < chars.length && chars[i] !== '>') i++; i++; }
          } else if (k === 'P' && chars[i] === '<') {
            while (i < chars.length && chars[i] !== '>') i++;
            i++;
          }
        }
        if (skip) continue;
        const inner = parseAlt();
        if (chars[i] === ')') i++;
        node = look ? { t: 'look', item: inner } : inner;
      } else {
        let lit = '';
        while (i < chars.length && !META.has(chars[i]) && !miniQuantifier(chars, i + 1)) lit += chars[i++];
        if (!lit) lit = chars[i++];
        node = { t: 'lit', v: lit };
      }
      if (!node) continue;
      const q = miniQuantifier(chars, i);
      if (q) {
        i = q.next;
        if (chars[i] === '?') i++;
        node = { t: 'rep', item: node, min: q.min, max: q.max };
      }
      items.push(node);
    }
    return items.length === 0 ? { t: 'empty' } : items.length === 1 ? items[0] : { t: 'seq', items };
  };
  const parseAlt = () => {
    const items = [parseSeq()];
    while (chars[i] === '|') { i++; items.push(parseSeq()); }
    return items.length === 1 ? items[0] : { t: 'alt', items };
  };
  return parseAlt();
}

function expandMini(node, limit = 64) {
  if (!node || node.t === 'empty') return [''];
  if (node.t === 'lit') return [node.v];
  if (node.t === 'set') return node.samples.slice(0, limit);
  if (node.t === 'look') return ['', ...expandMini(node.item, 16)].slice(0, limit);
  if (node.t === 'alt') {
    const out = [];
    for (const item of node.items) {
      for (const s of expandMini(item, 24)) if (out.length < limit) out.push(s);
    }
    return out;
  }
  if (node.t === 'rep') {
    const base = expandMini(node.item, 8);
    const counts = [...new Set([Math.max(0, node.min - 1), node.min, node.max, node.max + 1])].filter((n) => n <= 6);
    const out = [];
    for (const n of counts) {
      for (const b of base) {
        const s = b.repeat(n);
        if (out.length < limit && !out.includes(s)) out.push(s);
      }
    }
    return out;
  }
  let acc = [''];
  for (const item of node.items) {
    const parts = expandMini(item, 12);
    const next = [];
    for (const a of acc) {
      for (const p of parts) {
        if (next.length >= limit) break;
        next.push(a + p);
      }
    }
    acc = next;
  }
  return acc;
}

/** Independent structure-aware string generator for catching multi-character splits. */
export function structuredStrings(patterns, maxCount = DEFAULT_STRUCTURED_MAX) {
  const seen = new Set();
  const out = [];
  const add = (s) => {
    if (out.length < maxCount && !seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  };
  const seeds = [''];
  for (const p of patterns) {
    const modes = p.includes('(?#') ? [false, true] : [false];
    for (const naive of modes) {
      for (const s of expandMini(parseMini(p, naive), 96)) {
        add(s);
        if (seeds.length < 256 && !seeds.includes(s)) seeds.push(s);
      }
    }
  }
  for (const s of seeds) {
    for (const tail of ANCHOR_TAILS) add(s + tail);
    add('\n' + s);
    for (const [from, to] of UNICODE_SWAPS) {
      if (s.includes(from)) add(s.replace(from, to));
    }
    if (/[0-9]/.test(s)) add(s.replace(/[0-9]/, String.fromCodePoint(0x0660)));
  }
  return out;
}

function defaultAlphabetAndK(patterns, maxCount, ignoreCase = false) {
  const scanned = scanAlphabet(patterns).slice(0, AUTO_ALPHA_LIMIT);
  const alphabet = ignoreCase ? withFoldPartners(scanned) : scanned;
  let k = DEFAULT_K;
  while (k > 1 && stringCount(alphabet.length, k) > maxCount) k--;
  return { alphabet, k };
}

function formatChar(ch) {
  const cp = ch.codePointAt(0);
  if (ch === '\n') return 'LF';
  if (ch === '\r') return 'CR';
  if (ch === '\t') return 'TAB';
  if (ch === ' ') return 'SP';
  if (cp >= 0x21 && cp <= 0x7e) return ch;
  return `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
}

function jsFlags(options) {
  return (options.ignoreCase ? 'i' : '')
    + (options.multiline ? 'm' : '')
    + (options.dotAll ? 's' : '')
    + (options.legacy ? '' : 'u');
}

function runJsWorker(pattern, flags, strings, timeoutMs = JS_TIMEOUT_MS) {
  return new Promise((resolve) => {
    let settled = false;
    const worker = new Worker(JS_WORKER, { eval: true, execArgv: [], workerData: { pattern, flags, strings } });
    const done = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      worker.terminate().catch(() => {});
      resolve(value);
    };
    const timer = setTimeout(
      () => done({ incomplete: true, reason: `JavaScript timed out (${timeoutMs} ms)` }),
      timeoutMs,
    );
    worker.on('message', (msg) => done(msg));
    worker.on('error', (err) => done({ incomplete: true, reason: `JavaScript worker error: ${err.message}` }));
    worker.on('exit', (code) => {
      if (code !== 0) done({ incomplete: true, reason: `JavaScript worker exited with ${code}` });
    });
  });
}

function pythonCandidates(minor) {
  const list = [];
  if (process.platform === 'win32') {
    if (minor) list.push(['py', [`-${minor}`, '-I', '-X', 'utf8', '-c', PY_SCRIPT]]);
    list.push(['py', ['-3', '-I', '-X', 'utf8', '-c', PY_SCRIPT]]);
  } else {
    if (minor) list.push([`python${minor}`, ['-I', '-X', 'utf8', '-c', PY_SCRIPT]]);
    list.push(['python3', ['-I', '-X', 'utf8', '-c', PY_SCRIPT]]);
  }
  return list;
}

function runPythonOnce(cmd, args, payload, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    let stdout = '';
    let stderr = '';
    let child;
    const done = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    try {
      child = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (error) {
      return done({ missing: true, reason: /** @type {Error} */ (error).message });
    }
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      done({ incomplete: true, reason: `Python timed out (${timeoutMs} ms)` });
    }, timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', (error) => done({ missing: error.code === 'ENOENT', incomplete: true, reason: error.message }));
    child.on('close', (code) => {
      if (code !== 0) return done({ incomplete: true, reason: stderr.trim() || `Python exited with ${code}` });
      try {
        done(JSON.parse(stdout));
      } catch {
        done({ incomplete: true, reason: 'Python returned invalid JSON' });
      }
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

async function runPython(pattern, options, strings, minor, timeoutMs = PY_TIMEOUT_MS) {
  if (process.env.FALSE_FRIENDS_RECORDED === '1') {
    return { incomplete: true, reason: 'Python disabled (FALSE_FRIENDS_RECORDED=1)' };
  }
  const payload = {
    pattern,
    strings,
    ignoreCase: Boolean(options.ignoreCase),
    multiline: Boolean(options.multiline),
    dotAll: Boolean(options.dotAll),
    ascii: Boolean(options.ascii),
    mode: options.mode ?? 'search',
  };
  let lastReason = 'Python not found';
  for (const [cmd, args] of pythonCandidates(minor)) {
    const reply = await runPythonOnce(cmd, args, payload, timeoutMs);
    if (reply.missing) {
      lastReason = reply.reason;
      continue;
    }
    if (minor && reply.version && !reply.version.startsWith(`${minor}.`)) {
      lastReason = `expected Python ${minor}, found ${reply.version}`;
      continue;
    }
    return reply;
  }
  return { incomplete: true, reason: lastReason };
}

function validReply(reply, expectedLen) {
  if (!reply || reply.incomplete || typeof reply.loads !== 'boolean') return false;
  if (!reply.loads) return true;
  return Array.isArray(reply.results)
    && reply.results.length === expectedLen
    && reply.results.every((v) => typeof v === 'boolean');
}

function buildChallengeStrings(pyPattern, jsPattern, alphabet, k, maxCount, useStructured) {
  const enumerated = enumerateStrings(alphabet, k, maxCount);
  const structured = useStructured ? structuredStrings([pyPattern, jsPattern]) : [];
  const seen = new Set(enumerated);
  const extra = [];
  for (const s of structured) {
    if (!seen.has(s)) {
      seen.add(s);
      extra.push(s);
    }
  }
  return { strings: [...enumerated, ...extra], sources: { enumerated: enumerated.length, structured: extra.length } };
}

/** Run the bounded native-engine challenge for two raw regex texts. */
export async function runNativeCheck(pyPattern, jsPattern, options = {}) {
  const mode = options.mode ?? 'search';
  if (!SUPPORTED_MODES.includes(mode)) {
    return { status: 'invalid', exitCode: 3, error: `Use mode search, match or fullmatch (got ${mode}).` };
  }
  const maxCount = options.maxCount ?? DEFAULT_MAX_COUNT;
  let alphabet;
  let k;
  const auto = options.alphabet === undefined
    ? defaultAlphabetAndK([pyPattern, jsPattern], maxCount, Boolean(options.ignoreCase))
    : null;
  alphabet = auto ? auto.alphabet : Array.from(new Set(Array.from(options.alphabet)));
  k = options.k ?? (auto ? auto.k : DEFAULT_K);
  if (!Number.isInteger(k) || k < 0) {
    return { status: 'invalid', exitCode: 3, error: 'k must be a non-negative integer.' };
  }
  let strings;
  /** @type {{enumerated: number, structured: number} | null} */
  let sources = null;
  if (Array.isArray(options.strings)) {
    // Exact strings to replay, such as a reported witness of any length; no enumeration.
    if (!options.strings.every((s) => typeof s === 'string') || options.strings.length > maxCount) {
      return { status: 'invalid', exitCode: 3, error: `strings must be at most ${maxCount} texts.` };
    }
    strings = options.strings;
    alphabet = [];
    k = null;
  } else {
    try {
      const built = buildChallengeStrings(pyPattern, jsPattern, alphabet, k, maxCount, options.structured !== false);
      strings = built.strings;
      sources = built.sources;
    } catch (error) {
      return { status: 'invalid', exitCode: 3, error: /** @type {Error} */ (error).message };
    }
  }
  const flags = jsFlags(options);
  const pyMinor = options.python ?? null;
  const [py, js] = await Promise.all([
    runPython(pyPattern, { ...options, mode }, strings, pyMinor, options.pyTimeoutMs ?? PY_TIMEOUT_MS),
    runJsWorker(jsPattern, flags, strings, options.jsTimeoutMs ?? JS_TIMEOUT_MS),
  ]);
  const meta = {
    checked: strings.length,
    k,
    alphabet: alphabet.map(formatChar),
    flags,
    mode,
    ...(sources ? { sources } : {}),
    python: py?.version ? `Python ${py.version}` : null,
    javascript: `JavaScript (Node ${process.version.slice(1)})`,
  };
  if (!validReply(py, strings.length)) {
    return { status: 'incomplete', exitCode: 2, ...meta, reason: py?.reason ?? 'incomplete Python reply' };
  }
  if (!validReply(js, strings.length)) {
    return { status: 'incomplete', exitCode: 2, ...meta, reason: js?.reason ?? 'incomplete JavaScript reply' };
  }
  if (py.loads !== js.loads) {
    return {
      status: 'disagree', exitCode: 1, ...meta,
      pythonLoads: py.loads, javascriptLoads: js.loads,
      reason: `${meta.python} ${py.loads ? 'loads' : 'rejects'}, ${meta.javascript} ${js.loads ? 'loads' : 'rejects'}`,
    };
  }
  if (!py.loads) {
    return { status: 'agreed', exitCode: 0, ...meta, pythonLoads: false, javascriptLoads: false, bothReject: true };
  }
  for (let i = 0; i < strings.length; i++) {
    if (py.results[i] !== js.results[i]) {
      return {
        status: 'disagree', exitCode: 1, ...meta,
        pythonLoads: true, javascriptLoads: true,
        witness: strings[i], pythonAnswer: py.results[i], javascriptAnswer: js.results[i],
      };
    }
  }
  return { status: 'agreed', exitCode: 0, ...meta, pythonLoads: true, javascriptLoads: true };
}

/** Run one pattern directly in real Python or real JavaScript on an explicit string list. */
export async function runNativeOne(lang, pattern, options = {}, strings = []) {
  const mode = options.mode ?? 'search';
  if (lang === 'python') {
    const reply = await runPython(pattern, { ...options, mode }, strings, options.python ?? null,
      options.pyTimeoutMs ?? PY_TIMEOUT_MS);
    if (!validReply(reply, strings.length)) {
      return { status: 'incomplete', reason: reply?.reason ?? 'incomplete Python reply' };
    }
    return { status: 'ok', loads: reply.loads, results: reply.loads ? reply.results : [], version: reply.version };
  }
  const reply = await runJsWorker(pattern, jsFlags(options), strings, options.jsTimeoutMs ?? JS_TIMEOUT_MS);
  if (!validReply(reply, strings.length)) {
    return { status: 'incomplete', reason: reply?.reason ?? 'incomplete JavaScript reply' };
  }
  return { status: 'ok', loads: reply.loads, results: reply.loads ? reply.results : [] };
}

function escapeString(text) {
  let out = '"';
  for (const ch of Array.from(text)) {
    const cp = ch.codePointAt(0);
    if (ch === '\\' || ch === '"') out += '\\' + ch;
    else if (ch === '\n') out += '\\n';
    else if (ch === '\r') out += '\\r';
    else if (ch === '\t') out += '\\t';
    else if (cp >= 0x20 && cp <= 0x7e) out += ch;
    else out += `\\u{${cp.toString(16).toUpperCase()}}`;
  }
  return out + '"';
}

function renderReport(report) {
  if (report.status === 'invalid') return `INVALID        ${report.error}`;
  const lines = [
    `engines        ${[report.python, report.javascript].filter(Boolean).join(', ')}`,
    `alphabet       [${report.alphabet.join(', ')}] (k=${report.k}, ${report.checked} strings)`,
    ...(report.sources
      ? [`sources        ${report.sources.enumerated} enumerated, ${report.sources.structured} structured`]
      : []),
    `options        Python re.${report.mode}, JavaScript flags "${report.flags}"`,
  ];
  if (report.status === 'incomplete') {
    lines.push(`INCOMPLETE     ${report.reason}`);
  } else if (report.status === 'disagree') {
    if (report.witness === undefined) {
      lines.push(`DISAGREE       ${report.reason}`);
    } else {
      const py = report.pythonAnswer ? 'match' : 'no match';
      const js = report.javascriptAnswer ? 'match' : 'no match';
      lines.push(`DISAGREE       ${escapeString(report.witness)}  (Python: ${py}, JavaScript: ${js})`);
    }
  } else if (report.bothReject) {
    lines.push('AGREED         bounded: both engines rejected the pattern');
  } else {
    lines.push(
      `AGREED         bounded: ${report.checked} strings tested, 0 disagreements (not a proof beyond k=${report.k})`,
    );
  }
  return lines.join('\n');
}

const USAGE = `Usage: node tools/native-check.mjs [options] <pythonPattern> <javascriptPattern>

Checks two raw regexes directly in real Python and Node without importing src/.
Exits 0 bounded agreement, 1 counterexample, 2 incomplete, 3 invalid request.

Options:
  --python <ver>     Python minor version, e.g. 3.14
  --alphabet <str>   Explicit characters to enumerate (default: lexical scan + sentinels)
  --k <n>            Maximum string length (default: 4 if count <= 5000)
  --max-count <n>    Maximum strings allowed before refusing (default: 5000)
  --mode <name>      search (default), match or fullmatch
  -i, --ignore-case  Case-insensitive matching on both sides
  -m, --multiline    Multi-line ^ and $ on both sides
  -s, --dotall       Dot matches newlines on both sides
  --ascii            Python re.ASCII
  --no-u             JavaScript without the u flag
  --json             Machine-readable JSON output
  -h, --help         Show this help`;

async function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        python: { type: 'string' },
        alphabet: { type: 'string' },
        k: { type: 'string' },
        'max-count': { type: 'string' },
        mode: { type: 'string', default: 'search' },
        'ignore-case': { type: 'boolean', short: 'i', default: false },
        multiline: { type: 'boolean', short: 'm', default: false },
        dotall: { type: 'boolean', short: 's', default: false },
        ascii: { type: 'boolean', default: false },
        'no-u': { type: 'boolean', default: false },
        json: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
  } catch (error) {
    process.stderr.write(`${/** @type {Error} */ (error).message}\n`);
    return 3;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    process.stdout.write(USAGE + '\n');
    return 0;
  }
  if (positionals.length !== 2) {
    process.stderr.write('Give two raw patterns: <pythonPattern> <javascriptPattern>.\n');
    return 3;
  }
  const k = values.k === undefined ? undefined : Number(values.k);
  const maxCount = values['max-count'] === undefined ? DEFAULT_MAX_COUNT : Number(values['max-count']);
  if ((k !== undefined && (!Number.isInteger(k) || k < 0)) || !Number.isInteger(maxCount) || maxCount < 1) {
    process.stderr.write('--k must be a non-negative integer and --max-count a positive integer.\n');
    return 3;
  }
  const report = await runNativeCheck(positionals[0], positionals[1], {
    python: values.python,
    alphabet: values.alphabet,
    k,
    maxCount,
    mode: values.mode,
    ignoreCase: values['ignore-case'],
    multiline: values.multiline,
    dotAll: values.dotall,
    ascii: values.ascii,
    legacy: values['no-u'],
  });
  process.stdout.write((values.json ? JSON.stringify(report, null, 2) : renderReport(report)) + '\n');
  return report.exitCode;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
