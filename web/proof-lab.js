// Two blocks under the answer that let a visitor test the tool instead of trusting it.
//
// "Challenge this proof" (under SAME): every string up to length k over a set of characters is run
// in this browser's JavaScript and in real CPython 3.14 (Pyodide). The strings and the default
// characters are exactly those of tools/native-check.mjs (src/challenge.js). Any disagreement means
// the proof is wrong; agreement is evidence about those strings only, never a second proof.
//
// "Break the model": one of Python's rules in the tool's model is swapped for JavaScript's, as if the
// model had a bug (src/sabotage.js). The broken model gives its verdict and the real engines judge it.
//
// Like the fix box, the block for one answer is built once and reused across the page's redraws.

import {
  defaultChallenge, enumerateStrings, structuredStrings, stringCount, alphabetText, parseAlphabet, compareAnswers,
  PAGE_MAX_COUNT, MAX_K,
} from '../src/challenge.js';
import { BREAK_EXAMPLES, BREAK_JS, breakableFor, brokenVerdict } from '../src/sabotage.js';
import { reduceCounterexample } from '../src/reduce.js';
import { jsFlags } from '../src/options.js';
import { showString } from '../src/format.js';
import { el } from './dom.js';

const PAGE_PYTHON = '3.14';
const RULE_NAMES = {
  dollar: "Python's $", digit: "Python's \\d", word: "Python's \\w", space: "Python's \\s", dot: "Python's .",
  boundary: "Python's \\b and \\B", emptyNonBoundary: "Python's \\B on an empty string",
  'comment-tokenizer': "Python's (?#...) comment",
};
let current = null;

function combineStrings(enumerated, extraList) {
  const seen = new Set(enumerated);
  const extra = [];
  for (const s of extraList) {
    if (!seen.has(s)) {
      seen.add(s);
      extra.push(s);
    }
  }
  return { strings: [...enumerated, ...extra], enumerated: enumerated.length, structured: extra.length };
}

/** A string as the page quotes it, with the code point of each character that is not plain ASCII. */
function shown(text) {
  const odd = [...new Set(Array.from(text))].filter((c) => c.codePointAt(0) < 0x21 || c.codePointAt(0) > 0x7e);
  const points = odd.map((c) => `U+${c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`);
  return points.length ? `${showString(text)} (${points.join(', ')})` : showString(text);
}

const defaultSabotage = () => new Worker(new URL('./workers/sabotage.js', import.meta.url), { type: 'module' });

/**
 * The lab for this answer, or null when neither block applies.
 * hooks: javascript (engine), pythonEngine() (Pyodide engine or null), waitForPython(callback),
 * makeSabotageWorker (tests may replace it).
 */
export function proofLab(result, hooks) {
  const challenge = result.verdict === 'same';
  const breakable = result.verdict === 'same' || result.verdict === 'different';
  if (!challenge && !breakable) return null;
  const key = JSON.stringify([result.pattern, result.javascriptPattern, result.python, result.options,
    result.verdict]);
  if (current?.key === key) return current.node;
  current?.stop();
  const node = el('div', 'proof-lab');
  const stops = [];
  const context = { result, hooks };
  if (challenge) node.append(challengeBlock(context, stops));
  if (breakable) node.append(breakBlock(context, stops));
  current = { key, node, stop: () => stops.forEach((stop) => stop()) };
  return node;
}

/** Runs the same strings in both real engines; resolves to {python, javascript} replies. */
async function runBoth(python, javascript, result, strings) {
  const pyPattern = result.pythonPattern ?? result.pattern;
  const jsPattern = result.javascriptPattern ?? result.pattern;
  const [py, js] = await Promise.all([
    python.check(pyPattern, strings, result.options),
    javascript.check(jsPattern, strings, jsFlags(result.options)),
  ]);
  return { python: py, javascript: js };
}

/** Waits for Pyodide (showing a note meanwhile); resolves to the engine or null if it failed. */
function withPython(hooks, out, stops) {
  const ready = hooks.pythonEngine();
  if (ready) return Promise.resolve(ready);
  out.replaceChildren(el('p', 'note', 'Waiting for Python 3.14 to load in this page...'));
  return new Promise((resolve) => {
    const cancel = hooks.waitForPython(resolve);
    stops.push(cancel);
  });
}

