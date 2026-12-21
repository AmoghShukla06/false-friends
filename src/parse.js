// Reads a regex the way Python's `re` does, or the way JavaScript does with or without the u flag.
//
// One parser serves both languages. Wherever they disagree, the code says so and
// links to the source of the rule. Python's rules follow CPython's Lib/re/_parser.py.
// JavaScript's follow the ECMAScript grammar and Annex B legacy extensions.
//
// The result is a tree whose pieces already carry their meaning in that language:
// `\d` becomes the exact set of characters it accepts, `$` becomes the exact end
// rule, and so on. Two trees can then be compared piece by piece.
//
// Three kinds of failure, kept apart on purpose:
//   PatternError  the real engine would refuse to load this pattern
//   Unsupported   the engine loads it, but this tool can't reason about the feature
//   LimitReached  the pattern is larger than this tool is willing to analyse

import { expandCase } from './case.js';
import { CharSet } from './charset.js';

export class PatternError extends Error {
  constructor(message, position) {
    super(message);
    this.name = 'PatternError';
    this.position = position;
  }
}

export class Unsupported extends Error {
  constructor(feature) {
    super(`${feature} not supported`);
    this.name = 'Unsupported';
    this.feature = feature;
  }
}

export class LimitReached extends Error {
  constructor(message) {
    super(message);
    this.name = 'LimitReached';
  }
}

export const LIMITS = {
  patternLength: 4096,
  repeat: 1000,
  nesting: 64,
};

// Python stores repeat counts as 32-bit numbers. Larger ones fail to load.
// https://github.com/python/cpython/blob/main/Lib/re/_parser.py (MAXREPEAT)
const PYTHON_MAXREPEAT = 4294967295;

// Returned in place of a code point when \1 to \99 turns out to be a group reference.
const BACKREFERENCE = -1;
const ASCII_LETTER = /^[A-Za-z]$/;
const DIGIT = /^[0-9]$/;
const OCTAL = /^[0-7]$/;
const HEX = /^[0-9A-Fa-f]$/;
// Characters JavaScript lets you escape with a backslash in u mode. Everything
// else after a backslash is an error, which is how u mode catches typos.
// https://tc39.es/ecma262/2025/#prod-IdentityEscape
const JS_SYNTAX_CHARACTERS = new Set('^$\\.*+?()[]{}|/'.split(''));

/**
 * @param {string} pattern
 * @param {Record<string, any>} dialect from dialects.js
 * @returns {{ast: Record<string, any>, used: Set<string>}}
 */
export function parse(pattern, dialect) {
  return new Parser(pattern, dialect).parsePattern();
}

class Parser {
  constructor(pattern, dialect) {
    this.pattern = pattern;
    this.dialect = dialect;
    this.isPython = dialect.lang === 'python';
    this.legacy = Boolean(dialect.codeUnits);
    // Legacy JavaScript tokenizes UTF-16 code units. Other profiles read scalars.
    this.chars = this.legacy ? pattern.split('') : Array.from(pattern);
    this.offsets = [];
    let offset = 0;
    for (const c of this.chars) {
      this.offsets.push(offset);
      offset += c.length;
    }
    this.offsets.push(offset);
    this.i = 0;
    this.depth = 0;
    this.used = new Set();
    // Python numbers groups as they open: state.groups in _parser.py.
    this.openedGroups = 0;
    this.openGroups = new Set();
    this.groupNames = new Map();
    // JavaScript lets \2 or \k<name> refer to a group defined later in the pattern.
    // (Python's reader never asks, so it gets an empty count.)
    this.jsGroups = this.isPython ? { count: 0, names: new Set() } : countJavaScriptGroups(this.chars);
  }

  // ---- reading helpers -------------------------------------------------

  peek(ahead = 0) {
    return this.chars[this.i + ahead];
  }

  eof() {
    return this.i >= this.chars.length;
  }

  next() {
    return this.chars[this.i++];
  }

  offset(index = this.i) {
    return this.offsets[index];
  }

  error(message, index = this.i) {
    return new PatternError(message, this.offset(Math.min(index, this.chars.length)));
  }

  // ---- structure ---------------------------------------------------------

  parsePattern() {
    if (this.chars.length > LIMITS.patternLength) {
      throw new LimitReached(`the pattern is longer than ${LIMITS.patternLength.toLocaleString('en')} characters`);
    }
    const ast = this.parseAlternation();
    if (!this.eof()) {
      // Only an unmatched ")" can stop the top level early.
      throw this.error(this.isPython ? 'unbalanced parenthesis' : "Unmatched ')'");
    }
    if (!this.isPython) this.checkJavaScriptNames(ast);
    // Python checks lookbehind width when it compiles, after the whole pattern has parsed.
    if (this.compileError) throw this.compileError;
    // A long lookbehind is read only left to right and a lookahead only right to left.
    const longBehind = (node) => node.kind === 'afterSeq' || node.kind === 'notAfterSeq';
    if (!this.deferred && containsNode(ast, longBehind) && containsNode(ast, (node) => node.type === 'look')) {
      this.deferred = 'a lookahead together with a lookbehind longer than one character';
    }
    // Reported only now, so that a real syntax error later in the pattern still
    // counts as "won't load", which is what the engine would say.
    if (this.deferred) throw new Unsupported(this.deferred);
    return { ast, used: this.used };
  }

  parseAlternation() {
    const branches = [this.parseSequence()];
    while (this.peek() === '|') {
      this.i++;
      branches.push(this.parseSequence());
    }
    return branches.length === 1 ? branches[0] : { type: 'alt', items: branches };
  }

