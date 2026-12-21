// The answer for one pattern on the page: the pattern as typed, the verdict, and
// its evidence. For DIFFERENT, a table of the strings that split the languages,
// each with what both languages do, why, and whether the real engines confirmed
// it; then the portable version (web/fix-panel.js).

import { RULES, whyOf } from '../src/dialects.js';
import { showString, provedText } from '../src/format.js';
import { cellsFor, namesLine } from './characters.js';
import { fixSection } from './fix-panel.js';
import { el } from './dom.js';

export const VERDICT_WORDS = {
  same: 'Same',
  different: 'Different',
  'wont-load': "Won't load",
  'not-supported': 'Not supported',
  undecided: 'Undecided',
  error: 'Error: no verdict',
};

// Refused for good. Any other feature that is not supported could be added, so
// for those the page says "yet".
const NEVER = new Set(['backreferences']);

/** The answer for one pattern, as an article: the pattern, the verdict, and its evidence. */
export function verdictEntry(result, names = null, getPython) {
  const entry = el('article', `entry verdict-${result.verdict}`);
  if (result.pair) {
    const both = el('div', 'pair-heads');
    both.append(el('span', 'lang python', 'Python'), headword(result.pythonPattern));
    both.append(el('span', 'lang javascript', 'JavaScript'), headword(result.javascriptPattern));
    entry.append(both);
  } else {
    entry.append(headword(result.pattern));
  }
  entry.append(el('p', 'verdict', VERDICT_WORDS[result.verdict]));
  entry.append(...VERDICTS[result.verdict](result, `Python ${result.python}`, names, getPython));
  for (const note of [...(result.notes ?? []), ...(result.live?.notes ?? [])]) entry.append(el('p', 'note', note));
  entry.append(liveLine(result));
  return entry;
}

// For each verdict, the elements that explain it.
const VERDICTS = {
  same(result, py) {
    const states = result.states?.toLocaleString('en');
    const nodes = [
      el('p', 'summary', `${py} and JavaScript accept exactly the same strings.`),
      el('p', 'proof', result.proof === 'identical-reading'
        ? 'Proof: both languages read every part of this pattern identically.'
        : `Proof: every string was covered by walking both matching machines side by side (${states} pairs of states), `
          + 'and no pair splits them.'),
    ];
    if (provedText(result)) nodes.push(el('p', 'proof', provedText(result)));
    return nodes;
  },
  different(result, py, names, getPython) {
    const [winner, loser] = result.matchedBy === 'python' ? [py, 'JavaScript'] : ['JavaScript', py];
    const summary = `${winner} matches a string that ${loser} doesn't. No shorter string splits them.`;
    const nodes = [el('p', 'summary', summary)];
    if (provedText(result)) nodes.push(el('p', 'proof', provedText(result)));
    nodes.push(stringsTable(result, names));
    if (!result.pair) nodes.push(fixSection(result, names, getPython));
    return nodes;
  },
  'wont-load'(result, py) {
    const pythonSide = result.pythonLoads === null ? 'may or may not load it: not checked live yet.' : 'loads it.';
    const who = result.pythonLoads === false && result.javascriptLoads === false
      ? 'Neither language loads this pattern.'
      : result.javascriptLoads === false
        ? `JavaScript rejects this pattern. ${py} ${pythonSide}`
        : `${py} rejects this pattern. JavaScript loads it.`;
    const errors = el('dl', 'errors');
    if (result.pythonError) errors.append(el('dt', 'lang python', py), el('dd', null, result.pythonError));
    if (result.javascriptError) {
      errors.append(el('dt', 'lang javascript', 'JavaScript'), el('dd', null, result.javascriptError));
    }
    return [el('p', 'summary', who), errors];
  },
  'not-supported'(result) {
    const how = NEVER.has(result.feature) ? 'does not compare' : "can't compare yet";
    const text = `This pattern uses ${result.feature}, which False Friends ${how}.`;
    return [el('p', 'summary', `${text} Rather than guess, it gives no verdict.`)];
  },
  undecided(result) {
    const nodes = [el('p', 'summary', `The calculation stopped: ${result.reason}.`)];
    if (result.checkedLength >= 0) {
      const checked = `Every string up to ${result.checkedLength} characters long gets the same answer in both.`;
      nodes.push(el('p', 'proof', checked));
    }
    return nodes;
  },
  error(result) {
    return [el('p', 'summary', result.error)];
  },
};

