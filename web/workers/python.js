// Runs real Python in the browser: Pyodide is CPython compiled to WebAssembly.
//
// The worker runs src/python-helper.py, the same file the command line runs as a
// separate process, so the page and the CLI ask Python exactly the same way.
// A regex that freezes Python can't be interrupted from inside, so the page ends
// this whole worker after the time limit and switches to a spare one.

// Pinned and local: Pyodide 314.0.8 is CPython 3.14.2, the Python the 3.14 table
// was checked against. It is served from vendor/, so the page works offline.
export const PYODIDE = new URL('../../vendor/pyodide/pyodide.mjs', import.meta.url).href;

const ready = (async () => {
  const { loadPyodide } = await import(PYODIDE);
  const pyodide = await loadPyodide();
  const source = await (await fetch(new URL('../../src/python-helper.py', import.meta.url))).text();
  pyodide.globals.set('helper_source', source);
  // Run the helper as a module, not as __main__, so its stdin loop never starts.
  pyodide.runPython(`
helper = {"__name__": "false_friends_helper"}
exec(compile(helper_source, "python-helper.py", "exec"), helper)
handle = helper["handle"]
hello = helper["hello"]
`);
  return { handle: pyodide.globals.get('handle'), hello: JSON.parse(pyodide.globals.get('hello')()) };
})();

ready.then(
  ({ hello }) => self.postMessage({ type: 'ready', ...hello }),
  (error) => self.postMessage({ type: 'failed', error: String(error?.message ?? error) }),
);

self.onmessage = async ({ data: { id, request } }) => {
  const { handle } = await ready;
  self.postMessage({ id, reply: JSON.parse(handle(JSON.stringify(request))) });
};