  parseSequence() {
    const items = [];
    while (!this.eof() && this.peek() !== '|' && this.peek() !== ')') {
      if (this.isPython) this.parsePythonItem(items);
      else this.parseJavaScriptItem(items);
    }
    if (items.length === 0) return { type: 'empty' };
    return items.length === 1 ? items[0] : { type: 'seq', items };
  }

  // ---- Python: one item, or a repeat of the previous item ---------------

  parsePythonItem(items) {
    const start = this.i;
    const c = this.peek();
    if (c === '*' || c === '+' || c === '?' || c === '{') {
      const repeat = this.readPythonRepeat();
      if (repeat.literalBrace) items.push(this.literal(0x7b, start, start + 1));
      else this.applyPythonRepeat(items, repeat, start);
      return;
    }
    const atom = this.parsePythonAtom();
    if (atom) items.push(atom);
  }

  // Python reads `{` as a repeat only when it forms {m}, {m,}, {,n}, {m,n} or {,}.
  // Anything else, such as "{" or "x{a}", is a literal brace.
  /**
   * @returns {{min: number, max: number, literalBrace?: undefined}
   *   | {literalBrace: true, min?: undefined, max?: undefined}}
   */
  readPythonRepeat() {
    const here = this.i;
    const c = this.next();
    if (c === '?') return { min: 0, max: 1 };
    if (c === '*') return { min: 0, max: Infinity };
    if (c === '+') return { min: 1, max: Infinity };
    const lo = this.readDigits();
    let hi = lo;
    if (this.peek() === ',') {
      this.i++;
      hi = this.readDigits();
    }
    if (this.peek() !== '}' || (this.i === here + 1)) {
      // "{}" and anything that isn't a complete repeat: only the brace is used up.
      this.i = here + 1;
      return { literalBrace: true };
    }
    this.i++;
    const min = lo ? Number(lo) : 0;
    const max = hi ? Number(hi) : Infinity;
    if (lo && (lo.length > 10 || min >= PYTHON_MAXREPEAT)) throw this.error('the repetition number is too large', here);
    if (hi) {
      if (hi.length > 10 || max >= PYTHON_MAXREPEAT) throw this.error('the repetition number is too large', here);
      if (max < min) throw this.error('min repeat greater than max repeat', here);
    }
    return { min, max };
  }

  readDigits() {
    let digits = '';
    while (!this.eof() && DIGIT.test(this.peek())) digits += this.next();
    return digits;
  }

  applyPythonRepeat(items, { min, max }, start) {
    const item = items[items.length - 1];
    // Anchors such as ^, $ and \b can't be repeated in Python ("AT" codes).
    // Lookaheads can, which is why our end-of-string lookahead is marked.
    const repeatable = item?.fromLookahead || item?.fromLookbehind;
    if (!item || (item.type === 'assert' && !repeatable)) throw this.error('nothing to repeat', start);
    if (item.type === 'repeat') throw this.error('multiple repeat', start);
    let lazy = false;
    if (this.peek() === '?') {
      this.i++;
      lazy = true;
    } else if (this.peek() === '+') {
      // Possessive repeats (Python 3.11+) never give characters back, which can
      // change whether a match exists. JavaScript doesn't have them at all.
      this.i++;
      this.defer('possessive repeats such as a++');
    }
    items[items.length - 1] = this.makeRepeat(item, min, max, lazy);
  }

  makeRepeat(item, min, max, lazy) {
    if (min > LIMITS.repeat || (max !== Infinity && max > LIMITS.repeat)) {
      throw new LimitReached(`a repeat count is above ${LIMITS.repeat.toLocaleString('en')}`);
    }
    // Lazy repeats change which match is found, never whether one exists.
    return { type: 'repeat', item, min, max, lazy };
  }

  parsePythonAtom() {
    const start = this.i;
    const c = this.next();
    switch (c) {
      case '[':
        return this.parsePythonClass(start);
      case '.':
        this.used.add('dot');
        return this.ruleSet(this.dialect.dot, 'dot', start);
      case '^':
        const line = this.dialect.start !== 'start'; // multi-line ^, whose line breaks differ
        return { type: 'assert', kind: this.dialect.start, rule: line ? 'lineStart' : undefined,
          start: this.offset(start), end: this.offset() };
      case '$':
        return this.dollar(start);
      case '(':
        return this.parsePythonGroup(start);
      case '\\':
        return this.parsePythonEscape(start);
      default:
        return this.literal(c.codePointAt(0), start, this.i);
    }
  }

