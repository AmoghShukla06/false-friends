// Test 16: the code stays readable. Three rules, checked on every source, test and
// tool file, with plain Node and no linter to install:
//
//   - no line longer than 120 characters;
//   - every module opens with a comment that says what it is for;
//   - no function longer than 80 lines.
//
// Function length is measured by indentation: the code is consistently indented,
// so a function that opens at some indent ends at the first later line with that
// same indent starting with "}". The test also reports the largest file and the
// longest function, the numbers the README quotes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const FOLDERS = ['src', 'web', 'web/workers', 'tools', 'test', 'test/support', 'examples'];
export const MAX_LINE = 120;
export const MAX_FUNCTION = 80;

// Data copied verbatim: the real SchemaStore regexes, one record per line (the
// pattern as copied, its file and its JSON pointer), so each reads as one row.
const LONG_LINES_ALLOWED = new Set(['test/support/real-patterns.js']);

export function sourceFiles() {
  const files = [join(ROOT, 'serve.js')];
  for (const folder of FOLDERS) {
    for (const name of readdirSync(join(ROOT, folder))) if (/\.m?js$/.test(name)) files.push(join(ROOT, folder, name));
  }
  return files;
}

// A function starts on a line like these, and its body opens at the end of it:
//   function name(...) {          async function name(...) {
//   name(...) {                   (a method inside a class)
//   const name = (...) => {       const name = async (x) => {
const STARTS = [
  /^(\s*)(?:export\s+)?(?:async\s+)?function\*?\s+([\w$]+)\s*\(.*\{$/,
  /^(\s+)(?:static\s+)?(?:async\s+)?\*?([\w$]+)\s*\([^;]*\)\s*\{$/,
  /^(\s*)(?:export\s+)?(?:const|let)\s+([\w$]+)\s*=\s*(?:async\s+)?(?:\([^;]*\)|[\w$]+)\s*=>\s*\{$/,
];
const NOT_METHODS = new Set(['if', 'for', 'while', 'switch', 'catch', 'with', 'function']);

/** Every function in a file, with its length in lines. */
export function functionsIn(text) {
  const lines = text.split('\n');
  const found = [];
  lines.forEach((line, start) => {
    for (const pattern of STARTS) {
      const match = pattern.exec(line);
      if (!match || NOT_METHODS.has(match[2])) continue;
      const indent = match[1];
      let end = start + 1;
      const closes = (line) => line.startsWith(`${indent}}`) && !line.startsWith(`${indent} `);
      while (end < lines.length && !closes(lines[end])) end++;
      found.push({ name: match[2], line: start + 1, length: end - start + 1 });
      break;
    }
  });
  return found;
}

const name = (path) => relative(ROOT, path).replaceAll('\\', '/');

test(`no line is longer than ${MAX_LINE} characters`, () => {
  const long = [];
  for (const path of sourceFiles()) {
    if (LONG_LINES_ALLOWED.has(name(path))) continue;
    readFileSync(path, 'utf8').split('\n').forEach((line, k) => {
      if (line.length > MAX_LINE) long.push(`${name(path)}:${k + 1} (${line.length})`);
    });
  }
  assert.deepEqual(long, []);
});

test('every module opens with a comment that says what it is for', () => {
  for (const path of sourceFiles()) {
    const first = readFileSync(path, 'utf8').split('\n').find((line) => line.trim() && !line.startsWith('#!'));
    assert.match(first, /^\s*(\/\/|\/\*)/, `${name(path)} does not open with a comment`);
  }
});

test(`no function is longer than ${MAX_FUNCTION} lines`, () => {
  const long = [];
  for (const path of sourceFiles()) {
    for (const f of functionsIn(readFileSync(path, 'utf8'))) {
      if (f.length > MAX_FUNCTION) long.push(`${name(path)}:${f.line} ${f.name} (${f.length} lines)`);
    }
  }
  assert.deepEqual(long, []);
});

test('the length measure finds functions, methods and arrows, and stops at their end', () => {
  const sample = [
    'function a() {', '  return 1;', '}',
    'class K {', '  m(x) {', '    if (x) {', '      return 2;', '    }', '  }', '}',
    'const f = async (y) => {', '  return y;', '};',
  ].join('\n');
  assert.deepEqual(functionsIn(sample).map((f) => `${f.name}:${f.length}`), ['a:3', 'm:5', 'f:3']);
});

test('the numbers the README quotes: largest file and longest function outside the tests', (t) => {
  let largest = { lines: 0 };
  let longest = { length: 0 };
  for (const path of sourceFiles().filter((p) => !name(p).startsWith('test/'))) {
    const text = readFileSync(path, 'utf8');
    const lines = text.split('\n').length - 1;
    if (lines > largest.lines) largest = { file: name(path), lines };
    for (const f of functionsIn(text)) if (f.length > longest.length) longest = { ...f, file: name(path) };
  }
  t.diagnostic(`largest file: ${largest.file}, ${largest.lines} lines`);
  t.diagnostic(`longest function: ${longest.file}:${longest.line} ${longest.name}, ${longest.length} lines`);
  assert.ok(longest.length <= MAX_FUNCTION);
});
