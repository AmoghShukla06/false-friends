// The SchemaStore history study: how its log and events are read, and the record
// in docs/history.json, re-derived here without Git or a SchemaStore checkout.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { readLog, eventsOf, findingOfLoad } from '../tools/history.mjs';
import { diffPatternPair } from '../src/diff-schema.js';
import { analyze } from '../src/analyze.js';
import { SCHEMASTORE_COMMIT } from './support/real-patterns.js';

const RECORD = new URL('../docs/history.json', import.meta.url);
const history = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : null;
const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
const C = 'c'.repeat(40);
const Z = '0'.repeat(40);

test('readLog reads commits and raw changes, oldest first, and keeps only JSON files', () => {
  const text = [
    'C 1111 2015-01-02',
    '',
    `:000000 100644 ${Z} ${A} A\tsrc/schemas/json/one.json`,
    `:000000 100644 ${Z} ${B} A\tsrc/schemas/json/notes.txt`,
    'C 2222 2016-03-04',
    `:100644 100644 ${A} ${C} M\tsrc/schemas/json/one.json`,
  ].join('\n');
  const { changes, commits } = readLog(text);
  assert.equal(commits, 2);
  assert.deepEqual(changes.map((c) => [c.commit, c.date, c.status, c.file]),
    [['1111', '2015-01-02', 'A', 'one.json'], ['2222', '2016-03-04', 'M', 'one.json']]);
  assert.equal(changes[1].oldBlob, A);
  assert.equal(changes[1].newBlob, C);
});

test('eventsOf finds edited regexes and regexes new to a file, and skips unreadable versions', () => {
  const maps = new Map([
    [A, new Map([['/p/pattern', '^\\d+$']])],
    [B, new Map([['/p/pattern', '^[0-9]+$'], ['/q/pattern', '^\\d+$']])],
    [C, null],
  ]);
  const changes = [
    { commit: '1', date: '2015-01-01', status: 'A', oldBlob: Z, newBlob: A, file: 'f.json' },
    { commit: '2', date: '2016-01-01', status: 'M', oldBlob: A, newBlob: B, file: 'f.json' },
    { commit: '3', date: '2017-01-01', status: 'M', oldBlob: B, newBlob: C, file: 'f.json' },
    { commit: '4', date: '2018-01-01', status: 'D', oldBlob: B, newBlob: Z, file: 'f.json' },
  ];
  const { files, edits, births } = eventsOf(changes, maps);
  assert.deepEqual(files, { added: 1, modified: 2, deleted: 1, unreadable: 1 });
  assert.deepEqual(edits.map((e) => [e.commit, e.path, e.before, e.after]),
    [['2', '/p/pattern', '^\\d+$', '^[0-9]+$']]);
  // '^\d+$' moved to /q in commit 2: not new to the file, so not a birth.
  assert.deepEqual(births.map((b) => [b.commit, b.pattern, b.byEdit]),
    [['1', '^\\d+$', false], ['2', '^[0-9]+$', true]]);
});

test('the history record reads the census commit and adds up', { skip: !history && 'no docs/history.json' }, () => {
  assert.equal(history.schemastore, SCHEMASTORE_COMMIT);
  assert.ok(history.commits > 4000, `${history.commits} commits`);
  const { live, edits } = history;
  assert.equal(live.strings, live.agreed + live.contradicted + live.unchecked);
  assert.equal(live.contradicted, 0, JSON.stringify(live.contradictions).slice(0, 300));
  assert.equal(history.regressions.length, edits.newDisagreement);
  assert.equal(history.repairs.length, edits.resolvedDisagreement);
  assert.ok(edits.equivalent + edits.changed <= edits.total);
  assert.ok(history.blame.traced <= history.blame.falseFriends);
});

const rows = history ? [...history.regressions, ...history.repairs] : [];
for (const [k, row] of rows.entries()) {
  const kind = k < (history?.regressions.length ?? 0) ? 'regression' : 'repair';
  const category = kind === 'regression' ? 'newDisagreement' : 'resolvedDisagreement';
  test(`history ${kind} ${row.commit.slice(0, 8)} ${row.file}${row.path}: re-derived, same string`, () => {
    const diff = diffPatternPair(row.before, row.after, { python: history.python });
    assert.ok(diff.categories.includes(category), `${diff.status}: ${diff.categories.join(', ')}`);
    const f = diff.findings[category] ?? findingOfLoad(diff);
    assert.equal(f.witness, row.witness);
    assert.deepEqual([f.old, f.new], [row.old, row.new]);
    assert.notEqual(row.live, false, 'contradicted live when recorded');
  });
}

const turns = history
  ? [...history.broke.map((r) => ['same', 'different', r]), ...history.fixed.map((r) => ['different', 'same', r])]
  : [];
for (const [from, to, row] of turns) {
  test(`history: ${row.commit.slice(0, 8)} ${row.file} turned ${from.toUpperCase()} into ${to.toUpperCase()}`, () => {
    const before = analyze(row.before, { python: history.python, explain: false, fix: false });
    const after = analyze(row.after, { python: history.python, explain: false, fix: false });
    assert.deepEqual([before.verdict, after.verdict], [from, to]);
    const different = from === 'different' ? before : after;
    assert.equal(different.witness, row.witness);
    assert.equal(different.matchedBy, row.matchedBy);
    assert.equal(row.live, true, 'replayed live in Node and Python when recorded');
  });
}
