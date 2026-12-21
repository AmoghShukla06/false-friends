// Translates a pattern from one language to the other, keeping the source language's meaning, and
// proves the translation before showing it.
//
// The source is parsed with its own rules and printed back in the target's syntax. A character set
// keeps its original text when the target reads that text as the same set; otherwise it is written
// out: a JavaScript \p{...} form with exact corrections, or an exact class. Anchors, word boundaries
// and Python's match operations become lookarounds that mean the same in the target. Then the
// proof: the source read in its language and the translation read in the target, compared over
// every string by the same walk as for one pattern (src/compare.js). A translation that fails the
// proof is never shown; the next form is tried, and if none passes, the answer is a refusal with
// the shortest string the best attempt still gets wrong.

import { parse, PatternError, Unsupported, LimitReached, engineProperty } from './parse.js';
import { python, javascript, availablePythonVersions } from './dialects.js';
import { anchorMode, normalizeOptions, jsFlags } from './options.js';
import { compareReadings, hasLoneSurrogate, samplesFor } from './analyze.js';
import { CharSet, SCALARS } from './charset.js';
import { classChar, classText } from './fix.js';
import { DEFAULT_SEARCH_LIMITS } from './compare.js';

const B = '\\';
const ANY = `[${B}s${B}S]`;
// The true start and end of the string. The translation never sets a multi-line flag, so these
// read the same in either language: JavaScript's ^ and $, Python's \A and \Z.
const EDGES = { javascript: { start: '^', end: '$' }, python: { start: '^', end: `${B}Z` } };
const JS_BREAKS = `[${B}n${B}r${B}u2028${B}u2029]`;

/**
 * @param {string} pattern
 * @param {{from?: 'python' | 'javascript', python?: string, limits?: Record<string, any>}
 *   & Record<string, any>} options and the comparison options (ignoreCase, multiline, dotAll, ascii,
 *   mode for Python, legacy for JavaScript)
 * @returns {Record<string, any>} ok with translation, flags, call, changes and proof; or a refusal with its reason
 */
export function translate(pattern, options = {}) {
  const from = options.from === 'javascript' ? 'javascript' : 'python';
  const version = options.python ?? availablePythonVersions()[0];
  const base = { pattern, from, to: from === 'python' ? 'javascript' : 'python', python: version, notes: [] };
  try {
    return attempt(base, options);
  } catch (error) {
    if (!(error instanceof LimitReached)) throw error;
    return { ...base, ok: false, verdict: 'undecided', refusal: `The proof stopped: ${error.message}.` };
  }
}

function attempt(base, options) {
  let config;
  try {
    config = normalizeOptions(options);
  } catch (error) {
    return { ...base, ok: false, verdict: 'wont-load', refusal: /** @type {Error} */ (error).message };
  }
  const source = sourceReading(base, config);
  if (source.refusal) return { ...base, ok: false, ...source.refusal };
  const limits = { ...DEFAULT_SEARCH_LIMITS, ...options.limits };
  let kept = null;
  for (const target of targetConfigs(base, config)) {
    const printer = new Printer(base.pattern, base.to, target.dialect, config);
    // Python's match adds a start anchor; a pattern that already starts with ^ needs only one.
    let text;
    try {
      text = printer.print(source.ast, true).replace(/^\^\^/, '^');
    } catch (error) {
      if (error instanceof Unsupported) {
        return { ...base, ok: false, verdict: 'not-supported', feature: error.feature,
          refusal: `It uses ${error.feature}, which cannot be translated with a proof yet.` };
      }
      throw error;
    }
    if (config.mode && config.mode !== 'search' && base.from === 'python') {
      const what = config.mode === 'match' ? 'anchored at the start' : 'anchored at both ends';
      printer.changes.unshift({ before: `re.${config.mode}`, after: `${what}`, why: 'JavaScript has only test()' });
    }
    const proof = prove(source, text, target, limits);
    if (proof.verdict === 'same') {
      const notes = printer.usedProperty || source.used?.has('property') ? [propertyNote()] : [];
      return { ...base, ok: true, verdict: 'translated', translation: text, flags: target.flags,
        call: target.call(),
        changes: printer.changes, proof, samples: proof.samples, notes, config, targetConfig: target.config };
    }
    kept = pickBestAttempt(kept, { proof, flags: target.flags });
  }
  return refused(base, kept);
}

