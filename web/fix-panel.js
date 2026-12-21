// The portable version of a DIFFERENT pattern: before and after with the changed
// parts marked, the two proofs, the shortest strings Python stops or starts
// matching, and buttons that copy it as JSON, JavaScript or a Python string. Under it, a box to
// check a portable version you wrote yourself (candidate-box.js).

import { nonDefault } from '../src/options.js';
import { escapeChar, copyFormats } from '../src/format.js';
import { cellsFor, namesLine } from './characters.js';
import { el } from './dom.js';
import { candidateBox } from './candidate-box.js';
import { appliesTo } from './keep-tests.js';
import { keepTestsPanel } from './keep-tests-panel.js';

export function fixSection(result, names, getPython) {
  const section = el('section', 'fix');
  section.append(el('h3', null, 'Portable version'));
  const { fix } = result;
  if (!fix) {
    section.append(el('p', null, `None is offered. ${result.noFix ?? ''}`.trim()));
    if (result.javascriptLoads) section.append(candidateBox(result, getPython));
    return section;
  }
  const py = `Python ${result.python}`;
  const intro = `The same pattern with JavaScript's meaning, written so that ${py} reads it the same way.`;
  section.append(el('p', 'fix-intro', intro));

  const pair = el('dl', 'before-after');
  pair.append(el('dt', null, 'Before'), highlighted(result.pattern, fix.changes.map((c) => [c.start, c.end])));
  pair.append(el('dt', null, 'After'), highlighted(fix.pattern, fix.changes.map((c) => [c.newStart, c.newEnd])));
  section.append(pair);

  const proof = `Proved over every string: ${py} and JavaScript agree on it, `
    + 'and JavaScript matches exactly what it matched before.';
  section.append(el('p', 'proof', proof));
  const changes = [[fix.pythonStops, `${py} stops matching`], [fix.pythonStarts, `${py} starts matching`]];
  for (const [text, words] of changes) {
    if (typeof text !== 'string') continue;
    const line = el('div', 'change');
    line.append(el('span', 'row-label', `${words}, shortest example:`), cellsFor(text, names?.get(text) ?? null));
    const named = namesLine(text, names?.get(text) ?? null);
    if (named) line.append(named);
    section.append(line);
  }

  const copies = el('dl', 'copies');
  const formats = copyFormats(fix.pattern, result.options);
  for (const [key, label] of [['json', 'JSON'], ['javascript', 'JavaScript'], ['python', 'Python']]) {
    const value = el('dd', null);
    const code = el('code', null, formats[key]);
    const button = el('button', 'copy', `Copy ${label}`);
    button.type = 'button';
    button.addEventListener('click', () => copy(formats[key], button, label, code));
    value.append(code, button);
    copies.append(el('dt', null, label), value);
  }
  section.append(copies);
  if (nonDefault(result.options)) {
    const note = 'The JSON copy contains only the regex text. Use the selected options wherever you run it.';
    section.append(el('p', 'note', note));
  }

  const live = result.live?.fix;
  if (live) {
    section.append(el('p', 'live-line', live.python
      ? `Confirmed live on ${live.checked} strings: both engines agree, and JavaScript answers as before.`
      : `Checked live in JavaScript on ${live.checked} strings; Python is still to come.`));
  }
  section.append(candidateBox(result, getPython));
  // The real SchemaStore edit: which three inputs to keep as regression tests (keep-tests-panel.js).
  if (appliesTo(result) && !nonDefault(result.options)) section.append(keepTestsPanel());
  return section;
}

/** A pattern with the given [start, end) spans marked; unusual characters escaped. */
function highlighted(pattern, spans) {
  const dd = el('dd', null);
  const code = el('code', null);
  let at = 0;
  let plain = '';
  const flush = () => {
    if (plain) code.append(plain);
    plain = '';
  };
  const shown = (text) => Array.from(text, (c) => (/^[\x20-\x7e]$/.test(c) ? c : escapeChar(c))).join('');
  for (const [start, end] of spans) {
    plain += shown(pattern.slice(at, start));
    flush();
    code.append(el('mark', null, shown(pattern.slice(start, end))));
    at = end;
  }
  plain += shown(pattern.slice(at));
  flush();
  dd.append(code);
  return dd;
}

/** Copies text, falling back to a selection the reader can copy by hand. */
export async function copy(text, button, label, code) {
  let copied = false;
  try {
    await navigator.clipboard.writeText(text);
    copied = true;
  } catch {
    // Some browsers refuse the clipboard API: copy from a hidden selection instead.
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.className = 'offscreen';
    document.body.append(area);
    area.select();
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    area.remove();
  }
  if (!copied) {
    // Last resort: select the text on the page, ready for the keyboard.
    const range = document.createRange();
    range.selectNodeContents(code);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  }
  button.textContent = copied ? 'Copied' : 'Selected: copy with Ctrl+C or Cmd+C';
  setTimeout(() => {
    button.textContent = `Copy ${label}`;
  }, 2500);
}