  parsePythonGroup(start) {
    let capture = true;
    let lookahead = null;
    let lookbehind = null;
    /** @type {string | null} */
    let deferred = null;
    let name;
    if (this.peek() === '?') {
      this.i++;
      if (this.eof()) throw this.error('unexpected end of pattern');
      const c = this.next();
      if (c === 'P') {
        if (this.peek() === '<') {
          this.i++;
          name = this.readPythonUntil('>', 'missing >, unterminated name');
          this.checkPythonGroupName(name);
        } else if (this.peek() === '=') {
          this.i++;
          const name = this.readPythonUntil(')', 'missing ), unterminated name');
          if (!this.groupNames.has(name)) throw this.error(`unknown group name '${name}'`);
          return this.defer('backreferences');
        } else {
          if (this.eof()) throw this.error('unexpected end of pattern');
          throw this.error(`unknown extension ?P${this.next()}`);
        }
      } else if (c === ':') {
        capture = false;
      } else if (c === '#') {
        // A comment follows CPython's Tokenizer: backslash + next char is one token,
        // so \) does not close the comment and a trailing \ is a bad escape.
        // firstParenComment is set only by src/sabotage.js to test comment-tokenizer bugs.
        while (true) {
          if (this.eof()) throw this.error('missing ), unterminated comment', start);
          const ch = this.next();
          if (ch === '\\' && !this.dialect.firstParenComment) {
            if (this.eof()) throw this.error('bad escape (end of pattern)', this.i - 1);
            this.i++;
          } else if (ch === ')') {
            return null;
          }
        }
      } else if (c === '=' || c === '!') {
        lookahead = c;
        capture = false;
      } else if (c === '<') {
        if (this.eof()) throw this.error('unexpected end of pattern');
        const d = this.next();
        if (d !== '=' && d !== '!') throw this.error(`unknown extension ?<${d}`);
        capture = false;
        lookbehind = d;
      } else if (c === '(') {
        throw new Unsupported('conditional groups');
      } else if (c === '>') {
        capture = false;
        deferred = 'atomic groups';
      } else if ('aiLmsux-'.includes(c)) {
        throw new Unsupported('inline flags');
      } else {
        throw this.error(`unknown extension ?${c}`);
      }
    }
    if (capture) {
      this.openedGroups++;
      this.openGroups.add(this.openedGroups);
    }
    const number = this.openedGroups;
    const item = this.inGroup(() => this.parseAlternation());
    if (this.peek() !== ')') throw this.error('missing ), unterminated subpattern', start);
    this.i++;
    if (capture) this.openGroups.delete(number);
    if (deferred) return this.defer(deferred);
    if (lookbehind && widthOf(item) === null && !this.compileError) {
      this.compileError = new PatternError('look-behind requires fixed-width pattern', undefined);
    }
    if (lookbehind) return this.lookbehind(lookbehind === '!', item, start);
    if (lookahead) return this.lookahead(lookahead === '!', item, start);
    return { type: 'group', item, capture, name };
  }

  checkPythonGroupName(name) {
    // Python accepts any str.isidentifier() name (PEP 3131: NFKC + XID_Start/XID_Continue).
    // Uses the per-version tables generated from real CPython by tools/make-tables.py.
    const chars = Array.from(name.normalize('NFKC'));
    const valid = chars.length > 0
      && this.dialect.identStart.has(chars[0].codePointAt(0))
      && chars.slice(1).every((c) => this.dialect.identContinue.has(c.codePointAt(0)));
    if (!valid) throw this.error(`bad character in group name '${name}'`);
    if (this.groupNames.has(name)) throw this.error(`redefinition of group name '${name}'`);
    this.groupNames.set(name, this.openedGroups + 1);
  }

  readPythonUntil(terminator, message) {
    let text = '';
    while (true) {
      if (this.eof()) throw this.error(message);
      const c = this.next();
      if (c === terminator) return text;
      if (c === '\\') {
        if (this.eof()) throw this.error('bad escape (end of pattern)', this.i - 1);
        text += c + this.next();
      } else {
        text += c;
      }
    }
  }

  readUntil(terminator, message) {
    let text = '';
    while (true) {
      if (this.eof()) throw this.error(message);
      const c = this.next();
      if (c === terminator) return text;
      text += c;
    }
  }

  parsePythonEscape(start) {
    if (this.eof()) throw this.error('bad escape (end of pattern)', start);
    const c = this.next();
    const end = () => this.i;
    switch (c) {
      case 'A':
        return { type: 'assert', kind: 'start', start: this.offset(start), end: this.offset(end()) };
      case 'Z':
        return this.absoluteEnd(start);
      case 'z':
        // \z arrived in Python 3.14 as another name for \Z.
        if (!this.dialect.lowerZ) throw this.error('bad escape \\z', start);
        return this.absoluteEnd(start);
      case 'b':
      case 'B':
        return this.boundary(c === 'B', start);
      case 'd':
      case 'D':
      case 's':
      case 'S':
      case 'w':
      case 'W':
        return this.classEscape(c, start);
    }
    const code = this.pythonCharacterEscape(c, start, false);
    if (code === BACKREFERENCE) return this.defer('backreferences');
    return this.literal(code, start, this.i);
  }

  // Escapes that stand for one character, shared by Python's main pattern and
  // its character classes. Returns a code point or throws.
  pythonCharacterEscape(c, start, inClass) {
    const simple = { a: 0x07, f: 0x0c, n: 0x0a, r: 0x0d, t: 0x09, v: 0x0b, '\\': 0x5c };
    if (inClass && c === 'b') return 0x08; // backspace, inside [...] only
    if (c in simple) return simple[c];
    if (c === 'x') return this.readHex(2, start, 'x');
    if (c === 'u') return this.readHex(4, start, 'u');
    if (c === 'U') {
      const value = this.readHex(8, start, 'U');
      if (value > 0x10ffff) {
        throw this.error(`bad escape ${this.pattern.slice(this.offset(start), this.offset())}`, start);
      }
      return value;
    }
    if (c === 'N') throw new Unsupported('\\N{...} character names');
    if (inClass) {
      if (OCTAL.test(c)) return this.readOctal(c, start);
      if (DIGIT.test(c)) throw this.error(`bad escape \\${c}`, start);
    } else if (c === '0') {
      return this.readOctal(c, start);
    } else if (DIGIT.test(c)) {
      return this.pythonDigitEscape(c, start);
    }
    if (ASCII_LETTER.test(c)) throw this.error(`bad escape \\${c}`, start);
    return c.codePointAt(0);
  }

  readHex(count, start, letter) {
    let digits = '';
    while (digits.length < count && !this.eof() && HEX.test(this.peek())) digits += this.next();
    if (digits.length !== count) throw this.error(`incomplete escape \\${letter}${digits}`, start);
    return parseInt(digits, 16);
  }

  readOctal(first, start) {
    let digits = first;
    while (digits.length < 3 && !this.eof() && OCTAL.test(this.peek())) digits += this.next();
    const value = parseInt(digits, 8);
    if (value > 0o377) throw this.error(`octal escape value \\${digits} outside of range 0-0o377`, start);
    return value;
  }

