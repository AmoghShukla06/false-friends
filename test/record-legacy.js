import { writeFileSync } from 'node:fs';
import { availablePythonVersions } from '../src/dialects.js';
import { legacyOracle } from './support/legacy-oracle.js';
for (const version of availablePythonVersions()) {
  const data = legacyOracle(version);
  writeFileSync(new URL('./recorded/legacy-' + version + '.json', import.meta.url), JSON.stringify(data) + '\n','ascii');
  console.log('Recorded legacy comparison answers from Python', data.version);
}
