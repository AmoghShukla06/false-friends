// Checks a calculated verdict against the real engines.
//
// The calculation is the answer; the real engines are the referee. If they ever
// disagree with it, the result becomes an error with no verdict at all, because a
// wrong SAME is the worst thing this tool could say.

import { jsFlags } from './options.js';
import { EngineTimeout } from './engine-timeout.js';
import { showString } from './format.js';

/**
 * @param {object} result from analyze()
 * @param {{javascript: import('./engines.js').JavaScriptEngine, python: import('./engines.js').PythonEngine | null}} engines
 * @returns {Promise<object>} the result with a `live` report, or turned into an error
 */
export async function checkLive(result, { javascript, python }) {
  const live = { javascript: javascript.name, python: python ? python.name : null, notes: [] };
  const out = { ...result, live };
  if (typeof result.pattern !== 'string') return out;

  if (python && python.minor !== result.python) {
    live.notes.push(`Python ${result.python} was analysed, but the installed Python is ${python.version}, so it was not used.`);
    python = null;
    live.python = null;
  }

  const strings = stringsToCheck(result);
  const [py, js] = await Promise.all([
    python ? attempt(() => python.check(result.pattern, strings, result.options)) : null,
    attempt(() => javascript.check(result.pattern, strings, jsFlags(result.options))),
  ]);

  for (const [name, reply] of [['Python', py], ['JavaScript', js]]) {
    if (reply && reply.timedOut) live.notes.push(`${name} took longer than the time limit, so it was not checked live.`);
  }
  const pyReply = py && !py.timedOut ? py : null;
  const jsReply = js && !js.timedOut ? js : null;

  // Does each engine load the pattern, as calculated?
  if (pyReply) {
    if (result.pythonLoads === null || result.pythonLoads === undefined) {
      live.pythonLoads = pyReply.loads;
      if (!pyReply.loads && result.verdict !== 'wont-load') {
        // The reader stopped at an unsupported feature; real Python says the
        // pattern doesn't load at all, which settles it.
        return { ...out, verdict: 'wont-load', pythonLoads: false, pythonError: pyReply.error, javascriptLoads: result.javascriptLoads ?? true };
      }
      if (result.verdict === 'wont-load') out.pythonLoads = pyReply.loads;
      if (!pyReply.loads) out.pythonError = pyReply.error;
    } else if (pyReply.loads !== result.pythonLoads) {
      return disagreement(out, `${python.name} ${pyReply.loads ? 'loads' : 'rejects'} this pattern, but the calculation says it ${result.pythonLoads ? 'loads' : 'is rejected'}.`);
    }
  }
  if (jsReply && result.javascriptLoads !== undefined && jsReply.loads !== result.javascriptLoads) {
    return disagreement(out, `${javascript.name} ${jsReply.loads ? 'loads' : 'rejects'} this pattern, but the calculation disagrees.`);
  }

  // Does each engine give the calculated answer on each string?
  const expected = expectations(result);
  for (let k = 0; k < expected.length; k++) {
    const { text, python: wantPy, javascript: wantJs } = expected[k];
    if (pyReply && pyReply.loads && wantPy !== undefined && pyReply.results[k] !== wantPy) {
      return disagreement(out, `On ${showString(text)}, ${python.name} gives ${word(pyReply.results[k])}, but the calculation says ${word(wantPy)}.`);
    }
    if (jsReply && jsReply.loads && wantJs !== undefined && jsReply.results[k] !== wantJs) {
      return disagreement(out, `On ${showString(text)}, ${javascript.name} gives ${word(jsReply.results[k])}, but the calculation says ${word(wantJs)}.`);
    }
    // For SAME, the two engines must agree with each other on every sample.
    if (wantPy === undefined && pyReply?.loads && jsReply?.loads && pyReply.results[k] !== jsReply.results[k]) {
      return disagreement(out, `On ${showString(text)}, ${python.name} gives ${word(pyReply.results[k])} and ${javascript.name} gives ${word(jsReply.results[k])}, but the calculation says SAME.`);
    }
  }
  // Each string shown to the user, with what each engine said live (undefined: not run).
  if (result.verdict === 'different') {
    live.strings = expected.map((e, k) => ({
      text: e.text,
      python: pyReply?.loads ? pyReply.results[k] : undefined,
      javascript: jsReply?.loads ? jsReply.results[k] : undefined,
    }));
  }
  if (result.verdict === 'different' && result.fix) {
    const problem = await checkFix(result, live, { javascript, python });
    if (problem) return disagreement(out, problem);
  }
  if (pyReply?.loads) live.pythonResults = pyReply.results.slice(0, expected.filter((e) => e.python !== undefined).length);
  if (jsReply?.loads) live.javascriptResults = jsReply.results.slice(0, expected.filter((e) => e.javascript !== undefined).length);
  live.checked = strings.length;
  if (result.verdict === 'same') live.samplesAgree = Boolean(pyReply && jsReply);
  return out;
}

