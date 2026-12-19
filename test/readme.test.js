// Test 17. README claims are real. Replay commands as argument vectors, never through a shell.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const readme = read('README.md');
const section = (name) => readme.split('## ' + name + '\n')[1].split('\n## ')[0];

test('local links and images in README and DESIGN resolve', () => {
  for (const doc of [readme, read('DESIGN.md')]) {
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
      const url = new URL(path, root);
      assert.ok(existsSync(url), path);
      const line = /^#L(\d+)$/.exec(url.hash);
      if (line) assert.ok(read(path).split('\n').length >= Number(line[1]), path);
      if (url.pathname.endsWith('.svg')) assert.doesNotMatch(read(path), /[^\x20-\x7e\n]/);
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
  const headline = '**In ' + fmt(c.files.read) + ' held-out SchemaStore schemas, ' + fmt(different.length)
    + ' of ' + fmt(c.rows.length) + ' distinct regexes (' + percent + '%) differed between Python '
    + c.python + ' and JavaScript, and ' + fmt(measures['Proved rewrites']) + ' had a proved portable rewrite.**';
  assert.ok(readme.includes(headline), headline);
});

function cli(args, code) {
  const run = spawnSync(process.execPath, ['src/cli.js', ...args], { cwd: root, encoding: 'utf8', timeout: 20000 });
  assert.ifError(run.error);
  assert.equal(run.status, code, run.stderr || run.stdout);
  return run.stdout;
}

test('quick start transcripts reproduce the exact calculated lines', () => {
  const blocks = [...readme.matchAll(/```text\n\$ node src\/cli\.js (.+)\n([\s\S]+?)\n```/g)];
  assert.equal(blocks.length, 2);
  for (const [, command, output] of blocks) {
    const [, flags, pattern] = /^(.*) '([^']+)'$/.exec(command);
    const args = flags.split(' ');
    assert.ok(args.includes('--no-live'));
    const stdout = cli([...args, pattern], output.includes('\nDIFFERENT') ? 1 : 0);
    assert.equal(stdout.split('\n').slice(0, output.split('\n').length).join('\n'), output);
  }
});

test('terminal and grid images show real CLI examples', () => {
  // Normalise the optional Unicode name and Python version. Engine banners depend on the host.
  const stable = (s) => s.replace(/Python 3\.1[2-5]/g, 'Python').replace(' ARABIC-INDIC DIGIT ZERO', '');
  const lines = [];
  const json = JSON.parse(cli(['--runtimes', '--no-live', '--json', '^\\d+$'], 1));
  for (const [index, pattern] of [json.pattern, json.fix.pattern].entries()) {
    const command = "$ node src/cli.js '" + pattern + "'";
    const args = process.env.FALSE_FRIENDS_RECORDED === '1' ? ['--no-live', pattern] : [pattern];
    lines.push(command, ...cli(args, index === 0 ? 1 : 0).split('\n').map(stable));
  }
  for (const theme of ['dark', 'light']) {
    for (const variant of ['terminal', 'still']) {
      const hero = read('docs/media/hero-' + variant + '-' + theme + '.svg');
      const transcript = [...hero.matchAll(/<text [^>]*>(.*?)<\/text>/g)].slice(2);
      assert.equal(transcript.length, 8);
      for (const [, line] of transcript) assert.ok(lines.includes(stable(line)), line);
    }
    const image = read('docs/media/runtimes-grid-' + theme + '.svg');
    const labels = [...image.matchAll(/<text [^>]*>(.*?)<\/text>/g)].map((m) => m[1]);
    const expected = json.runtimes.tests.flatMap((i) => {
      const { witness, answers } = json.runtimes.behaviours[i];
      const escaped = witness.split('').map((ch) => '\\u' + ch.charCodeAt(0).toString(16).padStart(4, '0'));
      return ['"' + escaped.join('') + '"', ...answers.map((yes) => yes ? 'Match' : 'No match')];
    });
    assert.deepEqual(labels.slice(8, -2), expected);
  }
});
