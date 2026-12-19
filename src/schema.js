// Whole JSON Schemas: find every regex in one, and compare each.
//
// JSON Schema says a "pattern" is an ECMA-262 regex that may match anywhere in
// the string: in JavaScript validators, new RegExp(pattern, "u").test(value); in
// Python's jsonschema, re.search(pattern, value). That is exactly the comparison
// this tool makes, so a schema's patterns can be checked as they stand.
//
// Regexes sit in two places: the value of "pattern", and the keys of
// "patternProperties". The walk follows only JSON Schema's own keywords, so a
// property that happens to be named "pattern", or a pattern quoted inside
// "examples", "enum", "default" or "const", is never mistaken for a rule.
//
// The file is read by a strict reader rather than JSON.parse, for two reasons:
// JSON.parse silently keeps the last of two equal keys, so a rule can hide
// behind a duplicate, and its errors give no line number.

import { analyze } from './analyze.js';

export const SCHEMA_LIMITS = {
  bytes: 20 * 1024 * 1024,
  depth: 256,
  patterns: 20000,
};

export class SchemaError extends Error {}

// Keywords whose value is one schema, an array of schemas, or a map of schemas.
const ONE = ['additionalProperties', 'additionalItems', 'unevaluatedProperties', 'unevaluatedItems', 'contains',
  'propertyNames', 'not', 'if', 'then', 'else', 'contentSchema', 'items'];
const MANY = ['allOf', 'anyOf', 'oneOf', 'prefixItems', 'items'];
const MAP = ['properties', 'patternProperties', 'definitions', '$defs', 'dependentSchemas', 'dependencies'];

/** JSON Pointer for a list of keys: "~" becomes "~0" and "/" becomes "~1". */
export function pointer(keys) {
  return keys.map((k) => `/${String(k).replaceAll('~', '~0').replaceAll('/', '~1')}`).join('');
}

/**
 * Read JSON strictly: standard JSON only, no duplicate keys, limited depth.
 * @throws {SchemaError} with the line and column of the problem
 */
export function readJson(text, limits = SCHEMA_LIMITS) {
  if (typeof text !== 'string') throw new SchemaError('The schema must be text.');
  if (text.length > limits.bytes) throw new SchemaError(`The file is larger than ${limits.bytes / 1024 / 1024} MB.`);
  let at = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const where = (offset = at) => {
    const before = text.slice(0, offset).split('\n');
    return `line ${before.length}, column ${before[before.length - 1].length + 1}`;
  };
  const fail = (message, offset) => {
    throw new SchemaError(`Not valid JSON at ${where(offset)}: ${message}.`);
  };
  const space = () => {
    while (at < text.length && ' \t\n\r'.includes(text[at])) at++;
  };
  const string = () => {
    const start = at++;
    while (at < text.length && text[at] !== '"') {
      if (text.charCodeAt(at) < 0x20) fail('a control character inside a string');
      at += text[at] === '\\' ? 2 : 1;
    }
    if (at >= text.length) fail('a string that never ends', start);
    at++;
    try {
      return JSON.parse(text.slice(start, at));
    } catch {
      return fail('a bad escape in a string', start);
    }
  };
  const value = (path) => {
    space();
    if (path.length > limits.depth) fail(`nested more than ${limits.depth} levels deep`);
    const c = text[at];
    if (c === '{') {
      at++;
      const object = {};
      const keys = new Set();
      space();
      if (text[at] === '}') return at++, object;
      for (;;) {
        space();
        if (text[at] !== '"') fail('expected a key in double quotes');
        const keyAt = at;
        const key = string();
        if (keys.has(key)) {
          throw new SchemaError(`The key ${JSON.stringify(key)} appears twice in the object at ${pointer(path) || '/'} (${where(keyAt)}). JSON readers disagree on which one counts, so the file is refused.`);
        }
        keys.add(key);
        space();
        if (text[at] !== ':') fail('expected ":" after a key');
        at++;
        Object.defineProperty(object, key, { value: value([...path, key]), enumerable: true, writable: true, configurable: true });
        space();
        if (text[at] === ',') at++;
        else if (text[at] === '}') return at++, object;
        else fail('expected "," or "}"');
      }
    }
    if (c === '[') {
      at++;
      const array = [];
      space();
      if (text[at] === ']') return at++, array;
      for (;;) {
        array.push(value([...path, array.length]));
        space();
        if (text[at] === ',') at++;
        else if (text[at] === ']') return at++, array;
        else fail('expected "," or "]"');
      }
    }
    if (c === '"') return string();
    const literal = /^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(at, at + 400));
    if (!literal) fail(at >= text.length ? 'the text ends too soon' : `unexpected ${JSON.stringify(text[at])}`);
    at += literal[0].length;
    return JSON.parse(literal[0]);
  };
  const result = value([]);
  space();
  if (at < text.length) fail('more text after the end');
  return result;
}

/**
 * Every regex in a schema, in document order.
 * @returns {{patterns: {pattern: string, path: string, where: 'pattern' | 'patternProperties'}[],
 *   problems: {path: string, message: string}[]}}
 */
export function findPatterns(schema, limits = SCHEMA_LIMITS) {
  const patterns = [];
  const problems = [];
  const add = (pattern, keys, where) => {
    if (patterns.length >= limits.patterns) throw new SchemaError(`The schema has more than ${limits.patterns.toLocaleString('en')} patterns.`);
    patterns.push({ pattern, path: pointer(keys), where });
  };
  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

  const visit = (node, keys) => {
    if (!isObject(node)) return; // true, false, or not a schema
    if ('pattern' in node) {
      if (typeof node.pattern === 'string') add(node.pattern, [...keys, 'pattern'], 'pattern');
      else problems.push({ path: pointer([...keys, 'pattern']), message: '"pattern" is not a string, so no validator can use it' });
    }
    if (isObject(node.patternProperties)) {
      for (const key of Object.keys(node.patternProperties)) add(key, [...keys, 'patternProperties', key], 'patternProperties');
    }
    for (const word of ONE) if (isObject(node[word])) visit(node[word], [...keys, word]);
    for (const word of MANY) if (Array.isArray(node[word])) node[word].forEach((s, i) => visit(s, [...keys, word, i]));
    for (const word of MAP) {
      if (!isObject(node[word])) continue;
      for (const [name, sub] of Object.entries(node[word])) visit(sub, [...keys, word, name]);
    }
  };
  visit(schema, []);
  return { patterns, problems };
}

/**
 * Read a schema and compare every distinct regex in it.
 * @param {string} text the schema file
 * @param {object} options analyze options (python, ...), plus limits for the reader
 * @returns {{patterns: number, distinct: number, problems: object[],
 *   rows: {pattern: string, paths: string[], result: object}[], counts: Record<string, number>}}
 */
export function scanSchema(text, options = {}) {
  const limits = { ...SCHEMA_LIMITS, ...options.schemaLimits };
  const { patterns, problems } = findPatterns(readJson(text, limits), limits);
  const byPattern = new Map();
  for (const found of patterns) {
    if (!byPattern.has(found.pattern)) byPattern.set(found.pattern, []);
    byPattern.get(found.pattern).push(found.path);
  }
  const { schemaLimits, ...analyzeOptions } = options;
  const rows = [...byPattern].map(([pattern, paths]) => ({ pattern, paths, result: analyze(pattern, analyzeOptions) }));
  const counts = {};
  for (const row of rows) counts[row.result.verdict] = (counts[row.result.verdict] ?? 0) + 1;
  return { patterns: patterns.length, distinct: rows.length, problems, rows, counts };
}