function challengeBlock({ result, hooks }, stops) {
  const box = el('section', 'challenge');
  box.append(el('h3', null, 'Challenge this proof'));
  box.append(el('p', 'lab-intro', 'Run every string up to the length below, over these characters, in this'
    + " browser's JavaScript and in real CPython 3.14. Any disagreement means the proof is wrong. Agreement"
    + ' covers only the strings run: evidence, not a second proof.'));
  if (result.python !== PAGE_PYTHON) {
    box.append(el('p', 'note', `The real Python in this page is ${PAGE_PYTHON}. Choose Python ${PAGE_PYTHON} to`
      + ' challenge this verdict here, or run tools/native-check.mjs with the installed version.'));
    return box;
  }
  const patterns = [result.pythonPattern ?? result.pattern, result.javascriptPattern ?? result.pattern];
  const start = defaultChallenge(patterns, undefined, Boolean(result.options?.ignoreCase));
  const extra = structuredStrings(patterns);
  const chars = el('input', 'challenge-chars');
  Object.assign(chars, { type: 'text', spellcheck: false, autocomplete: 'off', value: alphabetText(start.alphabet) });
  const length = el('select', 'challenge-length');
  for (let k = 1; k <= MAX_K; k++) length.append(new Option(String(k), String(k), false, k === start.k));
  const count = el('span', 'challenge-count');
  const button = el('button', 'check', 'Run the challenge');
  button.type = 'button';
  const out = el('div', 'challenge-result');
  out.setAttribute('aria-live', 'polite');
  const row = el('div', 'challenge-row');
  row.append(labelled('Characters', chars), labelled('Longest string', length), count, button);
  box.append(row, el('p', 'lab-hint', 'One character or escape per space: \\n, \\r, \\s (space), \\u{660}.'),
    out);

  let generation = 0;
  stops.push(() => { generation++; });
  const plan = () => {
    const parsed = parseAlphabet(chars.value);
    if (parsed.error) return { error: parsed.error };
    const total = stringCount(parsed.alphabet.length, Number(length.value));
    if (total > PAGE_MAX_COUNT) {
      return { error: `That is ${total.toLocaleString('en')} strings; the page runs at most `
        + `${PAGE_MAX_COUNT.toLocaleString('en')}. Use fewer characters or shorter strings.` };
    }
    return { alphabet: parsed.alphabet, k: Number(length.value), total, extra: extra.length };
  };
  const recount = () => {
    const p = plan();
    const label = p.error ? '' : `${p.total.toLocaleString('en')} + ${p.extra.toLocaleString('en')} structured`;
    count.textContent = label;
    button.disabled = Boolean(p.error);
    generation++;
    out.replaceChildren(...(p.error ? [el('p', 'note', p.error)] : []));
  };
  chars.addEventListener('input', recount);
  length.addEventListener('change', recount);
  recount();
  button.addEventListener('click', async () => {
    const p = plan();
    if (p.error) return;
    const mine = ++generation;
    const python = await withPython(hooks, out, stops);
    if (mine !== generation) return;
    if (!python) return out.replaceChildren(el('p', 'note', 'Python did not load in this page, so the'
      + ' challenge cannot run here. tools/native-check.mjs runs it on the command line.'));
    const combined = combineStrings(enumerateStrings(p.alphabet, p.k, PAGE_MAX_COUNT), extra);
    const n = combined.strings.length.toLocaleString('en');
    out.replaceChildren(el('p', 'note', `Running ${n} strings in both engines...`));
    let replies;
    try {
      replies = await runBoth(python, hooks.javascript, result, combined.strings);
    } catch (error) {
      if (mine === generation) out.replaceChildren(el('p', 'note', `Incomplete: ${error.message}.`));
      return;
    }
    if (mine !== generation) return;
    const sources = { enumerated: combined.enumerated, structured: combined.structured };
    out.replaceChildren(...challengeOutcome(replies, combined.strings, p, sources, python, hooks.javascript));
  });
  return box;
}

function labelled(text, control) {
  const label = el('label', 'lab-field');
  label.append(el('span', null, text), control);
  return label;
}

