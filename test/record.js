// Records real Python's answers, for machines where no matching Python is installed.
//
//   node test/record.js
//
// Uses the installed Python (the same one the tests would use) and writes
// test/recorded/<name>-<version>.json. The tests read these files only when no
// live Python is available, and say so; with live Python they ignore them.

import { writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findPythons } from '../src/engines.js';
import { VERSION, LIVE, python, stopPython } from './support/python.js';
import { allStrings, encodeBits, SMALL_WORLD_CHARS } from './support/text.js';
import { smallWorldPatterns, randomPatterns, LOOKAHEAD_PATTERNS } from './support/patterns.js';
import { longStringCases } from './support/long-strings.js';
import { UPGRADE_PATTERNS, upgradeStrings, upgradeWitnesses, RUNTIME_PATTERNS } from './support/upgrade-cases.js';
import { runtimeMap } from '../src/runtimes.js';
import { SYNTAX_ROWS, READING_PATTERNS } from './support/reading-patterns.js';
import { CLASS_CASES, LITERAL_TEXTS } from './support/fix-cases.js';
import { asciiJson } from '../src/format.js';

if (!LIVE) {
  console.error('No installed Python matches a character table, so there is nothing to record.');
  process.exit(1);
}

const STRINGS = allStrings(SMALL_WORLD_CHARS, 3);
const folder = new URL('./recorded/', import.meta.url);
mkdirSync(folder, { recursive: true });

// One pattern per line keeps the files readable and their diffs small.
function save(name, entries) {
  const lines = Object.entries(entries).map(([key, value]) => `  ${asciiJson(key)}: ${asciiJson(value)}`);
  const file = new URL(`${name}-${VERSION}.json`, folder);
  writeFileSync(file, `{\n${lines.join(',\n')}\n}\n`);
  console.log(`wrote ${fileURLToPath(file)} (${lines.length} entries)`);
}

const py = await python();
console.log(`recording ${py.name}`);

const [install] = findPythons(VERSION);
const generator = fileURLToPath(new URL('../tools/make-tables.py', import.meta.url));
const tableArgs = [...install.args, '-X', 'utf8', '-I', generator, '--json'];
save('every-character', JSON.parse(execFileSync(install.command, tableArgs, { encoding: 'utf8', maxBuffer: 1 << 26 })));

const small = {};
for (const pattern of [...smallWorldPatterns(), ...LOOKAHEAD_PATTERNS]) {
  small[pattern] = encodeBits((await py.check(pattern, STRINGS)).results);
}
save('small-world', small);

const reading = {};
for (const pattern of new Set([...READING_PATTERNS, ...SYNTAX_ROWS, ...randomPatterns(3000)])) {
  const loaded = await py.check(pattern, STRINGS);
  const entry = { loads: loaded.loads };
  if (loaded.loads) {
    entry.bits = encodeBits(loaded.results);
    const shape = await py.shape(pattern);
    if (shape.loads) Object.assign(entry, { width: shape.width, groups: shape.groups });
  }
  reading[pattern] = entry;
}
save('reading', reading);

// For test/fix.test.js: the characters each written class matches, and the string
// each Python copy text stands for.
const classes = {};
for (const { name, text } of CLASS_CASES) classes[name] = { text, ...(await py.members(text)) };
save('fix-classes', classes);
const literals = {};
for (const text of LITERAL_TEXTS) literals[text] = await py.literal(text);
save('fix-literals', literals);
// For test/long-strings.test.js (test 4).
const long = {};
for (const { pattern, strings } of longStringCases()) {
  long[pattern] = encodeBits((await py.check(pattern, strings)).results);
}
save('long-strings', long);
// For test/upgrades.test.js: every character a Python upgrade adds to \d or \w.
const upgradeTexts = upgradeStrings();
const upgrades = {};
for (const pattern of UPGRADE_PATTERNS) upgrades[pattern] = encodeBits((await py.check(pattern, upgradeTexts)).results);
save('upgrades', upgrades);
// And on each string the tool shows for an upgrade, whatever its shape.
const changed = {};
for (const pattern of UPGRADE_PATTERNS) {
  const texts = upgradeWitnesses(pattern);
  if (texts.length) changed[pattern] = Object.fromEntries(texts.map((text, k) => [text, null]));
  const results = texts.length ? (await py.check(pattern, texts)).results : [];
  texts.forEach((text, k) => { changed[pattern][text] = results[k]; });
}
save('upgrade-strings', changed);
// For test/runtimes.test.js: every string the five-runtime grid shows.
const grid = {};
for (const pattern of RUNTIME_PATTERNS) {
  const texts = runtimeMap(pattern).behaviours.map((b) => b.witness);
  const results = texts.length ? (await py.check(pattern, texts)).results : [];
  grid[pattern] = Object.fromEntries(texts.map((text, k) => [text, results[k]]));
}
save('runtimes', grid);
await stopPython();
