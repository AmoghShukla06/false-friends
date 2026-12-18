// Shows strings and results as plain ASCII text.
//
// A witness is often an invisible or look-alike character, such as U+FEFF or
// U+0660. Printing it raw would hide the very thing the user needs to see, and
// could be mangled by the terminal. Everything outside printable ASCII is escaped.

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
