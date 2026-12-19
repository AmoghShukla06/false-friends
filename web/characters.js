// Draws a string as a row of cells, the way Unicode's own code charts show
// characters: the glyph on top, the code point underneath. Invisible characters
// get a dashed cell with their short name, so a look-alike digit or a zero-width space can
// never hide inside a string.

// Short names for characters that print as nothing or as plain space.
const SHORT = {
  0x00: 'NUL', 0x09: 'TAB', 0x0a: 'LF', 0x0b: 'VT', 0x0c: 'FF', 0x0d: 'CR',
  0x1c: 'FS', 0x1d: 'GS', 0x1e: 'RS', 0x1f: 'US', 0x20: 'SP', 0x7f: 'DEL',
  0x85: 'NEL', 0xa0: 'NBSP', 0xad: 'SHY', 0x1680: 'OGSP',
  0x2000: 'NQSP', 0x2001: 'MQSP', 0x2002: 'ENSP', 0x2003: 'EMSP', 0x2004: '3MSP',
  0x2005: '4MSP', 0x2006: '6MSP', 0x2007: 'FSP', 0x2008: 'PSP', 0x2009: 'THSP',
  0x200a: 'HSP', 0x200b: 'ZWSP', 0x200c: 'ZWNJ', 0x200d: 'ZWJ', 0x2028: 'LSEP',
  0x2029: 'PSEP', 0x202f: 'NNBSP', 0x205f: 'MMSP', 0x3000: 'IDSP', 0xfeff: 'ZWNBSP',
};

const INVISIBLE = /^[\p{Cc}\p{Cf}\p{Z}\p{Co}\p{Cn}]$/u;
const MARK = /^\p{M}$/u;
const DOTTED_CIRCLE = String.fromCodePoint(0x25cc);

export function codePointLabel(code) {
  return code.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * @param {string} text
 * @param {string[] | null} names Unicode names from Python, when it has loaded
 * @returns {HTMLElement}
 */
export function cellsFor(text, names = null) {
  const row = document.createElement('span');
  row.className = 'cells';
  const chars = Array.from(text);
  row.setAttribute('role', 'img');
  const label = chars.length ? chars.map((c, k) => describe(c, names?.[k])).join(', ') : 'the empty string';
  row.setAttribute('aria-label', label);
  if (chars.length === 0) {
    row.append(cell('', 'empty', 'empty string'));
    return row;
  }
  chars.forEach((c, k) => {
    const code = c.codePointAt(0);
    const name = names?.[k] || null;
    const label = codePointLabel(code);
    if (code in SHORT || INVISIBLE.test(c)) row.append(cell(SHORT[code] ?? label, 'invisible', label, name));
    else if (MARK.test(c)) row.append(cell(DOTTED_CIRCLE + c, 'mark', label, name));
    else row.append(cell(c, code > 0x7e ? 'unusual' : 'plain', label, name));
  });
  return row;
}

/** Names of the characters that are hard to recognise, such as "U+0660 ARABIC-INDIC DIGIT ZERO". */
export function namesLine(text, names) {
  if (!names) return null;
  const seen = new Set();
  const parts = [];
  Array.from(text).forEach((c, k) => {
    const code = c.codePointAt(0);
    const plain = code >= 0x21 && code <= 0x7e;
    if (plain || seen.has(code)) return;
    seen.add(code);
    parts.push(`U+${codePointLabel(code)} ${names[k] || SHORT[code] || 'no name'}`);
  });
  if (!parts.length) return null;
  const line = document.createElement('span');
  line.className = 'char-names';
  line.textContent = parts.join('; ');
  return line;
}

function cell(glyph, kind, code, name = null) {
  const box = document.createElement('span');
  box.className = `cell ${kind}`;
  const top = document.createElement('span');
  top.className = 'glyph';
  top.textContent = glyph;
  const bottom = document.createElement('span');
  bottom.className = 'code';
  bottom.textContent = code;
  box.append(top, bottom);
  if (name) box.title = `U+${code} ${name}`;
  return box;
}

function describe(c, name) {
  const code = c.codePointAt(0);
  return `U+${codePointLabel(code)}${name ? ` ${name}` : ''}`;
}
