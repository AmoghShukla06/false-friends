// The comparison options (ignore case, multi-line, dot-all, ASCII, and
// Python's match and fullmatch). Every flag's character sets are checked on all
// Unicode scalars against real Python and native JavaScript, and an answer key of
// flag-specific differences is checked live.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from '../src/analyze.js';
import { parse } from '../src/parse.js';
import { python, javascript, availablePythonVersions } from '../src/dialects.js';
import { Machine, Alphabet, setsOf } from '../src/machine.js';
import { Backward, hasLook } from '../src/backward.js';
import { anchorMode, jsFlags } from '../src/options.js';
import { CharSet, SCALARS } from '../src/charset.js';
import { JavaScriptEngine } from '../src/engines.js';
import { checkLive } from '../src/live.js';
import { copyFormats } from '../src/format.js';
import { VERSION, LIVE, python as installed, stopPython } from './support/python.js';
import { rows } from './support/option-cases.js';
import { cases, classes, strings, oracle } from './support/option-oracle.js';

const jsEngine = new JavaScriptEngine();
after(async () => { jsEngine.stop(); await stopPython(); });

function nativeSet(pattern, options) {
  const regex = new RegExp('^(?:' + pattern + ')(?![\\s\\S])', jsFlags(options));
  const bounds = [];
  let inside = false;
  for (let c = 0; c < 0x110000; c++) {
    const accepts = (c < 0xd800 || c > 0xdfff) && regex.test(String.fromCodePoint(c));
    if (inside !== accepts) { bounds.push(c); inside = accepts; }
  }
  if (inside) bounds.push(0x110000);
  return CharSet.fromBounds(bounds);
}

function compareSet(pattern, dialect, expected) {
  const actual = parse(pattern, dialect).ast.set.intersect(SCALARS);
  const extra = actual.subtract(expected).first();
  const missing = expected.subtract(actual).first();
  assert.ok(actual.equals(expected), [pattern, dialect.name, JSON.stringify(dialect.config), extra, missing].join(' '));
}

function checkMachine(pattern, dialect, expected) {
  const ast = anchorMode(parse(pattern, dialect).ast, dialect.lang === 'python' ? dialect.config.mode : 'search');
  const alphabet = new Alphabet(setsOf(ast, dialect));
  for (const Type of hasLook(ast) ? [Backward] : [Machine, Backward]) {
    const machine = new Type(ast, dialect, alphabet);
    for (let i = 0; i < strings.length; i++) {
      if (machine.matches(strings[i]) !== (expected[i] === '1')) {
        assert.fail(JSON.stringify([Type.name, pattern, dialect.config, strings[i], expected[i]]));
      }
    }
  }
}

for (const version of availablePythonVersions()) {
  test('Python ' + version + ' flag semantics and all Unicode scalars for ignore-case classes', () => {
    const saved = () => JSON.parse(readFileSync(new URL(`./recorded/options-${version}.json`, import.meta.url)));
    const record = LIVE && version === VERSION ? oracle(version) : saved();
    assert.equal(record.version.split('.').slice(0, 2).join('.'), version);
    for (const [i, [pattern, options]] of cases.entries()) {
      checkMachine(pattern, python(version, options), record.cases[i]);
    }
    for (const [i, [pattern, options]] of classes.entries()) {
      compareSet(pattern, python(version, options), CharSet.fromBounds(record.classes[i]));
    }
  });
}

test('JavaScript flag semantics and all Unicode scalars for ignore-case classes', () => {
  for (const [pattern, options] of cases) {
    const regex = new RegExp(pattern, jsFlags(options));
    checkMachine(pattern, javascript(options), strings.map((s) => (regex.test(s) ? '1' : '0')).join(''));
  }
  // re.ASCII and \U are Python only.
  for (const [pattern, options] of classes.filter(([p, o]) => !o.ascii && !p.startsWith('\\U'))) {
    compareSet(pattern, javascript(options), nativeSet(pattern, options));
  }
});

test('options answer key, witnesses and live option forwarding', async () => {
  const pyEngine = await installed();
  for (const row of rows) {
    const options = { ...row.options, python: VERSION };
    const result = await checkLive(analyze(row.pattern,options), {javascript:jsEngine,python:pyEngine});
    assert.equal(result.verdict,row.same?'same':'different',row.pattern + ' ' + result.error);
    if (!row.same) {
      assert.equal([...result.witness].length,[...row.witness].length,row.pattern);
      assert.equal(result.matchedBy,row.only,row.pattern);
    }
    if (pyEngine && result.verdict === 'same') assert.equal(result.live.samplesAgree,true);
  }
  const full = analyze('^\\d+$',{mode:'fullmatch',python:VERSION});
  assert.ok(full.fix);
  assert.match(copyFormats(full.fix.pattern,full.options).python,/re.fullmatch/);
  assert.match(copyFormats('a',{ignoreCase:true}).javascript,/"ui"/);
});

test('option-specific rules are necessary to explain native differences', () => {
  for (const [pattern,options,rule] of [
    ['^[a-z]+$',{ignoreCase:true},'case'], ['^a$',{multiline:true},'lineStart'],
    ['a',{mode:'match'},'matchMode'],
  ]) {
    const result = analyze(pattern,{...options,python:VERSION});
    assert.ok(result.causes.some(c=>c.rules.includes(rule)),rule);
  }
});

test('astral interiors follow actual JavaScript zero-width search behavior', () => {
  const dialect = javascript();
  const text = 'a' + String.fromCodePoint(0x1f600) + 'A';
  for (const pattern of ['\\B', '\\B(?=.)', '\\B(?!.)', '\\B(?![\\s\\S])', 'a\\B', '(?=\\B)', '(?!\\b)']) {
    const ast = parse(pattern, dialect).ast;
    const alphabet = new Alphabet(setsOf(ast, dialect));
    const expected = new RegExp(pattern, 'u').test(text);
    for (const Type of hasLook(ast) ? [Backward] : [Machine, Backward]) {
      assert.equal(new Type(ast, dialect, alphabet).matches(text), expected, pattern);
    }
  }
});
