// Greedy counterexample reducer: when an independent check contradicts a verdict,
// shrink the failing pattern (or Python/JavaScript pair) while the contradiction still
// holds. Tries unwrapping groups first, then deleting tokens, then deleting single
// characters, keeping the latest splitting witness reported by the caller.

function readClassEnd(chars, start) {
  let i = start + 1;
  if (chars[i] === '^') i++;
  if (chars[i] === ']') i++;
  while (i < chars.length) {
    if (chars[i] === '\\' && i + 1 < chars.length) i += 2;
    else if (chars[i] === ']') return i + 1;
    else i++;
  }
  return chars.length;
}

function readCommentEnd(chars, start) {
  let i = start + 3;
  while (i < chars.length) {
    if (chars[i] === '\\' && i + 1 < chars.length) i += 2;
    else if (chars[i] === ')') return i + 1;
    else i++;
  }
  return chars.length;
}

function readGroupEnd(chars, start) {
  if (chars[start + 1] === '?' && chars[start + 2] === '#') return readCommentEnd(chars, start);
  let depth = 1;
  let i = start + 1;
  while (i < chars.length && depth > 0) {
    if (chars[i] === '\\' && i + 1 < chars.length) i += 2;
    else if (chars[i] === '[') i = readClassEnd(chars, i);
    else if (chars[i] === '(') {
      if (chars[i + 1] === '?' && chars[i + 2] === '#') i = readCommentEnd(chars, i);
      else { depth++; i++; }
    } else if (chars[i] === ')') { depth--; i++; }
    else i++;
  }
  return i;
}

function readBraceQuantEnd(chars, start) {
  const slice = chars.slice(start, start + 24).join('');
  const m = /^\{(\d+)(?:,\d*)?\}/.exec(slice) ?? /^\{,\d+\}/.exec(slice);
  return m ? start + m[0].length : start + 1;
}

/** Coarse tokenizer splitting a regex into escapes, classes, groups, quantifiers and characters. */
export function tokenizeRegex(pattern) {
  const chars = Array.from(pattern);
  const tokens = [];
  let i = 0;
  while (i < chars.length) {
    const c = chars[i];
    let end = i + 1;
    let kind = 'char';
    if (c === '\\' && i + 1 < chars.length) { end = i + 2; kind = 'escape'; }
    else if (c === '[') { end = readClassEnd(chars, i); kind = 'class'; }
    else if (c === '(') { end = readGroupEnd(chars, i); kind = 'group'; }
    else if (c === '{') {
      end = readBraceQuantEnd(chars, i);
      kind = end > i + 1 ? 'quant' : 'char';
    } else if (c === '*' || c === '+' || c === '?') kind = 'quant';
    tokens.push({ start: i, end, text: chars.slice(i, end).join(''), kind });
    i = end;
  }
  return tokens;
}

function unwrapGroupText(text) {
  if (!text.endsWith(')')) return null;
  if (text.startsWith('(?:')) return text.slice(3, -1);
  if (text.startsWith('(') && !text.startsWith('(?')) return text.slice(1, -1);
  return null;
}

/** Candidate strictly shorter versions of a pattern: unwrap groups, delete tokens, delete chars. */
export function candidateReductions(pattern) {
  const chars = Array.from(pattern);
  const tokens = tokenizeRegex(pattern);
  const seen = new Set();
  const out = [];
  const push = (s) => {
    if (s !== pattern && Array.from(s).length < chars.length && !seen.has(s)) {
      seen.add(s);
      out.push(s);
    }
  };
  for (const tok of tokens) {
    if (tok.kind !== 'group') continue;
    const inner = unwrapGroupText(tok.text);
    if (inner !== null) push(chars.slice(0, tok.start).join('') + inner + chars.slice(tok.end).join(''));
  }
  for (let t = tokens.length - 1; t >= 0; t--) {
    const tok = tokens[t];
    push(chars.slice(0, tok.start).join('') + chars.slice(tok.end).join(''));
  }
  for (let i = chars.length - 1; i >= 0; i--) {
    push(chars.slice(0, i).join('') + chars.slice(i + 1).join(''));
  }
  return out;
}

function parseHit(reply) {
  if (!reply) return null;
  if (reply === true) return { ok: true };
  if (typeof reply === 'object' && reply.ok !== false) return { ok: true, witness: reply.witness };
  return null;
}

function pairedReductions(py, js) {
  const a = Array.from(py);
  const b = Array.from(js);
  const out = [];
  let suffix = 0;
  while (suffix < a.length && suffix < b.length && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) {
    suffix++;
  }
  if (suffix > 0) {
    // Delete the shared trailing run in chunks (half, then single char) so long suffixes collapse fast.
    for (const cut of [...new Set([suffix, Math.ceil(suffix / 2), 1])]) {
      out.push([a.slice(0, a.length - cut).join(''), b.slice(0, b.length - cut).join('')]);
    }
  }
  if (a[0] === b[0] && a.length > 0 && b.length > 0) {
    out.push([a.slice(1).join(''), b.slice(1).join('')]);
  }
  return out;
}

/**
 * Greedily shrink (pyPattern, jsPattern) while isStillFailing(py, js) stays truthy.
 * If pyPattern === jsPattern, both sides move together unless options.independent is true.
 */
export async function reduceCounterexample(pyPattern, jsPattern, isStillFailing, options = {}) {
  const pair = options.independent ?? (pyPattern !== jsPattern);
  const maxSteps = options.maxSteps ?? 160;
  let curPy = pyPattern;
  let curJs = jsPattern;
  let witness = options.witness;
  let steps = 0;
  const tried = new Set([`${curPy}\0${curJs}`]);

  const tryMove = async (nextPy, nextJs) => {
    const key = `${nextPy}\0${nextJs}`;
    if (tried.has(key) || steps >= maxSteps) return false;
    tried.add(key);
    steps++;
    const hit = parseHit(await isStillFailing(nextPy, nextJs));
    if (!hit) return false;
    curPy = nextPy;
    curJs = nextJs;
    if (hit.witness !== undefined) witness = hit.witness;
    return true;
  };

  let changed = true;
  while (changed && steps < maxSteps) {
    changed = false;
    if (pair) {
      for (const [nextPy, nextJs] of pairedReductions(curPy, curJs)) {
        if (await tryMove(nextPy, nextJs)) { changed = true; break; }
      }
      if (changed || steps >= maxSteps) continue;
    }
    for (const next of candidateReductions(curPy)) {
      if (await tryMove(next, pair ? curJs : next)) { changed = true; break; }
    }
    if (changed || !pair || steps >= maxSteps) continue;
    for (const next of candidateReductions(curJs)) {
      if (await tryMove(curPy, next)) { changed = true; break; }
    }
  }

  const originalLength = Array.from(pyPattern).length + (pair ? Array.from(jsPattern).length : 0);
  const reducedLength = Array.from(curPy).length + (pair ? Array.from(curJs).length : 0);
  const removedShare = originalLength > 0
    ? Number(((originalLength - reducedLength) / originalLength).toFixed(3))
    : 0;
  return {
    original: pyPattern,
    reduced: curPy,
    ...(pair ? { originalJs: jsPattern, reducedJs: curJs } : {}),
    originalLength,
    reducedLength,
    removedShare,
    steps,
    ...(witness !== undefined ? { witness } : {}),
  };
}