/** The tally of one challenge run, as page nodes. */
function challengeOutcome(replies, strings, plan, sources, python, javascript) {
  const { python: py, javascript: js } = replies;
  if (!py.loads || !js.loads) {
    const which = !py.loads ? python.name : javascript.name;
    return [el('p', 'challenge-verdict caught', `Caught: ${which} rejects the pattern, which the proof says loads.`)];
  }
  const tally = compareAnswers(strings, py.results, js.results);
  const table = el('dl', 'challenge-tally');
  for (const [term, value] of [
    ['Python', `${python.name}, ran`], ['JavaScript', `${javascript.name}, ran`],
    ['Strings', `${tally.checked.toLocaleString('en')} (${plan.alphabet.length} characters, up to ${plan.k} long)`],
    ['Sources', `${sources.enumerated.toLocaleString('en')} enumerated, `
      + `${sources.structured.toLocaleString('en')} structured`],
    ['Disagreements', String(tally.disagreements)],
  ]) table.append(el('dt', null, term), el('dd', null, value));
  if (tally.first) {
    const where = `on ${shown(tally.first.text)} Python ${tally.first.python ? 'matches' : 'does not match'}`
      + ` and JavaScript ${tally.first.javascript ? 'matches' : 'does not'}`;
    return [el('p', 'challenge-verdict caught', `The real engines disagree with the proof: ${where}. This is a bug`
      + ' in False Friends; please report it with the pattern.'), table];
  }
  return [el('p', 'challenge-verdict held', `The proof held: both real engines agree on all `
    + `${tally.checked.toLocaleString('en')} strings.`), table];
}

function breakBlock({ result, hooks }, stops) {
  const box = el('section', 'break-model');
  box.append(el('h3', null, 'Break the model'));
  box.append(el('p', 'lab-intro', "Swap one of Python's rules in this tool's model for JavaScript's, as if the"
    + ' model had a bug. The broken model gives its verdict, then the real engines judge it.'));
  const rule = el('select', 'break-rule');
  const rules = breakableFor(result.python);
  for (const { key } of rules) rule.append(new Option(RULE_NAMES[key] ?? key, key));
  if (rules.some((r) => r.key === 'digit')) rule.value = 'digit';
  const button = el('button', 'check', 'Break it');
  button.type = 'button';
  const restore = el('button', 'check restore', 'Restore the model');
  restore.type = 'button';
  restore.hidden = true;
  const out = el('div', 'break-result');
  out.setAttribute('aria-live', 'polite');
  const row = el('div', 'challenge-row');
  row.append(labelled('Rule to break', rule), button, restore);
  box.append(row, out);

  let generation = 0;
  let worker = null;
  const stop = () => {
    generation++;
    worker?.terminate();
    worker = null;
  };
  stops.push(stop);
  restore.addEventListener('click', () => {
    stop();
    restore.hidden = true;
    const sound = result.verdict === 'same' ? 'SAME' : 'DIFFERENT';
    out.replaceChildren(el('p', 'note', `Model restored: the answer above is the sound model's, ${sound}.`));
  });
  rule.addEventListener('change', () => {
    stop();
    out.replaceChildren();
    restore.hidden = true;
  });
  button.addEventListener('click', () => {
    stop();
    const mine = generation;
    out.replaceChildren(el('p', 'note', 'Calculating with the broken model...'));
    const own = (hooks.makeSabotageWorker ?? defaultSabotage)();
    worker = own;
    own.onmessage = async ({ data }) => {
      if (mine !== generation) return;
      own.terminate();
      worker = null;
      if (data.error) return out.replaceChildren(el('p', 'note', data.error));
      restore.hidden = false;
      const alive = () => mine === generation;
      await judgeBroken({ result, hooks, stops, out, rule: rule.value, broken: data.result, alive });
    };
    const options = {
      ...result.options,
      python: result.python,
      ...(result.javascriptPattern ? { js: result.javascriptPattern } : {}),
    };
    own.postMessage({ pattern: result.pythonPattern ?? result.pattern, options, rule: rule.value });
  });
  return box;
}

