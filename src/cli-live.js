// The command line's checks in the real engines: Node's own RegExp, and each
// Python installed here. Every answer recorded here is the engine's, never the
// tool's, so a report can say "run live" and mean it. A Python that is missing
// or fails to start is recorded as null (not run), never as agreement.

import { jsFlags } from './options.js';
import { JavaScriptEngine, PythonEngine, EngineTimeout, findPythons } from './engines.js';
import { checkLive } from './live.js';
import { PROBES } from './probes.js';
import { showString } from './format.js';
import { runNativeCheck } from '../tools/native-check.mjs';

/** Start the Python for a version, or null if it is not installed or will not start. */
async function startPython(install) {
  if (!install) return null;
  const engine = new PythonEngine(install);
  try {
    await engine.ready();
    return engine;
  } catch {
    engine.stop();
    return null;
  }
}

/**
 * Run one pattern's strings in Node and in the chosen Python.
 * @returns {Promise<{result: object, python: PythonEngine | null, stop: () => void}>}
 *   python stays running, so its Unicode names can be asked for; call stop() after.
 */
export async function checkPatternLive(result, version) {
  const javascript = new JavaScriptEngine();
  const python = await startPython(version.install);
  let checked = await checkLive(result, { javascript, python });
  if (!python) {
    checked.live.notes.push(`Python ${version.version} is not installed here, so Python was not checked live.`);
  }
  if (checked.verdict === 'same' && python && checked.live.python) {
    checked = await applyNativeChallenge(checked);
  } else if (checked.verdict === 'same') {
    const why = python ? 'its live check did not finish' : 'it is not installed here';
    checked.live.notes.push(`Native challenge did not run: Python ${version.version} ${why}.`);
  }
  return {
    result: checked,
    python,
    stop: () => {
      python?.stop();
      javascript.stop();
    },
  };
}

/** Run the independent bounded native challenge on a SAME verdict. */
export async function applyNativeChallenge(checked, runner = runNativeCheck) {
  const pyPattern = checked.pythonPattern ?? checked.pattern;
  const jsPattern = checked.javascriptPattern ?? checked.pattern;
  const challenge = await runner(pyPattern, jsPattern, { python: checked.python, ...checked.options });
  const meta = {
    checked: challenge.checked,
    alphabet: challenge.alphabet,
    k: challenge.k,
    ...(challenge.sources ? { sources: challenge.sources } : {}),
  };
  if (challenge.status === 'disagree') {
    const detail = challenge.witness === undefined
      ? challenge.reason
      : `On ${showString(challenge.witness)}, ${challenge.python} gives `
        + `${challenge.pythonAnswer ? 'a match' : 'no match'} and ${challenge.javascript} gives `
        + `${challenge.javascriptAnswer ? 'a match' : 'no match'}`;
    const error = `The calculation disagrees with a real engine. ${detail}. `
      + 'This is a bug in false-friends; no verdict is given.';
    return {
      ...checked,
      verdict: 'error',
      error,
      challenge: meta,
    };
  }
  if (challenge.status === 'agreed') {
    return {
      ...checked,
      challenge: meta,
    };
  }
  const reason = `Native challenge incomplete: ${challenge.reason ?? challenge.error}.`;
  return { ...checked, live: { ...checked.live, notes: [...(checked.live?.notes ?? []), reason] } };
}

/** Unicode names, from real Python, for every string a DIFFERENT answer shows. */
export async function unicodeNames(python, result) {
  try {
    const texts = [result.witness, ...(result.causes ?? []).slice(1).map((c) => c.witness)];
    if (result.otherWay) texts.push(result.otherWay.witness);
    for (const text of [result.fix?.pythonStops, result.fix?.pythonStarts]) {
      if (typeof text === 'string') texts.push(text);
    }
    const names = await Promise.all(texts.map((t) => python.names(t)));
    return new Map(texts.map((text, k) => [text, names[k]]));
  } catch {
    return null;
  }
}

