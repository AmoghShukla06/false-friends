// The TypeScript compiler checks src/ from its JSDoc, with every strict option on except
// noImplicitAny (tsconfig.json): null and undefined, catch variables, function types, `this`.
// False Friends installs nothing, so this runs only where TypeScript has been installed
// (CI does: npm install --no-save typescript@7.1.2 @types/node@24.19.5); elsewhere it is skipped
// by name. The settings themselves are checked everywhere.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TSC = join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');

test('tsconfig.json turns on every strict check except noImplicitAny, over all of src/', () => {
  const { compilerOptions: options, include } = JSON.parse(readFileSync(join(ROOT, 'tsconfig.json'), 'utf8'));
  assert.deepEqual(include, ['src/**/*.js']);
  assert.equal(options.strict, true);
  assert.equal(options.checkJs, true);
  assert.equal(options.noImplicitAny, false);
  // No other strict option is switched back off.
  for (const name of ['strictNullChecks', 'strictFunctionTypes', 'strictBindCallApply', 'noImplicitThis',
    'useUnknownInCatchVariables', 'alwaysStrict', 'strictPropertyInitialization']) {
    assert.ok(!(name in options), name);
  }
});

test('tsc reports no errors in src/', {
  skip: existsSync(TSC) ? false : 'TypeScript is not installed here (CI installs it; see README)',
}, () => {
  const run = spawnSync(process.execPath, [TSC, '-p', join(ROOT, 'tsconfig.json')], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(`${run.stdout}${run.stderr}`.trim(), '');
  assert.equal(run.status, 0);
});
