// Scans a whole JSON Schema off the page's main thread: reads it strictly, finds
// every regex, and compares each distinct one, reporting progress as it goes.
// The page stops this worker if another file is dropped before it finishes.
import { readJson, findPatterns, SchemaError } from '../../src/schema.js';
import { analyze } from '../../src/analyze.js';

const KEEP = ['verdict', 'witness', 'matchedBy', 'reason', 'pythonLoads', 'javascriptLoads', 'feature'];

self.onmessage = ({ data: { text, python } }) => {
  let found;
  try {
    found = findPatterns(readJson(text));
  } catch (error) {
    const message = error instanceof SchemaError
      ? error.message
      : `Could not read the schema: ${error?.message ?? error}`;
    self.postMessage({ error: message });
    return;
  }
  const byPattern = new Map();
  for (const { pattern, path } of found.patterns) {
    if (!byPattern.has(pattern)) byPattern.set(pattern, []);
    byPattern.get(pattern).push(path);
  }
  const rows = [];
  let done = 0;
  for (const [pattern, paths] of byPattern) {
    const result = analyze(pattern, { python, explain: false });
    const row = { pattern, paths, fix: result.fix?.pattern ?? null };
    for (const key of KEEP) if (result[key] !== undefined) row[key] = result[key];
    rows.push(row);
    self.postMessage({ progress: ++done, of: byPattern.size });
  }
  const report = { patterns: found.patterns.length, distinct: rows.length, problems: found.problems, rows };
  self.postMessage({ report });
};
