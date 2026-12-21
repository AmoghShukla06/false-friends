// "Which tests to keep": under the real SchemaStore edit, a table of the four behaviours and the three
// inputs that tell them apart. Removing an input names the two behaviours that can no longer be told
// apart; restoring it separates them again. The JavaScript answers are run in this browser before the
// table is shown; if one disagrees with the pinned answer, the table and its exports are withdrawn.

import { el } from './dom.js';
import { copy } from './fix-panel.js';
import { confusedPairs, smallestSuite } from './minimal-suite.js';
import { BEHAVIOURS, INPUTS, CONTROL, JS_PATTERNS, javascriptTests, pythonTests } from './keep-tests.js';

let built = null;

export function resetKeepTestsPanel() {
  built = null;
}

/** The panel, built once and reused across redraws, so removed inputs stay removed. */
export function keepTestsPanel() {
  built ??= build();
  return built;
}

/** Each JavaScript-run behaviour, re-run here; the list of mismatches with the pinned answers. */
function liveMismatches() {
  const wrong = [];
  for (const input of [...INPUTS, CONTROL]) {
    BEHAVIOURS.forEach((behaviour, column) => {
      const pattern = JS_PATTERNS[behaviour.id];
      if (pattern === undefined) return;
      const answer = new RegExp(pattern, 'u').test(input.text);
      if (answer !== input.answers[column]) wrong.push(`${input.name}, ${behaviour.name}`);
    });
  }
  return wrong;
}

function build() {
  const box = el('section', 'keep-tests');
  box.setAttribute('aria-labelledby', 'keep-tests-title');
  const title = el('h4', null, 'Which tests to keep');
  title.id = 'keep-tests-title';
  box.append(title);
  const wrong = liveMismatches();
  if (wrong.length) {
    const where = wrong[0];
    box.append(el('p', 'note', `Withdrawn: this browser's JavaScript disagrees with the pinned answer on ${where}.`));
    return box;
  }
  box.append(el('p', 'keep-intro', 'Four behaviours were in play in this edit. Three inputs tell every pair'
    + ' apart, and no two inputs can. Remove one to see which two behaviours you could no longer tell apart.'));
  const answers = INPUTS.map((input) => input.answers);
  const suite = smallestSuite(answers);
  const kept = new Set(suite.rows);
  const status = el('p', 'keep-status');
  status.setAttribute('aria-live', 'polite');
  const table = el('table', 'keep-table');
  const head = el('tr');
  head.append(el('th', null, 'Input'));
  for (const behaviour of BEHAVIOURS) head.append(el('th', null, behaviour.name));
  head.append(el('th', null, ''));
  const thead = el('thead');
  thead.append(head);
  const body = el('tbody');
  const redraw = () => {
    const pairs = confusedPairs(answers, [...kept]);
    status.textContent = pairs.length === 0
      ? `All ${BEHAVIOURS.length} behaviours told apart by ${kept.size} inputs.`
      : pairs.map(([a, b]) => `Not told apart: ${BEHAVIOURS[a].name} and ${BEHAVIOURS[b].name}.`).join(' ');
    status.classList.toggle('confused', pairs.length > 0);
  };
  INPUTS.forEach((input, row) => body.append(inputRow(input, row, kept, redraw)));
  body.append(inputRow(CONTROL, -1, kept, redraw));
  table.append(thead, body);
  box.append(table, status, el('p', 'keep-source', 'JavaScript answers: run in this browser just now. Python'
    + ' answers: recorded from CPython 3.14. The minimum is proved over every string in the test suite.'));
  box.append(why(), exports());
  redraw();
  return box;
}

// One row: the input, each behaviour's answer in words, and a Remove/Restore button (none for the control).
function inputRow(input, row, kept, redraw) {
  const tr = el('tr', row < 0 ? 'control' : null);
  tr.append(el('th', null, input.name));
  for (const answer of input.answers) {
    const word = answer ? 'accepts' : 'rejects';
    tr.append(el('td', word, word));
  }
  const cell = el('td');
  if (row >= 0) {
    const button = el('button', 'check', 'Remove');
    button.type = 'button';
    button.setAttribute('aria-pressed', 'false');
    button.addEventListener('click', () => {
      const removing = kept.has(row);
      if (removing) kept.delete(row);
      else kept.add(row);
      tr.classList.toggle('removed', removing);
      button.textContent = removing ? 'Restore' : 'Remove';
      button.setAttribute('aria-pressed', String(removing));
      button.setAttribute('aria-label', `${removing ? 'Restore' : 'Remove'} ${input.name}`);
      redraw();
    });
    button.setAttribute('aria-label', `Remove ${input.name}`);
    cell.append(button);
  } else {
    cell.textContent = 'control';
  }
  tr.append(cell);
  return tr;
}

function why() {
  const details = el('details', 'keep-why');
  details.append(el('summary', null, 'Why three is the minimum'));
  const steps = [
    'Each pattern searches for one character from a set, so a string is accepted exactly when one of its'
      + ' characters is: its answers are the OR of its characters\' answers, and the empty string is rejected.',
    'Read from the real engines on all 1,112,064 Unicode scalars, the characters give six answer patterns;'
      + ' OR-ing any of them gives no new one, so no string of any length does either.',
    'No two of those patterns tell all four behaviours apart; three do. The test suite checks every pair'
      + ' and every triple, and that each input here is needed.',
  ];
  const list = el('ol');
  for (const step of steps) list.append(el('li', null, step));
  details.append(list, el('p', 'note', 'This minimum holds for these four patterns only; it is not a general'
    + ' claim about other regexes.'));
  return details;
}

function exports() {
  const row = el('div', 'keep-export');
  const code = el('pre', 'keep-code');
  for (const [label, text] of [['Copy JavaScript tests', javascriptTests()], ['Copy Python tests', pythonTests()]]) {
    const button = el('button', 'check', label);
    button.type = 'button';
    button.addEventListener('click', () => {
      code.textContent = text;
      copy(text, button, label, code);
    });
    row.append(button);
  }
  row.append(el('span', 'note', 'Exports include all three inputs and the control. The proved repair passes '
    + 'in both engines. The original JavaScript rule also passes.'));
  const wrap = el('div');
  wrap.append(row, code);
  return wrap;
}
