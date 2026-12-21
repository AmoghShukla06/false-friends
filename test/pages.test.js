// Supporting suite: verifies that every asset, module, worker and fetch target
// reachable from index.html and web/ exists and is copied by .github/workflows/pages.yml.
// The copy list is parsed directly from pages.yml so the workflow and test cannot drift.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PAGES_YML = join(ROOT, '.github', 'workflows', 'pages.yml');

/** Parse `cp` lines targeting `_site` from .github/workflows/pages.yml. */
export function parsePagesCopyList(yamlText) {
  const entries = [];
  for (const rawLine of yamlText.split('\n')) {
    const line = rawLine.trim();
    const match = /^cp(?:\s+-[a-zA-Z]+)?\s+(.+)\s+_site\/(\S*)$/.exec(line);
    if (!match) continue;
    const sources = match[1].trim().split(/\s+/);
    const destDir = match[2].replace(/\/+$/, '');
    for (const src of sources) {
      const cleanSrc = src.replace(/\/+$/, '');
      const name = posix.basename(cleanSrc);
      const dest = destDir ? `${destDir}/${name}` : name;
      entries.push({ src: cleanSrc, dest });
    }
  }
  return entries;
}

function isCopied(relPath, entries) {
  const norm = relPath.replaceAll('\\', '/');
  return entries.some(({ dest }) => norm === dest || norm.startsWith(dest + '/'));
}

function htmlRefs(html) {
  const refs = [];
  const pattern =
    /<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"|<meta\b[^>]*property="og:image"[^>]*content="([^"]+)"/g;
  for (const match of html.matchAll(pattern)) {
    const target = match[1] ?? match[2];
    if (target && !/^https?:|^data:|^#/.test(target)) refs.push(target);
  }
  return refs;
}

function stripStringsAndComments(source) {
  let out = '';
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '/' && next === '/') {
      while (i < source.length && source[i] !== '\n') i++;
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) {
        if (source[i] === '\n') out += '\n';
        i++;
      }
      i += 2;
    } else if (ch === '`') {
      out += '`';
      i++;
      while (i < source.length && source[i] !== '`') {
        if (source[i] === '\\') i++;
        else if (source[i] === '\n') out += '\n';
        i++;
      }
      out += '`';
      i++;
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

function jsRefs(source) {
  const refs = [];
  const code = stripStringsAndComments(source);
  const patterns = [
    /^(?:import|export)\s+(?:[^'"\n;]*?\s+from\s+)?'([^']+)'/gm,
    /^(?:import|export)\s+(?:[^'"\n;]*?\s+from\s+)?\"([^\"]+)\"/gm,
    /^(?:import|export)\s*\{[^}]*\}\s*from\s*'([^']+)'/gm,
    /^(?:import|export)\s*\{[^}]*\}\s*from\s*\"([^\"]+)\"/gm,
    /new\s+URL\(\s*'([^']+)'\s*,\s*import\.meta\.url\s*\)/g,
    /new\s+URL\(\s*\"([^\"]+)\"\s*,\s*import\.meta\.url\s*\)/g,
    /\bfetch\(\s*'([^']+)'\s*\)/g,
    /\bfetch\(\s*\"([^\"]+)\"\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of code.matchAll(pattern)) {
      const target = match[1];
      if (!target || /^https?:|^data:/.test(target)) continue;
      refs.push(target);
    }
  }
  return refs;
}

function webFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...webFiles(full));
    else if (/\.(js|mjs)$/.test(name)) out.push(full);
  }
  return out;
}

test('pages.yml copy list parses cleanly and every listed path exists', () => {
  const entries = parsePagesCopyList(readFileSync(PAGES_YML, 'utf8'));
  assert.ok(entries.length >= 4, `expected at least 4 copied paths, got ${entries.length}`);
  for (const { src } of entries) {
    assert.ok(existsSync(join(ROOT, src)), `pages.yml lists missing path: ${src}`);
  }
});

test('every reference reachable from index.html and web/ exists and is copied by pages.yml', () => {
  const entries = parsePagesCopyList(readFileSync(PAGES_YML, 'utf8'));
  const missing = [];
  const uncopied = [];
  const visited = new Set();
  const queue = [];

  const indexPath = join(ROOT, 'index.html');
  assert.ok(isCopied('index.html', entries), 'index.html is not copied by pages.yml');
  for (const ref of htmlRefs(readFileSync(indexPath, 'utf8'))) {
    const target = resolve(ROOT, ref);
    queue.push({ from: 'index.html', ref, target });
  }
  for (const file of webFiles(join(ROOT, 'web'))) {
    const rel = relative(ROOT, file).replaceAll('\\', '/');
    if (!isCopied(rel, entries)) uncopied.push(`${rel} (web file)`);
    queue.push({ from: rel, ref: rel, target: file });
  }

  while (queue.length) {
    const { from, ref, target } = queue.shift();
    if (ref.startsWith('node:')) {
      missing.push(`${from} imports Node built-in ${ref}`);
      continue;
    }
    const rel = relative(ROOT, target).replaceAll('\\', '/');
    if (!existsSync(target)) {
      missing.push(`${from} -> ${ref} (${rel})`);
      continue;
    }
    if (!isCopied(rel, entries)) {
      uncopied.push(`${from} -> ${ref} (${rel})`);
      continue;
    }
    if (visited.has(target) || !/\.(js|mjs)$/.test(target) || rel.startsWith('vendor/')) continue;
    visited.add(target);
    const source = readFileSync(target, 'utf8');
    for (const nextRef of jsRefs(source)) {
      if (nextRef.startsWith('node:')) {
        missing.push(`${rel} imports Node built-in ${nextRef}`);
        continue;
      }
      const nextTarget = resolve(dirname(target), nextRef.split('?')[0].split('#')[0]);
      queue.push({ from: rel, ref: nextRef, target: nextTarget });
    }
  }
  assert.deepEqual(missing, [], `missing or invalid browser targets:\n${missing.join('\n')}`);
  assert.deepEqual(uncopied, [], `targets not copied by pages.yml:\n${uncopied.join('\n')}`);
  assert.ok(visited.size >= 15, `expected to walk >= 15 modules, walked ${visited.size}`);
});

test('both workflows have workflow_dispatch, public guards and the eight expected test jobs', () => {
  const testYml = readFileSync(join(ROOT, '.github', 'workflows', 'test.yml'), 'utf8');
  const pagesYml = readFileSync(PAGES_YML, 'utf8');
  assert.match(testYml, /^\s{2}workflow_dispatch:/m, 'test.yml missing workflow_dispatch');
  assert.match(pagesYml, /^\s{2}workflow_dispatch:/m, 'pages.yml missing workflow_dispatch');
  assert.match(
    pagesYml,
    /if:\s*github\.event\.repository\.private == false && github\.ref == 'refs\/heads\/main'/,
    'pages.yml missing public main guard',
  );
  const publicGuards = testYml.match(/if:\s*github\.event\.repository\.private == false/g) ?? [];
  assert.equal(publicGuards.length, 2, 'test.yml should guard windows and macos on public repo');
  const pyList = testYml.match(/python:\s*\[([^\]]+)\]/);
  assert.ok(pyList, 'test.yml missing python matrix');
  const pyVersions = pyList[1].split(',').map((s) => s.trim().replaceAll("'", ''));
  assert.deepEqual(pyVersions, ['3.12', '3.13', '3.14', '3.15']);
  for (const job of ['live:', 'node22:', 'recorded:', 'windows:', 'macos:']) {
    assert.match(testYml, new RegExp(`^\\s{2}${job}`, 'm'), `test.yml missing job ${job}`);
  }
  // The oldest Node the README promises runs the whole suite.
  assert.match(testYml, /node22:[\s\S]*?node-version: 22\n/, 'node22 job must use Node 22');
  const jobCount = pyVersions.length + 4; // 4 ubuntu live + Node 22 + recorded + windows + macos
  assert.equal(jobCount, 8);
});

