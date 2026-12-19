// Test 17. README claims are real. Read the checked-in documents as a visitor would.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const readme = read('README.md');

test('local links and images in README and DESIGN resolve', () => {
  for (const doc of [readme, read('DESIGN.md')]) {
    const links = /\]\(([^)\s]+)\)|(?:href|src|srcset)="([^"]+)"/g;
    for (const [, markdown, html] of doc.matchAll(links)) {
      const path = markdown ?? html;
      if (/^https?:/.test(path)) continue;
      const url = new URL(path, root);
      assert.ok(existsSync(url), path);
      const line = /^#L(\d+)$/.exec(url.hash);
      if (line) assert.ok(read(path).split('\n').length >= Number(line[1]), path);
    }
  }
});
