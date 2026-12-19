// Test 11: plain source. No file written for this project contains a non-ASCII or
// invisible character. While planning, a tool silently turned "\" "u" escapes into
// the invisible characters they name; this test catches that in code, tests,
// generated tables and recorded answers. Only vendor/ (third-party code) is skipped,
// and, in a Git checkout, files Git ignores (local notes, not part of the project).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKIP = new Set(['.git', 'node_modules', 'vendor']);
const TEXT = /\.(js|mjs|py|json|md|html|css|yml|yaml|txt)$|^\.git(attributes|ignore)$/;

// In a Git checkout: every tracked file, and every new file not yet added,
// minus what Git ignores. Without Git (a downloaded zip): every file.
function projectFiles() {
  try {
    const args = ['ls-files', '-z', '--cached', '--others', '--exclude-standard'];
    const listed = execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
    return listed.split('\0').filter(Boolean)
      .filter((name) => !name.split('/').some((part) => SKIP.has(part)) && TEXT.test(name.split('/').pop()))
      .map((name) => join(ROOT, name)).filter((path) => existsSync(path));
  } catch {
    return [...files(ROOT)];
  }
}

function* files(folder) {
  for (const name of readdirSync(folder)) {
    if (SKIP.has(name)) continue;
    const path = join(folder, name);
    if (statSync(path).isDirectory()) yield* files(path);
    else if (TEXT.test(name)) yield path;
  }
}

test('every source, test, table and recorded file is plain ASCII with no invisible characters', () => {
  let checked = 0;
  for (const path of projectFiles()) {
    const text = readFileSync(path, 'utf8');
    for (let k = 0; k < text.length; k++) {
      const code = text.charCodeAt(k);
      // Allowed: printable ASCII, tab, line feed. Not even a carriage return:
      // .gitattributes keeps every file in LF form.
      if ((code >= 0x20 && code <= 0x7e) || code === 0x09 || code === 0x0a) continue;
      const line = text.slice(0, k).split('\n').length;
      const name = `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
      assert.fail(`${relative(ROOT, path)}:${line} has character ${name}`);
    }
    checked++;
  }
  assert.ok(checked > 20, `${checked} files checked`);
});
