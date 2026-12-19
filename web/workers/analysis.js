// Runs the calculation off the page's main thread, so typing stays smooth even on
// a pattern that takes the full two seconds. The page stops this worker and starts
// a new one whenever the pattern changes before an answer arrives.
//
// Two messages per pattern: the answer for the chosen Python first, then the
// answer for every runtime at once, so the main answer never waits for the rest.
// With a JavaScript text as well (two texts of one rule), only the first message comes.
import { analyze } from '../../src/analyze.js';
import { analyzePair } from '../../src/pair.js';
import { runtimeMap } from '../../src/runtimes.js';

self.onmessage = ({ data: { id, pattern, js, python, options } }) => {
  if (js) {
    try {
      self.postMessage({ id, result: analyzePair(pattern, js, { ...options, python }) });
      self.postMessage({ id, runtimes: null });
    } catch (error) {
      self.postMessage({ id, error: String(error?.stack ?? error) });
    }
    return;
  }
  try {
    self.postMessage({ id, result: analyze(pattern, { ...options, python }) });
  } catch (error) {
    self.postMessage({ id, error: String(error?.stack ?? error) });
    return;
  }
  try {
    self.postMessage({ id, runtimes: runtimeMap(pattern, options) });
  } catch (error) {
    self.postMessage({ id, runtimes: null, runtimesError: String(error?.message ?? error) });
  }
};
