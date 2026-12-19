// The "Every runtime" panel: one column per runtime (JavaScript, then each
// Python), one row per test input, from src/runtimes.js. Each row can be
// switched off, and the panel then names the pairs of runtimes that no remaining
// row tells apart. That is what "fewest" means, made visible.
//
// Every piece of text goes in with textContent, never as HTML.

import { showString } from '../src/format.js';
import { pairBits } from '../src/runtimes.js';
import { evidenceFiles } from '../src/evidence.js';
import { cellsFor, namesLine } from './characters.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const SHORT = (runtime) => (runtime.id === 'javascript' ? 'JS' : runtime.id);

/**
 * @param {object} report the result of runtimeMap
 * @param {{answers: Map<number, boolean[]>, names: Map<string, string[]>, live: Set<number>}} live
 *   answers: for a behaviour index, the real answer per runtime column (null if
 *   not run); live: the columns that were run live in this page.
 */
export function runtimesPanel(report, live = { answers: new Map(), names: new Map(), live: new Set() }) {
  const section = el('section', 'runtimes');
  section.append(el('h3', null, 'Every runtime'));
  const { runtimes, behaviours, tests, pairs } = report;

  if (report.status !== 'complete' && report.status !== 'partial') {
    const why = { 'wont-load': 'One of the runtimes does not load this pattern', 'not-supported': 'This pattern uses a feature the comparison does not cover', undecided: 'The comparison stopped', error: 'The two ways of comparing runtimes disagree, so no grid is shown' }[report.status] ?? 'No grid';
    section.append(el('p', 'summary', `${why}${report.reason ? `: ${report.reason}` : ''}.`));
    return section;
  }

  const differing = pairs.filter((p) => p.differ === true);
  if (differing.length === 0 && report.status === 'complete') {
    section.append(el('p', 'summary', `All ${runtimes.length} runtimes give the same answer for every string. Proved by walking all of them together.`));
    section.append(downloads(report));
    return section;
  }
  const countWord = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  section.append(el('p', 'summary', report.fewest
    ? `${countWord(tests.length, 'input')} tell apart every pair of runtimes that can disagree on this pattern: ${differing.length} of ${pairs.length} pairs. No fewer can do it. Switch one off to see which pairs it alone tells apart.`
    : `The walk stopped (${report.reason}), so this list may be incomplete, and it is not claimed to be the fewest.`));

  const table = el('table', 'runtime-grid');
  const head = el('tr');
  head.append(el('th', null, 'Keep'), el('th', null, 'Input'));
  for (const runtime of runtimes) head.append(el('th', 'runtime', SHORT(runtime)));
  const thead = el('thead');
  thead.append(head);
  const body = el('tbody');
  const kept = new Set(tests);
  const message = el('p', 'hidden-pairs');

  const update = () => {
    const covered = [...kept].reduce((bits, i) => bits | pairBits(runtimes.length, behaviours[i].answers), 0);
    const lost = [];
    let index = 0;
    for (let a = 0; a < runtimes.length; a++) {
      for (let b = a + 1; b < runtimes.length; b++, index++) {
        const pair = pairs.find((p) => p.a === a && p.b === b);
        if (pair?.differ && !(covered & (1 << index))) lost.push(`${SHORT(runtimes[a])} and ${SHORT(runtimes[b])}`);
      }
    }
    message.textContent = lost.length
      ? `Without the switched-off ${kept.size === tests.length - 1 ? 'input' : 'inputs'}, these pairs look the same, though they are not: ${lost.join(', ')}.`
      : `These inputs tell apart every pair of runtimes that differ (${differing.length} of ${pairs.length} pairs).`;
  };

  tests.forEach((i) => {
    const behaviour = behaviours[i];
    const tr = el('tr');
    const keep = el('input');
    keep.type = 'checkbox';
    keep.checked = true;
    keep.setAttribute('aria-label', `Keep the input ${showString(behaviour.witness)}`);
    keep.addEventListener('change', () => {
      if (keep.checked) kept.add(i);
      else kept.delete(i);
      tr.classList.toggle('off', !keep.checked);
      update();
    });
    const keepCell = el('td', 'keep');
    keepCell.append(keep);
    const input = el('td', 'string');
    const names = live.names.get(behaviour.witness) ?? null;
    input.append(cellsFor(behaviour.witness, names));
    const line = namesLine(behaviour.witness, names);
    if (line) input.append(line);
    tr.append(keepCell, input);
    behaviour.answers.forEach((answer, column) => {
      const real = live.answers.get(i)?.[column];
      const td = el('td', answer ? 'answer matches' : 'answer no-match');
      td.append(el('span', 'word', answer ? 'matches' : 'no match'));
      td.append(el('span', 'how', real === undefined || real === null ? 'calculated' : real === answer ? 'confirmed live' : 'LIVE DISAGREES'));
      tr.append(td);
    });
    body.append(tr);
  });
  table.append(thead, body);
  // Seven columns are wider than a phone: the grid scrolls on its own, not the page.
  const scroller = el('div', 'grid-scroll');
  scroller.append(table);
  section.append(scroller, message);
  update();

  const same = pairs.filter((p) => p.differ === false).map((p) => `${SHORT(runtimes[p.a])} and ${SHORT(runtimes[p.b])}`);
  if (same.length) section.append(el('p', 'note', `Same answer for every string: ${same.join(', ')}.`));
  section.append(downloads(report));
  const all = el('details', 'all-behaviours');
  all.append(el('summary', null, `All ${behaviours.length} behaviours, with the shortest string for each`));
  const list = el('ul');
  for (const b of behaviours) {
    const item = el('li');
    item.append(el('code', null, b.answers.map((a, k) => `${SHORT(runtimes[k])} ${a ? 'yes' : 'no'}`).join(', ')), ' ', el('span', 'how', showString(b.witness)));
    list.append(item);
  }
  all.append(list);
  section.append(all);
  section.append(el('p', 'note', `Columns: ${runtimes.map((r) => r.label).join(', ')}. JavaScript and Python 3.14 run live in this page; the other Pythons are calculated from character tables made by that version of Python.`));
  return section;
}

// The same three files as the command line's --tests, made in this page.
function downloads(report) {
  const box = el('div', 'downloads');
  box.append(el('span', null, 'Take these inputs as tests: '));
  const names = [['evidence.json', 'application/json'], ['test_regex.py', 'text/x-python'], ['regex.test.mjs', 'text/javascript']];
  const files = evidenceFiles(report);
  for (const [name, type] of names) {
    const button = el('button', 'copy download', name);
    button.type = 'button';
    button.addEventListener('click', async () => {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([(await files)[name]], { type }));
      link.download = name;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });
    box.append(button, ' ');
  }
  box.append(el('p', 'note', 'Check evidence.json in the real runtimes, with nothing from this project but one file: node tools/replay.mjs evidence.json'));
  return box;
}
