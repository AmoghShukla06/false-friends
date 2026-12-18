import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findPythons } from '../../src/engines.js';
import { legacyStrings, legacyCases } from './legacy-cases.js';

export function legacyOracle(version) {
  const [install] = findPythons(version);
  if (!install) throw Error('Missing Python ' + version);
  return JSON.parse(execFileSync(install.command, [...install.args, '-X','utf8','-I',fileURLToPath(new URL('../../tools/legacy-oracle.py', import.meta.url))], {
    input: JSON.stringify({cases:legacyCases, strings:legacyStrings}), encoding:'utf8', maxBuffer: 1<<24, timeout: 120000,
  }));
}
