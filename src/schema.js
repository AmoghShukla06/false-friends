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
  // A whole scan analyses at most this many distinct patterns (each has its own work limit), so it
  // ends on any machine with the same answers; patterns not reached are UNDECIDED, never skipped silently.
  analyses: 5000,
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

/** The size of `text` in UTF-8 bytes, which is what a file size limit means. */
export function utf8Length(text) {
  let bytes = text.length;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      bytes += 2; // a surrogate pair: 4 bytes for 2 units
      i++;
    } else if (code >= 0x800) {
      bytes += 2;
    } else if (code >= 0x80) {
      bytes += 1;
    }
  }
  return bytes;
}

/**
 * Read JSON strictly: standard JSON only, no duplicate keys, limited depth.
 * @throws {SchemaError} with the line and column of the problem
 */
export function readJson(text, limits = SCHEMA_LIMITS) {
  if (typeof text !== 'string') throw new SchemaError('The schema must be text.');
  if (utf8Length(text) > limits.bytes) {
    throw new SchemaError(`The file is larger than ${limits.bytes / 1024 / 1024} MB.`);
  }
  const reader = new JsonReader(text, limits);
  const result = reader.value([]);
  reader.space();
  if (reader.at < text.length) reader.fail('more text after the end');
  return result;
}

// Sticky: read at the current position with no window, so a number of any length is read whole.
const LITERAL = /(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/y;

// One pass over the text. Each method reads one JSON form starting at `at`, and
// leaves `at` just after it. `path` is where the value sits, for the messages.
class JsonReader {
  constructor(text, limits) {
    this.text = text;
    this.limits = limits;
    this.at = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  }

  where(offset = this.at) {
    const before = this.text.slice(0, offset).split('\n');
    return `line ${before.length}, column ${before[before.length - 1].length + 1}`;
  }

  /** @returns {never} */
  fail(message, offset) {
    throw new SchemaError(`Not valid JSON at ${this.where(offset)}: ${message}.`);
  }

  space() {
    while (this.at < this.text.length && ' \t\n\r'.includes(this.text[this.at])) this.at++;
  }

  value(path) {
    this.space();
    if (path.length > this.limits.depth) this.fail(`nested more than ${this.limits.depth} levels deep`);
    const c = this.text[this.at];
    if (c === '{') return this.object(path);
    if (c === '[') return this.array(path);
    if (c === '"') return this.string();
    LITERAL.lastIndex = this.at;
    const literal = LITERAL.exec(this.text);
    if (!literal) {
      this.fail(this.at >= this.text.length ? 'the text ends too soon' : `unexpected ${JSON.stringify(c)}`);
    }
    this.at += literal[0].length;
    return JSON.parse(literal[0]);
  }

  object(path) {
    this.at++;
    const object = {};
    const keys = new Set();
    this.space();
    if (this.text[this.at] === '}') return this.at++, object;
    for (;;) {
      this.space();
      if (this.text[this.at] !== '"') this.fail('expected a key in double quotes');
      const keyAt = this.at;
      const key = this.string();
      if (keys.has(key)) {
        throw new SchemaError(`The key ${JSON.stringify(key)} appears twice in the object at ${pointer(path) || '/'} `
          + `(${this.where(keyAt)}). JSON readers disagree on which one counts, so the file is refused.`);
      }
      keys.add(key);
      this.space();
      if (this.text[this.at] !== ':') this.fail('expected ":" after a key');
      this.at++;
      // defineProperty, so a key such as "__proto__" is an ordinary key.
      const entry = { value: this.value([...path, key]), enumerable: true, writable: true, configurable: true };
      Object.defineProperty(object, key, entry);
      this.space();
      if (this.text[this.at] === ',') this.at++;
      else if (this.text[this.at] === '}') return this.at++, object;
      else this.fail('expected "," or "}"');
    }
  }

  array(path) {
    this.at++;
    const array = [];
    this.space();
    if (this.text[this.at] === ']') return this.at++, array;
    for (;;) {
      array.push(this.value([...path, array.length]));
      this.space();
      if (this.text[this.at] === ',') this.at++;
      else if (this.text[this.at] === ']') return this.at++, array;
      else this.fail('expected "," or "]"');
    }
  }

  string() {
    const start = this.at++;
    while (this.at < this.text.length && this.text[this.at] !== '"') {
      if (this.text.charCodeAt(this.at) < 0x20) this.fail('a control character inside a string');
      this.at += this.text[this.at] === '\\' ? 2 : 1;
    }
    if (this.at >= this.text.length) this.fail('a string that never ends', start);
    this.at++;
    try {
      return JSON.parse(this.text.slice(start, this.at));
    } catch {
      return this.fail('a bad escape in a string', start);
    }
  }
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
    if (patterns.length >= limits.patterns) {
      throw new SchemaError(`The schema has more than ${limits.patterns.toLocaleString('en')} patterns.`);
    }
    patterns.push({ pattern, path: pointer(keys), where });
  };
  const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

  const visit = (node, keys) => {
    if (!isObject(node)) return; // true, false, or not a schema
    if ('pattern' in node) {
      if (typeof node.pattern === 'string') add(node.pattern, [...keys, 'pattern'], 'pattern');
      else {
        const message = '"pattern" is not a string, so no validator can use it';
        problems.push({ path: pointer([...keys, 'pattern']), message });
      }
    }
    if ('patternProperties' in node) {
      if (isObject(node.patternProperties)) {
        for (const key of Object.keys(node.patternProperties)) {
          add(key, [...keys, 'patternProperties', key], 'patternProperties');
        }
      } else {
        const message = '"patternProperties" is not an object, so no validator can use it';
        problems.push({ path: pointer([...keys, 'patternProperties']), message });
      }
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
 * @param {Record<string, any>} options analyze options (python, ...), plus limits for the reader
 * @returns {{patterns: number, distinct: number, problems: Record<string, any>[],
 *   rows: {pattern: string, paths: string[], result: Record<string, any>}[], counts: Record<string, number>}}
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
  const rows = [...byPattern].map(([pattern, paths], index) => {
    if (index >= limits.analyses) {
      const reason = `the scan stops after ${limits.analyses.toLocaleString('en')} distinct patterns`;
      const result = { pattern, python: options.python, verdict: 'undecided', reason, checkedLength: -1 };
      return { pattern, paths, result };
    }
    return { pattern, paths, result: analyze(pattern, analyzeOptions) };
  });
  const counts = {};
  for (const row of rows) counts[row.result.verdict] = (counts[row.result.verdict] ?? 0) + 1;
  return { patterns: patterns.length, distinct: rows.length, problems, rows, counts };
}
