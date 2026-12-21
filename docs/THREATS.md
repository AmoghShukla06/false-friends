# Threat model

False Friends inspects untrusted regular expressions, JSON Schemas, shared page links and exported evidence files. This page lists what could go wrong for each input, what stops it, and where the proof lives.

## Untrusted inputs and protections

| Input | What could go wrong | What stops it | Code | Test |
|---|---|---|---|---|
| Pattern | Catastrophic backtracking freezes a real engine (ReDoS). | JavaScript runs in a killable worker (including CLI proof-2 replay) and Python in a subprocess (or Pyodide worker), each stopped after 1,500 ms and replaced. Browser candidate and translation proof workers have a 15 s outer budget. | [engine-timeout.js](../src/engine-timeout.js#L5), [engines.js](../src/engines.js#L36), [cli-live.js](../src/cli-live.js), [web/engines.js](../web/engines.js#L13), [candidate-box.js](../web/candidate-box.js#L18), [translate-box.js](../web/translate-box.js#L13) | [hostile-input.test.js](../test/hostile-input.test.js#L67), [browser.js](../test/browser.js#L5) |
| Pattern | Huge length, repeat count or deep nesting exhausts memory or the stack. | The parser caps length at 4,096 characters, repeat counts at 1,000, and nesting at 64 levels, returning `UNDECIDED`. | [parse.js](../src/parse.js#L42), [parse.js](../src/parse.js#L123), [parse.js](../src/parse.js#L228), [parse.js](../src/parse.js#L847) | [hostile-input.test.js](../test/hostile-input.test.js#L57), [fuzz.test.js](../test/fuzz.test.js), [deterministic.test.js](../test/deterministic.test.js) |
| Pattern | State-space explosion or oversized matcher graph hangs the prover. | Forward/reverse walks cap states at 25,000 and work at 16,000,000 steps (extras: 4,096 states, 4,000,000 steps). No limit counts time, so a slow or loaded machine cannot change an answer. The forward machine caps nodes at 60,000 and alphabet work at 8,000,000. The reverse machine caps vertices at 12,000 and work at 30,000,000 steps. | [compare.js](../src/compare.js#L14), [machine.js](../src/machine.js#L50), [machine.js](../src/machine.js#L65), [backward.js](../src/backward.js#L42), [backward.js](../src/backward.js#L125) | [two-methods.test.js](../test/two-methods.test.js), [fuzz.test.js](../test/fuzz.test.js), [deterministic.test.js](../test/deterministic.test.js) |
| Pattern | A stray `re.py` or hostile `PYTHONPATH` next to the pattern replaces Python's `re`. | CPython starts with `-I` (isolated mode) and `-X utf8`, ignoring the working directory and user environment. | [engines.js](../src/engines.js#L130) | [threats.test.js](../test/threats.test.js) |
| Pattern | Unsupported syntax or lone surrogates cause a silent wrong answer. | Refused by name as `NOT SUPPORTED`, or `WON'T LOAD` when an engine rejects it; if real JS accepts a pattern the parser rejects, the tool refuses instead of guessing. | [analyze.js](../src/analyze.js#L87), [analyze.js](../src/analyze.js#L98) | [hostile-input.test.js](../test/hostile-input.test.js#L150), [reading.test.js](../test/reading.test.js) |
| Translation | A translation that looks right but changes the meaning is copied into a codebase. | A translation is shown only after the source and the translation are proved equal over every string; one that fails is never printed. The CLI and the page then run both in the real engines, and a disagreement exits 4 and says not to use it. `\p{...}` sets come from the engine that answers, and the answer names its Unicode version. | [translate.js](../src/translate.js), [cli-live.js](../src/cli-live.js), [translate-box.js](../web/translate-box.js) | [translate.test.js](../test/translate.test.js) |
| Pattern / schema / link | HTML or script injection on the web page (for example `<img onerror=...>`). | Every element is built with `el()`, which writes only `textContent`. Nothing is assigned to `innerHTML`. | [dom.js](../web/dom.js#L5), [schema-panel.js](../web/schema-panel.js#L5), [app.js](../web/app.js#L2) | [threats.test.js](../test/threats.test.js) |
| Schema file | Huge file, deeply nested JSON, excessive patterns, invalid UTF-8, duplicate keys or `__proto__` pollution. | Strict JSON reader caps size at 20 MiB, depth at 256, and patterns at 20,000; rejects non-UTF-8 and duplicate keys with location; defines keys with `Object.defineProperty`. | [schema.js](../src/schema.js#L19), [schema.js](../src/schema.js#L63), [schema.js](../src/schema.js#L100), [schema.js](../src/schema.js#L125), [schema.js](../src/schema.js#L135) | [schema.test.js](../test/schema.test.js) |
| Schema file | A malicious schema tries to make the page upload its contents. | The page reads the file locally with `file.arrayBuffer()` inside the browser and posts it to a local module worker; no network upload code exists. | [schema-panel.js](../web/schema-panel.js#L39), [schema-panel.js](../web/schema-panel.js#L49) | [threats.test.js](../test/threats.test.js) |
| Shared page link (`#...`) | A crafted hash supplies an unknown Python version, bad mode, huge pattern or candidate fix. | `readAddress()` allow-lists Python versions and match modes, passes the pattern and fix candidate through the same bounded workers and `textContent` renderer, and ignores extra keys. | [app.js](../web/app.js#L244), [candidate-box.js](../web/candidate-box.js) | [hostile-input.test.js](../test/hostile-input.test.js), [browser.js](../test/browser.js) |
| Evidence file (`replay.mjs`) | Tampered answer, changed pattern, broken schema, eval-style flag name, huge case list, or missing runtime passed off as green. | Validates format, flags, function allow-list, code-point bounds and a 10,000-case cap; verifies the canonical SHA-256 digest before running anything; runs JS in a `vm` context with a 10 s timeout and Python with `-I`; reports missing runtimes as exit 2 (`SKIP`). | [replay.mjs](../tools/replay.mjs#L25), [replay.mjs](../tools/replay.mjs#L120), [replay.mjs](../tools/replay.mjs#L139), [replay.mjs](../tools/replay.mjs#L172) | [evidence.test.js](../test/evidence.test.js#L107) |
| Local server (`serve.js`) | Path traversal tries to read files outside the repository root. | Normalizes the decoded path and rejects anything outside `ROOT` with HTTP 403; binds to `127.0.0.1` only. | [serve.js](../serve.js#L35), [serve.js](../serve.js#L54) | [threats.test.js](../test/threats.test.js) |
| CLI arguments | Pattern starting with `-`, shell metacharacters, or empty/invalid input. | Parsed with `node:util` `parseArgs`; no shell is ever spawned; `--` ends options; exit code 3 refuses unusable input without a stack trace. | [cli.js](../src/cli.js#L104), [cli.js](../src/cli.js#L525) | [hostile-input.test.js](../test/hostile-input.test.js#L33), [readme.test.js](../test/readme.test.js) |

## Post-mortem: fixed false SAME

- **Defect (`fc4a2e5`):** `(?=$)(?!$)|[\u{10000}-\u{10ffff}](?!cat)` against `[\U00010000-\U0010ffff]` printed `SAME` (exit `0`) on Node 24.15 after 500 live samples. `src/interior.js` returned `node.kind === 'end' && node.fromLookahead`, which is `undefined` for plain `$`, making `undefined !== node.negate` true for both `(?=$)` and `(?!$)` at V8's astral-interior position. Real Python matches `U+1F600 + "cat"`; real Node does not.
- **How found:** an ordered token-pair sweep of the interior model against V8 across `u`, `um`, and legacy (16 mismatches in 2,762,535 comparisons) and independently reproducible via `tools/native-check.mjs`.
- **Fix and guards:** `src/interior.js` now requires `node.fromLookahead === true` and wraps all Boolean results in `Boolean(...)`. Pinned by `test/pairs.test.js` (`contradictory dollar lookaheads at astral interior`), the permanent sweep in `test/small-world.test.js` (`2,774,893` comparisons, `0` mismatches), and the standalone/wired challenge in `test/native-check.test.js` (which turns the old `58a2999` false `SAME` into `ERROR` exit `4`).

### Second post-mortem: Python comment tokenizer false SAME

- **Defect:** `node src/cli.js --python 3.14 --js '^b?1234' '^(?#\)(b|)1234'` printed `SAME` (exit `0`, 8 states, live strings agreed). Real Python reads `\)` as one escaped token so the comment ends only at the next unescaped `)`, parsing `^(?#\)(b|)1234` as `^1234`; JavaScript has no comment syntax. Witness `b1234` fails in Python and matches in JavaScript. The same wrong parse made `--translate python-to-js` print `^(b|)1234`.
- **Why every check missed it:** Both proof directions shared the parser; the bounded native challenge enumerated only up to length 4, so it could not reach `b1234` (length 5). An outside review found it.
- **Fix and guards:** `src/parse.js` now tokenizes `(?#...)`, `(?P<...>`, and `(?P=...)` like CPython's `Tokenizer` (`\` + next char is one token; trailing `\` raises `bad escape (end of pattern)`). Group names now use per-version `identStart`/`identContinue` tables generated from real CPython 3.12-3.15 (`NFKC` + PEP 3131, including combining marks like `U+0301` and 3.13+ ZWNJ/ZWJ). Pinned by `test/answer-key.js`, `test/pairs.test.js`, `test/translate.test.js`, and the seeded tokenizer differential test in `test/reading.test.js`. The gap in the native challenge is closed too: it now also builds strings from the pattern's structure (both sides of every optional piece and alternative, repeat-count edges, class edges, line endings), and a test switches the old comment rule back on and checks that the challenge catches it with unseen literal suffixes of 5, 10, 20 and 50 characters.

### Tokenizer audit summary (`src/parse.js`)

| Construct | Checked against | Finding |
|---|---|---|
| Python `(?#...)` comments | CPython 3.12-3.15 `re/_parser.py` | Fixed: `\` + next char is one token; trailing `\` fails with `bad escape`. |
| Python `(?P<...>` / `(?P=...)` | CPython 3.12-3.15 `re._parser` | Fixed: uses `readPythonUntil` (tokenized) and per-version `str.isidentifier()` tables. |
| Python character classes `[]a]`, `[\]]`, `[^]a]` | CPython 3.12-3.15 | Matches: leading `]` is literal; `\` consumes next token. |
| Python `{,n}`, `{,}`, `{}` | CPython 3.12-3.15 | Matches: `{,n}` and `{,}` are repeats; `{}` is literal. |
| Python `\N{...}` / inline flags | CPython 3.12-3.15 | Deferred as `NOT SUPPORTED` (never guessed). |
| JavaScript `(?#...)` | Node 24.15 (`u` and legacy) | Matches: throws `Invalid group` in both modes. |
| JavaScript `countJavaScriptGroups` | Node 24.15 | Known limit: scans raw `(?<name>` without decoding `\uXXXX` inside group names. |

## The model is ours: how it is checked from outside

Every SAME rests on False Friends' own parser, machines and Unicode tables, and its two search methods share them. These checks do not:

| Check | What it shares with the solver | What it covers | Evidence |
|---|---|---|---|
| Every character | Nothing: each class is compared with what the real engine accepts | All 1,112,064 Unicode scalars, per Python version | [every-character.test.js](../test/every-character.test.js) |
| Small world | Nothing at the judging end: the real engines answer every string | Thousands of generated patterns on all 585 strings of length 0 to 3, plus 2,774,893 astral-interior comparisons | [small-world.test.js](../test/small-world.test.js) |
| Native challenge | Nothing: `tools/native-check.mjs` imports no `src/` file | Every short string over the pattern's letters, sentinels and fold partners, on each live SAME (CLI and page) | [native-check.test.js](../test/native-check.test.js) |
| Composed attacks | Only the verdict under test | 4,000 seeded attacks across Python 3.12 to 3.15; 3,302 claims judged: 3,301 agreed, 0 contradicted, 1 unchecked because Python backtracked past its 3 s limit (1,897 minimality-checked); 305 fixes and 2,856 translations agreed, 0 contradicted, 2 unchecked for the same reason (one since rechecked with a 60 s limit and agreed) | [attack.json](attack.json), [attack.mjs](../tools/attack.mjs) |
| Census | Nothing at the judging end | 21,980 live answers on 1,277 real SchemaStore regexes | [census.json](census.json) |

The challenges are finite: a feature combination none of them generates could still split the engines. That is why every SAME a user sees can be challenged again, with their own characters, in the page.

## Out of scope

- False Friends is **not** a production regex sandbox or WAF; do not expose the CLI or local server as a public multi-tenant service.
- There is no network service, no backend, no user accounts, no telemetry and no persistent storage.
- Local execution trusts the host operating system, Node.js runtime, CPython installation, and the unmodified vendored Pyodide release (checked by SHA-256 in [vendor.test.js](../test/vendor.test.js)).
- In `tools/replay.mjs`, Python's `re` has no cross-platform interrupt inside a single regex call; the parent process applies a 30 s `spawnSync` timeout ([replay.mjs](../tools/replay.mjs#L171)).