  // \1 to \99 are group references, except that three octal digits make an
  // octal escape. This mirrors the "sigh" comment in Python's own parser.
  pythonDigitEscape(first, start) {
    let digits = first;
    if (!this.eof() && DIGIT.test(this.peek())) {
      digits += this.next();
      if (OCTAL.test(digits[0]) && OCTAL.test(digits[1]) && !this.eof() && OCTAL.test(this.peek())) {
        digits += this.next();
        const value = parseInt(digits, 8);
        if (value > 0o377) throw this.error(`octal escape value \\${digits} outside of range 0-0o377`, start);
        return value;
      }
    }
    const group = Number(digits);
    if (group <= this.openedGroups) {
      if (this.openGroups.has(group)) throw this.error('cannot refer to an open group', start);
      return BACKREFERENCE;
    }
    throw this.error(`invalid group reference ${group}`, start);
  }

  parsePythonClass(start) {
    const negate = this.peek() === '^';
    if (negate) this.i++;
    let set = CharSet.empty();
    const rules = new Set();
    let count = 0;
    while (true) {
      if (this.eof()) throw this.error('unterminated character set', start);
      const itemStart = this.i;
      const c = this.next();
      // A "]" right after "[" or "[^" is an ordinary character in Python.
      if (c === ']' && count > 0) break;
      const first = c === '\\' ? this.pythonClassEscape(itemStart, rules) : { code: c.codePointAt(0), text: c };
      count++;
      if (this.peek() === '-') {
        this.i++;
        if (this.eof()) throw this.error('unterminated character set', start);
        const thatStart = this.i;
        const that = this.next();
        if (that === ']') {
          set = set.union(first.set ?? this.fold(CharSet.of(first.code))).union(CharSet.of(0x2d));
          break;
        }
        const second = that === '\\'
          ? this.pythonClassEscape(thatStart, rules)
          : { code: that.codePointAt(0), text: that };
        if (first.set || second.set) throw this.error(`bad character range ${first.text}-${second.text}`, itemStart);
        if (second.code < first.code) throw this.error(`bad character range ${first.text}-${second.text}`, itemStart);
        set = set.union(this.fold(CharSet.range(first.code, second.code)));
      } else {
        set = set.union(first.set ?? this.fold(CharSet.of(first.code)));
      }
    }
    return this.classNode(set, negate, rules, start);
  }

  pythonClassEscape(start, rules) {
    if (this.eof()) throw this.error('bad escape (end of pattern)', start);
    const c = this.next();
    const text = () => this.pattern.slice(this.offset(start), this.offset());
    if ('dDsSwW'.includes(c)) {
      const { set, rule } = this.classEscapeSet(c);
      rules.add(rule);
      return { set, text: text() };
    }
    return { code: this.pythonCharacterEscape(c, start, true), text: text() };
  }

  // ---- JavaScript (u flag) -----------------------------------------------

  parseJavaScriptItem(items) {
    const start = this.i;
    const c = this.peek();
    if (c === '*' || c === '+' || c === '?') throw this.error('Nothing to repeat');
    if (c === '{' && (this.looksLikeBraceRepeat() || !this.legacy)) {
      throw this.error(this.looksLikeBraceRepeat() ? 'Nothing to repeat' : 'Lone quantifier brackets');
    }
    if (!this.legacy && (c === '}' || c === ']')) throw this.error('Lone quantifier brackets');
    const atom = this.parseJavaScriptAtom();
    const repeat = this.readJavaScriptRepeat();
    if (!repeat) {
      items.push(atom);
      return;
    }
    // In u mode, assertions such as ^, $, \b and lookarounds can't be repeated.
    if ((atom.type === 'assert' || atom.assertion) &&
        !(this.legacy && (atom.type === 'look' || atom.fromLookahead))) throw this.error('Nothing to repeat', start);
    items.push(this.makeRepeat(atom, repeat.min, repeat.max, repeat.lazy));
  }

  looksLikeBraceRepeat() {
    return /^\{[0-9]+(,[0-9]*)?\}/.test(this.chars.slice(this.i).join(''));
  }

  readJavaScriptRepeat() {
    const c = this.peek();
    let min;
    let max;
    if (c === '*') [min, max] = [0, Infinity];
    else if (c === '+') [min, max] = [1, Infinity];
    else if (c === '?') [min, max] = [0, 1];
    else if (c === '{') {
      const here = this.i;
      this.i++;
      const lo = this.readDigits();
      let hi = lo;
      if (this.peek() === ',') {
        this.i++;
        hi = this.readDigits();
      }
      if (!lo || this.peek() !== '}') {
        if (this.legacy) {
          this.i = here;
          return null;
        }
        throw this.error('Incomplete quantifier', here);
      }
      min = Number(lo);
      max = hi === '' ? Infinity : Number(hi);
      if (max < min) throw this.error('numbers out of order in {} quantifier', here);
    } else {
      return null;
    }
    this.i++;
    let lazy = false;
    if (this.peek() === '?') {
      this.i++;
      lazy = true;
    }
    return { min, max, lazy };
  }

  parseJavaScriptAtom() {
    const start = this.i;
    const c = this.next();
    switch (c) {
      case '.':
        this.used.add('dot');
        return this.ruleSet(this.dialect.dot, 'dot', start);
      case '^':
        const line = this.dialect.start !== 'start'; // multi-line ^, whose line breaks differ
        return { type: 'assert', kind: this.dialect.start, rule: line ? 'lineStart' : undefined,
          start: this.offset(start), end: this.offset() };
      case '$':
        return this.dollar(start);
      case '[':
        return this.parseJavaScriptClass(start);
      case '(':
        return this.parseJavaScriptGroup(start);
      case '\\':
        return this.parseJavaScriptEscape(start);
      default:
        return this.literal(c.codePointAt(0), start, this.i);
    }
  }

