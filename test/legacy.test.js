// JavaScript without the u flag (legacy syntax, UTF-16 code units).
// The legacy reader and machines are checked against native JavaScript, the
// Python side against answers recorded from real Python, and every verdict on a
// small corpus against both real engines.

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { analyze } from '../src/analyze.js';
import { parse, PatternError, Unsupported, LimitReached } from '../src/parse.js';
import { javascript, python } from '../src/dialects.js';
import { Machine, Alphabet, buildMachine, setsOf } from '../src/machine.js';
import { Backward, hasLook } from '../src/backward.js';
import { anchorMode, jsFlags } from '../src/options.js';
import { checkLive } from '../src/live.js';
import { JavaScriptEngine } from '../src/engines.js';
import { VERSION, LIVE, python as installed, stopPython } from './support/python.js';
import { legacyCases, legacyStrings, legacyRows } from './support/legacy-cases.js';
import { legacyOracle } from './support/legacy-oracle.js';
import { randomPatterns } from './support/patterns.js';
import { SYNTAX_ROWS } from './support/reading-patterns.js';

const jsEngine = new JavaScriptEngine();
after(async () => { jsEngine.stop(); await stopPython(); });

function read(pattern, dialect) {
  try {
    return { ast: parse(pattern, dialect).ast };
  } catch (error) {
    if (error instanceof PatternError) return { rejected: true };
    if (error instanceof Unsupported || error instanceof LimitReached) return { unsupported: true };
    throw error;
  }
}

function checkMachines(pattern, dialect, ast, expected, texts = legacyStrings) {
  if (dialect.lang === 'python') ast = anchorMode(ast, dialect.config.mode);
  const alphabet = new Alphabet(setsOf(ast, dialect));
  const types = hasLook(ast) ? [Backward] : [Machine, Backward];
  for (const Type of types) {
    const machine = buildMachine(Type, ast, dialect, alphabet);
    for (let i = 0; i < texts.length; i++) {
      if (machine.matches(texts[i]) !== (expected[i] === '1')) {
        assert.fail(JSON.stringify([Type.name, dialect.name, pattern, dialect.config, texts[i], expected[i]]));
      }
    }
  }
}

test('legacy parser and both scalar transitions agree with native JavaScript', () => {
  for (const [pattern, options] of legacyCases) {
    let native;
    try { native = new RegExp(pattern, jsFlags(options)); } catch {}
    const dialect = javascript(options);
    const parsed = read(pattern, dialect);
    assert.equal(Boolean(native), !parsed.rejected, JSON.stringify([pattern, options, parsed]));
    assert.ok(parsed.ast, 'expected supported legacy pattern: ' + pattern);
    checkMachines(pattern, dialect, parsed.ast, legacyStrings.map(s => native.test(s) ? '1' : '0').join(''));
  }
});

test('legacy readings and Python profiles agree with independent recorded/native results', () => {
  const fixture = LIVE ? legacyOracle(VERSION) :
    JSON.parse(readFileSync(new URL('./recorded/legacy-' + VERSION + '.json', import.meta.url)));
  for (const [i,[pattern,options]] of legacyCases.entries()) {
    const expected = fixture.answers[i];
    const dialect = python(VERSION,options);
    const parsed = read(pattern,dialect);
    if (parsed.unsupported) continue;
    assert.equal(!parsed.rejected, expected !== null, pattern);
    if (expected === null) continue;
    checkMachines(pattern,dialect,parsed.ast,expected);
  }
});

test('search compares both languages on original scalar length and verifies legacy answer-key cases', async () => {
  const pyEngine = await installed();
  for (const row of legacyRows) {
    const options = { legacy:true, ...row.options, python:VERSION };
    const result = await checkLive(analyze(row.pattern, options), {javascript:jsEngine,python:pyEngine});
    assert.equal(result.verdict,row.same?'same':'different',row.pattern + ' ' + result.error);
    if (!row.same) {
      // Several differences may have the same shortest length. The oracle
      // confirms the planned witness and the tool must find one no longer.
      const regex = new RegExp(row.pattern, jsFlags(options));
      assert.equal(regex.test(row.text), row.only === 'javascript');
      if (pyEngine) assert.equal((await pyEngine.check(row.pattern,[row.text],options)).results[0],row.only==='python');
      assert.ok([...result.witness].length <= [...row.text].length);
      if (row.other) assert.equal(result.otherWay.witness,row.other);
    }
  }
});

