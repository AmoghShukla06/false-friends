// Options shared by the parser, both real engines and the public entry points:
// the flags (case, multi-line, dot-all, ASCII, legacy JavaScript syntax) and the
// Python operation (search, match or fullmatch).

const FLAGS = ['ignoreCase', 'multiline', 'dotAll', 'ascii', 'legacy'];
const MODES = ['search', 'match', 'fullmatch'];

/**
 * Every flag present, and the Python operation.
 * @typedef {{ignoreCase: boolean, multiline: boolean, dotAll: boolean, ascii: boolean, legacy: boolean,
 *   mode: 'search' | 'match' | 'fullmatch'}} Config
 */
/**
 * What a caller may pass: any of the flags, and whatever else it carries along.
 * @typedef {Partial<Config> & Record<string, any>} Options
 */

/**
 * Every option present, as a boolean, with search as the default operation.
 * @param {Options} [options]
 * @returns {Config}
 */
export function normalizeOptions(options = {}) {
  const mode = options.mode ?? 'search';
  if (!MODES.includes(mode)) throw new RangeError('Python mode must be search, match or fullmatch');
  const flags = Object.fromEntries(FLAGS.map((name) => [name, Boolean(options[name])]));
  return /** @type {Config} */ ({ ...flags, mode });
}

/**
 * The JavaScript flags string: u unless legacy, then i, m and s.
 * @param {Options} [options]
 */
export function jsFlags(options = {}) {
  const letters = [[!options.legacy, 'u'], [options.ignoreCase, 'i'], [options.multiline, 'm'], [options.dotAll, 's']];
  return letters.filter(([on]) => on).map(([, letter]) => letter).join('');
}

/**
 * True if anything differs from re.search against new RegExp(pattern, "u").test.
 * @param {Options} [options]
 */
export function nonDefault(options = {}) {
  return FLAGS.some((name) => options[name]) || Boolean(options.mode && options.mode !== 'search');
}

/** The pattern as Python's match (anchored at the start) or fullmatch (both ends) uses it. */
export function anchorMode(ast, mode) {
  if (mode === 'search') return ast;
  const items = [{ type: 'assert', kind: 'start' }, ast];
  if (mode === 'fullmatch') items.push({ type: 'assert', kind: 'end' });
  return { type: 'seq', items };
}

const PYTHON_FLAGS = { ignoreCase: 're.I', multiline: 're.M', dotAll: 're.S', ascii: 're.ASCII' };

/**
 * The Python call being compared, such as re.fullmatch(pattern, text, re.I).
 * @param {Options} [options]
 */
export function pythonCall(options = {}) {
  const flags = Object.keys(PYTHON_FLAGS).filter((name) => options[name]).map((name) => PYTHON_FLAGS[name]);
  return `re.${options.mode ?? 'search'}(pattern, text${flags.length ? `, ${flags.join(' | ')}` : ''})`;
}

/** The JavaScript call being compared, such as new RegExp(pattern, "ui").test(text). */
export function javascriptCall(options = {}) {
  return `new RegExp(pattern, "${jsFlags(options)}").test(text)`;
}