  parseJavaScriptGroup(start) {
    let capture = true;
    let lookahead = null;
    let lookbehind = null;
    /** @type {string | null} */
    let deferred = null;
    let name;
    if (this.peek() === '?') {
      this.i++;
      const c = this.next();
      if (c === ':') capture = false;
      else if (c === '=' || c === '!') {
        lookahead = c;
        capture = false;
      } else if (c === '<') {
        if (this.peek() === '=' || this.peek() === '!') {
          lookbehind = this.next();
          capture = false;
        } else {
          name = this.readUntil('>', 'Invalid capture group name');
          if (!isJavaScriptGroupName(name)) throw this.error('Invalid capture group name');
        }
      } else if (c !== undefined && /[ims-]/.test(c)) {
        this.i--;
        this.readJavaScriptFlagGroup();
        capture = false;
        deferred = 'inline flags';
      } else {
        throw this.error('Invalid group');
      }
    }
    const item = this.inGroup(() => this.parseAlternation());
    if (this.peek() !== ')') throw this.error('Unterminated group', start);
    this.i++;
    if (deferred) return this.defer(deferred, false, item);
    if (lookbehind) return this.lookbehind(lookbehind === '!', item, start);
    if (lookahead) return this.lookahead(lookahead === '!', item, start);
    return { type: 'group', item, capture, name, start: this.offset(start) };
  }

  // (?i:...), (?-m:...) and (?s-i:...) switch flags for part of a pattern (ES2025).
  // JavaScript has no (?i) form that switches a flag for the rest of the pattern.
  readJavaScriptFlagGroup() {
    const start = this.i - 2;
    const seen = new Set();
    let removing = false;
    const count = [0, 0];
    while (!this.eof() && /[ims-]/.test(this.peek())) {
      const c = this.next();
      if (c === '-') {
        if (removing) throw this.error('Invalid flag group', start);
        removing = true;
        continue;
      }
      if (seen.has(c)) throw this.error('Repeated flag in flag group', start);
      seen.add(c);
      count[removing ? 1 : 0]++;
    }
    if (this.peek() !== ':') throw this.error('Invalid group', start);
    if (removing && count[0] + count[1] === 0) throw this.error('Invalid flag group', start);
    this.i++;
  }

  parseJavaScriptEscape(start) {
    if (this.eof()) throw this.error('\\ at end of pattern', start);
    const c = this.next();
    switch (c) {
      case 'b':
      case 'B':
        return this.boundary(c === 'B', start);
      case 'd':
      case 'D':
      case 's':
      case 'S':
      case 'w':
      case 'W':
        return this.classEscape(c, start);
      case 'p':
      case 'P':
        if (this.legacy) break;
        return { type: 'set', set: this.propertySet(c, start), start: this.offset(start), end: this.offset() };
      case 'k': {
        if (this.legacy && this.jsGroups.names.size === 0) return this.literal(0x6b, start, this.i);
        // In u mode, \k must name a group that exists somewhere in the pattern.
        if (this.peek() !== '<') throw this.error('Invalid named reference', start);
        this.i++;
        const name = this.readUntil('>', 'Invalid named reference');
        if (!this.jsGroups.names.has(name)) throw this.error('Invalid named capture referenced', start);
        return this.defer('backreferences');
      }
    }
    if (/[1-9]/.test(c)) {
      // \N must refer to a group that exists somewhere in the pattern, even later.
      const afterFirst = this.i;
      let digits = c;
      while (!this.eof() && DIGIT.test(this.peek())) digits += this.next();
      if (Number(digits) <= this.jsGroups.count) return this.defer('backreferences');
      if (!this.legacy) throw this.error('Invalid escape', start);
      this.i = afterFirst;
      return this.literal(this.legacyNumber(c), start, this.i);
    }
    return this.literal(this.javaScriptCharacterEscape(c, start, false), start, this.i);
  }

  javaScriptCharacterEscape(c, start, inClass) {
    const simple = { f: 0x0c, n: 0x0a, r: 0x0d, t: 0x09, v: 0x0b };
    if (c in simple) return simple[c];
    if (inClass && c === 'b') return 0x08;
    if (inClass && c === '-') return 0x2d; // allowed in u mode, inside [...] only
    if (c === 'c') {
      const letter = this.peek();
      const legacyClassControl = this.legacy && inClass && letter !== undefined && /^[0-9_]$/.test(letter);
      if (letter === undefined || (!ASCII_LETTER.test(letter) && !legacyClassControl)) {
        if (this.legacy) {
          // Annex B treats the slash literally, then parses the c as a new
          // atom. A repeat after c therefore repeats only c.
          this.i--;
          return 0x5c;
        }
        throw this.error('Invalid unicode escape', start);
      }
      this.i++;
      return letter.codePointAt(0) % 32;
    }
    if (this.legacy && DIGIT.test(c)) return this.legacyNumber(c);
    if (c === '0') {
      if (!this.eof() && DIGIT.test(this.peek())) throw this.error('Invalid decimal escape', start);
      return 0;
    }
    if (c === 'x') {
      if (!HEX.test(this.peek() ?? '') || !HEX.test(this.peek(1) ?? '')) {
        if (this.legacy) return 0x78;
        throw this.error('Invalid escape', start);
      }
      return parseInt(this.next() + this.next(), 16);
    }
    if (c === 'u') return this.readJavaScriptUnicodeEscape(start);
    if (this.legacy || JS_SYNTAX_CHARACTERS.has(c)) return c.codePointAt(0);
    throw this.error('Invalid escape', start);
  }

