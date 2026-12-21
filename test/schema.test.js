// Test 15: whole schemas (src/schema.js and --schema), and the committed census. The walk finds every
// regex a validator would use, and nothing else; the strict reader refuses what
// JSON.parse would quietly accept; bad files get a clear message, never a crash.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readJson, findPatterns, scanSchema, pointer, SchemaError } from '../src/schema.js';
import { REAL_PATTERNS, SCHEMASTORE_COMMIT } from './support/real-patterns.js';
import { analyze } from '../src/analyze.js';

const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const folder = mkdtempSync(join(tmpdir(), 'ff-schema-'));
after(() => rmSync(folder, { recursive: true, force: true }));

const found = (schema) => findPatterns(schema).patterns.map((p) => `${p.path} ${p.pattern}`);

function cli(args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [CLI, ...args], { encoding: 'utf8', timeout: 60000 }, (error, stdout, stderr) => {
      resolve({ code: error ? error.code : 0, stdout, stderr });
    });
  });
}

function file(name, text) {
  const path = join(folder, name);
  writeFileSync(path, text);
  return path;
}

test('the walk finds pattern values and patternProperties keys in every kind of subschema', () => {
  const schema = {
    pattern: '^a$',
    properties: { x: { pattern: '^x$' } },
    patternProperties: { '^p-': { pattern: '^inner$' } },
    additionalProperties: { pattern: '^ap$' },
    items: [{ pattern: '^tuple0$' }, { pattern: '^tuple1$' }],
    prefixItems: [{ pattern: '^prefix$' }],
    allOf: [{ pattern: '^all$' }], anyOf: [{ pattern: '^any$' }], oneOf: [{ pattern: '^one$' }],
    not: { pattern: '^not$' },
    if: { pattern: '^if$' }, then: { pattern: '^then$' }, else: { pattern: '^else$' },
    $defs: { d: { pattern: '^defs$' } }, definitions: { d: { pattern: '^definitions$' } },
    dependentSchemas: { k: { pattern: '^dep$' } }, dependencies: { k: { pattern: '^olddep$' }, list: ['a', 'b'] },
    contains: { pattern: '^contains$' }, propertyNames: { pattern: '^names$' },
  };
  const all = found(schema);
  assert.equal(all.length, 21);
  for (const expected of ['/pattern ^a$', '/patternProperties/^p- ^p-', '/patternProperties/^p-/pattern ^inner$',
    '/items/1/pattern ^tuple1$',
    '/dependencies/k/pattern ^olddep$', '/else/pattern ^else$', '/propertyNames/pattern ^names$']) {
    assert.ok(all.includes(expected), expected);
  }
  assert.deepEqual(found({ items: { pattern: '^one-schema$' } }), ['/items/pattern ^one-schema$']);
});

test('keys with "/" and "~" become escaped JSON Pointers', () => {
  assert.deepEqual(found({ properties: { 'a/b': { pattern: 'x' }, 'c~d': { pattern: 'y' }, '~1': { pattern: 'z' } } }),
    ['/properties/a~1b/pattern x', '/properties/c~0d/pattern y', '/properties/~01/pattern z']);
  assert.equal(pointer(['', 'a/b~']), '//a~1b~0');
});

test('a property named "pattern" is a property; patterns in examples, enum, default or const are not rules', () => {
  const named = { properties: { pattern: { type: 'string', pattern: '^real$' } } };
  assert.deepEqual(found(named), ['/properties/pattern/pattern ^real$']);
  assert.deepEqual(found({
    examples: [{ pattern: '^ex$' }],
    enum: [{ pattern: '^en$' }],
    default: { pattern: '^de$' },
    const: { pattern: '^co$' },
    'x-vendor': { pattern: '^vendor$' }, description: 'use pattern ^d$',
    properties: { a: { examples: ['^q$'], default: { pattern: '^nested-default$' } } },
  }), []);
  const { problems } = findPatterns({ properties: { n: { pattern: 42 } } });
  const message = '"pattern" is not a string, so no validator can use it';
  assert.deepEqual(problems, [{ path: '/properties/n/pattern', message }]);
  assert.deepEqual(found(true), []);
  assert.deepEqual(found([{ pattern: 'x' }]), []);
});

test('the strict reader matches JSON.parse on valid JSON', () => {
  const samples = [
    '{"a": [1, -2.5e3, true, false, null, "s"], "b": {"c": "\\u00e9\\ud83d\\ude00\\n\\"\\\\"}}',
    '[]', '{}', '"just a string"', '0', '-0.0', '  {"spaces" : [ ] }  ',
    JSON.stringify(REAL_PATTERNS),
  ];
  for (const text of samples) assert.deepEqual(readJson(text), JSON.parse(text), text.slice(0, 40));
  assert.deepEqual(readJson(String.fromCharCode(0xfeff) + '{"bom": 1}'), { bom: 1 });
  assert.deepEqual(readJson('{"__proto__": {"pattern": "x"}}'), JSON.parse('{"__proto__": {"pattern": "x"}}'));
  const proto = readJson('{"properties": {"__proto__": {"pattern": "^p$"}}}');
  assert.deepEqual(found(proto), ['/properties/__proto__/pattern ^p$']);
});

