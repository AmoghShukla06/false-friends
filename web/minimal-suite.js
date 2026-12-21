// The smallest set of test inputs that tells a set of behaviours apart.
//
// Each behaviour is a column (a regex in one engine, say) and each input a row of its answers:
// true (accepts), false (rejects) or null (unknown: not checked, timed out, failed). An input tells
// two behaviours apart only when both answers are known and differ; an unknown answer is never read
// as a rejection. Pairs that no input tells apart are returned as unresolved, never as "the same".
//
// Pure: no DOM, no engines, no clock. With c columns there are c(c-1)/2 pairs, so the search keeps one
// shortest list of rows for each set of pairs told apart, at most 2^15 sets for six columns.

export const MAX_ROWS = 24;
export const MAX_COLUMNS = 6;

/** Every unordered pair of column indexes, in a fixed order: [0,1], [0,2], ..., [c-2,c-1]. */
export function columnPairs(columns) {
  const pairs = [];
  for (let a = 0; a < columns; a++) for (let b = a + 1; b < columns; b++) pairs.push([a, b]);
  return pairs;
}

/** A bit for every pair this row tells apart: both answers known and different. */
function separates(row, pairs) {
  let mask = 0;
  pairs.forEach(([a, b], bit) => {
    if (typeof row[a] === 'boolean' && typeof row[b] === 'boolean' && row[a] !== row[b]) mask |= 1 << bit;
  });
  return mask;
}

/**
 * The fewest rows that tell apart every pair any row tells apart, the first such list in row order.
 * @param {Array<Array<boolean|null>>} answers answers[row][column]
 * @returns {{status: 'ok', rows: number[], unresolved: Array<[number, number]>}
 *   | {status: 'too-large', reason: string}}
 */
export function smallestSuite(answers) {
  const columns = answers[0]?.length ?? 0;
  if (answers.length > MAX_ROWS) return { status: 'too-large', reason: `more than ${MAX_ROWS} inputs` };
  if (columns > MAX_COLUMNS) return { status: 'too-large', reason: `more than ${MAX_COLUMNS} behaviours` };
  if (answers.some((row) => row.length !== columns)) throw new Error('every input needs one answer per behaviour');
  const pairs = columnPairs(columns);
  const masks = answers.map((row) => separates(row, pairs));
  const reachable = masks.reduce((all, mask) => all | mask, 0);
  // best.get(m) is a shortest list of rows, among the rows seen so far, whose union of masks is m.
  // A new row either is left out or is added once to a list that did not use it: both cases are tried.
  const best = new Map([[0, []]]);
  masks.forEach((mask, row) => {
    if (mask === 0) return;
    for (const [covered, rows] of [...best]) {
      const next = covered | mask;
      const known = best.get(next);
      if (!known || known.length > rows.length + 1) best.set(next, [...rows, row]);
    }
  });
  const unresolved = pairs.filter((_, bit) => (reachable & (1 << bit)) === 0);
  return { status: 'ok', rows: best.get(reachable), unresolved };
}

/** The pairs of columns that the given rows leave untold, though some row of `answers` tells them apart. */
export function confusedPairs(answers, rows) {
  const columns = answers[0]?.length ?? 0;
  const pairs = columnPairs(columns);
  const all = answers.reduce((mask, row) => mask | separates(row, pairs), 0);
  const kept = rows.reduce((mask, row) => mask | separates(answers[row], pairs), 0);
  return pairs.filter((_, bit) => (all & (1 << bit)) !== 0 && (kept & (1 << bit)) === 0);
}
