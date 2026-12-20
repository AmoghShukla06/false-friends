// Test 4: long strings. Strings of up to 40 characters, built by walking each
// pattern and changing a character or two (test/support/walk.js), get the same
// answer from the tool's machines as from both real engines. The patterns are the
// answer key, the lookahead set, and 50 real patterns from public JSON schemas.
//
// This is what backs up SAME beyond the small world: a SAME verdict is proved
// over every string, and here both engines must also agree on every string.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/analyze.js';
import { parse } from '../src/parse.js';
import { python as pythonDialect, javascript as javascriptDialect } from '../src/dialects.js';
import { Backward, hasLook, hasLongBehind } from '../src/backward.js';
import { Alphabet, Machine, setsOf } from '../src/machine.js';
import { JavaScriptEngine } from '../src/engines.js';
import { showString } from '../src/format.js';
import { VERSION, NOTICE, python, stopPython, recorded } from './support/python.js';
import { decodeBits } from './support/text.js';
import { longStringCases } from './support/long-strings.js';
import { REAL_PATTERNS, sourceOf } from './support/real-patterns.js';

const javascript = new JavaScriptEngine();
after(async () => {
  javascript.stop();
  await stopPython();
});

const CASES = longStringCases();

const NAME = `${NOTICE}: machines match both real engines on ${CASES.length} patterns, strings up to 40 characters`;
test(NAME, async (t) => {
  const py = await python();
  const record = py ? null : recorded('long-strings');
  let strings = 0;
  let sameBacked = 0;
  for (const { pattern, strings: texts } of CASES) {
    const jsReal = (await javascript.check(pattern, texts)).results;
    let pyReal;
    if (py) pyReal = (await py.check(pattern, texts)).results;
    else {
      assert.ok(record?.[pattern], `no recorded Python answers for ${showString(pattern)}: run node test/record.js`);
      pyReal = decodeBits(record[pattern], texts.length);
    }
    for (const [dialect, real] of [[javascriptDialect(), jsReal], [pythonDialect(VERSION), pyReal]]) {
      const { ast } = parse(pattern, dialect);
      const alphabet = new Alphabet(setsOf(ast, dialect));
      // Lookaheads and long lookbehinds have one method each; everything else is run both ways.
      for (const Type of hasLook(ast) ? [Backward] : hasLongBehind(ast) ? [Machine] : [Machine, Backward]) {
        const machine = new Type(ast, dialect, alphabet);
        texts.forEach((text, k) => {
          if (machine.matches(text) !== real[k]) {
            const where = `${dialect.name}, ${Type.name}: ${showString(pattern)} on ${showString(text)}`;
            assert.fail(`${where} should be ${real[k]}`);
          }
        });
      }
    }
    if (analyze(pattern, { python: VERSION, verdictOnly: true }).verdict === 'same') {
      texts.forEach((text, k) => {
        const why = `SAME, but the engines split on ${showString(text)}: ${showString(pattern)}`;
        assert.equal(pyReal[k], jsReal[k], why);
      });
      sameBacked++;
    }
    strings += texts.length;
  }
  t.diagnostic(`${strings} strings; ${sameBacked} SAME verdicts backed by both engines agreeing on all of theirs`);
});

test('every real pattern gets a verdict, each with a pinned source link', () => {
  assert.ok(REAL_PATTERNS.length >= 50);
  // Every pattern links to the exact file and commit it was copied from.
  const SOURCE = new RegExp(String.raw`^https://github\.com/SchemaStore/schemastore/blob/[0-9a-f]{40}`
    + String.raw`/src/schemas/json/[\w.-]+\.json$`);
  const tally = {};
  for (const row of REAL_PATTERNS) {
    assert.match(sourceOf(row), SOURCE);
    const result = analyze(row.pattern, { python: VERSION, verdictOnly: true });
    const known = ['same', 'different', 'undecided'].includes(result.verdict);
    assert.ok(known, `${result.verdict}: ${showString(row.pattern)}`);
    // The one UNDECIDED is a real tsconfig pattern over the 4,096-character limit.
    if (result.verdict === 'undecided') assert.ok(row.pattern.length > 4096, showString(row.pattern));
    tally[result.verdict] = (tally[result.verdict] ?? 0) + 1;
  }
  assert.equal(tally.undecided, 1);
});
