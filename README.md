# False Friends

Does a regex accept the same strings in Python and JavaScript? Get a proof or the shortest input that separates them, with a checked rewrite when possible.

**Discipline: Precision** | Code Olympics Winter Championship 2026

[![Test workflow](https://github.com/AmoghShukla06/false-friends/actions/workflows/test.yml/badge.svg)](https://github.com/AmoghShukla06/false-friends/actions/workflows/test.yml)
![Node 22 or newer](docs/media/node.svg)
![Zero npm dependencies](docs/media/packages.svg)
![ASCII source](docs/media/ascii.svg)
![378 tests](docs/media/tests.svg)

<picture>
  <source media="(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)" srcset="docs/media/hero-still-dark.svg">
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/media/hero-still-light.svg">
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/hero-terminal-dark.svg">
  <img width="100%" src="docs/media/hero-terminal-light.svg" alt="^\d+$ is DIFFERENT. Python alone accepts U+0660, Arabic-Indic digit zero. The rewrite ^[0-9]+(?![\s\S]) is SAME.">
</picture>

**In 1,048 held-out SchemaStore schemas, 1,085 of 1,277 distinct regexes (85%) differed between Python 3.14 and JavaScript, and 1,084 had a proved portable rewrite.** [Census and method](docs/census.md)

[Quick start](#try-it-in-60-seconds) / [Claims and proof](#claims-and-proof) / [Limits](#not-handled) / [Runtime grid](#every-runtime-at-once) / [Schemas](#whole-schemas) / [Tests](#tests) / [Design](DESIGN.md) / [AI use](#how-ai-tools-were-used)

## Try it in 60 seconds

From a clean checkout, use Node 22 or newer. No install or build step. The [interactive examples](https://amoghshukla06.github.io/false-friends/) go live after publication and the first Pages deployment. Run `npm start` locally today. The Actions badge also depends on public access.

| From the repository root | What to expect | Local time |
|---|---|---|
| `npm test` | Live summary includes `tests 378`, `pass 378`, `fail 0`. Recorded mode skips one live Python check. | 18 s live, 15 s recorded |
| `npm start` | `False Friends is running at http://localhost:8080/  (Ctrl+C to stop)` | Under a second |

Open [localhost:8080](http://localhost:8080/) and switch off a row under **Every runtime**. The page names the differences the remaining tests miss. Use another terminal for the commands below. On a busy port, set `PORT` before starting. If PowerShell blocks npm scripts, use `npm.cmd`.

**Try [`^\d+$`](https://amoghshukla06.github.io/false-friends/#p=%5E%5Cd%2B%24&python=3.14).** Python accepts Arabic-Indic digit zero. It also accepts a final newline after an ASCII digit. JavaScript rejects both. The CLI returns exit code 1 for a difference. These excerpts use fixed Python semantics and `--no-live` for reproducible output. Omit that switch to run the available engines.

```text
$ node src/cli.js --python 3.14 --no-live '^\d+$'
pattern        ^\d+$
DIFFERENT      Python 3.14 matches, JavaScript does not
shortest       "\u0660"  U+0660
```

**Check the rewrite [`^[0-9]+(?![\s\S])`](https://amoghshukla06.github.io/false-friends/#p=%5E%5B0-9%5D%2B%28%3F%21%5B%5Cs%5CS%5D%29&python=3.14).** The class restricts digits to ASCII. The final assertion requires the actual end of the input. Exit code 0 denotes agreement.

```text
$ node src/cli.js --python 3.14 --no-live '^[0-9]+(?![\s\S])'
pattern        ^[0-9]+(?![\s\S])
SAME           Python 3.14 and JavaScript agree on every string
proof          both languages read the pattern identically
```

Times on Windows with Node 24.15.0 were 0.18 s and 0.15 s respectively. The single quotes work in PowerShell and Bash. [Original screenshot](docs/media/page-light.png) / [Repaired screenshot](docs/media/page-dark.png)

## Claims and proof

Each test link names an executable check. The proof comes from the algorithm. The tests exercise its implementation.

| Claim | Where in the code | Test that proves it | Limit |
|---|---|---|---|
| SAME covers every string in the domain by structural equality or exhausting reachable state pairs. | [Walk](src/compare.js#L33) | [the tool never says SAME when the real engines split on a small-world string](test/small-world.test.js) | Boolean matching over Unicode scalar strings. |
| Breadth-first search finds a shortest distinguishing string. | [Queue](src/compare.js#L33) | [a shortest witness survives exhaustive comparison with shorter strings](test/small-world.test.js#L45) | Length counts code points. Ties can have several answers. |
| The two matching directions must agree when both finish. | [Cross-check](src/analyze.js#L176) | [both directions agree on every eligible answer-key pattern](test/two-methods.test.js) | Shared parser. Lookaheads require reverse search. |
| A conflicting native answer replaces the single-pattern verdict with ERROR. | [Replay](src/live.js#L67) | [live replay checks each displayed witness and rejects a conflicting answer](test/answer-key.test.js#L49) | Only completed live checks count. Missing versions and timeouts are reported. |
| A rewrite must preserve JS and agree across engines. [`^0(?![\s\S])`](https://amoghshukla06.github.io/false-friends/#p=%5E0%28%3F%21%5B%5Cs%5CS%5D%29&python=3.14) fails for [`^\d$`](https://amoghshukla06.github.io/false-friends/#p=%5E%5Cd%24&python=3.14) because it loses digits such as 1. | [Both proofs](src/fix.js#L142) | [`both proofs are required: ^0(?![\s\S]) is portable, but it is no fix for ^\d$`](test/fix.test.js) | Applies to the selected flags and boolean acceptance. |
| The grid matches recordings from CPython 3.12 through 3.15. | [Runtime map](src/runtimes.js#L46) | [every string shown gets the claimed answer from all five real runtimes](test/runtimes.test.js) | Node runs live. Installed Python supplements the recordings. |
| The fewest tests distinguish all differing runtime pairs. | [Selection](src/runtimes.js#L251) | [the fewest inputs equal a brute-force search over every subset](test/runtimes.test.js) | Only a complete walk certifies minimality. |
| An independent checker replays exported cells without importing the solver. | [Standalone checker](tools/replay.mjs) | [exported evidence passes the independent checker in every installed runtime](test/evidence.test.js) | Replay checks examples. Missing runtimes prevent a full pass. |
| Schema traversal reads regex keywords at schema positions. | [Walker](src/schema.js#L155) | [the walk finds pattern values and patternProperties keys in every kind of subschema](test/schema.test.js) | Local declarations in supported keywords. |
| An example or a property named pattern stays data. | [Walker](src/schema.js#L155) | [a property named "pattern" is a property; patterns in examples, enum, default or const are not rules](test/schema.test.js) | External references stay external. |
| Hostile cases return a verdict or a named refusal. | [Input checks](src/analyze.js#L85) | [hostile input: analyze() never throws, whatever it is given](test/hostile-input.test.js) | Tested adversarial corpus and resource bounds below. |
| Project text uses printable ASCII, tabs and LF. | [File selection](test/plain-source.test.js) | [every source, test, table and recorded file is plain ASCII with no invisible characters](test/plain-source.test.js) | Vendored files and binary assets excluded. |
| Modules explain their role and stay within line and function budgets. | [Style rules](test/style.test.js) | [every module opens with a comment that says what it is for](test/style.test.js) | JS and MJS scope in test 16. |

## Not handled

- **NOT SUPPORTED** names a feature such as [lookbehind](https://amoghshukla06.github.io/false-friends/#p=%28%3F%3C%3Da%29b&python=3.14), [a backreference](https://amoghshukla06.github.io/false-friends/#p=%28a%29%5C1&python=3.14), inline flags, conditional groups, non-ASCII group names or lone surrogate characters in a pattern. The reader also limits atomic groups, possessive quantifiers, Unicode property escapes and Python character names. Use the option switches for whole-pattern flags.
- **WON'T LOAD** takes precedence when a syntax rejection is known. For example, JavaScript in Unicode mode rejects [Python's start anchor](https://amoghshukla06.github.io/false-friends/#p=%5CAfoo&python=3.14). A syntax accepted by the live JavaScript engine but read differently by our parser gets a named refusal.
- **UNDECIDED** gives the limiting resource. Parser caps are 4,096 pattern characters, 1,000 for a repeat count and 64 nesting levels. Each full walk gets 25,000 states and two seconds. The second check and optional searches use 4,096 states. A completed proof still stands when an optional search runs out. [Parser](src/parse.js#L42) / [Budgets](src/compare.js) / [Search policy](src/analyze.js)
- The [forward machine](src/machine.js) caps graph expansion and alphabet work. The [reverse machine](src/backward.js) caps graph positions at 12,000 and work at 30 million steps. Input strings exclude lone surrogates. Captures, offsets, performance and whole-document validation are outside the comparison.
- **No rewrite** can mean a boundary, case-folding rule, selected matching operation or exhausted proof budget prevented a safe edit. The report explains the refusal.

## How it is judged, and where to look

| Criterion | Evidence |
|---|---|
| Functionality | Run the [CLI](src/cli.js) or [offline page](index.html), then [replay generated tests](#take-away-tests). |
| Discipline Mastery | [Hostile input](test/hostile-input.test.js), [independent engine checks](test/runtimes.test.js) and [intentional rule changes](test/break-it.test.js). |
| Code Quality | [Module guide](DESIGN.md), [source checks](test/style.test.js) and [documentation checks](test/readme.test.js). |
| Innovation | [Minimum distinguishing inputs](src/runtimes.js#L251), [meaning-preserving edits](src/fix.js#L142) and the [held-out census](docs/census.md). |

## Every runtime at once

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/runtimes-grid-dark.svg">
  <img width="100%" src="docs/media/runtimes-grid-light.svg" alt="For ^\d+$, U+11DE0 matches only Python 3.15, U+10D40 matches 3.14 and 3.15, and U+0660 matches all four Pythons. JavaScript rejects all three. All 15 cells ran live.">
</picture>

Run `node src/cli.js --runtimes '^\d+$'` for the [digits example](https://amoghshukla06.github.io/false-friends/#p=%5E%5Cd%2B%24&python=3.14). Three inputs distinguish all nine pairs that can disagree. Python 3.12 and 3.13 agree on this pattern. Try [`^[\w\-.]+$`](https://amoghshukla06.github.io/false-friends/#p=%5E%5B%5Cw%5C-.%5D%2B%24&python=3.14) from Codecov to see four distinguishing inputs. Use `--versions` to inspect each adjacent Python upgrade.

<details>
<summary>Why three inputs suffice</summary>

The [joint walk](src/runtimes.js#L144) visits every reachable tuple and records a shortest input for each combination of yes/no answers. Each input separates some pairs. A dynamic program keeps the smallest set for each combination of covered pairs. It prefers fewer total characters when counts tie. A separate pairwise search checks the distinctions and shortest lengths. Partial results leave unresolved pairs open.

The [version tables](src/tables) track Unicode 15.0, 15.1, 16.0 and 17.0. U+0660, U+10D40 and U+11DE0 separate three successive groups of engines. Each row is essential for one of those boundaries. The page runs the browser's JavaScript and vendored CPython 3.14.2 through [Pyodide](vendor/pyodide). Other Python columns are calculated. The CLI can run all installed versions.

</details>

## Take-away tests

<details>
<summary>Export the digits example and verify it outside the tool</summary>

Run these commands from the repository root for [`^\d+$`](https://amoghshukla06.github.io/false-friends/#p=%5E%5Cd%2B%24&python=3.14). The export command returns 1 because the pattern differs. Run each line separately.

```sh
node src/cli.js --tests out '^\d+$'
node --test out/regex.test.mjs
python -m unittest discover -s out -p test_regex.py
node tools/replay.mjs out/evidence.json
```

The two test files use the standard test runners. The evidence file stores the pattern, options, exact input code points, expected cells and a SHA-256 digest for detecting edits. Copy [replay.mjs](tools/replay.mjs) and the JSON into a clean directory to verify them independently. A mismatch names the cell. A missing runtime leaves the replay incomplete with exit 2. See [tampering tests](test/evidence.test.js).

</details>

## Whole schemas

Drop a local JSON Schema onto the page or run `node src/cli.js --schema my.schema.json`. The [reader](src/schema.js) visits `pattern` values and `patternProperties` keys in recognized subschemas. The latter apply to property names. It groups duplicate regexes, lists JSON Pointers and skips examples, defaults, constants and enum data. The browser computes the table locally. Select a row to run that pattern in the available engines.

<details>
<summary>Schema limits and census results</summary>

Duplicate JSON keys get a location because silently retaining one could hide a rule. Limits include 20 MiB, 256 levels and 20,000 pattern occurrences. The CLI checks witnesses with available runtimes. Scan semantics are Python search and JavaScript Unicode mode.

| Census measure | Result |
|---|---:|
| Schemas read | 1,048 |
| Schemas with regexes | 508 |
| Regex occurrences | 8,539 |
| Distinct patterns | 1,277 |
| DIFFERENT | 1,085 |
| Occurrences of differing patterns | 4,688 |
| Schemas with differences | 419 |
| Proved rewrites | 1,084 |
| Only cause identified was `$` | 815 |
| SAME | 166 |
| WON'T LOAD | 24 |
| UNDECIDED | 2 |
| Changes between Python versions | 131 |
| Live runtime cells | 21,980 |
| Live disagreements | 0 |

The percentage describes distinct patterns in this corpus. A difference can be as small as allowing a single final newline. The two undecided patterns exceeded the parser cap. A cell is one runtime's answer on one input.

The [file list](docs/census-files.txt) was fixed before the run and excludes development schemas. Test 15 checks the stored [results](docs/census.json) and reruns a sample. For a full rerun use a [SchemaStore checkout at the pinned revision](https://github.com/SchemaStore/schemastore/tree/b195a869342b6510a541edaddae4b863a30ce188), all four Pythons and `node tools/census.mjs <checkout>`. See the [method](docs/census.md) and [generator](tools/census.mjs).

</details>

## Comparison options

<details>
<summary>Calls, flags, legacy JavaScript and exit codes</summary>

The default comparison asks whether `re.search(pattern, text)` and `new RegExp(pattern, "u").test(text)` find any match. The CLI prefers installed Python 3.14, falls back to another supported installation, then to the newest table. Pin with `--python 3.12` through `--python 3.15`. Use `--json` for machine-readable answers, `--file p.txt` for UTF-8, or omit the pattern for a prompt or piped input. One final newline from a file or pipe is removed with a note.

| Option | Effect and example |
|---|---|
| `-i`, `--ignore-case` | Compare [case folding](https://amoghshukla06.github.io/false-friends/#p=%5E%5Ba-z%5D%2B%24&python=3.14&ignoreCase=1). |
| `-m`, `--multiline` | Compare [line anchors](https://amoghshukla06.github.io/false-friends/#p=%5Ea%24&python=3.14&multiline=1). JavaScript also recognizes carriage return as a line break. |
| `-s`, `--dotall` | Let [dot match line breaks](https://amoghshukla06.github.io/false-friends/#p=%5E.%24&python=3.14&dotAll=1). |
| `--ascii` | Apply [Python ASCII rules](https://amoghshukla06.github.io/false-friends/#p=%5E%5Cd%2B%24&python=3.14&ascii=1). |
| `--mode match` or `--mode fullmatch` | Constrain [Python's start](https://amoghshukla06.github.io/false-friends/#p=a&python=3.14&mode=match) or [the entire Python match](https://amoghshukla06.github.io/false-friends/#p=a&python=3.14&mode=fullmatch). JS still uses test. |
| `--no-u` | Compare [an emoji against a single dot](https://amoghshukla06.github.io/false-friends/#p=%5E.%24&python=3.14&legacy=1) using legacy JavaScript. |

### JavaScript without Unicode mode

In legacy mode JavaScript consumes UTF-16 code units. A single astral scalar drives two transitions, reversed for the backward matcher. The outer search still counts Unicode scalars. The [reader](src/parse.js) handles legacy identity and octal escapes, incomplete braces, class ranges, control escapes and quantified lookaheads. The [case logic](src/case.js) accounts for single-unit uppercase rules, while [interior matching](src/interior.js) handles zero-width behavior between surrogate halves.

[Generated Python tables](tools/make-tables.py) and native checks cover character classes. Negated classes are complemented after case expansion. Copy buttons provide JSON, JavaScript or Python text. Keep the selected operation and flags when moving a JSON pattern to another system.

Single-pattern exits are 0 for SAME, 1 for a difference or only one side loading, 2 for an unresolved comparison, 3 for unusable input or both rejecting, and 4 for an internal error. [CLI implementation](src/cli.js)

</details>

## The five verdicts

| Verdict | Meaning |
|---|---|
| SAME | A proof of equal boolean answers on every input in scope. Live samples provide a cross-check. |
| DIFFERENT | A shortest witness, the matching side and, where available, causes, a reverse-direction example and a proved edit. |
| WON'T LOAD | A syntax rejection. The report identifies the engine when known. |
| NOT SUPPORTED | A named feature prevents comparison. |
| UNDECIDED | A resource budget stopped the search before a proof. |

A disagreement during single-pattern verification produces ERROR. The CLI grid marks individual live confirmations and discrepancies separately. A missing runtime or timeout limits verification.

## How it works

```mermaid
flowchart LR
  A[Read twice] --> B[Build machines]
  B --> C[Walk side by side]
  C -->|Different| D[Explain]
  D --> E[Check rewrite]
  C -->|Same| F[Check live]
  E --> F
```

<details>
<summary>Proof, lookaheads and the second search</summary>

A shared parser reads each dialect using [separate rules](src/dialects.js). Identical normalized readings can prove agreement immediately. Otherwise the search groups characters that drive all transitions identically. Each pair of states represents every prefix reaching it. Breadth-first order gives a shortest counterexample. Exhaustion with matching end decisions proves equality. Character representatives favor digits, lower case, upper case, other printable ASCII, then remaining scalars.

The [forward machine](src/machine.js) remembers what can follow Python's end anchor. A path can allow any suffix, just a final newline or nothing. Constraints tighten in sequence. When paths meet, retaining the looser one preserves the successful alternative in [this branch example](https://amoghshukla06.github.io/false-friends/#p=%28%3F%3Aa%24%7Ca%29b&python=3.14).

### Lookaheads and the second search

The [reverse machine](src/backward.js) knows the suffix and evaluates nested lookaheads inside out. Try the [password example](https://amoghshukla06.github.io/false-friends/#p=%5E%28%3F%3D.%2A%5BA-Z%5D%29%28%3F%3D.%2A%5Cd%29.%7B8%2C%7D%24&python=3.14). A positive lookahead requires a match at the cursor. A negative one requires failure. Neither consumes a character. Ties are resolved from the end in a reverse search.

The two methods build independent transition logic from a common parser, alphabet and comparison algorithm. The reverse walk checks the forward answer or takes over with the full budget. Lookaheads use reverse search alone. Where both finish, both must agree on the verdict and shortest length, and both replay the witnesses. Follow-up searches use the method that settled the result.

[Explanations](src/explain.js) change rules on the specific witness and look for additional causes. The [rewriter](src/fix.js) changes parsed tokens, keeps literal dollar signs intact, and emits exact ranges for classes. The two obligations are portability and preservation of the original JavaScript language. The report can also show a string Python will start or stop accepting.

</details>

## Tests

<details>
<summary>All 17 groups and their evidence</summary>

Run `npm test`. For recorded Python answers use `FALSE_FRIENDS_RECORDED=1 npm test` in Bash or set `$env:FALSE_FRIENDS_RECORDED='1'` before `npm test` in PowerShell. Clear it with `Remove-Item Env:FALSE_FRIENDS_RECORDED`. To select an installed version, set `FALSE_FRIENDS_PYTHON` to its major and minor number. [Test selection](test/support/python.js)

| Test | File | What it checks |
|---|---|---|
| 1. Answer key | [`test/answer-key.test.js`](test/answer-key.test.js) | Verdicts, shortest lengths and directions across all supported versions. |
| 2. Every character | [`test/every-character.test.js`](test/every-character.test.js) | Digit, word, space, dot and boundary sets across all 1,112,064 Unicode scalars. |
| Options | [`test/options.test.js`](test/options.test.js) | Flags, match modes and case folding against native engines. |
| Without the u flag | [`test/legacy.test.js`](test/legacy.test.js) | Legacy syntax, UTF-16 case mapping, astral partitions and both search directions. |
| 3. Small world | [`test/small-world.test.js`](test/small-world.test.js) | Generated regexes against both engines on 585 strings through length three. |
| 4. Long strings | [`test/long-strings.test.js`](test/long-strings.test.js) | Seeded mutations, lookaheads and pinned [real patterns](test/support/real-patterns.js). |
| 5. Hostile input | [`test/hostile-input.test.js`](test/hostile-input.test.js) | Empty, malformed, huge and ambiguous input, messages and exit codes. |
| 6. Break it on purpose | [`test/break-it.test.js`](test/break-it.test.js) | Switch off language rules and require the answer key to catch each change. |
| 7. Reading | [`test/reading.test.js`](test/reading.test.js) | Load status, parsed shape and behavior against Python and JavaScript. |
| 8. Two methods | [`test/two-methods.test.js`](test/two-methods.test.js) | Reverse search, nested assertions and agreement where both searches finish. |
| 9. Shortest | [`test/small-world.test.js`](test/small-world.test.js) | Exhaustive short-string comparisons check the witness length. |
| 10. Fix | [`test/fix.test.js`](test/fix.test.js) | Both rewrite proofs, changed spans, class membership and copy round trips. |
| 11. Plain source | [`test/plain-source.test.js`](test/plain-source.test.js) | ASCII source, tests, documentation and recorded answers. |
| 12. Upgrades | [`test/upgrades.test.js`](test/upgrades.test.js) | Adjacent Python versions compared with stored engine answers and installed Python. |
| 13. Every runtime | [`test/runtimes.test.js`](test/runtimes.test.js) | Minimum set against brute force, pairwise comparison and native cells. |
| 14. Take-away tests | [`test/evidence.test.js`](test/evidence.test.js) | Standalone replay, generated tests, tampering, missing runtimes and malformed data. |
| 15. Whole schemas | [`test/schema.test.js`](test/schema.test.js) | Keyword locations, duplicate keys, limits, CLI output and census consistency. |
| 16. Readable code | [`test/style.test.js`](test/style.test.js) | Module purpose comments, line lengths and function lengths. |
| Versions | [`test/versions.test.js`](test/versions.test.js) | Recording coverage and differences across Python profiles. |
| Vendored Pyodide | [`test/vendor.test.js`](test/vendor.test.js) | Recorded SHA-256 and file inventory for offline Python. |
| 17. README claims are real | [`test/readme.test.js`](test/readme.test.js) | Relative links, cited tests, census totals, live conflicts and CLI excerpts. |

</details>

For a browser check after `npm start`, open [the live answer key](http://localhost:8080/test/browser.html). It exercises Pyodide, schema rendering and worker recovery after a timeout.

## Edge cases

<details>
<summary>Inputs to try</summary>

- Empty input, empty alternatives, zero repetitions, nullable loops, [word boundaries](https://amoghshukla06.github.io/false-friends/#p=%5Cbcaf%C3%A9%5Cb&python=3.14), leading or final line breaks and embedded control characters.
- [Astral characters](https://amoghshukla06.github.io/false-friends/#p=%5E.%24&python=3.14&legacy=1), combining marks, Unicode whitespace, mixed classes, literal anchors, quotes and JSON escaping. The portable copy tests round-trip through both languages.
- Malformed escapes, reversed ranges, unmatched groups, oversized repetitions, duplicate JSON keys and nested input. See the [parser cases](test/support/reading-patterns.js) and [CLI tests](test/hostile-input.test.js).
- Pasted regex delimiters, accidental trailing newlines and [ambiguous repetitions](https://amoghshukla06.github.io/false-friends/#p=%28a%2B%29%2B%24&python=3.14). Native checks run in workers or a Python subprocess with time limits.

</details>

## Main decisions

Use a proof for the verdict and native examples to catch modeling errors. Keep the two dialects together for review and test the shared parser against real engines. Require both rewrite proofs before suggesting an edit. Keep the core in plain ES modules and ship Pyodide locally so the page works offline. Escape invisible characters in evidence and show code points in the browser.

## How the code is organised

[DESIGN.md](DESIGN.md) maps the parser, matching machines, search, evidence and interfaces. The browser and CLI use the same core. [Test 16](test/style.test.js) checks module introductions, 120-character lines and 80-line functions by indentation, with a line-length exception for verbatim schema fixtures.

## How AI tools were used

I used Claude Code for the initial implementation, tests and follow-up work on the engine and real schema cases. OpenAI Codex contributed the reverse matcher, lookaheads, options, legacy JavaScript, native verification, tests, schema refusal display and documentation. Planning and exploratory checks preceded kickoff. Implementation took place during the competition. Native engine results supply the recorded answers. The [replay tool](tools/replay.mjs) lets readers check exported examples independently.
