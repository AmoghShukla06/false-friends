// Asks a real Python for the legacy-mode answer key: runs tools/legacy-oracle.py
// on every case in legacy-cases.js and returns its JSON reply. Used live by
// test/legacy.test.js and to record test/recorded/legacy-<version>.json.

import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findPythons } from '../../src/engines.js';
import { legacyStrings, legacyCases } from './legacy-cases.js';

const SCRIPT = fileURLToPath(new URL('../../tools/legacy-oracle.py', import.meta.url));

export function legacyOracle(version) {
  const [install] = findPythons(version);
  if (!install) throw Error('Missing Python ' + version);
  const input = JSON.stringify({ cases: legacyCases, strings: legacyStrings });
  const options = { input, encoding: 'utf8', maxBuffer: 1 << 24, timeout: 120000 };
  return JSON.parse(execFileSync(install.command, [...install.args, '-X', 'utf8', '-I', SCRIPT], options));
}