/** Keep the first proof error, else the last counterexample, else the first remaining failure. */
export function pickBestAttempt(kept, candidate) {
  if (!kept) return candidate;
  if (kept.proof.verdict === 'error') return kept;
  if (candidate.proof.verdict === 'error' || candidate.proof.verdict === 'different') return candidate;
  return kept;
}

export function refused(base, kept) {
  const { proof } = kept;
  if (proof.verdict === 'wont-load') {
    const refusal = `The ${base.to} engine rejects every form: ${proof.error}`;
    return { ...base, ok: false, verdict: 'refused', refusal };
  }
  if (proof.verdict === 'error') {
    return { ...base, ok: false, verdict: 'error', refusal: `The proof failed internally: ${proof.reason}.` };
  }
  if (proof.verdict === 'different') {
    const side = proof.matchedBy === 'source' ? `only the ${base.from} pattern` : 'only the translation';
    const targetName = base.to === 'python' ? `Python ${base.python}` : 'JavaScript';
    const flagInfo = kept.flags ? `flags ${kept.flags}` : 'no flags';
    const host = `${targetName}, ${flagInfo}`;
    return { ...base, ok: false, verdict: 'refused', witness: proof.witness, matchedBy: proof.matchedBy,
      refusal: `None of the forms tried passed; this input breaks the closest attempt (${side} matches; `
        + `${host}). Try another candidate with --js.` };
  }
  // The translation itself needs something the comparison does not cover: say so by name.
  if (proof.verdict === 'not-supported') {
    return { ...base, ok: false, verdict: 'not-supported', feature: proof.feature,
      refusal: `The translation would need ${proof.feature}, which cannot be proved yet.` };
  }
  return { ...base, ok: false, verdict: 'undecided',
    refusal: `The proof did not finish: ${proof.reason ?? proof.feature}.` };
}

// The source, read with its own rules: the meaning a translation must keep.
function sourceReading(base, config) {
  if (hasLoneSurrogate(base.pattern)) {
    const feature = 'lone surrogate characters in the pattern';
    return { refusal: { verdict: 'not-supported', feature,
      refusal: `It uses ${feature}, which cannot be translated with a proof yet.` } };
  }
  const dialect = base.from === 'python' ? python(base.python, config) : javascript(config);
  let ast;
  let used;
  try {
    const parsed = parse(base.pattern, dialect);
    ast = parsed.ast;
    used = parsed.used;
  } catch (error) {
    if (error instanceof PatternError) {
      return { refusal: { verdict: 'wont-load', refusal: `The ${base.from} engine rejects it: ${error.message}.` } };
    }
    if (error instanceof Unsupported) {
      return { refusal: { verdict: 'not-supported', feature: error.feature,
        refusal: `It uses ${error.feature}, which cannot be translated with a proof yet.` } };
    }
    throw error;
  }
  if (base.from === 'javascript' && !jsEngineLoads(base.pattern, jsFlags(config))) {
    return { refusal: { verdict: 'wont-load', refusal: 'The JavaScript engine rejects it.' } };
  }
  return { ast: base.from === 'python' ? anchorMode(ast, config.mode) : ast, used, dialect, config };
}

// The target settings to try, in order. With ignore case: first the target's own case flag, which
// keeps the text short; then no flag at all, every letter's cases written out from the source.
function targetConfigs(base, config) {
  const make = (ignoreCase) => {
    if (base.to === 'javascript') {
      const target = { ignoreCase };
      const flags = jsFlags(target);
      return { config: target, dialect: javascript(target), flags,
        call: () => `new RegExp(translation, "${flags}").test(text)` };
    }
    const target = { ignoreCase, mode: /** @type {const} */ ('search') };
    return { config: target, dialect: python(base.python, target), flags: ignoreCase ? 're.I' : '',
      call: () => `re.search(translation, text${ignoreCase ? ', re.I' : ''})` };
  };
  return config.ignoreCase ? [make(true), make(false)] : [make(false)];
}

/** Source and translation compared over every string, then sampled for the live check. */
// The longest pattern this tool reads (src/parse.js), and so the longest it can prove.
const MAX_TEXT = 4096;

