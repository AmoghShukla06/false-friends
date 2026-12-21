# Guide

The reference half of the [README](../README.md): every option, the schema reader and its census, take-away tests, the verdicts, and how the proof works.

## Where is your rule?

- **Same decoded pattern in both languages:** `node src/cli.js '<pattern>'` (default: Python 3.14 `re.search` vs JavaScript `u` mode).
- **Two different texts for one rule:** `node src/cli.js --js '<jsPattern>' '<pyPattern>'` (`--mode`, `--no-u`, flags as needed).
- **Port one meaning to the other language:** `node src/cli.js --translate python-to-js '<pattern>'` (or `js-to-python`).
- **Whole JSON Schema:** `node src/cli.js --schema <your-file.json>`.

Paste raw regex text without JavaScript `/.../` delimiters, string quotes, or JSON double-escaping.

## CI recipe (copy-paste)

For a checkout containing this tool and your schema (Node 22+, pin a reviewed commit of False Friends in CI):

```sh
status=0
node src/cli.js --python 3.14 --schema "$SCHEMA" --json > report.json || status=$?
if test -s report.json; then
  node -e "for(const r of require('./report.json').rows) if(r.verdict !== 'same') console.log(JSON.stringify([r.paths,r.verdict,r.witness]))" || exit 4
fi
exit "$status"
```

Fail on every non-zero exit code. Check property presence for `witness` because the empty string `""` is a valid counterexample. Documented JSON keys per mode:

- **One pattern / `--js`:** `verdict`, optional `witness` (`""` possible), plus `pythonPattern` and `javascriptPattern` for pair mode; `challenge: { checked, alphabet, k }` when the live native challenge runs on `SAME`.
- **`--translate`:** `ok`, `verdict`, and `translation` only on success (`refusal` and optional `witness` on failure).
- **`--fix-candidate`:** `ok`, and `proofs` when candidate proofs ran; `undecided: true` (exit 2) when a proof did not finish, with its `reason`, and `undecidable: true` when a proof is outside the supported profile. REFUSED (exit 1) always comes with a string that shows the failure.
- **`--schema`:** `rows[].paths`, `rows[].verdict`, optional `rows[].witness`.
- **`--runtimes`:** primary `verdict` plus `runtimes`.

## Calculated, recorded or run live

| Kind | What it is | Where |
|---|---|---|
| Proved by calculation | Every verdict, shortest witness, cause and portable rewrite proof. | [compare.js](../src/compare.js), [fix.js](../src/fix.js) |
| Run in real engines | CLI live checks (Node and installed Pythons), bounded native challenge, and browser JS + bundled CPython 3.14 (Pyodide). | [engines.js](../src/engines.js), [native-check.mjs](../tools/native-check.mjs), [web/engines.js](../web/engines.js) |
| Recorded answers | Python versions not installed locally, and tests under `FALSE_FRIENDS_RECORDED=1`. | [test/recorded](../test/recorded), [python.js](../test/support/python.js) |
| Real-world data | 1,048 held-out SchemaStore schemas at commit `b195a869342b6510a541edaddae4b863a30ce188`. | [census.json](census.json), [census.md](census.md) |

## Every runtime at once: the method

