// Test 17. README claims are real. Replay commands as argument vectors, never through a shell.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { DIAGRAMS, recolored } from './support/readme-media.js';
import { parseBreakItTable } from '../tools/verify.mjs';
import { mutantsSentence, coverageSentence, historySentence } from './support/readme-sentences.js';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const readme = read('README.md');
// The README's reference half lives in docs/GUIDE.md; its sections are checked as if they were here.
const guide = read('docs/GUIDE.md');
const section = (name) => (readme + '\n' + guide).split('## ' + name + '\n')[1].split('\n## ')[0];

test('local links and images in README, the guide, DESIGN, THREATS, LIMITS and translate.md resolve', () => {
  const docs = [
    [readme, ''], [read('DESIGN.md'), ''], [guide, 'docs/'],
    [read('docs/THREATS.md'), 'docs/'], [read('docs/LIMITS.md'), 'docs/'], [read('docs/translate.md'), 'docs/'],
  ];
  for (const [doc, folder] of docs) {
    const links = /\]\(([^)\s]+)\)|(?:href|src|srcset)="([^"]+)"/g;
    for (const [, markdown, html] of doc.matchAll(links)) {
      const path = markdown ?? html;
      if (/^https?:/.test(path)) continue;
      if (path.startsWith('#')) {
        const headings = [...doc.matchAll(/^#+ (.+)$/gm)].map((m) =>
          '#' + m[1].toLowerCase().replace(/[^\w -]/g, '').replaceAll(' ', '-'));
        assert.ok(headings.includes(path), path);
        continue;
      }
      const url = new URL(path, new URL(folder, root));
      assert.ok(existsSync(url), path);
      const line = /^#L(\d+)$/.exec(url.hash);
      if (line) assert.ok(readFileSync(url, 'utf8').split('\n').length >= Number(line[1]), path);
      if (url.pathname.endsWith('.svg')) assert.doesNotMatch(readFileSync(url, 'utf8'), /[^\x20-\x7e\n]/);
    }
  }
});

