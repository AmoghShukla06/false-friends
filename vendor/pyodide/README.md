# Pyodide 314.0.8 (CPython 3.14.2 compiled to WebAssembly)

A local copy, so the web page runs real Python with no internet connection and
always the exact version the Python 3.14 table was checked against.

- Source: the npm package `pyodide@314.0.8`, fetched with `npm pack`. Its SHA-512
  matched the registry's published integrity value
  `sha512-74Wq1kXOC+CCEzAfxuRAO701nAcCMLjf8NrwvWpu8S41dVMXwXmLQ05dYB+F4e46AdnGo0oq7YHSVUpHsoarLQ==`.
- Kept: only the files the page loads (`pyodide.mjs`, `pyodide.asm.mjs`,
  `pyodide.asm.wasm`, `python_stdlib.zip`, `pyodide-lock.json`) and `package.json`.
  No optional packages: `re` and `unicodedata` are built in.
- Unchanged: `SHA256SUMS` lists every file; `test/vendor.test.js` checks them.
- Licence: Pyodide is under the Mozilla Public License 2.0 (`LICENSE`, from the
  `314.0.8` tag of https://github.com/pyodide/pyodide). CPython inside it is under
  the PSF License. Source code: https://github.com/pyodide/pyodide/tree/314.0.8
