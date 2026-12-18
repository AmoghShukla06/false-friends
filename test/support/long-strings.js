// The patterns and strings for test 4 (test/long-strings.test.js), shared with
// test/record.js, which records real Python's answers to the same strings.

import { parse } from '../../src/parse.js';
import { javascript } from '../../src/dialects.js';
import { DIFFERENT, SAME } from '../answer-key.js';
import { LOOKAHEAD_PATTERNS } from './patterns.js';
import { REAL_PATTERNS } from './real-patterns.js';
import { walkStrings, nestedUnbounded } from './walk.js';

// A near miss can make a backtracking engine take exponential time on a
// repeat inside a repeat, such as (a+)+$. Those patterns get shorter strings.
const NESTED_MAX_LENGTH = 16;

/** Every answer-key, lookahead and real pattern this tool reads, with its strings. */
export function longStringCases() {
  const patterns = new Set([
    ...DIFFERENT.map((row) => row.pattern),
    ...SAME,
    ...LOOKAHEAD_PATTERNS,
    ...REAL_PATTERNS.map((row) => row.pattern),
  ]);
  const cases = [];
  for (const pattern of patterns) {
    let ast;
    try {
      ({ ast } = parse(pattern, javascript()));
    } catch {
      continue; // too long to read: test 4 has its own check for that one
    }
    const maxLength = nestedUnbounded(ast) ? NESTED_MAX_LENGTH : undefined;
    cases.push({ pattern, strings: walkStrings(ast, { maxLength }) });
  }
  return cases;
}
