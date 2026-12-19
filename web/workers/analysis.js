// Runs the calculation off the page's main thread, so typing stays smooth even on
// a pattern that takes the full two seconds. The page stops this worker and starts
// a new one whenever the pattern changes before an answer arrives.
//
// Two messages per pattern: the answer for the chosen Python first, then the
// answer for every Python version, so the main answer never waits for the rest.
import { analyze } from '../../src/analyze.js';
import { acrossVersions } from '../../src/versions.js';

self.onmessage = ({ data: { id, pattern, python, options } }) => {
  try {
    self.postMessage({ id, result: analyze(pattern, { ...options, python }) });
  } catch (error) {
    self.postMessage({ id, error: String(error?.stack ?? error) });
    return;
  }
  try {
    self.postMessage({ id, versions: acrossVersions(pattern, options) });
  } catch (error) {
    self.postMessage({ id, versions: null, versionsError: String(error?.message ?? error) });
  }
};
