// Shows strings and results as plain ASCII text.
//
// A witness is often an invisible or look-alike character, such as U+FEFF or
// U+0660. Printing it raw would hide the very thing the user needs to see, and
// could be mangled by the terminal. Everything outside printable ASCII is escaped.

import { jsFlags, nonDefault } from './options.js';

const BACKSLASH = '\\';
const SHORT_ESCAPES = { 0x09: 't', 0x0a: 'n', 0x0d: 'r', 0x22: '"', 0x5c: BACKSLASH };

function hex4(code) {
  return BACKSLASH + 'u' + code.toString(16).padStart(4, '0');
}

/** One character, escaped the way JSON and JavaScript both read it. */
export function escapeChar(c) {
  const code = c.codePointAt(0);
  if (code in SHORT_ESCAPES) return BACKSLASH + SHORT_ESCAPES[code];
  if (code >= 0x20 && code <= 0x7e) return c;
  if (code <= 0xffff) return hex4(code);
  // Above U+FFFF: a surrogate pair, which JSON, JavaScript and Python's json all read.
  const high = 0xd800 + ((code - 0x10000) >> 10);
  const low = 0xdc00 + ((code - 0x10000) & 0x3ff);
  return hex4(high) + hex4(low);
}

/** A string in double quotes, safe to paste into JSON or JavaScript. */
export function showString(text) {
  return '"' + Array.from(text, escapeChar).join('') + '"';
}

/** JSON with every character outside printable ASCII escaped. */
export function asciiJson(value, indent) {
  const text = JSON.stringify(value, null, indent);
  let out = '';
  for (let k = 0; k < text.length; k++) {
    const code = text.charCodeAt(k);
    out += code > 0x7e ? hex4(code) : text[k];
  }
  return out;
}

/** "U+0660" style names for each character outside printable ASCII. */
export function codePoints(text) {
  return Array.from(text, (c) => 'U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'));
}

/** The pattern as a Python string literal: a raw string r"..." whenever it can be one. */
export function pythonString(text) {
  const trailingBackslashes = text.length - text.replace(/\\+$/, '').length;
  if (/^[\x20-\x7e]*$/.test(text) && !text.includes('"') && trailingBackslashes % 2 === 0) return `r"${text}"`;
  let out = '"';
  for (const c of text) {
    const code = c.codePointAt(0);
    if (c === BACKSLASH || c === '"') out += BACKSLASH + c;
    else if (code === 0x09 || code === 0x0a || code === 0x0d) out += BACKSLASH + SHORT_ESCAPES[code];
    else if (code >= 0x20 && code <= 0x7e) out += c;
    else if (code <= 0xffff) out += hex4(code);
    // Python reads a surrogate pair as two broken characters, so it needs \U here.
    else out += BACKSLASH + 'U' + code.toString(16).padStart(8, '0');
  }
  return out + '"';
}

/** Ready to paste: as a JSON string, as JavaScript, and as a Python string. */
export function copyFormats(pattern, options = {}) {
  const flags = ['ignoreCase', 'multiline', 'dotAll', 'ascii'].filter(k => options[k])
    .map(k => ({ignoreCase:'re.I', multiline:'re.M', dotAll:'re.S', ascii:'re.ASCII'})[k]);
  const mode = options.mode ?? 'search';
  return {
    json: asciiJson(pattern),
    javascript: `new RegExp(${asciiJson(pattern)}, "${jsFlags(options)}")`,
    python: nonDefault(options)
      ? `re.${mode}(${pythonString(pattern)}, text${flags.length ? ", " + flags.join(" | ") : ""})`
      : pythonString(pattern),
  };
}

const DIRECTIONS = { forward: 'left to right', backward: 'right to left' };

/**
 * How a SAME or DIFFERENT verdict was proved, in words: by both matching
 * methods (src/machine.js and src/backward.js) or by one, and why only one.
 * Null when no walk was needed or none finished.
 */
export function provedText(result) {
  const methods = result.methods ?? [];
  if (methods.length === 2) {
    return result.verdict === 'same'
      ? 'Two matchers agree: left to right and right to left each cover every string.'
      : 'Two matchers agree: left to right and right to left find the same shortest length.';
  }
  if (methods.length !== 1) return null;
  const way = DIRECTIONS[methods[0]];
  if (result.oneWay === 'lookahead') return `Proved one way, ${way}: only that method reads lookaheads.`;
  if (result.oneWay === 'lookbehind') {
    return `Proved one way, ${way}: only that method reads lookbehinds longer than one character.`;
  }
  const other = result.oneWay ? DIRECTIONS[result.oneWay.method] : null;
  if (other) {
    return `Proved one way, ${way}. ${other[0].toUpperCase()}${other.slice(1)} stopped at ${result.oneWay.reason}.`;
  }
  return `Proved one way, ${way}.`;
}