test('every claim links to a named test in its own file', () => {
  const rows = section('Claims and proof').split('\n').filter((line) => line.startsWith('| ')).slice(1);
  assert.ok(rows.length >= 12);
  for (const row of rows) {
    const citation = row.split(' | ')[2];
    const match = /^\[(.*)\]\((test\/[\w-]+\.test\.js)(?:#L\d+)?\)$/.exec(citation);
    assert.ok(match, row);
    const [, title, path] = match;
    const name = title.replace(/^`|`$/g, '').replaceAll('\\', '\\\\');
    assert.ok(read(path).includes("test('" + name + "',"), citation);
  }
});

test('headline and census table match the committed census', () => {
  const c = JSON.parse(read('docs/census.json'));
  const different = c.rows.filter((row) => row.verdict === 'different');
  const uses = (rows) => rows.reduce((n, row) => n + row.uses, 0);
  const cells = Object.values(c.live.cells).reduce((a, b) => a + b, 0);
  const measures = {
    'Schemas read': c.files.read,
    'Schemas with regexes': c.files.withRegexes,
    'Regex occurrences': uses(c.rows),
    'Distinct patterns': new Set(c.rows.map((row) => row.pattern)).size,
    DIFFERENT: different.length,
    'Occurrences of differing patterns': uses(different),
    'Schemas with differences': c.different.files,
    'Proved rewrites': different.filter((row) => row.fix).length,
    'Only cause identified was `$`': different.filter((row) => row.causes.join() === 'dollar').length,
    SAME: c.rows.filter((row) => row.verdict === 'same').length,
    "WON'T LOAD": c.rows.filter((row) => row.verdict === 'wont-load').length,
    UNDECIDED: c.rows.filter((row) => row.verdict === 'undecided').length,
    'Changes between Python versions': c.rows.filter((row) => row.grid?.pythonsDiffer).length,
    'Live runtime cells': cells,
    'Live disagreements': c.live.disagreements.length,
  };
  const fmt = (n) => n.toLocaleString('en');
  const expected = Object.entries(measures).map(([key, value]) => '| ' + key + ' | ' + fmt(value) + ' |');
  const table = section('Whole schemas').split('\n').filter((line) => line.startsWith('| ')).slice(1);
  assert.deepEqual(table, expected);
  const percent = Math.round(100 * different.length / c.rows.length);
  const dollarOnly = different.filter((r) => r.causes.length === 1 && r.causes[0] === 'dollar').length;
  const dollarPlusOther = different.filter((r) => r.causes.length > 1 && r.causes.includes('dollar')).length;
  const noDollar = different.filter((r) => !r.causes.includes('dollar')).length;
  const otherCauses = dollarPlusOther + noDollar;
  assert.equal(dollarOnly, 815);
  assert.equal(dollarPlusOther, 204);
  assert.equal(noDollar, 66);
  assert.equal(otherCauses, 270);
  const headline = '**In ' + fmt(c.files.read) + ' held-out SchemaStore schemas, ' + fmt(different.length)
    + ' of ' + fmt(c.rows.length) + ' distinct regexes (' + percent + '%) differed between Python '
    + c.python + ' and JavaScript; the final-newline rule was the only identified cause for ' + fmt(dollarOnly)
    + ', and ' + fmt(otherCauses) + ' had at least one other identified cause. '
    + (measures['Proved rewrites'] === different.length ? 'Every one of the ' + fmt(different.length)
      : fmt(measures['Proved rewrites']))
    + ' had a proved portable rewrite.**';
  assert.ok(readme.includes(headline), headline);
  // The exhaustive and held-out paragraphs quote their own records.
  const exhaustive = JSON.parse(readFileSync(new URL('docs/exhaustive.json', root), 'utf8'));
  const domain = `${fmt(exhaustive.patternCount)} generated patterns (grammar \`${exhaustive.grammarVersion}\`)`
    + ` times all ${fmt(exhaustive.stringCount)} strings of up to ${exhaustive.maxLength} characters`;
  assert.ok(readme.includes(domain), domain);
  assert.ok(readme.includes(`${fmt(exhaustive.totalComparisons)} comparisons with the real engines,`
    + ` ${exhaustive.failureCount} failures.`), 'exhaustive totals');
  const held = JSON.parse(readFileSync(new URL('docs/heldout.json', root), 'utf8'));
  const distinct = new Set(held.uncheckedDetails.map((d) => d.pattern)).size;
  const heldText = `${fmt(held.totals.cases)} new cases over 5 never-used seeds and Python 3.12 to 3.15,`
    + ` ${held.totals.contradicted} contradicted. ${fmt(held.totals.agreed)} verdicts, ${fmt(held.totals.fixesAgreed)}`
    + ` proved fixes and ${fmt(held.totals.translationsAgreed)} translations agreed in the real engines;`
    + ` ${fmt(held.uncheckedDetails.length)} claims on ${distinct} distinct patterns`;
  assert.ok(readme.includes(heldText), heldText);
  // The next sentence quotes the repair benchmark's two-step baseline (B2) from its own record.
  const bench = JSON.parse(readFileSync(new URL('docs/repair-benchmark.json', root), 'utf8'));
  const twoStep = `then \`\\d\` to \`[0-9]\`) still failed on ${fmt(bench.strategies.b2.all.failed)} of them.**`;
  assert.ok(readme.includes(twoStep), twoStep);
});

function cli(args, code) {
  const run = spawnSync(process.execPath, ['src/cli.js', ...args], { cwd: root, encoding: 'utf8', timeout: 20000 });
  assert.ifError(run.error);
  assert.equal(run.status, code, run.stderr || run.stdout);
  return run.stdout;
}

test('quick start transcripts reproduce the exact calculated lines', () => {
  const blocks = [...readme.matchAll(/```text\n\$ node src\/cli\.js (.+)\n([\s\S]+?)\n```/g)];
  assert.equal(blocks.length, 5);
  for (const [, command, output] of blocks) {
    // Words split on spaces; a single-quoted word is one argument, exactly as a shell passes it.
    const args = [...command.matchAll(/'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2]);
    assert.ok(args.includes('--no-live'));
    const stdout = cli(args, /\n(DIFFERENT|REFUSED) +/.test(output) ? 1 : 0);
    assert.equal(stdout.split('\n').slice(0, output.split('\n').length).join('\n'), output);
  }
});

test('every "try to break it" row gives the exit code and verdict shown', () => {
  const rows = parseBreakItTable(readme);
  assert.ok(rows.length >= 8 && rows.length <= 12, `expected 8 to 12 rows, got ${rows.length}`);
  for (const row of rows) {
    assert.ok(row.args.includes('--no-live'), row.command);
    const run = spawnSync(process.execPath, ['src/cli.js', ...row.args], {
      cwd: root, encoding: 'utf8', input: '', timeout: 5000,
    });
    assert.ifError(run.error);
    assert.equal(run.status, row.exit, `${row.command}: ${run.stderr || run.stdout}`);
    const output = (run.stdout || '') + (run.stderr || '');
    for (const quote of row.expected) assert.ok(output.includes(quote), `${row.command}: missing "${quote}"`);
  }
});

test('every image in docs/media is drawn from the current tool output', () => {
  // The generator recalculates each picture from the CLI and fails if a committed file differs.
  const run = spawnSync(process.execPath, ['tools/make-media.mjs', '--check'], { cwd: root, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  // The README shows each one recoloured to the page's palette, with nothing else changed.
  for (const [original, copy] of DIAGRAMS) {
    assert.ok(readme.includes('docs/readme/' + copy), copy + ' is shown');
    const shown = readFileSync(new URL('docs/readme/' + copy, root), 'utf8');
    assert.equal(shown, recolored(original), copy + ' is its original recoloured');
  }
});

test('F09, F12: trailing-newline note travels through all modes and tour names a Translate-capable step', () => {
  const pipe = (args) => spawnSync(process.execPath, ['src/cli.js', '--python', '3.14', '--no-live', ...args], {
    cwd: root, input: 'a\n', encoding: 'utf8',
  });
  for (const args of [
    ['--js', 'a', '-'],
    ['--translate', 'python-to-js', '-'],
    ['--fix-candidate', 'a', '-'],
  ]) {
    const run = pipe(args);
    assert.match(run.stdout, /newline at the end of the input was removed/, args.join(' '));
  }
  const tour = read('web/examples.js');
  const translateBox = read('web/translate-box.js');
  assert.ok(tour.includes("'1. A false friend'"), 'examples.js missing tour step 1');
  assert.ok(translateBox.includes("Python's meaning, in JavaScript"), 'translate-box.js missing button');
  assert.match(readme, /click \*\*1\. A false friend\*\* and press \*\*Python's meaning, in JavaScript\*\*/);
  assert.doesNotMatch(readme, /Digits only\?/);
  assert.doesNotMatch(readme, /--schema my\.schema\.json/);
});

test('the trust list and the history paragraph quote their own records', () => {
  const read = (path) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));
  for (const sentence of [
    mutantsSentence(read('docs/mutants.json')),
    coverageSentence(read('docs/coverage.json')),
    historySentence(read('docs/history.json')),
  ]) {
    assert.ok(readme.includes(sentence), sentence);
  }
});
