// Every limit counts work, never time: the same input gets the same answer on any
// machine. These tests make the clock lie and check that no answer changes.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/analyze.js';
import { compareMachines, DEFAULT_SEARCH_LIMITS } from '../src/compare.js';
import { runtimeMap } from '../src/runtimes.js';
import { scanSchema } from '../src/schema.js';
import { diffSchemas } from '../src/diff-schema.js';
import { parse } from '../src/parse.js';
import { python, javascript } from '../src/dialects.js';
import { Alphabet, Machine, setsOf, buildMachine } from '../src/machine.js';

// The two slowest regexes in the SchemaStore census, and two with lookarounds.
const HOSTNAME = String.raw`^(?=.{1,253}\.?$)[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?`
  + String.raw`(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$`;
const HEAVY = [
  '^\\d+$',
  '(?<=\\$)\\w+\\b',
  '^(?!.*\\.\\.)[\\w.]+@\\w+$',
  '^(a|b)*c(a|b){6}$',
];

/** Run fn while Date.now and performance.now jump an hour forward on every call. */
function withLyingClock(fn) {
  const realDate = Date.now;
  const realPerf = performance.now.bind(performance);
  let fake = realDate();
  Date.now = () => (fake += 3_600_000);
  performance.now = () => (fake += 3_600_000);
  try {
    return fn();
  } finally {
    Date.now = realDate;
    performance.now = realPerf;
  }
}

/** What an answer says, without anything that may legitimately vary. */
function gist(result) {
  const { verdict, witness, matchedBy, reason, checkedLength } = result;
  return JSON.stringify({ verdict, witness, matchedBy, reason, checkedLength, fix: result.fix?.pattern ?? null });
}

for (const pattern of HEAVY) {
  test(`a clock that jumps an hour per call changes nothing: ${pattern}`, () => {
    const honest = gist(analyze(pattern, { python: '3.14' }));
    const lied = gist(withLyingClock(() => analyze(pattern, { python: '3.14' })));
    assert.equal(lied, honest);
    assert.doesNotMatch(honest, /seconds/);
  });
}

test('the slowest census regex gets the same verdict and fix with a lying clock', () => {
  const honest = gist(analyze(HOSTNAME, { python: '3.14' }));
  assert.match(honest, /"verdict":"different"/);
  assert.equal(gist(withLyingClock(() => analyze(HOSTNAME, { python: '3.14' }))), honest);
});

test('the runtime grid is the same with a lying clock', () => {
  const pattern = '^[\\w-]+(?:\\.[\\w-]+)*$';
  const honest = JSON.stringify(runtimeMap(pattern));
  assert.equal(JSON.stringify(withLyingClock(() => runtimeMap(pattern))), honest);
});

test('a schema scan and a schema diff are the same with a lying clock', () => {
  const old = JSON.stringify({ properties: { a: { pattern: '^\\d+$' }, b: { pattern: '^[a-z]+$' } } });
  const now = JSON.stringify({ properties: { a: { pattern: '^[0-9]+$' }, b: { pattern: '^\\w+$' } } });
  const scan = JSON.stringify(scanSchema(now, { python: '3.14' }).rows.map((r) => gist(r.result)));
  const lied = withLyingClock(() => scanSchema(now, { python: '3.14' }).rows.map((r) => gist(r.result)));
  assert.equal(JSON.stringify(lied), scan);
  const diff = JSON.stringify(diffSchemas(old, now, { python: '3.14' }));
  assert.equal(JSON.stringify(withLyingClock(() => diffSchemas(old, now, { python: '3.14' }))), diff);
});

function machines(pattern) {
  const py = python('3.14');
  const js = javascript();
  const pa = parse(pattern, py).ast;
  const ja = parse(pattern, js).ast;
  const alphabet = new Alphabet([...setsOf(pa, py), ...setsOf(ja, js)]);
  return [buildMachine(Machine, pa, py, alphabet), buildMachine(Machine, ja, js, alphabet)];
}

test('a search counts exactly the same work every time', () => {
  const runs = [0, 1, 2].map(() => compareMachines(...machines('^(a|b)*c(a|b){8}$')));
  assert.ok(runs[0].work > 0);
  for (const run of runs) assert.deepEqual(run, runs[0]);
});

test('a search that runs out of work stops at the same place every time, and says why', () => {
  const limits = { ...DEFAULT_SEARCH_LIMITS, work: 500 };
  const runs = [0, 1, 2].map(() => compareMachines(...machines('^(a|b)*c(a|b){8}$'), limits));
  assert.equal(runs[0].verdict, 'undecided');
  assert.match(runs[0].reason, /more than 500 steps of work/);
  for (const run of runs) assert.deepEqual(run, runs[0]);
});

test('no limit anywhere in the default limits is measured in time', () => {
  assert.deepEqual(Object.keys(DEFAULT_SEARCH_LIMITS).sort(), ['states', 'work']);
});
