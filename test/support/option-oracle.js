import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findPythons } from '../../src/engines.js';
import { classPatterns, rows, configs, patterns, chars } from './option-cases.js';
import { allStrings } from './text.js';

// Exhaustive length <= 2 on the targeted alphabet, plus mixed three-character inputs.
export const strings = [...new Set([...allStrings(chars, 2), ...chars.map(c => 'a' + c + 'A'), 'a\r\nb', 'abc', 'ab\n', 'a\nA', 'AAAAAAA0'])];
export const cases = [...patterns.flatMap(pattern => configs.map(options => [pattern, options])), ...rows.map(({pattern, options}) => [pattern, options])];
export const classes = classPatterns.flatMap(pattern => [{ignoreCase: true}, {ignoreCase: true, ascii: true}].map(o => [pattern,o]));
export function oracle(version) {
  const [install] = findPythons(version);
  if (!install) throw Error('Missing Python ' + version);
  return JSON.parse(execFileSync(install.command, [...install.args, '-X','utf8','-I',fileURLToPath(new URL('../../tools/option-oracle.py', import.meta.url))], {
    input: JSON.stringify({cases, strings, classes}), encoding:'utf8', maxBuffer: 1<<24, timeout: 120000,
  }));
}
