// Records the flags answer key from every installed supported Python into
// test/recorded/options-<version>.json, so the tests can run without Python.
//   node test/record-options.js

import { writeFileSync } from 'node:fs';
import { oracle } from './support/option-oracle.js';
import { availablePythonVersions } from '../src/dialects.js';

for (const version of availablePythonVersions()) {
  const data = oracle(version);
  writeFileSync(new URL(`./recorded/options-${version}.json`, import.meta.url), JSON.stringify(data) + '\n', 'ascii');
  console.log('Recorded option answers from Python', data.version);
}
