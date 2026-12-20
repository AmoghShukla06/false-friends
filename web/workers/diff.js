// Runs a single before/after cross-language regression diff off the main thread.
// Shares src/diff-schema.js (diffPatterns) with the CLI's --diff-schema mode.

import { diffPatterns } from '../../src/diff-schema.js';

self.onmessage = ({ data: { before, after, python, options } }) => {
  try {
    const diff = diffPatterns(before, after, { python, ...options });
    self.postMessage({ diff });
  } catch (error) {
    self.postMessage({ error: `Could not compare the patterns: ${error?.message ?? error}` });
  }
};
