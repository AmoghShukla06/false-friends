// "Check a whole schema": drop or choose a JSON Schema file. It is read in this
// page and never uploaded. Every regex in it is compared, worst first; clicking
// one puts it in the main box, where it is checked live in both engines.
//
// Every piece of text goes in with textContent, never as HTML.

import { showString } from '../src/format.js';
import { el } from './dom.js';
import { isCurrent } from '../src/freshness.js';

const MAX_BYTES = 20 * 1024 * 1024;
const ORDER = ['different', 'wont-load', 'error', 'not-supported', 'undecided', 'same'];
const WORDS = {
  same: 'Same', different: 'Different', 'wont-load': "Won't load",
  'not-supported': 'Not supported', undecided: 'Undecided', error: 'Error',
};

/**
 * @param {{drop: HTMLElement, input: HTMLInputElement, output: HTMLElement,
 *   python: () => string, open: (pattern: string) => void}} parts
 */
export function setUpSchemaPanel({ drop, input, output, python, open }) {
  let worker = null;
  // Each scan takes a number; anything that finishes for an older scan is dropped, so a slow file
  // read can never replace the answer for a file chosen after it.
  let generation = 0;

  const scan = async (file) => {
    const mine = ++generation;
    worker?.terminate();
    worker = null;
    output.replaceChildren(el('p', 'summary', `Reading ${file.name}...`));
    if (file.size > MAX_BYTES) {
      output.replaceChildren(el('p', 'summary', `${file.name} is larger than 20 MB, so it was not read.`));
      return;
    }
    let text;
    try {
      const bytes = await file.arrayBuffer();
      if (!isCurrent(mine, generation)) return;
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      if (!isCurrent(mine, generation)) return;
      const message = `${file.name} is not UTF-8 text, so it is not a JSON Schema this page can read.`;
      output.replaceChildren(el('p', 'summary', message));
      return;
    }
    const version = python();
    const own = new Worker(new URL('./workers/schema.js', import.meta.url), { type: 'module' });
    worker = own;
    own.onmessage = ({ data }) => {
      if (!isCurrent(mine, generation)) return own.terminate();
      if (data.progress) {
        const progress = `Comparing ${data.progress} of ${data.of} distinct patterns in ${file.name}...`;
        output.replaceChildren(el('p', 'summary', progress));
      } else if (data.error) {
        output.replaceChildren(el('p', 'summary', `${file.name}: ${data.error}`));
        own.terminate();
      } else if (data.report) {
        output.replaceChildren(...render(file.name, version, data.report, open));
        own.terminate();
      }
    };
    own.postMessage({ text, python: version });
  };

  input.addEventListener('change', () => input.files[0] && scan(input.files[0]));
  drop.addEventListener('dragover', (event) => {
    event.preventDefault();
    drop.classList.add('over');
  });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (event) => {
    event.preventDefault();
    drop.classList.remove('over');
    const file = event.dataTransfer.files[0];
    if (file) scan(file);
  });
}

function render(name, version, report, open) {
  const counts = {};
  for (const row of report.rows) counts[row.verdict] = (counts[row.verdict] ?? 0) + 1;
  const verdicts = ORDER.filter((v) => counts[v]).map((v) => `${WORDS[v]} ${counts[v]}`).join(', ');
  const regexes = `${report.patterns} regex${report.patterns === 1 ? '' : 'es'}, ${report.distinct} distinct`;
  const how = `compared as re.search in Python ${version} against new RegExp(pattern, "u").test`;
  const nodes = [el('p', 'summary', `${name}: ${regexes}, ${how}. ${verdicts || 'No patterns found.'}`)];
  for (const problem of report.problems) {
    const row = el('p', 'schema-problem');
    row.append(el('strong', 'verdict-word verdict-wont-load', 'Invalid schema '),
      `${problem.path}: ${problem.message}`);
    nodes.push(row);
  }
  if (!report.rows.length) return nodes;

  const rows = [...report.rows].sort((a, b) => ORDER.indexOf(a.verdict) - ORDER.indexOf(b.verdict));
  const head = el('tr');
  head.append(el('th', null, 'Verdict'), el('th', null, 'Pattern and where'), el('th', null, 'Shortest difference'));
  const thead = el('thead');
  thead.append(head);
  const body = el('tbody');
  for (const row of rows) body.append(resultRow(row, open, version));
  const table = el('table', 'schema-table');
  table.append(thead, body);
  const scroller = el('div', 'grid-scroll');
  scroller.append(table);
  const note = 'Calculated in this page. Click a pattern to check it above, '
    + 'where its difference is run live in real Python and JavaScript.';
  nodes.push(scroller, el('p', 'note', note));
  return nodes;
}

// One distinct regex: its verdict, the pattern as a button that loads it into
// the main box, where it is used, and the shortest difference with the fix.
function resultRow(row, open, version) {
  const tr = el('tr');
  tr.append(el('td', `verdict-word verdict-${row.verdict}`, WORDS[row.verdict] ?? row.verdict));
  const where = el('td');
  const link = el('button', 'pattern-link', row.pattern.length > 120 ? `${row.pattern.slice(0, 117)}...` : row.pattern);
  link.type = 'button';
  link.title = 'Check this pattern above, live in both engines';
  // Open the pattern with the Python version this table was calculated for, so the answer matches the row.
  link.addEventListener('click', () => open(row.pattern, version));
  const more = row.paths.length > 1 ? ` and ${row.paths.length - 1} more` : '';
  where.append(link, el('span', 'how', `${row.paths[0]}${more}`));
  const detail = el('td');
  if (row.verdict === 'different') {
    const only = ` ${row.matchedBy === 'python' ? 'Python' : 'JavaScript'} only`;
    detail.append(el('code', null, showString(row.witness)), only);
    if (row.fix) detail.append(el('span', 'how', `Portable: ${row.fix}`));
  } else if (row.verdict === 'wont-load') {
    const side = row.pythonLoads ? 'Python only' : row.javascriptLoads ? 'JavaScript only' : 'neither';
    detail.append(`Loads in ${side}`);
  } else if (row.verdict !== 'same') {
    detail.append(row.reason ?? row.feature ?? '');
  }
  tr.append(where, detail);
  return tr;
}