  // \uXXXX, \u{X...}, and a \uXXXX\uXXXX surrogate pair, which u mode joins into
  // one character. Python has no such joining: there, a pair stays two halves.
  readJavaScriptUnicodeEscape(start) {
    if (this.legacy) {
      const hex = this.chars.slice(this.i, this.i + 4).join('');
      return /^[0-9A-Fa-f]{4}$/.test(hex) ? this.readFourHex(start) : 0x75;
    }
    if (this.peek() === '{') {
      this.i++;
      let digits = '';
      while (!this.eof() && HEX.test(this.peek())) digits += this.next();
      if (!digits || this.peek() !== '}' || parseInt(digits, 16) > 0x10ffff) {
        throw this.error('Invalid Unicode escape', start);
      }
      this.i++;
      return parseInt(digits, 16);
    }
    const first = this.readFourHex(start);
    if (first >= 0xd800 && first <= 0xdbff && this.peek() === '\\' && this.peek(1) === 'u') {
      const save = this.i;
      this.i += 2;
      const text = this.chars.slice(this.i, this.i + 4).join('');
      if (/^[0-9A-Fa-f]{4}$/.test(text)) {
        const second = parseInt(text, 16);
        if (second >= 0xdc00 && second <= 0xdfff) {
          this.i += 4;
          return (first - 0xd800) * 0x400 + (second - 0xdc00) + 0x10000;
        }
      }
      this.i = save;
    }
    return first;
  }

  // Annex B decimal escapes which do not refer to a capturing group.
  legacyNumber(first) {
    if (!OCTAL.test(first)) return first.charCodeAt(0);
    let digits = first;
    const limit = first <= '3' ? 3 : 2;
    while (digits.length < limit && !this.eof() && OCTAL.test(this.peek())) digits += this.next();
    return parseInt(digits, 8);
  }

  readFourHex(start) {
    const text = this.chars.slice(this.i, this.i + 4).join('');
    if (!/^[0-9A-Fa-f]{4}$/.test(text)) throw this.error('Invalid Unicode escape', start);
    this.i += 4;
    return parseInt(text, 16);
  }

  parseJavaScriptClass(start) {
    const negate = this.peek() === '^';
    if (negate) this.i++;
    let set = CharSet.empty();
    const rules = new Set();
    while (true) {
      if (this.eof()) throw this.error('Unterminated character class', start);
      if (this.peek() === ']') {
        this.i++;
        break;
      }
      const first = this.javaScriptClassAtom(rules);
      if (this.peek() === '-' && this.peek(1) !== undefined && this.peek(1) !== ']') {
        this.i++;
        const second = this.javaScriptClassAtom(rules);
        if (first.set || second.set) {
          if (!this.legacy) throw this.error('Invalid character class', start);
          set = set.union(first.set ?? this.fold(CharSet.of(first.code)))
            .union(CharSet.of(0x2d)).union(second.set ?? this.fold(CharSet.of(second.code)));
          continue;
        }
        if (second.code < first.code) throw this.error('Range out of order in character class', start);
        set = set.union(this.fold(CharSet.range(first.code, second.code)));
      } else {
        set = set.union(first.set ?? this.fold(CharSet.of(first.code)));
      }
    }
    return this.classNode(set, negate, rules, start);
  }

  javaScriptClassAtom(rules) {
    const start = this.i;
    const c = this.next();
    if (c !== '\\') return { code: c.codePointAt(0) };
    if (this.eof()) throw this.error('\\ at end of pattern', start);
    const e = this.next();
    if ('dDsSwW'.includes(e)) {
      const { set, rule } = this.classEscapeSet(e);
      rules.add(rule);
      return { set };
    }
    if (!this.legacy && (e === 'p' || e === 'P')) return { set: this.propertySet(e, start) };
    if (!this.legacy && /[1-9]/.test(e)) throw this.error('Invalid class escape', start);
    return { code: this.javaScriptCharacterEscape(e, start, true) };
  }

  // Since ES2025 two groups may share a name only if they sit in different
  // alternatives, so that at most one of them can take part in a match:
  // (?<a>x)|(?<a>y) loads, (?<a>x)(?<a>y) does not. Older engines (Node 22)
  // refuse every repeated name; the dialect says which engine is running.
  checkJavaScriptNames(node) {
    const names = new Set();
    const addAll = (from, into) => {
      for (const { name, start } of from) {
        if ([...into].some((n) => n.name === name)) throw new PatternError('Duplicate capture group name', start);
        into.add({ name, start });
      }
    };
    switch (node.type) {
      case 'alt': {
        const all = new Set();
        const shared = this.dialect.duplicateNamesInAlternatives !== false;
        for (const branch of node.items) {
          const found = this.checkJavaScriptNames(branch);
          if (shared) for (const entry of found) all.add(entry);
          else addAll(found, all);
        }
        return all;
      }
      case 'seq':
        for (const item of node.items) addAll(this.checkJavaScriptNames(item), names);
        return names;
      case 'group':
        addAll(this.checkJavaScriptNames(node.item), names);
        if (node.name !== undefined) addAll([{ name: node.name, start: node.start }], names);
        return names;
      case 'repeat':
      case 'look':
      case 'assert':
      case 'unsupported':
        return node.item ? this.checkJavaScriptNames(node.item) : names;
      default:
        return names;
    }
  }

  // ---- pieces shared by both languages --------------------------------

  // A feature this tool can't reason about. Reading carries on to the end, so that
  // syntax errors are still found; parsePattern then reports the first such feature.
  defer(feature, assertion = false, item = undefined) {
    if (!this.deferred) this.deferred = feature;
    return { type: 'unsupported', feature, assertion, item };
  }