function prove(source, text, target, limits) {
  const length = Array.from(text).length;
  if (length > MAX_TEXT) {
    const lang = target.dialect.lang === 'python' ? 'Python' : 'JavaScript';
    return { verdict: 'too-long', reason: `the exact ${lang} class needs ${length.toLocaleString('en')} `
      + `characters; the limit is ${MAX_TEXT.toLocaleString('en')}. Keep the original rule or test another `
      + 'candidate with --js' };
  }
  if (hasLoneSurrogate(text)) {
    return { verdict: 'not-supported', feature: 'lone surrogate characters in the pattern' };
  }
  let ast;
  try {
    ast = parse(text, target.dialect).ast;
  } catch (error) {
    if (error instanceof PatternError) return { verdict: 'wont-load', error: error.message };
    if (error instanceof Unsupported) return { verdict: 'not-supported', feature: error.feature };
    throw error;
  }
  if (target.dialect.lang === 'javascript' && !jsEngineLoads(text, target.flags)) {
    return { verdict: 'wont-load', error: 'the engine rejects the translation' };
  }
  const outcome = compareReadings(source.ast, source.dialect, ast, target.dialect, limits, undefined, 'both');
  if (outcome.verdict === 'same') {
    return { verdict: 'same', methods: outcome.methods, oneWay: outcome.oneWay, states: outcome.states,
      samples: samplesFor(source.ast, source.dialect, ast, target.dialect) };
  }
  if (outcome.verdict === 'different') {
    const matchedBy = outcome.matchedBy === 'python' ? 'source' : 'translation';
    return { verdict: 'different', witness: outcome.witness, matchedBy };
  }
  return { verdict: outcome.verdict, reason: outcome.reason ?? outcome.error };
}

function jsEngineLoads(text, flags) {
  try {
    new RegExp(text, flags);
    return true;
  } catch {
    return false;
  }
}

function propertyNote() {
  const unicode = globalThis.process?.versions?.unicode;
  const which = unicode ? `Unicode ${unicode}, this engine's` : "this browser's Unicode version";
  return `The \\p{...} forms were proved with ${which}; an engine with another version may differ.`;
}

// ---- printing a parse tree in the target's syntax ----------------------------------------------

class Printer {
  constructor(pattern, to, dialect, sourceConfig = {}) {
    this.pattern = pattern;
    this.to = to;
    this.dialect = dialect;
    this.sourceConfig = sourceConfig;
    this.changes = [];
    this.usedProperty = false;
  }

  print(node, top = false) {
    switch (node.type) {
      case 'empty': return '';
      case 'set': return this.set(node);
      case 'seq': return node.items.map((item) => this.print(item)).join('');
      case 'alt': {
        const text = node.items.map((item) => this.print(item)).join('|');
        return top ? text : `(?:${text})`;
      }
      case 'group': return this.group(node);
      case 'repeat': return this.repeat(node);
      case 'look': return `(?${node.negate ? '!' : '='}${this.print(node.item, true)})`;
      case 'assert': return this.assert(node);
      default: throw new Unsupported(`${node.type} in a translation`);
    }
  }

  group(node) {
    const body = this.print(node.item, true);
    if (!node.capture) return `(?:${body})`;
    if (node.name === undefined) return `(${body})`;
    // The same name in the target's syntax, if the target allows it; else an unnamed group.
    const opened = this.to === 'javascript' ? `(?<${node.name}>` : `(?P<${node.name}>`;
    if (!this.sameName(opened, node.name)) {
      const before = this.to === 'javascript' ? `(?P<${node.name}>` : `(?<${node.name}>`;
      this.changes.push({ before, after: '(', why: 'a name the other language does not allow' });
      return `(${body})`;
    }
    return `${opened}${body})`;
  }

  sameName(opened, name) {
    try {
      parse(`${opened}a)`, this.dialect);
      return /^[\x21-\x7e]+$/.test(name);
    } catch (error) {
      if (error instanceof PatternError || error instanceof Unsupported) return false;
      throw error;
    }
  }

  repeat(node) {
    // A repeated assertion matches nothing, so it means the assertion once, or nothing at all.
    // JavaScript refuses a quantifier on one, so it is written that way.
    if (node.item.type === 'assert' || node.item.type === 'look') return node.min === 0 ? '' : this.print(node.item);
    let body = this.print(node.item);
    if (!isAtom(node.item)) body = `(?:${body})`;
    const { min, max } = node;
    let q = max === Infinity ? (min === 0 ? '*' : min === 1 ? '+' : `{${min},}`)
      : min === 0 && max === 1 ? '?' : min === max ? `{${min}}` : `{${min},${max}}`;
    if (min === 1 && max === 1) q = '';
    return body + q + (node.lazy && q ? '?' : '');
  }

