// Builds test strings from readable parts, so no source file needs an invisible
// or non-ASCII character: text('0.0.1', 0x660) is "0.0.1" followed by U+0660.
export function text(...parts) {
  return parts.map((part) => (typeof part === 'number' ? String.fromCodePoint(part) : part)).join('');
}

/** Recorded answers store one bit per string, base64 encoded (see test/record.js). */
export function decodeBits(encoded, count) {
  if (encoded === undefined) throw new Error('pattern missing from the recorded answers; run node test/record.js');
  const bytes = Buffer.from(encoded, 'base64');
  return Array.from({ length: count }, (_, k) => (bytes[k >> 3] & (1 << (k & 7))) !== 0);
}

export function encodeBits(bits) {
  const bytes = Buffer.alloc(Math.ceil(bits.length / 8));
  bits.forEach((bit, k) => {
    if (bit) bytes[k >> 3] |= 1 << (k & 7);
  });
  return bytes.toString('base64');
}

// The small world: a and 0 are plain word characters. \n tests Python's $, \r the
// dot, U+0660 \d, U+00AA \w and \b, U+001C a Python-only space and U+FEFF a
// JavaScript-only space. All 585 strings of length 0 to 3 over these 8.
export const SMALL_WORLD_CHARS = ['a', '0', '\n', '\r', text(0x660), text(0xaa), text(0x1c), text(0xfeff)];

/** Every string of length 0 to maxLength over the given characters, shortest first. */
export function allStrings(chars, maxLength) {
  const out = [''];
  let previous = [''];
  for (let length = 1; length <= maxLength; length++) {
    const next = [];
    for (const start of previous) for (const c of chars) next.push(start + c);
    out.push(...next);
    previous = next;
  }
  return out;
}
