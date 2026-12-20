// "Hunt a real-world regex": one click loads a regex from a real public JSON Schema in the SchemaStore
// census (docs/census.json, made by tools/census.mjs), then the page calculates and runs it live like
// any other pattern. The answer starts with where the regex came from, and only while the box still
// holds that regex.

import { el } from './dom.js';

const CENSUS = new URL('../docs/census.json', import.meta.url);
const CAUSES = {
  dollar: '$ also matches before a final newline', digit: '\\d covers every script', word: '\\w covers every script',
  space: '\\s covers different spaces', dot: '. and line breaks', boundary: '\\b follows \\w',
};
const FILTERS = {
  all: () => true,
  other: (row) => row.causes.some((cause) => cause !== 'dollar'),
  newline: (row) => row.causes.length === 1 && row.causes[0] === 'dollar',
};

let census = null;
let picked = null;

async function loadCensus() {
  census ??= fetch(CENSUS).then((response) => {
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  });
  try {
    return await census;
  } catch (error) {
    census = null;
    throw error;
  }
}

/** The SchemaStore file at the census commit, on GitHub. */
export function sourceLink(commit, file) {
  return `https://github.com/SchemaStore/schemastore/blob/${commit}/src/schemas/json/${encodeURIComponent(file)}`;
}

/**
 * Wires the hunt controls. open(pattern, version) puts a pattern in the box, as the schema panel does.
 * random() may be replaced by tests.
 */
export function setUpHunt({ button, filter, status, open, random = Math.random }) {
  button.addEventListener('click', async () => {
    status.textContent = 'Loading the census of 1,048 SchemaStore schemas...';
    let data;
    try {
      data = await loadCensus();
    } catch (error) {
      status.textContent = `The census could not be loaded (${error.message}).`;
      return;
    }
    const different = data.rows.filter((row) => row.verdict === 'different');
    const matching = different.filter(FILTERS[filter.value] ?? FILTERS.all);
    // Never the same regex twice in a row, unless it is the only one.
    const fresh = matching.filter((row) => row.pattern !== picked?.pattern);
    const pool = fresh.length > 0 ? fresh : matching;
    const row = pool[Math.floor(random() * pool.length)];
    picked = { ...row, commit: data.commit };
    const count = (n) => n.toLocaleString('en');
    status.textContent = `${count(data.verdicts.different)} of ${count(data.regexes.distinct)}`
      + ` distinct regexes in ${data.files.read.toLocaleString('en')} SchemaStore schemas differ between`
      + ` Python ${data.python} and JavaScript. This one is from the ${matching.length.toLocaleString('en')} that`
      + ' match the filter; its answer is below.';
    open(row.pattern, data.python);
  });
}

/** The answer's first line for a hunted regex, or null when the box holds something else. */
export function huntSource(pattern) {
  if (!picked || picked.pattern !== pattern) return null;
  const box = el('p', 'hunt-source');
  const link = el('a', null, picked.first.file);
  link.href = sourceLink(picked.commit, picked.first.file);
  link.rel = 'noopener';
  const uses = picked.uses === 1 ? 'once' : `${picked.uses} times`;
  const causes = picked.causes.map((cause) => CAUSES[cause] ?? cause).join('; ');
  box.append(el('strong', null, 'Found in the wild: '), link, ` at ${picked.first.path}, used ${uses} in the`
    + ` census. Census cause: ${causes}. Calculated again and run live below.`);
  return box;
}