/** Shows the broken model's verdict, then lets the real engines judge it. */
async function judgeBroken({ result, hooks, stops, out, rule, broken, alive }) {
  const name = RULE_NAMES[rule] ?? rule;
  const said = broken.verdict === 'different'
    ? `DIFFERENT, on ${shown(broken.witness)}` : broken.verdict.toUpperCase();
  const head = el('p', 'break-said', `The broken model (${name} read as JavaScript's) says ${said}.`);
  if (!broken.applies) {
    const note = el('p', 'note', `This pattern does not use ${name}, so breaking it changes nothing here. `);
    const example = BREAK_EXAMPLES[rule];
    if (example) {
      const link = el('a', null, `Try it on ${example}`);
      const jsQuery = BREAK_JS[rule] ? `&js=${encodeURIComponent(BREAK_JS[rule])}` : '';
      link.href = `#p=${encodeURIComponent(example)}${jsQuery}&python=${PAGE_PYTHON}`;
      note.append(link, '.');
    }
    return out.replaceChildren(head, note);
  }
  if (broken.verdict !== 'same' && broken.verdict !== 'different') {
    return out.replaceChildren(head, el('p', 'note', broken.reason ?? 'The broken model could not decide.'));
  }
  out.replaceChildren(head);
  if (result.python !== PAGE_PYTHON) {
    return out.append(el('p', 'note', `The real Python in this page is ${PAGE_PYTHON}; choose it to let the real`
      + ' engines judge the broken model.'));
  }
  const holder = el('div');
  out.append(holder);
  const python = await withPython(hooks, holder, stops);
  if (!alive()) return;
  if (!python) return holder.replaceChildren(el('p', 'note', 'Python did not load in this page.'));
  const pyPattern = result.pythonPattern ?? result.pattern;
  const jsPattern = result.javascriptPattern ?? BREAK_JS[rule] ?? result.pattern;
  const { alphabet, k } = defaultChallenge([pyPattern, jsPattern], undefined, Boolean(result.options?.ignoreCase));
  const strings = broken.verdict === 'same'
    ? combineStrings(enumerateStrings(alphabet, k), structuredStrings([pyPattern, jsPattern])).strings
    : [broken.witness];
  holder.replaceChildren(el('p', 'note', `Running ${strings.length.toLocaleString('en')} strings in both engines...`));
  let replies;
  try {
    replies = await runBoth(python, hooks.javascript, { ...result, pythonPattern: pyPattern,
      javascriptPattern: jsPattern }, strings);
  } catch (error) {
    if (alive()) holder.replaceChildren(el('p', 'note', `Incomplete: ${error.message}.`));
    return;
  }
  if (!alive()) return;
  const view = brokenOutcome(broken, replies, strings, python, hooks.javascript);
  holder.replaceChildren(view);
  if (broken.verdict === 'same' && view.classList.contains('caught')) {
    const firstText = compareAnswers(strings, replies.python.results, replies.javascript.results).first?.text;
    const isSameAndSplits = async (candPy, candJs) => {
      if (!alive()) return false;
      const b = brokenVerdict(candPy, { ...result.options, python: result.python, js: candJs }, rule);
      if (b.verdict !== 'same') return false;
      const checkList = [...new Set([firstText, ...structuredStrings([candPy, candJs]).slice(0, 64)])];
      const both = await runBoth(python, hooks.javascript,
        { ...result, pythonPattern: candPy, javascriptPattern: candJs }, checkList);
      if (!both.python.loads || !both.javascript.loads) return false;
      const cmp = compareAnswers(checkList, both.python.results, both.javascript.results);
      return cmp.first ? { witness: cmp.first.text } : false;
    };
    const red = await reduceCounterexample(pyPattern, jsPattern, isSameAndSplits,
      { maxSteps: 40, witness: firstText });
    if (alive() && red.reducedLength < red.originalLength) {
      const pct = Math.round(red.removedShare * 100);
      const what = red.reducedJs !== undefined
        ? `${red.reduced} vs ${red.reducedJs}` : red.reduced;
      holder.append(el('p', 'note break-reduced',
        `Reduced to ${what} (${red.originalLength} -> ${red.reducedLength} chars, ${pct}% removed;`
        + ` witness ${shown(red.witness)}).`));
    }
  }
}

function brokenOutcome(broken, { python: py, javascript: js }, strings, python, javascript) {
  if (!py.loads || !js.loads) return el('p', 'note', 'A real engine rejects this pattern.');
  const tally = compareAnswers(strings, py.results, js.results);
  if (broken.verdict === 'same') {
    if (!tally.first) {
      return el('p', 'break-verdict missed', `Not caught: both real engines agree on all ${tally.checked
        .toLocaleString('en')} strings tried. The bounded challenge cannot see this mistake for this pattern;`
        + ' other characters or longer strings might.');
    }
    const { text, python: inPython } = tally.first;
    return el('p', 'break-verdict caught', `Caught: on ${shown(text)} ${python.name} ${inPython ? 'matches'
      : 'does not match'} and ${javascript.name} ${inPython ? 'does not' : 'matches'}, so SAME is wrong. The`
      + ` real engines found it among ${tally.checked.toLocaleString('en')} strings.`);
  }
  if (tally.first) {
    return el('p', 'break-verdict missed', `Not caught here: the broken model still points to a real difference,`
      + ` ${shown(broken.witness)}, through a rule that is still intact.`);
  }
  return el('p', 'break-verdict caught', `Caught: the broken model's string ${shown(broken.witness)} does not`
    + ' split the real engines.');
}