function headword(pattern) {
  const head = el('h2', 'headword');
  const chars = Array.from(pattern);
  const code = el('code', null);
  // Show printable ASCII as typed; anything else escaped, so nothing hides.
  const shown = /^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/.test(pattern) ? pattern : showString(pattern);
  if (chars.length > 160) {
    code.textContent = Array.from(shown).slice(0, 120).join('') + '...';
    const more = el('button', 'more', `Show all ${chars.length.toLocaleString('en')} characters`);
    more.type = 'button';
    more.addEventListener('click', () => {
      code.textContent = shown;
      more.remove();
    });
    head.append(code, more);
  } else {
    code.textContent = shown || '(empty pattern)';
    head.append(code);
  }
  return head;
}

/** The strings to show for a DIFFERENT verdict, in order, with what each language does. */
export function rowsOf(result) {
  const rows = [];
  const [first, ...rest] = result.causes ?? [];
  const shortest = ({ witness, matchedBy }, label, cause) => ({
    text: witness, python: matchedBy === 'python', javascript: matchedBy === 'javascript', label, cause,
  });
  rows.push(shortest(result, 'Shortest string that splits them', first));
  if (result.otherWay) rows.push(shortest(result.otherWay, 'Shortest the other way round'));
  for (const cause of rest) {
    const { witness: text, python, javascript } = cause;
    rows.push({ text, python, javascript, label: 'Another cause', cause });
  }
  return rows;
}

function stringsTable(result, names) {
  const py = `Python ${result.python}`;
  const table = el('table', 'strings');
  const head = el('tr');
  head.append(el('th', null, 'String'), el('th', 'lang python', py), el('th', 'lang javascript', 'JavaScript'));
  const thead = el('thead');
  thead.append(head);
  table.append(thead);
  const body = el('tbody');
  const live = result.live?.strings ?? [];
  rowsOf(result).forEach((row, k) => {
    const tr = el('tr');
    const first = el('td', 'string');
    const rowNames = names?.get(row.text) ?? null;
    first.append(el('span', 'row-label', row.label), cellsFor(row.text, rowNames));
    const line = namesLine(row.text, rowNames);
    if (line) first.append(line);
    tr.append(first, answerCell(row.python, live[k]?.python), answerCell(row.javascript, live[k]?.javascript));
    body.append(tr);
    if (row.cause) {
      const why = el('tr', 'why');
      const td = el('td', null);
      td.colSpan = 3;
      if (row.cause.rules.length) {
        for (const rule of row.cause.rules) {
          td.append(`${whyOf(rule, result.options)} `, docsLink(RULES[rule].docs), ' ');
        }
      } else {
        td.textContent = 'Several rules together cause this; no single rule or pair explains it.';
      }
      why.append(td);
      body.append(why);
    }
  });
  table.append(body);
  return table;
}

function answerCell(calculated, live) {
  const td = el('td', calculated ? 'answer matches' : 'answer no-match');
  td.append(el('span', 'word', calculated ? 'matches' : 'no match'));
  td.append(el('span', 'how', live === undefined ? 'calculated' : 'confirmed live'));
  return td;
}

function liveLine(result) {
  const line = el('p', 'live-line');
  const live = result.live;
  if (!live) {
    line.textContent = 'Checking in the real engines...';
    return line;
  }
  const parts = [];
  if (result.verdict === 'same' && live.checked) {
    parts.push(live.samplesAgree
      ? `${live.checked} strings built from the pattern give the same answer in ${live.python} and ${live.javascript}.`
      : `${live.checked} strings built from the pattern were checked in ${live.javascript}; Python is still to come.`);
  } else if (live.python || live.javascript) {
    parts.push(`Checked live in ${[live.javascript, live.python].filter(Boolean).join(' and ')}.`);
  }
  line.textContent = parts.join(' ');
  return line;
}

function docsLink(url) {
  const link = el('a', 'docs', url.includes('tc39.es') ? 'ECMAScript specification' : 'Python documentation');
  link.href = url;
  link.rel = 'noopener';
  return link;
}
