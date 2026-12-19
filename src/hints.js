// Notes about input that is probably not what the user meant.
//
// The tool always compares the pattern exactly as given; these notes only point
// out the likely mistake, so an ambiguous input never silently changes meaning.

const LITERAL = /^\/(.*)\/([dgimsuvy]*)$/s;

/** @returns {string[]} */
export function hintsFor(pattern) {
  if (typeof pattern !== 'string') return [];
  const notes = [];
  if (pattern === '') notes.push('The pattern is empty. An empty pattern matches every string, in both languages.');
  else if (pattern.trim() === '') notes.push('The pattern is only spaces. Spaces are matched literally.');

  const literal = LITERAL.exec(pattern);
  if (literal && pattern.length > 2) {
    const flags = literal[2] ? ` The flags "${literal[2]}" are ignored when typed this way.` : '';
    const question = `This looks like a JavaScript regex literal. Did you mean ${literal[1]} without the slashes?`;
    notes.push(`${question} It was compared exactly as typed.${flags}`);
  }
  if (/\r?\n$/.test(pattern) && pattern.trim() !== '') {
    notes.push('The pattern ends with a newline, which counts as part of the pattern. '
      + 'Remove it if it came from copying.');
  }
  if (pattern.includes('(?P<')) {
    notes.push('Python writes named groups as (?P<name>...), JavaScript as (?<name>...). '
      + 'Remove the names to compare the rest.');
  } else if (/\(\?<[^=!]/.test(pattern)) {
    notes.push('JavaScript writes named groups as (?<name>...), Python as (?P<name>...). '
      + 'Remove the names to compare the rest.');
  }
  return notes;
}
