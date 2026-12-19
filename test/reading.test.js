// Test 7: reading. The shared parser is the one place where a mistake could make
// both languages look alike and produce a wrong SAME, so it is checked three ways:
//   1. whether each pattern loads, against Python's re and V8;
//   2. the shape of what was read (its shortest and longest match, and its number
//      of groups), against Python's own parser, re._parser;
//   3. behaviour on the small-world strings, against both real engines.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { parse, PatternError, Unsupported, LimitReached } from '../src/parse.js';
import { python as pythonDialect, javascript as javascriptDialect } from '../src/dialects.js';
import { matcher } from '../src/backward.js';
import { Alphabet, setsOf } from '../src/machine.js';
import { showString } from '../src/format.js';
import { VERSION, NOTICE, python, stopPython, recorded } from './support/python.js';
import { allStrings, decodeBits, SMALL_WORLD_CHARS } from './support/text.js';
import { randomPatterns } from './support/patterns.js';
import { SYNTAX_ROWS, READING_PATTERNS } from './support/reading-patterns.js';

after(stopPython);

const STRINGS = allStrings(SMALL_WORLD_CHARS, 3);

function readStatus(pattern, dialect) {
  try {
    return { status: 'ok', ast: parse(pattern, dialect).ast };
  } catch (error) {
    if (error instanceof PatternError) return { status: 'error' };
    if (error instanceof Unsupported) return { status: 'unsupported' };
    if (error instanceof LimitReached) return { status: 'limit' };
    throw error;
  }
}

function realJavaScriptLoads(pattern) {
  try {
    new RegExp(pattern, 'u');
    return true;
  } catch {
    return false;
  }
}

/** Shortest and longest match length, worked out the way Python's getwidth() does. */
function widthOf(node) {
  switch (node.type) {
    case 'empty':
    case 'look':
    case 'assert':
      return [0, 0];
    case 'set':
      return [1, 1];
    case 'group':
      return widthOf(node.item);
    case 'seq':
      return node.items.map(widthOf).reduce(([a, b], [c, d]) => [a + c, b + d], [0, 0]);
    case 'alt': {
      const widths = node.items.map(widthOf);
      return [Math.min(...widths.map((w) => w[0])), Math.max(...widths.map((w) => w[1]))];
    }
    case 'repeat': {
      const [lo, hi] = widthOf(node.item);
      // Python: an unbounded repeat of something that can match a character is unbounded.
      const max = node.max === Infinity ? (hi > 0 ? Infinity : 0) : hi * node.max;
      return [lo * node.min, max];
    }
    default:
      throw new Error(node.type);
  }
}

function groupsOf(node) {
  let count = node.type === 'group' && node.capture ? 1 : 0;
  if (node.item) count += groupsOf(node.item);
  if (node.items) for (const item of node.items) count += groupsOf(item);
  return count;
}

const ALL = READING_PATTERNS;

test(NOTICE, () => {});

test('JavaScript: our reader loads exactly what V8 loads', () => {
  const dialect = javascriptDialect();
  for (const pattern of ALL) {
    const ours = readStatus(pattern, dialect).status;
    const real = realJavaScriptLoads(pattern);
    if (ours === 'unsupported' || ours === 'limit') continue; // makes no claim
    const why = `${showString(pattern)}: V8 ${real ? 'loads' : 'rejects'} it, our reader says ${ours}`;
    assert.equal(ours === 'ok', real, why);
  }
});

test(`Python ${VERSION}: our reader loads exactly what re loads, with the same shape as re._parser`, async () => {
  const py = await python();
  const record = py ? null : recorded('reading');
  if (!py) assert.ok(record, 'no live Python and no recorded answers');
  const dialect = pythonDialect(VERSION);
  let shapes = 0;
  for (const pattern of ALL) {
    const ours = readStatus(pattern, dialect);
    const real = py ? await py.check(pattern, []) : record[pattern];
    assert.ok(real, `${showString(pattern)} missing from recorded answers; run node test/record.js`);
    if (ours.status === 'unsupported' || ours.status === 'limit') continue;
    const why = `${showString(pattern)}: Python ${real.loads ? 'loads' : 'rejects'} it, our reader says ${ours.status}`;
    assert.equal(ours.status === 'ok', real.loads, why);
    if (ours.status !== 'ok') continue;
    const shape = py ? await py.shape(pattern) : record[pattern];
    const [lo, hi] = widthOf(ours.ast);
    assert.deepEqual([lo, hi === Infinity ? 'inf' : hi], shape.width, `${showString(pattern)}: width`);
    assert.equal(groupsOf(ours.ast), shape.groups, `${showString(pattern)}: groups`);
    shapes++;
  }
  assert.ok(shapes > 500, `${shapes} shapes compared`);
});

test('generated patterns behave like both real engines on the small-world strings', async () => {
  const py = await python();
  const record = py ? null : recorded('reading');
  const pyDialect = pythonDialect(VERSION);
  const jsDialect = javascriptDialect();
  let compared = 0;
  for (const pattern of [...SYNTAX_ROWS, ...randomPatterns(3000)]) {
    const pr = readStatus(pattern, pyDialect);
    const jr = readStatus(pattern, jsDialect);
    if (pr.status === 'ok') {
      const machine = matcher(pr.ast, pyDialect, new Alphabet(setsOf(pr.ast, pyDialect)));
      const real = py ? (await py.check(pattern, STRINGS)).results : decodeBits(record[pattern].bits, STRINGS.length);
      STRINGS.forEach((s, k) => {
        assert.equal(machine.matches(s), real[k], `Python: ${showString(pattern)} on ${showString(s)}`);
      });
      compared++;
    }
    if (jr.status === 'ok') {
      const machine = matcher(jr.ast, jsDialect, new Alphabet(setsOf(jr.ast, jsDialect)));
      const regex = new RegExp(pattern, 'u');
      STRINGS.forEach((s) => {
        assert.equal(machine.matches(s), regex.test(s), `JavaScript: ${showString(pattern)} on ${showString(s)}`);
      });
      compared++;
    }
  }
  assert.ok(compared > 1000, `${compared} readings compared`);
});