  set(node) {
    const original = node.start === undefined ? null : this.pattern.slice(node.start, node.end);
    if (original !== null && this.sameInTarget(original, node.set)) return original;
    const text = literalText(node.set.intersect(SCALARS), this.to) ?? this.setText(node.set);
    if (original !== null) {
      this.changes.push({ before: original, after: text, why: setWhy(node, this.to, this.sourceConfig) });
    }
    return text;
  }

  // Does the target read this text, on its own, as exactly this set?
  sameInTarget(text, set) {
    try {
      const { ast } = parse(text, this.dialect);
      return ast.type === 'set' && ast.set.intersect(SCALARS).equals(set.intersect(SCALARS));
    } catch (error) {
      if (error instanceof PatternError || error instanceof Unsupported) return false;
      throw error;
    }
  }

  // A lookaround on one character of `set`. JavaScript reads only one character inside a
  // lookbehind as such, so a set written as a class with a correction becomes two lookarounds.
  look(set, behind, negate) {
    const open = (no) => `(?${behind ? '<' : ''}${no ? '!' : '='}`;
    if (this.to === 'python') return `${open(negate)}${pythonClassText(set)})`;
    const parts = jsSetText(set);
    if (parts.property) this.usedProperty = true;
    if (!parts.out) return `${open(negate)}${parts.text})`;
    const [cls, out] = [parts.cls, parts.out];
    // The set is cls without out, or (union) cls with out.
    if (parts.union) {
      return negate ? `${open(true)}${cls})${open(true)}${out})` : `(?:${open(false)}${cls})|${open(false)}${out}))`;
    }
    return negate ? `(?:${open(true)}${cls})|${open(false)}${out}))` : `${open(false)}${cls})${open(true)}${out})`;
  }

  // A longer lookbehind, written alternative by alternative. A class JavaScript can write only
  // with a correction (two lookarounds) cannot sit inside a sequence, so that is refused by name.
  longBehind(node) {
    const one = (set) => {
      if (this.to === 'python') return pythonClassText(set);
      const parts = jsSetText(set);
      if (parts.out) throw new Unsupported('a longer lookbehind whose class JavaScript writes only with a correction');
      if (parts.property) this.usedProperty = true;
      return parts.text;
    };
    const body = node.seqs.map((seq) => seq.map(one).join('')).join('|');
    return `(?<${node.kind === 'notAfterSeq' ? '!' : '='}${body})`;
  }

  setText(set) {
    if (this.to === 'python') return pythonClassText(set);
    const { text, property } = jsSetText(set);
    if (property) this.usedProperty = true;
    return text;
  }

  assert(node) {
    const text = this.assertText(node);
    if (node.start !== undefined) {
      const before = this.pattern.slice(node.start, node.end);
      if (before !== text) this.changes.push({ before, after: text, why: ASSERT_WHY[node.kind] ?? 'anchor' });
    }
    return text;
  }

  assertText(node) {
    const look = (s, behind, negate) => this.look(s, behind, negate);
    const { start, end } = EDGES[this.to];
    switch (node.kind) {
      case 'start': return start;
      case 'end': return end;
      case 'endOrFinalNewline': return `(?=${B}n?${end})`;
      case 'startLinePy': return `(?:${start}|(?<=${B}n))`;
      case 'startLineJS': return `(?:${start}|(?<=${JS_BREAKS}))`;
      case 'endLinePy': return `(?=${B}n|${end})`;
      case 'endLineJS': return `(?=${JS_BREAKS}|${end})`;
      case 'after': return look(node.set, true, false);
      case 'notAfter': return look(node.set, true, true);
      case 'afterSeq':
      case 'notAfterSeq': return this.longBehind(node);
      case 'boundary':
      case 'nonBoundary': return boundary(node, (behind, negate) => look(node.wordChars, behind, negate), this.to);
      default: throw new Unsupported(`the ${node.kind} anchor in a translation`);
    }
  }
}