/**
 * The portable version, in the real engines: both must load it and agree on every
 * string shown and every sample, JavaScript must answer exactly as it did on the
 * original pattern, and Python must stop and start matching where calculated.
 * @returns {Promise<string | null>} what went wrong, or null
 */
async function checkFix(result, live, { javascript, python }) {
  const { fix } = result;
  const strings = [...stringsToCheck(result), ...fix.samples];
  const changes = [];
  if (typeof fix.pythonStops === 'string') changes.push({ text: fix.pythonStops, python: false });
  if (typeof fix.pythonStarts === 'string') changes.push({ text: fix.pythonStarts, python: true });
  strings.push(...changes.map((c) => c.text));
  const [py, js, jsBefore] = await Promise.all([
    python ? attempt(() => python.check(fix.pattern, strings, result.options)) : null,
    attempt(() => javascript.check(fix.pattern, strings, jsFlags(result.options))),
    attempt(() => javascript.check(result.pattern, strings, jsFlags(result.options))),
  ]);
  if ([py, js, jsBefore].some((reply) => reply?.timedOut)) {
    live.notes.push('A real engine took longer than the time limit on the portable version, so it was not fully checked live.');
    return null;
  }
  if (!js.loads) return `${javascript.name} rejects the portable version: ${js.error}`;
  if (py && !py.loads) return `${python.name} rejects the portable version: ${py.error}`;
  for (let k = 0; k < strings.length; k++) {
    const on = `On ${showString(strings[k])}, with the portable version`;
    if (js.results[k] !== jsBefore.results[k]) return `${on}, ${javascript.name} gives ${word(js.results[k])}, but ${word(jsBefore.results[k])} with the original.`;
    if (py && py.results[k] !== js.results[k]) return `${on}, ${python.name} gives ${word(py.results[k])} and ${javascript.name} gives ${word(js.results[k])}.`;
  }
  const offset = strings.length - changes.length;
  for (let k = 0; k < changes.length; k++) {
    if (py && py.results[offset + k] !== changes[k].python) {
      return `On ${showString(changes[k].text)}, ${python.name} gives ${word(py.results[offset + k])} with the portable version, but the calculation says ${word(changes[k].python)}.`;
    }
  }
  live.fix = { checked: strings.length, python: Boolean(py) };
  return null;
}

/** Each witness string, with what each engine should answer on it. */
function expectations(result) {
  if (result.verdict === 'different') {
    const list = [{ text: result.witness, python: result.matchedBy === 'python', javascript: result.matchedBy === 'javascript' }];
    if (result.otherWay) {
      const { witness, matchedBy } = result.otherWay;
      list.push({ text: witness, python: matchedBy === 'python', javascript: matchedBy === 'javascript' });
    }
    // Each cause carries what the unswitched machines predict on its string.
    for (const cause of (result.causes ?? []).slice(1)) list.push({ text: cause.witness, python: cause.python, javascript: cause.javascript });
    return list;
  }
  if (result.verdict === 'same') return (result.samples ?? []).map((text) => ({ text }));
  return [];
}

function stringsToCheck(result) {
  return expectations(result).map((e) => e.text);
}

async function attempt(run) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof EngineTimeout) return { timedOut: true };
    throw error;
  }
}

function disagreement(out, message) {
  return { ...out, verdict: 'error', error: `The calculation disagrees with a real engine. ${message} This is a bug in false-friends; no verdict is given.` };
}

function word(matches) {
  return matches ? 'a match' : 'no match';
}