  inGroup(read) {
    this.depth++;
    if (this.depth > LIMITS.nesting) throw new LimitReached(`groups are nested more than ${LIMITS.nesting} deep`);
    try {
      return read();
    } finally {
      this.depth--;
    }
  }

  fold(set) {
    return expandCase(set, this.dialect.groups);
  }

  literal(codePoint, start, end) {
    return { type: 'set', set: this.fold(CharSet.of(codePoint)), start: this.offset(start), end: this.offset(end) };
  }

  ruleSet(set, rule, start) {
    return { type: 'set', set, rule, start: this.offset(start), end: this.offset() };
  }

  classEscapeSet(letter) {
    const rule = { d: 'digit', s: 'space', w: 'word' }[letter.toLowerCase()];
    this.used.add(rule);
    const base = this.dialect[rule];
    return { set: letter === letter.toUpperCase() ? base.complement() : base, rule };
  }

  // \p{Name} or \P{Name} in u mode. The running engine both checks the name and supplies the
  // set, by testing every scalar: the answer is exact for this engine's Unicode version.
  propertySet(letter, start) {
    if (this.peek() !== '{') throw this.error('Invalid property name', start);
    this.i++;
    const name = this.readUntil('}', 'Invalid property name');
    if (!/^[A-Za-z0-9_=]+$/.test(name) || !engineLoads(`\\${letter}{${name}}`)) {
      throw this.error('Invalid property name', start);
    }
    if (this.dialect.config?.ignoreCase) throw new Unsupported('Unicode property escapes with ignore case');
    this.used.add('property');
    const set = engineProperty(name);
    return letter === 'P' ? set.complement() : set;
  }

  classEscape(letter, start) {
    const { set, rule } = this.classEscapeSet(letter);
    return { type: 'set', set, rule, escape: `\\${letter}`, start: this.offset(start), end: this.offset() };
  }

  classNode(set, negate, rules, start) {
    return {
      type: 'set',
      set: negate ? set.complement() : set,
      rule: rules.size ? 'class' : undefined,
      classRules: rules,
      negate,
      isClass: true,
      start: this.offset(start),
      end: this.offset(),
    };
  }

  dollar(start) {
    if (this.dialect.lang === 'python') this.used.add('dollar');
    return { type: 'assert', kind: this.dialect.dollar, rule: 'dollar', start: this.offset(start), end: this.offset() };
  }

  absoluteEnd(start) {
    return { type: 'assert', kind: 'end', start: this.offset(start), end: this.offset() };
  }

  boundary(negated, start) {
    this.used.add('boundary');
    if (negated && this.dialect.lang === 'python') this.used.add('emptyNonBoundary');
    return {
      type: 'assert',
      kind: negated ? 'nonBoundary' : 'boundary',
      wordChars: this.dialect.wordChars,
      emptyFails: negated && this.dialect.emptyNonBoundaryFails,
      rule: 'boundary',
      start: this.offset(start),
      end: this.offset(),
    };
  }

  // A lookbehind over exactly one character, such as (?<=[a-z]) or (?<!\d), is an assertion
  // about the character before the cursor, which both machines can track. A longer one made
  // only of characters, such as (?<=USD), (?<!foo) or (?<=ab|cd), becomes a list of character
  // sequences that the left-to-right machine follows (afterSeq). A lookbehind with an anchor,
  // lookaround or open-ended repeat inside stays unsupported, and so does any lookbehind in
  // legacy JavaScript, where it could see half of a surrogate pair.
  lookbehind(negate, item, start) {
    if (this.legacy) return this.defer('lookbehind in JavaScript without the u flag', true, item);
    const set = oneCharacter(item);
    if (!set) {
      const seqs = sequencesOf(item);
      if (seqs && seqs.reduce((n, s) => n + s.length, 0) <= MAX_BEHIND_CHARACTERS) {
        return {
          type: 'assert', kind: negate ? 'notAfterSeq' : 'afterSeq', seqs, item, fromLookbehind: true,
          start: this.offset(start), end: this.offset(),
        };
      }
      const reason = seqs ? `lookbehind longer than ${MAX_BEHIND_CHARACTERS} characters in all`
        : hasRepeatNode(item) ? 'lookbehind with a repeat of varying length'
          : 'lookbehind with an anchor or lookaround inside';
      return this.defer(reason, true, item);
    }
    return {
      // `item` keeps the parsed body so the rewriter can reach the class inside.
      type: 'assert', kind: negate ? 'notAfter' : 'after', set, item, fromLookbehind: true,
      start: this.offset(start), end: this.offset(),
    };
  }

  // A negative lookahead whose body accepts every character, such as (?![\s\S])
  // or (?![\d\D]), means "nothing may follow": the true end of the string.
  // It is recognised by meaning, not spelling: (?![.\n]) is not one of them.
  lookahead(negate, item, start) {
    const coversAll = (set) => (this.legacy ? set.intersect(UNIT_CHECK).equals(UNIT_CHECK) : everyScalar(set));
    if (negate && item.type === 'set' && coversAll(item.set)) {
      return { type: 'assert', kind: 'end', fromLookahead: true, start: this.offset(start), end: this.offset() };
    }
    return { type: 'look', assertion: true, negate, item, start: this.offset(start), end: this.offset() };
  }
}

// Counts capturing groups and collects group names, skipping escapes and classes.
function countJavaScriptGroups(chars) {
  const names = new Set();
  let count = 0;
  let inClass = false;
  for (let k = 0; k < chars.length; k++) {
    const c = chars[k];
    if (c === '\\') k++;
    else if (inClass) inClass = c !== ']';
    else if (c === '[') inClass = true;
    else if (c === '(') {
      if (chars[k + 1] !== '?') count++;
      else if (chars[k + 2] === '<' && chars[k + 3] !== '=' && chars[k + 3] !== '!') {
        count++;
        const end = chars.indexOf('>', k + 3);
        if (end > 0) names.add(chars.slice(k + 3, end).join(''));
      }
    }
  }
  return { count, names };
}