const SET_WHY = {
  python: {
    digit: "Python's \\d: every Unicode decimal digit", word: "Python's \\w: letters and digits of every script, and _",
    space: "Python's \\s, which also has \\x1c-\\x1f and \\x85", dot: "Python's .: anything but \\n",
    class: "the characters of Python's class",
  },
  javascript: {
    digit: "JavaScript's \\d: 0-9 only", word: "JavaScript's \\w: A-Z, a-z, 0-9 and _ only",
    space: "JavaScript's \\s, which also has U+FEFF", dot: "JavaScript's .: anything but a line break",
    class: "the characters of JavaScript's class",
  },
};

function setWhy(node, to, config = {}) {
  const from = to === 'javascript' ? 'python' : 'javascript';
  if (from === 'python') {
    if (node.rule === 'dot' && config.dotAll) return "Python's . with re.S: every character, including line breaks";
    if (node.rule === 'space' && config.ascii) {
      return "Python's \\s with re.A: ASCII whitespace only (\\t-\\r and space)";
    }
    if (node.rule === 'digit' && config.ascii) return "Python's \\d with re.A: 0-9 only";
    if (node.rule === 'word' && config.ascii) return "Python's \\w with re.A: A-Z, a-z, 0-9 and _ only";
  } else {
    if (node.rule === 'dot' && config.dotAll) {
      return "JavaScript's . with s: every character, including line breaks";
    }
    if (node.rule === 'word' && config.ignoreCase && !config.legacy) {
      return "JavaScript's \\w with iu: A-Z, a-z, 0-9, _, U+017F and U+212A";
    }
  }
  if (node.rule && SET_WHY[from][node.rule]) return SET_WHY[from][node.rule];
  return `written so that ${to === 'javascript' ? 'JavaScript' : 'Python'} reads the same characters`;
}

const ASSERT_WHY = {
  endOrFinalNewline: "Python's $ also matches before a final newline",
  endLinePy: "Python's multi-line $ is before \\n or at the end",
  endLineJS: "JavaScript's multi-line $ is before any line break or at the end",
  startLinePy: "Python's multi-line ^ is after \\n or at the start",
  startLineJS: "JavaScript's multi-line ^ is after any line break or at the start",
  end: 'the true end of the string',
  boundary: "a word boundary, with the source language's word characters",
  nonBoundary: "not a word boundary, with the source language's word characters",
};

// \b and \B as lookarounds over the source's word set W. Python 3.12 and 3.13's \B also fails on
// the empty string, so that case adds "some character on one side". In JavaScript's u mode, V8
// also tries an empty match between the two halves of an astral character, where neither side has
// a character, so "no word character on either side" would hold there; that branch adds "at the
// start, or after a character", which is false at such a position and true everywhere else.
function boundary(node, look, to) {
  const [after, notAfter] = [look(true, false), look(true, true)];
  const [before, notBefore] = [look(false, false), look(false, true)];
  if (node.kind === 'boundary') return `(?:${after}${notBefore}|${notAfter}${before})`;
  const notEmpty = node.emptyFails ? `(?:(?<=${ANY})|(?=${ANY}))` : '';
  const notInside = to === 'javascript' && !node.emptyFails ? `(?:^|(?<=${ANY}))` : '';
  return `(?:${after}${before}|${notAfter}${notBefore}${notEmpty}${notInside})`;
}

// A set prints as one class, escape, character or (?:...) group, so a quantifier can follow it.
function isAtom(node) {
  return node.type === 'set' || node.type === 'group' || node.type === 'look';
}

// Characters with a meaning in either language's syntax; \ before one makes it literal in both.
const SYNTAX = new Set([...'\\^$.|?*+()[]{}/']);

/** One character as a literal both languages read the same way, or null to use a class. */
function literalText(set, to) {
  if (set.size() !== 1) return null;
  const code = set.ranges()[0][0];
  const c = String.fromCodePoint(code);
  if (SYNTAX.has(c)) return B + c;
  if (code > 0x20 && code < 0x7f) return c;
  if (code > 0xffff) return to === 'javascript' ? `${B}u{${code.toString(16)}}` : bigEscape(code);
  return classChar(code).length > 1 ? classChar(code) : null;
}

// ---- exact sets in JavaScript ---------------------------------------------------------------

/** An exact class for Python, in ASCII: above U+FFFF Python's \U escape, which JavaScript lacks. */
function pythonClassText(set) {
  const text = classText(set);
  return Array.from(text, (c) => {
    const code = /** @type {number} */ (c.codePointAt(0));
    return code > 0xffff ? bigEscape(code) : c;
  }).join('');
}