test('every number on the page\'s evidence strip is read from its own record', () => {
  const page = readFileSync(join(ROOT, 'index.html'), 'utf8');
  const record = (name) => JSON.parse(readFileSync(join(ROOT, 'docs', name), 'utf8'));
  const n = (value) => value.toLocaleString('en');
  const heldout = record('heldout.json').totals;
  const exhaustive = record('exhaustive.json');
  const mutants = record('mutants.json').counts;
  const history = record('history.json');
  const strip = page.split('id="ribbon"')[1].split('</p>')[0];
  for (const text of [
    `${n(heldout.cases)} held-out attacks, ${heldout.contradicted} contradicted`,
    `${n(exhaustive.totalComparisons)} exhaustive comparisons, ${exhaustive.failureCount} failures`,
    `${mutants.detected} of ${mutants.total} planted bugs caught`,
    `${n(history.commits)} SchemaStore commits replayed`,
  ]) {
    assert.ok(strip.includes(text), `the evidence strip should say "${text}"`);
  }
});

test('browser evidence records all checks and includes the current hidden regression scenarios', () => {
  const report = JSON.parse(readFileSync(join(ROOT, 'docs/browser-results.json'), 'utf8'));
  assert.equal(report.rows.length, report.summary.passed + report.summary.failed);
  assert.equal(report.rows.filter(row => row.passed).length, report.summary.passed);
  assert.equal(report.summary.failed, 0);
  assert.equal(report.summary.passed, 124);
  assert.match(report.status, /Python 3\.14\.2 \(Pyodide\)/);
  const source = readFileSync(join(ROOT, 'test/browser.js'), 'utf8');
  for (const name of [
    'hidden regression adds a necessary test and replays all five cases in real Python',
    'hidden regression labels unavailable Python and withdraws disputed five-case exports',
  ]) {
    assert.ok(source.includes(name));
    assert.ok(report.rows.some(row => row.name === name && row.passed));
  }
});
