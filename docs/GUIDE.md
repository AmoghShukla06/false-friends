# Guide

The reference half of the [README](../README.md): every option, the schema reader and its census, take-away tests, the verdicts, and how the proof works.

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
| `--schema` | All `SAME` | Any `DIFFERENT` or one-loads | Any remaining non-`SAME` | Any neither-loads or bad file | Any internal error |
| `--runtimes` | Same as primary pair; inspect each grid row separately. | | | | |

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

The two methods build their transitions separately but share the parser, alphabet and comparison loop, so they guard against a wrong matcher, not a wrong parse. Pair mode (`--js`) also reuses the same parser and comparison loop, so it is not an independent proof. The parse is checked separately: the per-side differential test, fuzzer, and small-world test compare against real engines, and the [standalone checker](../tools/replay.mjs) replays exported cases without importing any of this code. The reverse walk checks the forward answer (with a 4,096-state budget that can exhaust before finishing), or takes over with the full budget. Patterns with lookaheads use the reverse search alone. `--no-live` and absent runtimes do not confirm live. Where both finish, they must agree on the verdict and the shortest length, and both replay their witnesses. Follow-up searches use whichever method settled the result.

[Explanations](../src/explain.js) switch individual rules off on the specific witness to find each cause. The [rewriter](../src/fix.js) changes parsed tokens, keeps literal dollar signs intact and writes exact ranges for classes. Every rewrite must pass two proofs: the two languages agree on it, and JavaScript's original meaning is unchanged. The report can also show a string Python will start or stop accepting.