test('a duplicate key is refused, with where it is', () => {
  const where = /The key "pattern" appears twice in the object at \/properties\/a \(line 2, column \d+\)/;
  assert.throws(() => readJson('{\n  "properties": {"a": {"pattern": "^safe$", "pattern": "^hidden$"}}\n}'),
    (error) => error instanceof SchemaError && where.test(error.message));
});

test('malformed, huge and deeply nested files get a clear message', () => {
  const bad = [
    '', '   ', '{', '{"a":1,}', "{'a':1}", '[1 2]', 'NaN',
    '{"a":"\u0001"}', '{"a":1} x', '{"a" 1}', '"unterminated',
    '{"a":"\\q"}', '01', '[-]', '{,}',
  ];
  const where = /^Not valid JSON at line \d+, column \d+: /;
  const clear = (error) => error instanceof SchemaError && where.test(error.message);
  for (const text of bad) {
    assert.throws(() => readJson(text), clear, JSON.stringify(text));
  }
  assert.throws(() => readJson('['.repeat(300) + ']'.repeat(300)), /nested more than 256 levels deep/);
  assert.throws(() => readJson('{"a": "' + 'x'.repeat(2000) + '"}', { bytes: 1000, depth: 256 }), /larger than/);
  const properties = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`p${i}`, { pattern: `^${i}$` }]));
  const many = { properties };
  assert.throws(() => findPatterns(many, { patterns: 20 }), /more than 20 patterns/);
  assert.throws(() => readJson(42), /must be text/);
});

test('scanSchema compares each distinct regex once, and names every place it is used', () => {
  const text = JSON.stringify({
    properties: { a: { pattern: '^\\d+$' }, b: { pattern: '^\\d+$' }, c: { pattern: '^[a-z]+$' } },
    patternProperties: { '(': {} },
  });
  const report = scanSchema(text, { python: '3.14' });
  assert.equal(report.patterns, 4);
  assert.equal(report.distinct, 3);
  const digits = report.rows.find((r) => r.pattern === '^\\d+$');
  assert.deepEqual(digits.paths, ['/properties/a/pattern', '/properties/b/pattern']);
  assert.equal(digits.result.verdict, 'different');
  assert.equal(report.rows.find((r) => r.pattern === '(').result.verdict, 'wont-load');
  assert.deepEqual(report.counts, { different: 2, 'wont-load': 1 });
});

test('the 5,067-character tsconfig pattern ends as UNDECIDED, not a crash or a wait', () => {
  const big = REAL_PATTERNS.find((r) => r.pattern.length > 5000).pattern;
  const started = Date.now();
  const report = scanSchema(JSON.stringify({ properties: { target: { pattern: big } } }), { python: '3.14' });
  assert.equal(report.rows[0].result.verdict, 'undecided');
  assert.ok(Date.now() - started < 30000);
});

test('--schema on the command line: text, JSON, exit codes and bad files', async () => {
  const same = file('same.json', JSON.stringify({ properties: { a: { pattern: '^[a-z]' } } }));
  const differing = { properties: { v: { pattern: '^\\d+$' } }, patternProperties: { '^x-': {} } };
  const differs = file('differs.json', JSON.stringify(differing));
  const ok = await cli(['--schema', same, '--no-live']);
  assert.equal(ok.code, 0, ok.stderr);
  assert.match(ok.stdout, /^verdicts {7}SAME 1$/m);
  const text = await cli(['--schema', differs, '--no-live']);
  assert.equal(text.code, 1);
  assert.match(text.stdout, /^DIFFERENT {6}\^\\d\+\$$/m);
  assert.match(text.stdout, /^ {15}at \/properties\/v\/pattern$/m);
  assert.match(text.stdout, /portable: \^\[0-9\]\+\(\?!\[\\s\\S\]\)/);
  const json = await cli(['--schema', differs, '--no-live', '--json']);
  const report = JSON.parse(json.stdout);
  assert.equal(report.patterns, 2);
  assert.equal(report.rows[0].verdict, 'different');
  assert.equal(report.rows[0].fix, '^[0-9]+(?![\\s\\S])');

  const refusals = [
    [['--schema', file('dup.json', '{"pattern": "a", "pattern": "b"}')], /appears twice/],
    [['--schema', file('broken.json', '{"pattern": ')], /Not valid JSON at line 1/],
    [['--schema', file('latin1.json', Buffer.from([0x7b, 0x22, 0xe9, 0x22, 0x3a, 0x31, 0x7d]))], /not valid UTF-8/],
    [['--schema', join(folder, 'nothing.json')], /no such file/],
    [['--schema', same, '-i'], /Only --python, --json and --no-live go with --schema/],
    [['--schema', same, 'abc'], /not with a pattern/],
  ];
  for (const [args, message] of refusals) {
    const run = await cli([...args, '--no-live']);
    assert.equal(run.code, 3, `${args.join(' ')}: ${run.stdout}${run.stderr}`);
    assert.match(run.stderr, message);
    assert.doesNotMatch(run.stderr, /internal error|at file:/);
  }
});

