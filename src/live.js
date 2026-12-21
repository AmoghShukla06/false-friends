// Checks a calculated verdict against the real engines.
//
// The calculation is the answer; the real engines are the referee. If they ever
// disagree with it, the result becomes an error with no verdict at all, because a
// wrong SAME is the worst thing this tool could say.

import { jsFlags } from './options.js';
import { EngineTimeout } from './engine-timeout.js';
import { showString } from './format.js';

/**
 * @param {Record<string, any>} result from analyze()
 * @param {{javascript: import('./engines.js').JavaScriptEngine,
 *   python: import('./engines.js').PythonEngine | null}} engines
 * @returns {Promise<Record<string, any>>} the result with a `live` report, or turned into an error
 */
export async function checkLive(result, { javascript, python }) {
  /** @type {{javascript: string, python: string | null, notes: string[]} & Record<string, any>} */
  const live = { javascript: javascript.name, python: python ? python.name : null, notes: [] };
  /** @type {Record<string, any>} */
  const out = { ...result, live };
  if (typeof result.pattern !== 'string') return out;

  if (python && python.minor !== result.python) {
    live.notes.push(`Python ${result.python} was analysed, but the installed Python is ${python.version}, `
      + 'so it was not used.');
    python = null;
    live.python = null;
  }

  const strings = stringsToCheck(result);
  const [py, js] = await Promise.all([
    // A pair (src/pair.js) has a pattern for each language; otherwise both run the same one.
    python ? attempt(() => python.check(result.pythonPattern ?? result.pattern, strings, result.options)) : null,
    attempt(() => javascript.check(result.javascriptPattern ?? result.pattern, strings, jsFlags(result.options))),
  ]);

  for (const [name, reply] of [['Python', py], ['JavaScript', js]]) {
    if (reply && reply.timedOut) {
      live.notes.push(`${name} took longer than the time limit, so it was not checked live.`);
    }
  }
  const pyReply = py && !py.timedOut ? py : null;
  const jsReply = js && !js.timedOut ? js : null;

  // Does each engine load the pattern, as calculated? (A Python reply means Python ran.)
  if (pyReply && python) {
    if (result.pythonLoads === null || result.pythonLoads === undefined) {
      live.pythonLoads = pyReply.loads;
      if (!pyReply.loads && result.verdict !== 'wont-load') {
        // The reader stopped at an unsupported feature; real Python says the
        // pattern doesn't load at all, which settles it.
        const javascriptLoads = result.javascriptLoads ?? true;
        return { ...out, verdict: 'wont-load', pythonLoads: false, pythonError: pyReply.error, javascriptLoads };
      }
      if (result.verdict === 'wont-load') out.pythonLoads = pyReply.loads;
      if (!pyReply.loads) out.pythonError = pyReply.error;
    } else if (pyReply.loads !== result.pythonLoads) {
      const found = `${python.name} ${pyReply.loads ? 'loads' : 'rejects'} this pattern`;
      const said = result.pythonLoads ? 'loads' : 'is rejected';
      return disagreement(out, `${found}, but the calculation says it ${said}.`);
    }
  }
  if (jsReply && result.javascriptLoads !== undefined && jsReply.loads !== result.javascriptLoads) {
    const found = `${javascript.name} ${jsReply.loads ? 'loads' : 'rejects'} this pattern`;
    return disagreement(out, `${found}, but the calculation disagrees.`);
  }

  // Does each engine give the calculated answer on each string?
  const expected = expectations(result);
  const wrong = firstWrongAnswer(expected, pyReply, jsReply, { javascript: javascript.name, python: python?.name });
  if (wrong) return disagreement(out, wrong);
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
  const count = (side) => expected.filter((e) => e[side] !== undefined).length;
  if (pyReply?.loads) live.pythonResults = pyReply.results.slice(0, count('python'));
  if (jsReply?.loads) live.javascriptResults = jsReply.results.slice(0, count('javascript'));
  live.checked = strings.length;
  if (result.verdict === 'same') live.samplesAgree = Boolean(pyReply && jsReply);
  return out;
}

/**
 * The first string on which a real engine does not answer as calculated, or, for
 * SAME, on which the two engines answer differently from each other.
 * @returns {string | null} what went wrong, or null
 */
function firstWrongAnswer(expected, pyReply, jsReply, names) {
  for (let k = 0; k < expected.length; k++) {
    const { text, python: wantPy, javascript: wantJs } = expected[k];
    const [pyRan, jsRan] = [Boolean(pyReply?.loads), Boolean(jsReply?.loads)];
    const inPython = pyRan ? pyReply.results[k] : undefined;
    const inJavaScript = jsRan ? jsReply.results[k] : undefined;
    if (pyRan && wantPy !== undefined && inPython !== wantPy) {
      const gives = `On ${showString(text)}, ${names.python} gives ${word(inPython)}`;
      return `${gives}, but the calculation says ${word(wantPy)}.`;
    }
    if (jsRan && wantJs !== undefined && inJavaScript !== wantJs) {
      const gives = `On ${showString(text)}, ${names.javascript} gives ${word(inJavaScript)}`;
      return `${gives}, but the calculation says ${word(wantJs)}.`;
    }
    // For SAME, the two engines must agree with each other on every sample.
    if (wantPy === undefined && pyRan && jsRan && inPython !== inJavaScript) {
      const gives = `${names.python} gives ${word(inPython)} and ${names.javascript} gives ${word(inJavaScript)}`;
      return `On ${showString(text)}, ${gives}, but the calculation says SAME.`;
    }
  }
  return null;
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
    live.notes.push('A real engine took longer than the time limit on the portable version, '
      + 'so it was not fully checked live.');
    return null;
  }
  if (!js.loads) return `${javascript.name} rejects the portable version: ${js.error}`;
  if (py && !py.loads) return `${python.name} rejects the portable version: ${py.error}`;
  for (let k = 0; k < strings.length; k++) {
    const on = `On ${showString(strings[k])}, with the portable version`;
    const [before, after, inPython] = [jsBefore.results[k], js.results[k], py?.results[k]];
    if (after !== before) {
      return `${on}, ${javascript.name} gives ${word(after)}, but ${word(before)} with the original.`;
    }
    if (py && inPython !== after) {
      return `${on}, ${python.name} gives ${word(inPython)} and ${javascript.name} gives ${word(after)}.`;
    }
  }
  const offset = strings.length - changes.length;
  for (let k = 0; k < changes.length; k++) {
    if (py && py.results[offset + k] !== changes[k].python) {
      const gives = `${python.name} gives ${word(py.results[offset + k])} with the portable version`;
      return `On ${showString(changes[k].text)}, ${gives}, but the calculation says ${word(changes[k].python)}.`;
    }
  }
  live.fix = { checked: strings.length, python: Boolean(py) };
  return null;
}

/** Each witness string, with what each engine should answer on it. */
function expectations(result) {
  if (result.verdict === 'different') {
    const shortest = ({ witness, matchedBy }) => ({
      text: witness, python: matchedBy === 'python', javascript: matchedBy === 'javascript',
    });
    const list = [shortest(result)];
    if (result.otherWay) list.push(shortest(result.otherWay));
    // Each cause carries what the unswitched machines predict on its string.
    for (const cause of (result.causes ?? []).slice(1)) {
      list.push({ text: cause.witness, python: cause.python, javascript: cause.javascript });
    }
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
  const error = `The calculation disagrees with a real engine. ${message} `
    + 'This is a bug in false-friends; no verdict is given.';
  return { ...out, verdict: 'error', error };
}

function word(matches) {
  return matches ? 'a match' : 'no match';
}
