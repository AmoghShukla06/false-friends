# How the code is organised

This is for anyone reading the source. The README covers what the tool says and how it proves it. This page covers where each part lives, which way the dependencies run, and the rules every module follows.

Everything is plain JavaScript modules with no dependencies and no build step. The modules in `src/` that do the calculation run unchanged in Node and in the browser. Only the command line and the engine runners in Node use `node:` modules.

## The parts

```mermaid
flowchart TD
  subgraph read["Read the pattern"]
    options["options.js<br/>flags and Python operation"]
    dialects["dialects.js<br/>the rules that differ, with docs links"]
    tables["tables/ and case.js<br/>character tables made by each Python"]
    charset["charset.js<br/>sets of code points"]
    parse["parse.js<br/>one parser, either language's rules"]
  end
  subgraph decide["Decide"]
    machine["machine.js<br/>left to right"]
    backward["backward.js<br/>right to left, lookaheads"]
    compare["compare.js<br/>walk two machines side by side"]
    analyze["analyze.js<br/>the verdict pipeline"]
  end
  subgraph explain["Explain and extend"]
    explainjs["explain.js<br/>which rule causes it"]
    fix["fix.js<br/>the portable version and its two proofs"]
    versions["versions.js<br/>Python upgrades"]
    runtimes["runtimes.js<br/>all five runtimes at once"]
    pair["pair.js<br/>a Python text against a JavaScript text"]
    translate["translate.js<br/>the other language's text, proved"]
  end
  subgraph check["Check in the real engines"]
    live["live.js<br/>the referee"]
    engines["engines.js, js-worker.js, python-helper.py<br/>Node and Python processes"]
    webengines["web/engines.js<br/>web worker and Pyodide"]
  end
  subgraph out["Use the answer"]
    evidence["evidence.js<br/>tests to take away"]
    schema["schema.js<br/>every regex in a JSON Schema"]
    cli["cli.js, render-text.js, cli-live.js"]
    page["web/app.js and the panels"]
    tools["tools/replay.mjs, census.mjs, translate-census.mjs"]
  end
  options --> parse
  dialects --> parse
  tables --> dialects
  charset --> parse
  parse --> machine & backward
  machine & backward --> compare --> analyze
  analyze --> explainjs & fix
  analyze --> versions & runtimes & schema
  analyze --> pair --> translate
  runtimes --> evidence
  analyze --> live
  engines --> live
  webengines --> live
  live --> cli & page
  translate --> cli & page & tools
  evidence --> cli & page & tools
  schema --> cli & page & tools
```

Arrows point from a module to the modules that use it. Nothing in "Read" or "Decide" knows about the real engines, the command line or the page.

| Folder | What is there |
|---|---|
| `src/` | The calculation, shared by the command line, the page and the tools. `candidate.js` holds a hand-written fix to the two proofs in `fix.js`, so the CLI's `--fix-candidate` and the page's fix box give the same answer. `pair.js` compares two texts of one rule with the same proof (`--js`); `translate.js` prints a parse tree in the other language's syntax and proves the result against the source before anything is shown (`--translate`). `probes.js` holds the 38 strings that every agreement is also run on. |
| `src/tables/` | Generated data: each Python version's `\d`, `\w`, `\s` and case groups, written by `tools/make-tables.py` and `tools/make-case.py`. Not edited by hand. |
| `web/` | The page. `app.js` wires the input, the address bar and the live checks; each panel (`verdict-panel.js`, `fix-panel.js`, `runtimes-panel.js`, `schema-panel.js`) builds one part of the answer. `candidate-box.js` is the "try your own fix" box and `translate-box.js` the Translate buttons; each is built once per pattern so live redraws keep what you typed. |
| `web/workers/` | The calculation (one pattern, or two texts of one rule), the schema scan, the fix check and the translation, off the page's main thread. A schema scan carries a generation number, so a slow file read never replaces a newer answer. |
| `web/minimal-suite.js`, `web/keep-tests.js` | Which tests to keep. `minimal-suite.js` is pure: given each input's answers per behaviour (true, false or unknown), it returns a smallest set of inputs that tells apart every pair any input tells apart, by a search over the sets of pairs told apart, and names the pairs nothing tells apart. An unknown answer never counts as a rejection. `keep-tests.js` pins the real SchemaStore edit's four behaviours and three inputs and writes the take-away tests; `keep-tests-panel.js` draws them and re-runs the JavaScript answers in the browser first. Checked by a brute-force reference in `test/fix.test.js` and over every scalar in `test/every-character.test.js`. |
| `examples/` | `npm run case`: replays a real SchemaStore edit from `docs/history.json`, proves a repair, and exports `cases.json` with `case-replay.mjs` and `case-replay.py`, which check it in stock Node and CPython without importing anything from this project. `web/hidden-regression.js` builds the page's planted-exception challenge the same way. |
| `tools/` | Scripts run by hand: the table generators, the census, `replay.mjs`, which checks an evidence file using only Node and Python, `make-media.mjs`, which draws every README image from the CLI's own output, and `benchmark.mjs`, which runs hand-written test lists over the census in the real engines, and `stdlib-corpus.py` and `translate-census.mjs`, which collect CPython's standard-library regexes and translate them and the census with a proof. |
| `docs/media/` | The README images and page screenshots. The SVGs are generated; test 17 fails if one no longer matches the tool. |
| `test/` | `npm test`. `test/support/` holds the test corpora and the scripts that ask real Python for answer keys; `test/recorded/` holds those answers, so the suite also runs without Python. `test/support/mutation.mjs` is the mechanical mutation runner, run in public by `.github/workflows/mutants.yml`; `test/deterministic.test.js` pins each place where that run found a survivor. |