/** Python's eight-digit escape for a character above U+FFFF. */
function bigEscape(code) {
  return `${B}U${code.toString(16).padStart(8, '0')}`;
}

/** One character inside [...] in JavaScript's u mode, where \u{...} is available. */
function jsClassChar(code) {
  return code > 0xffff ? `${B}u{${code.toString(16)}}` : classChar(code);
}

function rangesText(set) {
  const out = [];
  for (const [first, last] of set.intersect(SCALARS).ranges()) {
    if (first === last) out.push(jsClassChar(first));
    else if (last === first + 1) out.push(jsClassChar(first) + jsClassChar(last));
    else out.push(`${jsClassChar(first)}-${jsClassChar(last)}`);
  }
  return out.join('');
}

/** @type {{inner: string, set: CharSet, property?: boolean}[] | null} */
let bases = null;
function propertyBases() {
  if (bases) return bases;
  const nd = engineProperty('Nd');
  const word = engineProperty('L').union(engineProperty('N')).union(CharSet.of(0x5f));
  const js = javascript({});
  bases = [
    { inner: '', set: CharSet.empty() },
    { inner: `${B}s`, set: js.space },
    { inner: `${B}d`, set: js.digit },
    { inner: `${B}w`, set: js.word },
    { inner: `${B}p{Nd}`, set: nd, property: true },
    { inner: `${B}p{L}${B}p{N}_`, set: word, property: true },
  ];
  return bases;
}

/**
 * The shortest JavaScript text that matches exactly `set` in u mode: a bracket class built on a
 * \p{...} base, with a lookahead taking out what the base has too many of; or the complement form.
 * @returns {SetText}
 */
export function jsSetText(set) {
  const target = set.intersect(SCALARS);
  if (target.isEmpty()) return { text: `[^${B}s${B}S]` };
  if (target.equals(SCALARS)) return { text: ANY };
  /** @type {SetText | null} */
  let best = null;
  for (const form of classForms(target)) {
    let text = form.text;
    let property = form.property;
    /** @type {Partial<SetText>} */
    let parts = {};
    if (!form.extra.isEmpty()) {
      const out = classForms(form.extra).filter((f) => f.extra.isEmpty())
        .reduce((x, y) => (y.text.length < x.text.length ? y : x));
      property ||= out.property;
      text = form.negate ? `(?:${text}|${out.text})` : `(?:(?!${out.text})${text})`;
      parts = { cls: form.text, out: out.text, union: form.negate };
    }
    if (!best || text.length < best.text.length) best = { text, property, ...parts };
  }
  // Every set has a form: the empty base, written as the complement, matches anything.
  return /** @type {SetText} */ (best);
}

/**
 * A set as JavaScript text, and, when it needs a lookahead, the class and what the lookahead takes out.
 * @typedef {{text: string, property?: boolean, cls?: string, out?: string, union?: boolean}} SetText
 */

// Each base, as a class for the set or for its complement: the text, and `extra`, what the class
// matches that the set does not (empty when the class is exact).
function classForms(set) {
  const complement = SCALARS.subtract(set);
  const forms = [];
  for (const b of propertyBases()) {
    for (const negate of [false, true]) {
      const want = negate ? complement : set;
      const missing = want.subtract(b.set).intersect(SCALARS);
      const inside = b.inner + rangesText(missing);
      if (inside === '') continue;
      // A lone \p{X} needs no brackets: \p{X} or, negated, \P{X}.
      // A lone base needs no brackets: \p{X} or \P{X}, \s or \S.
      const lone = missing.isEmpty() && /^\\(p\{\w+\}|[sdw])$/.test(b.inner);
      const flip = (text) => text.replace(/^\\./, (e) => (e === e.toLowerCase() ? e.toUpperCase() : e));
      let text = lone ? (negate ? flip(b.inner) : b.inner) : `[${negate ? '^' : ''}${inside}]`;
      // One character written as an escape means the same outside brackets: \ufeff, not [\ufeff].
      if (!negate && b.inner === '' && missing.size() === 1 && /^\\[ux]/.test(inside)) text = inside;
      const extra = b.set.subtract(want).intersect(SCALARS);
      forms.push({ text, negate, property: Boolean(b.property), extra });
    }
  }
  return forms;
}
