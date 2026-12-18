// Runs real JavaScript regexes in this browser, off the main thread, so a pattern
// that backtracks forever can be stopped by ending the worker.
self.onmessage = ({ data: { id, pattern, strings, flags } }) => {
  let regex;
  try {
    regex = new RegExp(pattern, flags);
  } catch (error) {
    self.postMessage({ id, loads: false, error: error.message });
    return;
  }
  self.postMessage({ id, loads: true, results: strings.map((s) => regex.test(s)) });
};