test('a schema rule that neither engine can load fails the run with exit code 3', async () => {
  // A CI gate must not pass on a broken rule. Exit 3 is the single-pattern code for "both reject it".
  const broken = file('both-reject.json', JSON.stringify({ properties: { a: { pattern: '(' } } }));
  const mixedSchema = { properties: { a: { pattern: '^[a-z]' }, b: { pattern: '(' } } };
  const mixed = file('mixed-reject.json', JSON.stringify(mixedSchema));
  for (const schema of [broken, mixed]) {
    const run = await cli(['--schema', schema, '--no-live']);
    assert.equal(run.code, 3, run.stdout);
    assert.match(run.stdout, /loads in neither/);
  }
  const both = { properties: { a: { pattern: '^\\d$' }, b: { pattern: '(' } } };
  const differs = file('differs-and-broken.json', JSON.stringify(both));
  assert.equal((await cli(['--schema', differs, '--no-live'])).code, 1, 'a difference still reports 1');
});

test('schema refusals name the unsupported feature in the report', async () => {
  const schema = file('lookbehind.json', JSON.stringify({ pattern: '(?<=\\bab)c' }));
  const run = await cli(['--schema', schema, '--no-live']);
  assert.equal(run.code, 2);
  assert.match(run.stdout, /NOT SUPPORTED.*\n\s+at \/pattern\n\s+lookbehind with an anchor or lookaround inside/m);
});