// Group names follow JavaScript identifier rules: ID_Start, then ID_Continue,
// plus $, ZWNJ (U+200C) and ZWJ (U+200D).
function isJavaScriptGroupName(name) {
  const chars = Array.from(name);
  if (chars.length === 0) return false;
  return chars.every((c, k) => {
    const code = c.codePointAt(0);
    if (c === '$' || c === '_') return true;
    if (k === 0) return /\p{ID_Start}/u.test(c);
    return code === 0x200c || code === 0x200d || /\p{ID_Continue}/u.test(c);
  });
}

function everyScalar(set) {
  return set.intersect(SCALAR_CHECK).equals(SCALAR_CHECK);
}

const SCALAR_CHECK = new CharSet([0, 0xd800, 0xe000, 0x110000]);

const UNIT_CHECK = CharSet.range(0, 0xffff);

function hasRepeatNode(node) {
  if (!node) return false;
  if (node.type === 'repeat') return true;
  if (node.item && hasRepeatNode(node.item)) return true;
  return Boolean(node.items?.some(hasRepeatNode));
}

// How many characters, over all alternatives, a long lookbehind may follow (one bit each).
const MAX_BEHIND_CHARACTERS = 16;

// A lookbehind body made only of characters, as a list of alternatives, each a list of sets
// read left to right: (?<=ab|c[0-9]) gives [[a, b], [c, 0-9]]. Fixed repeats are written out.
// Null when the body has anything else (an anchor, a lookaround, an open-ended repeat).
function sequencesOf(node) {
  const LIMIT = 64;
  switch (node.type) {
    case 'set': return [[node.set]];
    case 'empty': return [[]];
    case 'group': return sequencesOf(node.item);
    case 'alt': {
      const out = [];
      for (const item of node.items) {
        const seqs = sequencesOf(item);
        if (!seqs || out.length + seqs.length > LIMIT) return null;
        out.push(...seqs);
      }
      return out;
    }
    case 'seq': return node.items.reduce((acc, item) => acc && joinSequences(acc, sequencesOf(item), LIMIT), [[]]);
    case 'repeat': {
      if (node.min !== node.max || node.min > MAX_BEHIND_CHARACTERS) return null;
      const one = sequencesOf(node.item);
      let acc = [[]];
      for (let k = 0; k < node.min && acc; k++) acc = joinSequences(acc, one, LIMIT);
      return acc;
    }
    default: return null;
  }
}

function joinSequences(left, right, limit) {
  if (!left || !right || left.length * right.length > limit) return null;
  return left.flatMap((a) => right.map((b) => [...a, ...b]));
}

/** Whether a node, or anything inside it, passes test. */
function containsNode(node, test) {
  return test(node) || Boolean(node.items?.some((item) => containsNode(item, test)))
    || Boolean(node.item && containsNode(node.item, test));
}

// The set of characters a lookbehind body matches when it is exactly one character wide:
// a class or a literal, a group around one, or alternatives that each are one. Else null.
function oneCharacter(node) {
  if (node.type === 'set') return node.set;
  if (node.type === 'group') return oneCharacter(node.item);
  if (node.type === 'seq' && node.items.length === 1) return oneCharacter(node.items[0]);
  if (node.type === 'alt') {
    /** @type {CharSet | null} */
    let set = null;
    for (const item of node.items) {
      const one = oneCharacter(item);
      if (!one) return null;
      set = set ? set.union(one) : one;
    }
    return set;
  }
  return null;
}

// How many characters a Python lookbehind body always matches: a number, null when it can
// vary (Python then refuses the pattern), or undefined when this reader cannot tell.
function widthOf(node) {
  switch (node.type) {
    case 'set': return 1;
    case 'empty': case 'assert': case 'look': return 0;
    case 'group': return widthOf(node.item);
    case 'seq': {
      let total = 0;
      for (const item of node.items) {
        const w = widthOf(item);
        if (w === null || w === undefined) return w;
        total += w;
      }
      return total;
    }
    case 'alt': {
      const widths = node.items.map(widthOf);
      if (widths.includes(undefined)) return undefined;
      return widths.every((w) => w !== null && w === widths[0]) ? widths[0] : null;
    }
    case 'repeat': {
      const w = widthOf(node.item);
      if (w === null || w === undefined) return w;
      return node.min === node.max || w === 0 ? w * node.min : null;
    }
    default: return undefined;
  }
}

function engineLoads(source) {
  try {
    new RegExp(source, 'u');
    return true;
  } catch {
    return false;
  }
}

// Every Unicode scalar value, once, as one string to scan; built on first use.
/** @type {string | null} */
let everyScalarText = null;
const propertySets = new Map();

/** The scalars this engine's \p{name} matches, as a CharSet. Cached by name. */
export function engineProperty(name) {
  if (propertySets.has(name)) return propertySets.get(name);
  if (everyScalarText === null) {
    const parts = [];
    for (let c = 0; c <= 0x10ffff; c++) if (c < 0xd800 || c > 0xdfff) parts.push(String.fromCodePoint(c));
    everyScalarText = parts.join('');
  }
  const scalars = everyScalarText;
  const ranges = [];
  for (const match of scalars.matchAll(new RegExp(`\\p{${name}}`, 'gu'))) {
    const c = /** @type {number} */ (match[0].codePointAt(0));
    const last = ranges[ranges.length - 1];
    if (last && last[1] === c - 1) last[1] = c;
    else ranges.push([c, c]);
  }
  const set = CharSet.fromRanges(ranges);
  propertySets.set(name, set);
  return set;
}