// Every string that changes meaning on an upgrade is run in both Pythons, when
// both are installed here.
export async function checkVersionsLive(pattern, report, config) {
  const engines = new Map();
  const engineFor = async (version) => {
    if (!engines.has(version)) engines.set(version, await startPython(findPythons(version).next().value));
    return engines.get(version);
  };
  for (const change of report.changes) {
    if (change.verdict !== 'different') continue;
    change.live = {};
    for (const version of [change.from, change.to]) {
      const engine = await engineFor(version);
      const answers = engine ? (await engine.check(pattern, [change.witness], config)).results : null;
      change.live[version] = answers?.[0] ?? null;
      // The newer Python knows the newer characters' names.
      if (engine && version === change.to) change.names = await engine.names(change.witness).catch(() => undefined);
    }
  }
  for (const engine of engines.values()) engine?.stop();
}

// Every input in the grid is run in Node and in each Python installed here.
// live[k][i] is runtime k's real answer on input i, or null if not run.
export async function checkRuntimesLive(pattern, report, config) {
  if (!report.behaviours.length) return;
  const texts = report.behaviours.map((b) => b.witness);
  report.live = report.runtimes.map(() => null);
  const javascript = new JavaScriptEngine();
  try {
    report.live[0] = (await javascript.check(pattern, texts, jsFlags(config))).results ?? null;
  } finally {
    javascript.stop();
  }
  for (let k = 1; k < report.runtimes.length; k++) {
    const engine = await startPython(findPythons(report.runtimes[k].id).next().value);
    if (!engine) continue;
    try {
      report.live[k] = (await engine.check(pattern, texts, config)).results ?? null;
    } catch {
      report.live[k] = null;
    } finally {
      engine.stop();
    }
  }
}

// Every DIFFERENT string in a schema is run in real Python and real JavaScript.
export async function checkSchemaLive(report, version) {
  const different = report.rows.filter((r) => r.result.verdict === 'different');
  if (!different.length) return;
  const javascript = new JavaScriptEngine();
  const python = await startPython(version.install);
  try {
    for (const row of different) {
      const { witness } = row.result;
      const js = (await javascript.check(row.pattern, [witness])).results?.[0];
      const py = python ? (await python.check(row.pattern, [witness], {})).results?.[0] : null;
      const expected = row.result.matchedBy === 'python';
      row.live = { javascript: js, python: py, agrees: js === !expected && (py === null || py === expected) };
    }
  } finally {
    python?.stop();
    javascript.stop();
  }
}

/** Replay every new-disagreement witness from --diff-schema live in Node and Python. */
export async function checkSchemaDiffLive(report, version) {
  const regressions = report.entries.filter((e) => e.findings?.newDisagreement);
  if (!regressions.length) return;
  const javascript = new JavaScriptEngine();
  const python = await startPython(version.install);
  try {
    for (const entry of regressions) {
      const f = entry.findings.newDisagreement;
      const [jsOld, jsNew] = await Promise.all([
        javascript.check(entry.before, [f.witness]),
        javascript.check(entry.after, [f.witness]),
      ]);
      const pyOld = python ? await python.check(entry.before, [f.witness], {}) : null;
      const pyNew = python ? await python.check(entry.after, [f.witness], {}) : null;
      const agrees = jsOld.results?.[0] === f.old.javascript
        && jsNew.results?.[0] === f.new.javascript
        && (!python || (pyOld.results?.[0] === f.old.python && pyNew.results?.[0] === f.new.python));
      entry.live = {
        old: { python: pyOld?.results?.[0] ?? null, javascript: jsOld.results?.[0] ?? null },
        new: { python: pyNew?.results?.[0] ?? null, javascript: jsNew.results?.[0] ?? null },
        agrees,
      };
    }
  } finally {
    python?.stop();
    javascript.stop();
  }
}

/**
 * Run a proved translation against injected engine instances. Separates three outcomes:
 *   - a present engine rejects either pattern: `rejected: true` (contradicts the proof)
 *   - Python is absent: `checked: 0` with a `note` (not a contradiction)
 *   - both engines run: `disagree: true` with `witness` (possibly `""`) or `disagree: false`
 */
