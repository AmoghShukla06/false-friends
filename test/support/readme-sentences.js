// The README sentences that quote evidence records, built from the records
// themselves; test/readme.test.js checks that README.md contains each one.

const fmt = (n) => n.toLocaleString('en');

/** "32 of 32 planted bugs caught by the tests" from docs/mutants.json. */
export function mutantsSentence(m) {
  return `${m.counts.detected} of ${m.counts.total} planted bugs caught by the tests`;
}

/** The share of src/ the tests run, from docs/coverage.json. */
export function coverageSentence(c) {
  return `The tests run ${c.lines}% of the lines, ${c.branches}% of the branches and ${c.functions}% of the`
    + ' functions in `src/`';
}

/** The SchemaStore history paragraph, from docs/history.json. */
export function historySentence(h) {
  const first = h.broke[0];
  return `**Every one of the ${fmt(h.commits)} SchemaStore commits that changed a schema, ${h.from} to ${h.to},`
    + ` read with \`--diff-schema\`'s four-machine walk: ${h.broke.length} edits turned a regex that meant the same`
    + ` in Python ${h.python} and JavaScript into a false friend (the first, \`${first.commit.slice(0, 7)}\` in`
    + ` ${first.date.slice(0, 4)}, was ${first.file}'s \`${first.path.split('/').at(-2)}\` rule) and`
    + ` ${h.fixed.length} turned one back; ${h.edits.newDisagreement} of ${h.edits.total} regex edits added a string`
    + ` the two languages disagree on. All ${fmt(h.live.strings)} strings shown were run in Node and CPython:`
    + ` ${fmt(h.live.agreed)} agreed, ${h.live.contradicted} contradicted.**`;
}
