// Asks a real Python for the flags answer key: runs tools/option-oracle.py on
// every pattern, flag set and string below and returns its JSON reply. Used live
// by test/options.test.js and to record test/recorded/options-<version>.json.

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findPythons } from '../../src/engines.js';
import { classPatterns, rows, configs, patterns, chars } from './option-cases.js';
import { allStrings } from './text.js';

const SCRIPT = fileURLToPath(new URL('../../tools/option-oracle.py', import.meta.url));

// Exhaustive length <= 2 on the targeted alphabet, plus mixed three-character inputs.
const MIXED = ['a\r\nb', 'abc', 'ab\n', 'a\nA', 'AAAAAAA0'];
export const strings = [...new Set([...allStrings(chars, 2), ...chars.map((c) => 'a' + c + 'A'), ...MIXED])];
export const cases = [
  ...patterns.flatMap((pattern) => configs.map((options) => [pattern, options])),
  ...rows.map(({ pattern, options }) => [pattern, options]),
];
const CLASS_FLAGS = [{ ignoreCase: true }, { ignoreCase: true, ascii: true }];
export const classes = classPatterns.flatMap((pattern) => CLASS_FLAGS.map((o) => [pattern, o]));

export function oracle(version) {
  const [install] = findPythons(version);
  if (!install) throw Error('Missing Python ' + version);
  const input = JSON.stringify({ cases, strings, classes });
  const options = { input, encoding: 'utf8', maxBuffer: 1 << 24, timeout: 120000 };
  return JSON.parse(execFileSync(install.command, [...install.args, '-X', 'utf8', '-I', SCRIPT], options));
}