The [joint walk](../src/runtimes.js#L144) visits every reachable tuple of states and records a shortest input for each combination of yes and no answers. Each input separates some pairs. A dynamic program keeps the smallest set of inputs for each set of covered pairs, preferring fewer characters when counts tie. A separate pairwise search checks every distinction and its shortest length. A partial walk leaves the unresolved pairs open instead of claiming minimality.

The [version tables](../src/tables) track Unicode 15.0, 15.1, 16.0 and 17.0. U+0660, U+10D40 and U+11DE0 separate three successive groups of engines, and each row is the only one that separates its group. The page runs your browser's JavaScript and the bundled CPython 3.14.2; the other Python columns are calculated. The CLI runs every Python you have installed.

## Take-away tests

Run these from the repository root for [`^\d+$`](https://amoghshukla06.github.io/false-friends/#p=%5E%5Cd%2B%24&python=3.14). The export returns exit code 1 because the pattern differs. Run each line on its own.

```sh
node src/cli.js --tests out '^\d+$'
node --test out/regex.test.mjs
python -m unittest discover -s out -p test_regex.py
node tools/replay.mjs out/evidence.json
```

The two test files use each language's standard test runner. The evidence file stores the pattern, the options, the exact code points of every input, the expected answer in each runtime, and a SHA-256 digest that exposes edits. [replay.mjs](../tools/replay.mjs) imports nothing from the tool: copy it and the JSON into an empty folder and it still checks every cell. A mismatch names the cell; a missing runtime makes the replay incomplete with exit code 2. See the [tampering tests](../test/evidence.test.js).

## Whole schemas

Drop a JSON Schema onto the page, or run `node src/cli.js --schema <your-file.json>` (your own schema file). The [reader](../src/schema.js) visits `pattern` values and `patternProperties` keys (which apply to property names) wherever a validator would use them. It groups repeated regexes, lists their JSON Pointers, and leaves examples, defaults, constants and enum values alone, because those are data. The file never leaves your browser. Select a row to run that pattern in the engines.

A duplicate JSON key is reported with its location, because silently keeping one could hide a rule. Limits: 20 MiB, 256 levels of nesting and 20,000 pattern occurrences. The CLI checks every shown string in the runtimes it finds. Schemas are compared as Python search against JavaScript in Unicode mode.

| Census measure | Result |
|---|---:|
| Schemas read | 1,048 |
| Schemas with regexes | 508 |
| Regex occurrences | 8,539 |
| Distinct patterns | 1,277 |
| DIFFERENT | 1,085 |
| Occurrences of differing patterns | 4,688 |
| Schemas with differences | 419 |
| Proved rewrites | 1,085 |
| Only cause identified was `$` | 815 |
| SAME | 166 |
| WON'T LOAD | 24 |
| UNDECIDED | 2 |
| Changes between Python versions | 131 |
| Live runtime cells | 21,980 |
| Live disagreements | 0 |

The percentage is of distinct patterns in this corpus. A difference can be as small as accepting one final newline, which is the commonest case. The two undecided patterns are longer than the parser's cap. A cell is one runtime's answer on one input.

The [file list](census-files.txt) was fixed before the run and leaves out the schemas used while building the tool. Test 15 checks the stored [results](census.json) and reruns a sample. For a full rerun, use a [SchemaStore checkout at the pinned revision](https://github.com/SchemaStore/schemastore/tree/b195a869342b6510a541edaddae4b863a30ce188), all four Pythons and `node tools/census.mjs <checkout>`. See the [method](census.md) and the [generator](../tools/census.mjs).

## Comparison options

By default the question is whether `re.search(pattern, text)` and `new RegExp(pattern, "u").test(text)` find any match. The CLI prefers an installed Python 3.14, falls back to another supported one, and otherwise uses the newest table. Pin a version with `--python 3.12` up to `--python 3.15`. Use `--json` for machine-readable answers, `--file p.txt` to read a UTF-8 file, or leave out the pattern to be prompted or to pipe it in. One final newline from a file or pipe is removed, with a note.

| Option | What it compares |
|---|---|
| `-i`, `--ignore-case` | [Case folding](https://amoghshukla06.github.io/false-friends/#p=%5E%5Ba-z%5D%2B%24&python=3.14&ignoreCase=1). |
| `-m`, `--multiline` | [Line anchors](https://amoghshukla06.github.io/false-friends/#p=%5Ea%24&python=3.14&multiline=1). JavaScript also treats a carriage return as a line break. |
| `-s`, `--dotall` | [A dot that matches line breaks](https://amoghshukla06.github.io/false-friends/#p=%5E.%24&python=3.14&dotAll=1). |
| `--ascii` | [Python's ASCII rules](https://amoghshukla06.github.io/false-friends/#p=%5E%5Cd%2B%24&python=3.14&ascii=1). |
| `--mode match` or `--mode fullmatch` | [Python anchored at the start](https://amoghshukla06.github.io/false-friends/#p=a&python=3.14&mode=match) or [over the whole string](https://amoghshukla06.github.io/false-friends/#p=a&python=3.14&mode=fullmatch). JavaScript still uses test. |
| `--no-u` | Legacy JavaScript, where [an emoji is two characters to a dot](https://amoghshukla06.github.io/false-friends/#p=%5E.%24&python=3.14&legacy=1). |

### JavaScript without Unicode mode

Without the u flag, JavaScript reads UTF-16 code units, so one astral character drives two steps of the machine (in reverse order for the backward matcher), while the outer search still counts Unicode scalars. The [reader](../src/parse.js) handles legacy identity and octal escapes, incomplete braces, class ranges, control escapes and quantified lookaheads. The [case logic](../src/case.js) covers the single-unit uppercase rules, and [interior matching](../src/interior.js) handles zero-width behaviour between the two halves of a surrogate pair.

[Generated Python tables](../tools/make-tables.py) and native checks cover the character classes. Negated classes are complemented after case expansion. Copy buttons give JSON, JavaScript or Python text; keep the selected operation and flags when you move a pattern to another system.

### Exit codes by mode

| Mode | Exit 0 | Exit 1 | Exit 2 | Exit 3 | Exit 4 |
|---|---|---|---|---|---|
| One pattern, `--js` | `SAME` | `DIFFERENT`, or only one loads | `NOT SUPPORTED`, `UNDECIDED` | Neither loads, or unusable input | Internal error or engine contradiction |
| `--translate` | `TRANSLATED` | `REFUSED` (counterexample) | `NOT SUPPORTED`, `UNDECIDED` | Bad source or unusable input | Contradiction or proof error |
| `--fix-candidate` | `ACCEPTED` | `REFUSED` (failed proof) | Unresolved or unsupported | Unusable original or input | Engine conflict |
| `--schema` | All `SAME` | Any `DIFFERENT` or one-loads | Any remaining non-`SAME` | Any neither-loads, structural problem, or bad file | Live contradiction or internal error |
| `--diff-schema` | No regressions or load failures | Any `newDisagreement`, added diff, new one-side load failure, or switched load side | Same-side load failure, undecided, or unsupported | Structural problem, bad file, or new/added neither-loads | Live contradiction or internal error |
| `--runtimes` | Same as primary pair; inspect each grid row separately. | | | | |

Precedence for `--schema` and `--diff-schema` is identical: a live native contradiction gives 4 first, then any 1, then internal error 4, then 3, then 2, then 0.

| Changed or added pointer load status | Exit | Reported as |
|---|---:|---|
| New pattern loads in neither engine | 3 | `WON'T LOAD` (neither engine loads it) |
| New pattern loads in one engine; old loaded in both or was absent | 1 | `WON'T LOAD` (new incompatibility) |
| Load failure switches side (Python-only to JavaScript-only, or back) | 1 | `WON'T LOAD` (load failure switched side) |
| Same one-side load failure as before | 2 | Still fails to load in X; not compared |
| Old failed in one or neither; new loads in both and agrees | 0 | Resolved |

### Diffing two schemas (`--diff-schema`)

Run `node src/cli.js --diff-schema old.json new.json` (add `--json` for machine-readable output) to find cross-language regressions between two revisions of a JSON Schema. For every pointer holding a `pattern` value or `patternProperties` key present in both schemas with different text, a four-machine product walk over `(P_old, J_old, P_new, J_new)` finds the shortest string in each category:

- **`newDisagreement` (exit 1):** accepted by one engine and rejected by the other in `new`, where `old` agreed. Suggests a proved portable fix when available, and replays the witness live unless `--no-live` is passed.
- **`resolvedDisagreement`:** disagreed in `old`, agrees in `new`.
- **`pythonChanged` / `javascriptChanged`:** acceptance changed in that engine between `old` and `new`.
- **`added` / `removed` / `unchanged`:** pointers only in `new`, only in `old`, or identical.
- **`loadFixed`:** the old pattern failed to load in at least one engine and the new one loads in both and agrees. If the new one loads in both but disagrees, it is a `newDisagreement` with its witness and a suggested fix.

A cut-off walk is always reported as `UNDECIDED` (exit 2), never as clean exit 0. Hostile inputs (duplicate keys, oversized files, deep nesting, non-string `pattern` values) follow the same strict rules as `--schema`.

[CLI implementation](../src/cli.js)

## The five verdicts

| Verdict | What it means |
|---|---|
| SAME | Proved: both answer the same on every input in scope. Live samples cross-check the proof. |
| DIFFERENT | A shortest string that splits them, which side matches, the causes with documentation links, an example the other way round where one exists, and a proved rewrite where one exists. |
| WON'T LOAD | An engine rejects the syntax, with its own error message. |
| NOT SUPPORTED | A named feature prevents a proof. |
| UNDECIDED | A resource budget ran out before a proof, and the answer says which. |

If a real engine disagrees with a single-pattern answer, the result becomes ERROR, with no verdict. The runtime grid marks each live confirmation and discrepancy separately. A missing runtime or a timeout is reported, never hidden.

## Edge cases

- Empty input, empty alternatives, zero repetitions, nullable loops, [word boundaries](https://amoghshukla06.github.io/false-friends/#p=%5Cbcaf%C3%A9%5Cb&python=3.14), leading or final line breaks and embedded control characters.
- [Astral characters](https://amoghshukla06.github.io/false-friends/#p=%5E.%24&python=3.14&legacy=1), combining marks, Unicode whitespace, mixed classes, literal anchors, quotes and JSON escaping. The portable copies round-trip through both languages.
- Malformed escapes, reversed ranges, unmatched groups, oversized repetitions, duplicate JSON keys and deeply nested input. See the [parser cases](../test/support/reading-patterns.js) and [CLI tests](../test/hostile-input.test.js).
- Pasted regex delimiters, accidental trailing newlines and [ambiguous repetitions](https://amoghshukla06.github.io/false-friends/#p=%28a%2B%29%2B%24&python=3.14). Native checks run in workers or a Python subprocess, with time limits.

## The proof, lookaheads and the second search

A shared parser reads each dialect with [its own rules](../src/dialects.js). If the two readings are identical once normalised, they agree, and the proof is immediate. Otherwise the search groups the characters that drive every transition the same way. Each pair of states stands for every prefix that reaches it. Breadth-first order makes the first disagreement a shortest counterexample; running out of pairs with every end decision matching proves equality. When several characters would do, it shows the friendliest: digits, then lower case, upper case, other printable ASCII, then everything else.

The [forward machine](../src/machine.js) remembers what may follow Python's end anchor: any suffix, just a final newline, or nothing. The constraints tighten in sequence. Where paths meet, it keeps the looser one, which preserves the alternative that succeeds, as in [this branch example](https://amoghshukla06.github.io/false-friends/#p=%28%3F%3Aa%24%7Ca%29b&python=3.14).

### Lookaheads

The [reverse machine](../src/backward.js) already knows the suffix, so it evaluates nested lookaheads from the inside out. Try the [password example](https://amoghshukla06.github.io/false-friends/#p=%5E%28%3F%3D.%2A%5BA-Z%5D%29%28%3F%3D.%2A%5Cd%29.%7B8%2C%7D%24&python=3.14). A positive lookahead needs a match at the cursor and a negative one needs a failure; neither consumes a character.

### Lookbehinds

A one-character lookbehind such as `(?<!\d)` is a fact about the previous character, so both machines carry it. A longer one, such as `(?<=USD)` or `(?<!foo|bar)`, is read as a short list of character sequences, at most 16 characters over all of them. The [forward machine](../src/machine.js) keeps one bit for every prefix of every sequence: bit j says the last j characters fitted its first j sets. When a lookbehind is tested, it checks only whether some sequence has just ended. The reverse machine has not read those characters yet, so it declines, and the result says it was proved one way. Try the [USD example](https://amoghshukla06.github.io/false-friends/#p=%28%3F%3C%3DUSD%29%5Cd%2B): Python's `\d` also takes Arabic-Indic digits after USD, and the proved fix is `(?<=USD)[0-9]+`. A lookbehind with an anchor, a lookaround or a varying-length repeat inside is still refused by name.

The two methods build their transitions separately but share the parser, alphabet and comparison loop, so they guard against a wrong matcher, not a wrong parse. Pair mode (`--js`) also reuses the same parser and comparison loop, so it is not an independent proof. The parse is checked separately: the per-side differential test, fuzzer, and small-world test compare against real engines, and the [standalone checker](../tools/replay.mjs) replays exported cases without importing any of this code. The reverse walk checks the forward answer (with a 4,096-state budget that can exhaust before finishing), or takes over with the full budget. Patterns with lookaheads use the reverse search alone. `--no-live` and absent runtimes do not confirm live. Where both finish, they must agree on the verdict and the shortest length, and both replay their witnesses. Follow-up searches use whichever method settled the result.

[Explanations](../src/explain.js) switch individual rules off on the specific witness to find each cause. The [rewriter](../src/fix.js) changes parsed tokens, keeps literal dollar signs intact and writes exact ranges for classes. Every rewrite must pass two proofs: the two languages agree on it, and JavaScript's original meaning is unchanged. The report can also show a string Python will start or stop accepting.

## How it works

```mermaid
flowchart LR
  A[Read the pattern twice:<br/>Python rules, JavaScript rules] --> B[Build a matching<br/>machine for each]
  B --> C{Walk both machines<br/>side by side}
  C -->|a pair of states disagrees| D[Shortest string<br/>and its causes]
  D --> E[Rewrite, then prove it<br/>two ways]
  C -->|every pair agrees| F[SAME, proved]
  E --> G[Rerun every string<br/>in the real engines]
  F --> G
  classDef py fill:#edf1ff,stroke:#3b5bdb,color:#1a1d33
  classDef diff fill:#fcebf1,stroke:#c2255c,color:#1a1d33
  classDef same fill:#e3f5f8,stroke:#0a6c7c,color:#1a1d33
  class A,B,C py
  class D,E diff
  class F,G same
```

## Test inventory

20 numbered tests and fourteen supporting suites (including `test/native-check.test.js`):

| Test | File | What it checks |
|---|---|---|
| 1. Answer key | [`test/answer-key.test.js`](../test/answer-key.test.js) | Verdicts, shortest lengths and directions across all supported versions. |
| 2. Every character | [`test/every-character.test.js`](../test/every-character.test.js) | Digit, word, space, dot and boundary sets across all 1,112,064 Unicode scalars. |
| 3. Small world | [`test/small-world.test.js`](../test/small-world.test.js) | Generated regexes against both engines on 585 strings up to length three, plus the astral-interior sweep. |
| 4. Long strings | [`test/long-strings.test.js`](../test/long-strings.test.js) | Seeded mutations, lookaheads and pinned [real patterns](../test/support/real-patterns.js). |
| 5. Hostile input | [`test/hostile-input.test.js`](../test/hostile-input.test.js) | Empty, malformed, huge and ambiguous input, the messages, and exit codes. |
| 6. Break it on purpose | [`test/break-it.test.js`](../test/break-it.test.js) | Switch off each language rule; the answer key must catch every change, and each rule the page's **Break the model** offers gives a wrong SAME that the real engines catch. |
| 7. Reading | [`test/reading.test.js`](../test/reading.test.js) | Load status, parsed shape, per-side differential and behaviour against Python and JavaScript. |
| 8. Two methods | [`test/two-methods.test.js`](../test/two-methods.test.js) | Reverse search, nested assertions, and agreement wherever both searches finish. |
| 9. Shortest | [`test/small-world.test.js`](../test/small-world.test.js) | Exhaustive comparisons of shorter strings confirm the witness length. |
| 10. Fix | [`test/fix.test.js`](../test/fix.test.js) | Both rewrite proofs, hand-written candidates, changed spans, class membership and copy round trips. |
| 11. Plain source | [`test/plain-source.test.js`](../test/plain-source.test.js) | ASCII source, tests, documentation and recorded answers. |
| 12. Upgrades | [`test/upgrades.test.js`](../test/upgrades.test.js) | Adjacent Python versions against stored engine answers and installed Python. |
| 13. Every runtime | [`test/runtimes.test.js`](../test/runtimes.test.js) | The fewest inputs against brute force, pairwise comparison and native cells. |
| 14. Take-away tests | [`test/evidence.test.js`](../test/evidence.test.js) | Standalone replay, generated tests, tampering, missing runtimes and malformed data. |
| 15. Whole schemas | [`test/schema.test.js`](../test/schema.test.js) | Keyword locations, duplicate keys, limits, CLI output, CI recipe and census consistency. |
| 16. Readable code | [`test/style.test.js`](../test/style.test.js) | Module purpose comments, line lengths and function lengths. |
| 17. README claims are real | [`test/readme.test.js`](../test/readme.test.js) | Relative links, cited tests, census totals, CLI excerpts and images drawn from the tool. |
| 18. Against hand-written tests | [`test/benchmark.test.js`](../test/benchmark.test.js) | The stored benchmark adds up, quotes match, and a rerun in the real engines gives the same numbers. |
| 19. Translations are proved | [`test/translate.test.js`](../test/translate.test.js) | Every row of both translation tables gives the text expected; pair mode calls each SAME, and the real engines agree on the probe strings. |
| 20. Two patterns | [`test/pairs.test.js`](../test/pairs.test.js) | A Python text against a JavaScript text, including Home Assistant, `\p{...}` and the astral-interior regressions. |
| Options | [`test/options.test.js`](../test/options.test.js) | Flags, match modes and case folding against native engines. |
| Without the u flag | [`test/legacy.test.js`](../test/legacy.test.js) | Legacy syntax, UTF-16 case mapping, astral partitions and both search directions. |
| Versions | [`test/versions.test.js`](../test/versions.test.js) | Recording coverage and differences across Python profiles. |
| Bundled Pyodide | [`test/vendor.test.js`](../test/vendor.test.js) | Recorded SHA-256 and file inventory for the offline Python. |
| Scorecard | [`test/verify.test.js`](../test/verify.test.js) | Section coverage, zero-check failure, TAP/replay/table parsers and recorded scorecard checks. |
| Seeded fuzzing | [`test/fuzz.test.js`](../test/fuzz.test.js) | 2,000 random regexes (20,000 under `--full`); SAME and DIFFERENT answers checked in live engines; 100 CLI runs. |
| Pages bundle | [`test/pages.test.js`](../test/pages.test.js) | Every asset and import reachable from `index.html` and `web/` is copied by `pages.yml`, plus workflow contract. |
| Threat model | [`test/threats.test.js`](../test/threats.test.js) | No HTML injection or network uploads, isolated Python `-I`, and server path-traversal refusal. |
| Native challenge | [`test/native-check.test.js`](../test/native-check.test.js) | Standalone `tools/native-check.mjs` away from the repo, cat pair, positive control, guards, live CLI wiring, ES-module callers, the page's **Challenge this proof** sharing its scan character for character, fold partners under case folding, and the composed attacks of `tools/attack.mjs` (planted wrong claims caught, a live slice, the recorded sweep). |
| Same answer anywhere | [`test/deterministic.test.js`](../test/deterministic.test.js) | A clock that jumps an hour per call changes no verdict, runtime grid, schema scan or diff; the same work is counted every run; no limit is measured in time. |
| SchemaStore history | [`test/history.test.js`](../test/history.test.js) | The log reader and edit finder, then every recorded regression, repair and portable-to-false-friend edit re-derived from scratch. |
| Live replay | [`test/live-replay.test.js`](../test/live-replay.test.js) | Schema, runtime grid, upgrade and schema-diff strings replayed in the real engines; a planted wrong side is caught. |
| Structured strings | [`test/structured-strings.test.js`](../test/structured-strings.test.js) | The challenge's string builder: alphabet text round trips, fold partners, enumeration counts. |
| Type check | [`test/typecheck.test.js`](../test/typecheck.test.js) | `tsconfig.json` keeps every strict option but `noImplicitAny`; `tsc` reports no errors where TypeScript is installed. |

## How it is judged, and where to look

| Criterion | Where the evidence is |
|---|---|
| Functionality | The [CLI](../src/cli.js), the [offline page](../index.html) with its [challenge, break-the-model and hunt panels](../README.md#challenge-it-in-the-page), the [CI recipe](#ci-recipe-copy-paste) and the [take-away tests](#take-away-tests) that replay anywhere. |
| Discipline Mastery | [Hostile input](../test/hostile-input.test.js), [checks in five real runtimes](../test/runtimes.test.js), the [standalone native challenge](../tools/native-check.mjs), [composed attacks judged by it](../tools/attack.mjs) ([record](attack.json)), and [rules broken on purpose](../test/break-it.test.js). |
| Code Quality | The [module guide](../DESIGN.md), [source rules](../test/style.test.js) and [README checks](../test/readme.test.js). |
| Innovation | [Proved translation both ways](../README.md#translate-with-a-proof), [two texts of one rule](../README.md#two-patterns), the [fewest distinguishing inputs](../src/runtimes.js#L245), [meaning-preserving rewrites](../src/fix.js#L162), [checking your own fix](../README.md#try-your-own-fix), the [held-out census](census.md) and the [benchmark](../README.md#against-hand-written-tests). |