export async function evaluateTranslationLive(report, version, { javascript, python }) {
  const strings = [...new Set([...(report.samples ?? []), ...PROBES])];
  const fromPython = report.from === 'python';
  const [pySource, jsSource] = fromPython ? [report.pattern, report.translation] : [report.translation, report.pattern];
  const pyOptions = fromPython ? report.config : report.targetConfig;
  const jsOptions = fromPython ? report.flags : jsFlags(report.config);
  const [py, js] = await Promise.all([
    python ? python.check(pySource, strings, pyOptions) : null,
    javascript.check(jsSource, strings, jsOptions),
  ]);
  if (!js.loads || (py && !py.loads)) {
    const errors = [];
    if (!js.loads) errors.push(`${javascript.name} rejected the JavaScript pattern: ${js.error}`);
    if (py && !py.loads) errors.push(`${python.name} rejected the Python pattern: ${py.error}`);
    return { checked: 0, rejected: true, python: python?.name ?? null, javascript: javascript.name,
      error: errors.join('; ') };
  }
  if (!python) {
    const note = `Python ${version.version} is not installed here, so the translation was not run live.`;
    return { checked: 0, note };
  }
  const k = strings.findIndex((_, i) => py.results[i] !== js.results[i]);
  if (k < 0) {
    return {
      checked: strings.length, python: python.name, javascript: javascript.name,
      disagree: false, witness: null,
    };
  }
  return {
    checked: strings.length, python: python.name, javascript: javascript.name,
    disagree: true, witness: strings[k], pythonAnswer: py.results[k], javascriptAnswer: js.results[k],
  };
}

/**
 * Apply a live-check outcome to a translation report before printing or exiting.
 * On any contradiction (engine rejection or disagreement, including `""`), strips the
 * translation and sets `ok: false`, `verdict: 'error'`.
 */
export function applyTranslationLive(report, live) {
  const contradicted = Boolean(live?.rejected) || Boolean(live?.disagree)
    || (live?.witness !== null && live?.witness !== undefined);
  if (!contradicted) return { ...report, live };
  const { translation, flags, call, changes, samples, ...rest } = report;
  const refusal = live.rejected
    ? `The proof is contradicted: ${live.error}. Do not use this translation.`
    : `The real engines disagree on ${showString(live.witness)}`
      + ` (${live.python}: ${live.pythonAnswer ? 'match' : 'no match'},`
      + ` ${live.javascript}: ${live.javascriptAnswer ? 'match' : 'no match'}):`
      + ' the proof is wrong; do not use this translation.';
  return { ...rest, ok: false, verdict: 'error', refusal, live };
}

/**
 * Check proof 2's witness in Node's isolated JavaScript worker for both original and candidate.
 * Stops the worker in `finally`. A timeout is reported as 'timed out', never as a mismatch.
 */
export async function checkPairInJavaScript(original, candidate, witness, flags) {
  const javascript = new JavaScriptEngine();
  const describe = (reply) => {
    if (!reply.loads) return 'does not load';
    return reply.results[0] ? 'matches' : 'no match';
  };
  const runOne = async (pattern) => {
    try {
      return describe(await javascript.check(pattern, [witness], flags));
    } catch (error) {
      if (error instanceof EngineTimeout) return 'timed out';
      throw error;
    }
  };
  try {
    const before = await runOne(original);
    const after = await runOne(candidate);
    return { original: before, candidate: after };
  } finally {
    javascript.stop();
  }
}

/**
 * A proved translation, run in the real engines: the source in its own engine and the translation
 * in the other, on the strings built from both and on the probe strings.
 */
export async function checkTranslationLive(report, version) {
  const javascript = new JavaScriptEngine();
  const python = await startPython(version.install);
  try {
    return await evaluateTranslationLive(report, version, { javascript, python });
  } finally {
    python?.stop();
    javascript.stop();
  }
}