test('partition distinguishes independently constrained high and low surrogates', () => {
  for (const pattern of [
    String.raw`^\ud83d[\ude00-\ude0f]$`,
    String.raw`^[\ud800-\ud83e][\udc01-\udfff]$`,
    String.raw`^\ud83d\ude00$`,
  ]) {
    const dialect = javascript({legacy:true});
    const ast = parse(pattern,dialect).ast;
    const alphabet = new Alphabet(setsOf(ast,dialect));
    const regex = new RegExp(pattern);
    // Check every astral point against its representative. This is independent
    // of the automaton transitions and catches missing alphabet refinements.
    for (let c=0x10000;c<=0x10ffff;c++) {
      const representative=alphabet.examples[alphabet.groupOf(c)];
      if (regex.test(String.fromCodePoint(c))!==regex.test(String.fromCodePoint(representative))) {
        assert.fail(pattern + ' differed at U+' + c.toString(16));
      }
    }
  }
});

test('legacy syntax-heavy patterns load or give a named refusal', () => {
  const dialect = javascript({legacy:true});
  let checked = 0;
  for (const pattern of [...new Set([...SYNTAX_ROWS,...randomPatterns(600)])]) {
    let native;
    try { native = new RegExp(pattern); } catch {}
    const parsed = read(pattern,dialect);
    if (!native || !parsed.ast) {
      // Real-engine compilation always wins. If our grammar does not model
      // a valid construct, the public entry point must refuse it explicitly.
      if (!native) assert.equal(analyze(pattern,{legacy:true,verdictOnly:true}).javascriptLoads,false,pattern);
      continue;
    }
    const texts = legacyStrings.slice(0,100);
    checkMachines(pattern,dialect,parsed.ast,texts.map(s=>native.test(s)?'1':'0').join(''),texts);
    checked++;
  }
  assert.ok(checked > 200);
});

test('legacy ignore-case classes agree on all 65,536 code units', () => {
  for (const pattern of ['[a-z]','[^a-z]',String.raw`\w`,String.raw`\W`,String.raw`\s`,
    String.raw`[\u00c0-\u00de]`,String.raw`\u017f`,String.raw`\u212a`,
    String.raw`[\ud800-\udbff]`,String.raw`\u00df`]) {
    const dialect = javascript({legacy:true,ignoreCase:true});
    const set = parse(pattern,dialect).ast.set;
    const regex = new RegExp('^(?:'+pattern+')$', 'i');
    for (let c=0;c<=0xffff;c++) {
      if (set.has(c)!==regex.test(String.fromCharCode(c))) assert.fail(pattern + ': U+' + c.toString(16));
    }
  }
});

test('legacy explanations include a second astral witness and preserve flag-aware fixes', async () => {
  const pyEngine = await installed();
  const options = { legacy:true, python:VERSION };
  const result = await checkLive(analyze('^.$',options),{javascript:jsEngine,python:pyEngine});
  const astral = result.causes.find(c=>c.rules.includes('legacy') && [...c.witness].length===1 && c.witness.length===2);
  assert.ok(astral, JSON.stringify(result.causes));
  const digits = await checkLive(analyze('^[0-9]+$',options),{javascript:jsEngine,python:pyEngine});
  assert.equal(digits.verdict,'different');
  assert.ok(digits.fix);
  assert.equal(digits.options.legacy,true);
  assert.ok(digits.live.fix);
});

test('legacy product search does not miss native differences in the small corpus', async () => {
  const fixture = LIVE ? legacyOracle(VERSION) :
    JSON.parse(readFileSync(new URL('./recorded/legacy-' + VERSION + '.json', import.meta.url)));
  const pyEngine = await installed();
  let compared = 0;
  for (const [i,[pattern,options]] of legacyCases.entries()) {
    const expected = fixture.answers[i];
    if (expected === null || !read(pattern,python(VERSION,options)).ast) continue;
    const js = new RegExp(pattern, jsFlags(options));
    const split = legacyStrings.find((s,k)=>js.test(s)!==(expected[k]==='1'));
    const result = analyze(pattern,{...options,python:VERSION,verdictOnly:true});
    const about = JSON.stringify([pattern, options, result.verdict, result.reason]);
    assert.ok(['same', 'different'].includes(result.verdict), about);
    if (split !== undefined) {
      assert.equal(result.verdict,'different',pattern);
      assert.ok([...result.witness].length <= [...split].length,pattern);
    }
    if (result.verdict === 'different') {
      assert.equal(js.test(result.witness),result.matchedBy==='javascript',pattern);
      if (pyEngine) {
        const [inPython] = (await pyEngine.check(pattern, [result.witness], options)).results;
        assert.equal(inPython, result.matchedBy === 'python', pattern);
      }
    }
    compared++;
  }
  assert.ok(compared > 200);
});
