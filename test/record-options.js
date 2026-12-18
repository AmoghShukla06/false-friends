import { writeFileSync } from 'node:fs';
import { oracle } from './support/option-oracle.js';
import { availablePythonVersions } from '../src/dialects.js';
for (const version of availablePythonVersions()) {
  const data = oracle(version);
  writeFileSync(new URL('./recorded/options-' + version + '.json', import.meta.url), JSON.stringify(data) + '\n', 'ascii');
  console.log('Recorded option answers from Python', data.version);
}
