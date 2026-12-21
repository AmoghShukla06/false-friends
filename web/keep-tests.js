// Which tests to keep after the real SchemaStore edit to linutil-tabs.json (commit 5857071): the
// pattern went from [^ ] to \S, a hand-written repair [^\t-\r ] makes both engines agree, and the
// proved repair keeps JavaScript's meaning. Four behaviours were in play; three inputs tell every
// pair apart, and no two inputs can.
//
// The minimum is proved in test/every-character.test.js over all 1,112,064 Unicode scalars, read from
// the real engines, for these exact patterns only (unanchored search, Python 3.14, JavaScript "u").
// This module holds the pinned answers and writes the take-away tests; it has no DOM.

/** The four behaviours, in table order. JavaScript's \S is the rule to keep (the form's meaning). */
export const BEHAVIOURS = [
  { id: 'old', name: '[^ ] before the edit', engine: 'both' },
  { id: 'python', name: '\\S in Python', engine: 'python' },
  { id: 'javascript', name: '\\S in JavaScript, and the proved repair', engine: 'javascript' },
  { id: 'tried', name: '[^\\t-\\r ] tried by hand', engine: 'both' },
];

export const PATTERNS = {
  old: '[^ ]',
  new: '\\S',
  tried: '[^\\t-\\r ]',
  repair: '[^\\t-\\r \\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000\\ufeff]',
};

/** The three inputs, and each behaviour's answer: does a search find a match in this string? */
export const INPUTS = [
  { text: '\t', name: 'U+0009 TAB', answers: [true, false, false, false] },
  { text: '\ufeff', name: 'U+FEFF ZERO WIDTH NO-BREAK SPACE', answers: [true, true, false, true] },
  { text: '\u00a0', name: 'U+00A0 NO-BREAK SPACE', answers: [true, false, false, true] },
];

/** Outside the minimum: every behaviour accepts it, so a rule that rejects everything fails here. */
export const CONTROL = { text: 'A', name: 'A (control)', answers: [true, true, true, true] };

/** The pattern each JavaScript-run behaviour uses; Python's \S answers are recorded from CPython. */
export const JS_PATTERNS = { old: PATTERNS.old, javascript: PATTERNS.new, tried: PATTERNS.tried };

/** True when the answer shown is for \S under Python 3.14; the caller also requires default options. */
export function appliesTo(result) {
  return result.pattern === PATTERNS.new && result.python === '3.14';
}

/** A double-quoted string literal that JavaScript and Python both read the same way, ASCII only. */
export function literal(text) {
  let out = '"';
  for (const ch of text) {
    const code = ch.codePointAt(0);
    if (ch === '"' || ch === '\\') out += '\\' + ch;
    else if (code >= 0x20 && code < 0x7f) out += ch;
    else if (code <= 0xffff) out += '\\u' + code.toString(16).padStart(4, '0');
    else throw new Error('only Basic Multilingual Plane characters are written here');
  }
  return out + '"';
}

const cases = (extra) => [...INPUTS, CONTROL, ...extra];
const expected = (input) => input.answers[2]; // the rule to keep: JavaScript's \S

/** A Node test file, no imports beyond node:assert, that checks `pattern` keeps JavaScript's \S. */
export function javascriptTests(pattern = PATTERNS.repair, extra = []) {
  const rows = cases(extra).map((input) => `  [${literal(input.text)}, ${expected(input)}], // ${input.name}`);
  return [
    '// linutil-tabs.json /properties/directories/items/pattern must keep JavaScript\'s meaning of \\S.',
    '// The first three inputs tell apart the old rule, Python\'s \\S, JavaScript\'s \\S and [^\\t-\\r ].',
    'import assert from \'node:assert/strict\';',
    `const pattern = new RegExp(${literal(pattern)}, 'u');`,
    'const cases = [',
    ...rows,
    '];',
    'for (const [text, accepts] of cases) {',
    '  const code = \'U+\' + text.codePointAt(0).toString(16).toUpperCase().padStart(4, \'0\');',
    '  assert.equal(pattern.test(text), accepts, `${code} should be ${accepts ? \'accepted\' : \'rejected\'}`);',
    '}',
    'console.log(\'ok: \' + cases.length + \' cases\');',
    '',
  ].join('\n');
}

/** The same checks as a Python script, standard library only. */
export function pythonTests(pattern = PATTERNS.repair, extra = []) {
  const bool = (input) => (expected(input) ? 'True' : 'False');
  const rows = cases(extra).map((input) => `    (${literal(input.text)}, ${bool(input)}),  # ${input.name}`);
  return [
    '# linutil-tabs.json /properties/directories/items/pattern must keep JavaScript\'s meaning of \\S.',
    '# The first three inputs tell apart the old rule, Python\'s \\S, JavaScript\'s \\S and [^\\t-\\r ].',
    'import re',
    `pattern = re.compile(${literal(pattern)})`,
    'cases = [',
    ...rows,
    ']',
    'for text, accepts in cases:',
    '    code = " ".join("U+%04X" % ord(char) for char in text)',
    '    word = "accepted" if accepts else "rejected"',
    '    if bool(pattern.search(text)) != accepts:',
    '        raise AssertionError("%s should be %s" % (code, word))',
    'print("ok: %d cases" % len(cases))',
    '',
  ].join('\n');
}