// The census (tools/census.mjs, docs/) needs a SchemaStore checkout, so it is not
// rerun here. These checks keep what is committed honest without it.
const CENSUS = JSON.parse(readFileSync(new URL('../docs/census.json', import.meta.url), 'utf8'));
const CENSUS_FILES = readFileSync(new URL('../docs/census-files.txt', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => l && !l.startsWith('#'));

test('census: the file list leaves out every file the tool was built on', () => {
  assert.equal(CENSUS_FILES.length, CENSUS.files.listed);
  assert.deepEqual([...CENSUS_FILES].sort(), CENSUS_FILES, 'the list is sorted');
  assert.equal(new Set(CENSUS_FILES).size, CENSUS_FILES.length, 'no file twice');
  for (const { file } of REAL_PATTERNS) assert.ok(!CENSUS_FILES.includes(file), `${file} is a development file`);
  assert.equal(CENSUS.commit, SCHEMASTORE_COMMIT);
});

test('census: the numbers add up, and the summary says what the rows say', () => {
  const rows = CENSUS.rows;
  assert.equal(rows.length, CENSUS.regexes.distinct);
  assert.equal(rows.reduce((n, r) => n + r.uses, 0), CENSUS.regexes.total);
  const counts = {};
  for (const r of rows) counts[r.verdict] = (counts[r.verdict] ?? 0) + 1;
  assert.deepEqual(counts, CENSUS.verdicts);
  const different = rows.filter((r) => r.verdict === 'different');
  assert.equal(different.length, CENSUS.different.distinct);
  assert.equal(different.filter((r) => r.fix).length, CENSUS.different.fixProved);
  assert.ok(different.every((r) => typeof r.witness === 'string' && r.causes.length > 0));
  assert.deepEqual(CENSUS.live.disagreements, []);
  const summary = readFileSync(new URL('../docs/census.md', import.meta.url), 'utf8');
  const n = (x) => x.toLocaleString('en');
  assert.ok(summary.includes(`**${n(CENSUS.different.distinct)} of ${n(CENSUS.regexes.distinct)} distinct regexes`));
  assert.ok(summary.includes(`Disagreements with the tool: **0**`));
});

test('census: a sample of rows gives the same verdict and string with the code as it is now', () => {
  // Every 25th row: if the tool's answers drift, the census must be made again.
  for (let k = 0; k < CENSUS.rows.length; k += 25) {
    const row = CENSUS.rows[k];
    const now = analyze(row.pattern, { python: CENSUS.python, explain: false, fix: false });
    assert.equal(now.verdict, row.verdict, row.pattern);
    if (row.verdict === 'different') assert.equal(now.witness, row.witness, row.pattern);
  }
});

test('a number of any length is read whole, and the size limit counts UTF-8 bytes', () => {
  for (const digits of [451, 100000]) {
    const schema = `{"examples": [${'9'.repeat(digits)}], "pattern": "^a"}`;
    assert.equal(scanSchema(schema, { python: '3.14' }).distinct, 1, `${digits} digits`);
  }
  // 4 bytes in UTF-8, 2 units in JavaScript: the limit is about bytes on disk.
  const emoji = String.fromCodePoint(0x1f600);
  const limits = { bytes: 10 };
  assert.doesNotThrow(() => readJson(`"${emoji}${emoji}"`, { ...limits, depth: 4 }));
  assert.throws(() => readJson(`"${emoji}${emoji}${emoji}"`, { ...limits, depth: 4 }), /larger than/);
});

test('a scan past its analysis budget reports the rest UNDECIDED, never skips them', () => {
  const properties = { a: { pattern: '^a$' }, b: { pattern: '^b$' }, c: { pattern: '^c$' } };
  const schema = JSON.stringify({ properties });
  const report = scanSchema(schema, { python: '3.14', schemaLimits: { analyses: 1 } });
  assert.equal(report.distinct, 3);
  assert.equal(report.rows[0].result.verdict, 'different');
  for (const row of report.rows.slice(1)) {
    assert.equal(row.result.verdict, 'undecided');
    assert.match(row.result.reason, /stops after 1 distinct patterns/);
  }
});

test('the documented CI recipe sees four schema verdicts, an empty witness and a bad mode', async () => {
  const bs = '\\';
  const fixtures = [
    [file('ci-same.json', JSON.stringify({ pattern: `^[0-9]+(?![${bs}s${bs}S])` })), 0, 'same', ['/pattern']],
    [file('ci-diff.json', JSON.stringify({ pattern: `^${bs}d+$` })), 1, 'different', ['/pattern']],
    [file('ci-unsup.json', JSON.stringify({ pattern: `(a)${bs}1` })), 2, 'not-supported', ['/pattern']],
    [new URL('../docs/examples/broken.schema.json', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1'),
      3, 'wont-load', ['/properties/code/pattern']],
  ];
  for (const [schemaPath, wantExit, wantVerdict, wantPaths] of fixtures) {
    const run = await cli(['--python', '3.14', '--schema', schemaPath, '--json', '--no-live']);
    assert.equal(run.code, wantExit, `${schemaPath}: ${run.stdout}${run.stderr}`);
    const parsed = JSON.parse(run.stdout);
    assert.ok(Array.isArray(parsed.rows) && parsed.rows.length > 0, schemaPath);
    assert.equal(parsed.rows[0].verdict, wantVerdict, schemaPath);
    assert.deepEqual(parsed.rows[0].paths, wantPaths, schemaPath);
  }
  // Empty-string witness stays present as an own property in JSON.
  const emptyRun = await cli(['--python', '3.14', '--js', '[^]', '', '--json', '--no-live']);
  assert.equal(emptyRun.code, 1, emptyRun.stdout + emptyRun.stderr);
  const emptyJson = JSON.parse(emptyRun.stdout);
  assert.equal(Object.hasOwn(emptyJson, 'witness'), true);
  assert.equal(emptyJson.witness, '');
  // Bad option exits 3 without printing JSON that a caller could mistake for SAME.
  const broken = await cli(['--python', '3.14', '--js', 'a', 'b', '--no-live', '--mode', 'bad']);
  assert.equal(broken.code, 3);
});

test('structural schema problems (non-string pattern, non-object/array patternProperties) exit 3', async () => {
  const { problems: pArr } = findPatterns({ patternProperties: [] });
  assert.equal(pArr.length, 1);
  assert.match(pArr[0].message, /not an object/);
  const { problems: pNum } = findPatterns({ patternProperties: 3 });
  assert.equal(pNum.length, 1);
  const cases = [
    ['pattern: 3', { pattern: 3 }],
    ['patternProperties: 3', { patternProperties: 3 }],
    ['patternProperties: []', { patternProperties: [] }],
    ['same rule plus pattern: 3', { properties: { a: { pattern: '^[a-z]' }, b: { pattern: 3 } } }],
  ];
  for (const [label, body] of cases) {
    const p = file(`prob-${label.replace(/[^a-z0-9]/gi, '_')}.json`, JSON.stringify(body));
    const run = await cli(['--python', '3.14', '--no-live', '--schema', p]);
    assert.equal(run.code, 3, `${label}: ${run.stdout}${run.stderr}`);
    assert.match(run.stdout, /^INVALID\s/m, label);
  }
});