## Rules every module follows

- **The calculation is never its own referee.** Every string the tool shows is run in the real engines (`src/live.js`). If an engine disagrees, the result becomes an error with no verdict, never a quiet correction. The census, the evidence files and `tools/replay.mjs` follow the same rule.
- **One parser, two rule sets.** Python and JavaScript are read by the same parser with different rules (`src/dialects.js`). Each rule that differs is named once there, with a link to its documentation, and the explanation and the fix refer to it by that name.
- **Expected answers never come from False Friends.** Test expectations come from the real engines, recorded or live, or from reasoning written into the test.
- **User text goes into the page as text.** Every element is built with `el()` from `web/dom.js`, which sets `textContent`. Nothing is ever assigned to `innerHTML`.
- **Plain ASCII source.** Every file is printable ASCII (test 11). Characters such as U+FEFF are written as escapes, so none can hide in the code.
- **Readable by rule, not by habit.** Test 16 checks every source, web, tool and test file: no line over 120 characters, every module opens with a comment that says what it is for, and no function over 80 lines. The one exception, the copied SchemaStore regexes in `test/support/real-patterns.js`, is named in the test with its reason.

## Where to start reading

Start reading here: `src/parse.js` -> `src/interior.js` -> `src/machine.js` -> `src/backward.js` -> `src/compare.js` -> `src/analyze.js` -> `src/live.js` -> `src/fix.js`, then `test/answer-key.test.js`.

1. `src/analyze.js`: `calculate` reads the pattern twice (`readBoth`), compares the readings (`compareReadings`), and for a difference adds the other-way string, the causes and the fix (`describeDifference`).
2. `src/parse.js` -> `src/interior.js` -> `src/compare.js`: plain `$` (`kind: 'end'`, no `fromLookahead`) vs `(?![\s\S])` (`fromLookahead: true`), how V8's astral-interior empty match is modelled, and the side-by-side walk.
3. `src/dialects.js`: every rule that differs between the languages, in one place.
4. `src/live.js`, `src/cli-live.js`, and `tools/native-check.mjs`: live confirmation against the real engines and the standalone bounded native challenge on `SAME` verdicts.

### Which tests need live Python

- Tests that work with `FALSE_FRIENDS_RECORDED=1` use `test/recorded/` answers (for example `answer-key`, `every-character`, `small-world`, `runtimes`, `versions`, `upgrades`, `options`, `legacy`, `schema`, `readme`, `style`, `plain-source`, `pages`, `verify`, `threats`, `vendor`).
- Live-only checks skip cleanly in recorded mode (and are counted as skipped): `test/native-check.test.js` native executions, `test/translate.test.js` CPython literal round-trip, `test/small-world.test.js` extra `--full` random patterns, and `test/benchmark.test.js` rerun check.
- Test 9 (`Shortest`) lives inside `test/small-world.test.js` because it reuses the same 585-string exhaustive table and Python answers as test 3 (`Small world`).

## The cleanup, in numbers (historical snapshot)

Measured by test 16 at the time of the cleanup (`node --test test/style.test.js` prints the live numbers). "Before" is the code at the start of the cleanup.

| | Before | After |
|---|---:|---:|
| Lines over 120 characters | 345 | 0 (38 in the copied regexes, exempt) |
| Functions over 80 lines | 4 | 0 |
| Longest function, outside the tests | 110 lines | 72 lines |
| Modules with no opening comment | 10 | 0 |
| `src/cli.js` | 621 lines | 323 lines |
| `web/app.js` | 584 lines | 323 lines |

At that snapshot `src/parse.js` was 968 lines (it is 1,205 lines today; the style test keeps every function under 80 lines). It is one class with one method per piece of syntax; splitting it by language would duplicate the shared syntax, which is most of it.

Every behaviour stayed the same. The full suite passes in all three modes, `census.md` regenerates byte for byte from `census.json`, the command line prints identical output on the commands compared before and after, and the test corpora generate identical data.
