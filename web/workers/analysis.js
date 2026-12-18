// Runs the calculation off the page's main thread, so typing stays smooth even on
// a pattern that takes the full two seconds. The page stops this worker and starts
// a new one whenever the pattern changes before an answer arrives.
import { analyze } from '../../src/analyze.js';

self.onmessage = ({ data: { id, pattern, python, options } }) => {
  try {
    self.postMessage({ id, result: analyze(pattern, { ...options, python }) });
  } catch (error) {
    self.postMessage({ id, error: String(error?.stack ?? error) });
  }
};
