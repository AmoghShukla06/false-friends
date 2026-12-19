// Options shared by the parser, both real engines and the public entry points.
export function normalizeOptions(options = {}) {
  const { ignoreCase = false, multiline = false, dotAll = false, ascii = false, legacy = false, mode = 'search' } = options;
  if (!['search', 'match', 'fullmatch'].includes(mode)) throw new RangeError('Python mode must be search, match or fullmatch');
  return { ignoreCase: Boolean(ignoreCase), multiline: Boolean(multiline), dotAll: Boolean(dotAll), ascii: Boolean(ascii), legacy: Boolean(legacy), mode };
}

export function jsFlags(options = {}) {
  return (options.legacy ? '' : 'u') + (options.ignoreCase ? 'i' : '') + (options.multiline ? 'm' : '') + (options.dotAll ? 's' : '');
}

export function nonDefault(options = {}) {
  return options.ignoreCase || options.multiline || options.dotAll || options.ascii || options.legacy || (options.mode && options.mode !== 'search');
}

export function anchorMode(ast, mode) {
  if (mode === 'search') return ast;
  const items = [{ type: 'assert', kind: 'start' }, ast];
  if (mode === 'fullmatch') items.push({ type: 'assert', kind: 'end' });
  return { type: 'seq', items };
}

const PYTHON_FLAGS = { ignoreCase: 're.I', multiline: 're.M', dotAll: 're.S', ascii: 're.ASCII' };

/** The Python call being compared, such as re.fullmatch(pattern, text, re.I). */
export function pythonCall(options = {}) {
  const flags = Object.keys(PYTHON_FLAGS).filter((name) => options[name]).map((name) => PYTHON_FLAGS[name]);
  return `re.${options.mode ?? 'search'}(pattern, text${flags.length ? `, ${flags.join(' | ')}` : ''})`;
}

/** The JavaScript call being compared, such as new RegExp(pattern, "ui").test(text). */
export function javascriptCall(options = {}) {
  return `new RegExp(pattern, "${jsFlags(options)}").test(text)`;
}
