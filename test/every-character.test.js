// Test 2: every character. Each character class the tool uses must contain exactly
// the characters the real engine accepts, checked on all 1,112,064 Unicode scalars.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CharSet, SCALARS } from '../src/charset.js';
import { python as pythonDialect, javascript as javascriptDialect, availablePythonVersions } from '../src/dialects.js';
import { findPythons } from '../src/engines.js';
import { VERSION, NOTICE, LIVE, recorded } from './support/python.js';

const GENERATOR = fileURLToPath(new URL('../tools/make-tables.py', import.meta.url));

/** The set of scalars for which `accepts` is true, built by asking about each one. */
function setWhere(accepts) {
  const bounds = [];
  let inside = false;
  for (let code = 0; code < 0x110000; code++) {
    const accepted = (code < 0xd800 || code > 0xdfff) && accepts(String.fromCodePoint(code));
    if (accepted !== inside) {
      bounds.push(code);
      inside = accepted;
    }
  }
  if (inside) bounds.push(0x110000);
  return new CharSet(bounds);
}

function firstDifference(a, b) {
  const diff = a.subtract(b).union(b.subtract(a)).intersect(SCALARS);
  return diff.isEmpty() ? null : 'U+' + diff.first().toString(16).toUpperCase().padStart(4, '0');
}

function assertSameSet(actual, expected, label) {
  const where = firstDifference(actual.intersect(SCALARS), expected.intersect(SCALARS));
  assert.equal(where, null, `${label} differs from the real engine first at ${where}`);
}

test(NOTICE, () => {});

test('JavaScript: \\d \\w \\s, the dot and the \\b word set match V8 on every character', () => {
  const dialect = javascriptDialect();
  const checks = {
    digit: /^\d$/u,
    word: /^\w$/u,
    space: /^\s$/u,
    dot: /^.$/u,
  };
  for (const [name, regex] of Object.entries(checks)) {
    assertSameSet(dialect[name], setWhere((c) => regex.test(c)), `JavaScript ${name}`);
  }
  // A one-character string has \b at its start exactly when it is a word character.
  assertSameSet(dialect.wordChars, setWhere((c) => /^\b/u.test(c)), 'JavaScript \\b word set');
});

test(`Python ${VERSION}: \\d \\w \\s, the dot and the \\b word set match re on every character`, () => {
  let real;
  if (LIVE) {
    const [install] = findPythons(VERSION);
    const args = [...install.args, '-X', 'utf8', '-I', GENERATOR, '--json'];
    real = JSON.parse(execFileSync(install.command, args, { encoding: 'utf8', maxBuffer: 1 << 26 }));
  } else {
    real = recorded('every-character');
    assert.ok(real, `no live Python ${VERSION} and no recorded answers`);
  }
  const dialect = pythonDialect(VERSION);
  for (const name of ['digit', 'word', 'space', 'dot', 'identStart', 'identContinue']) {
    assertSameSet(dialect[name], CharSet.fromBounds(real[name]), `Python ${name}`);
  }
  assertSameSet(dialect.wordChars, CharSet.fromBounds(real.boundary), 'Python \\b word set');
});

// Each table must also match what its own Python recorded, including versions not
// installed here (3.14's answers were recorded in Pyodide by tools/make-tables.html).
for (const version of availablePythonVersions()) {
  test(`Python ${version}: the table matches every character recorded from Python ${version}`, () => {
    const file = new URL(`./recorded/every-character-${version}.json`, import.meta.url);
    assert.ok(existsSync(file), `no recorded answers for Python ${version}`);
    const real = JSON.parse(readFileSync(file, 'utf8'));
    assert.equal(real.python.split('.').slice(0, 2).join('.'), version);
    const dialect = pythonDialect(version);
    for (const name of ['digit', 'word', 'space', 'dot', 'identStart', 'identContinue']) {
      assertSameSet(dialect[name], CharSet.fromBounds(real[name]), `Python ${version} ${name}`);
    }
    assertSameSet(dialect.wordChars, CharSet.fromBounds(real.boundary), `Python ${version} \\b word set`);
  });
}

test('Switching a Python rule to JavaScript gives exactly the JavaScript set', () => {
  const js = javascriptDialect();
  const switched = pythonDialect(VERSION, { asJavaScript: ['digit', 'word', 'space', 'dot', 'boundary'] });
  for (const name of ['digit', 'word', 'space', 'dot', 'wordChars']) {
    assert.ok(switched[name].equals(js[name]), name);
  }
});
