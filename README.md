# False Friends

**Discipline: Precision.** Code Olympics Winter Championship 2026.

A regex that works in Python can quietly mean something else in JavaScript. Type one pattern: False Friends either **proves** that Python and JavaScript accept exactly the same strings, or shows the **shortest string** that splits them and explains why.

```text
$ node src/cli.js '^\d+$'
pattern        ^\d+$
DIFFERENT      Python 3.14 matches, JavaScript does not
shortest       "\u0660"  U+0660 ARABIC-INDIC DIGIT ZERO
               Proved two ways: left to right and right to left find the same shortest length.
why            Python's \d accepts digits from many scripts. JavaScript's is 0-9 only.
also           "0\n"  (Python 3.14 only)
               Python's $ also matches just before a newline at the very end. JavaScript's $ matches only at the end.
portable       ^[0-9]+(?![\s\S])
                ^^^^^ ^^^^^^^^^^
proof          Python 3.14 and JavaScript agree on it, and JavaScript's meaning is unchanged
Python stops   "\u0660"  U+0660 ARABIC-INDIC DIGIT ZERO  (shortest string it no longer matches)
run live       JavaScript: no match    Python: match
               portable version: 503 strings, both engines agree, JavaScript answers as before
engines        Python 3.14.11, JavaScript (Node 24.15.0)
```

`^\d+$` looks like "digits only" in both languages. In Python it also accepts Arabic-Indic digits, and a trailing newline. False Friends rewrites only the parts that cause the difference (marked `^`), proves the result, and checks it in both real engines. Checked on its own, the portable version is SAME:

```text
$ node src/cli.js '^[0-9]+(?![\s\S])'
pattern        ^[0-9]+(?![\s\S])
SAME           Python 3.14 and JavaScript agree on every string
proof          both languages read the pattern identically
               Proved two ways: left to right and right to left each cover every string.
run live       500 strings built from the pattern: both engines agree
engines        Python 3.14.11, JavaScript (Node 24.15.0)
```

> **On real data it was not built on:** across 1,048 unseen SchemaStore schemas, 1,085 of 1,277 distinct regexes (85%) accept a different set of strings in Python 3.14 than in JavaScript. A proved portable version was found for 1,084 of them, and all 21,980 strings the tool showed were run in Node and real Python 3.12, 3.13, 3.14 and 3.15 with 0 disagreements. Most differ only through `$` (815); 270 also differ in digits, `.`, spaces or word characters. Full results: [docs/census.md](docs/census.md).

## Run it

Needs **Node 22 or newer**. Nothing to install: no dependencies.

```text
git clone <this repository>
cd false-friends
npm start                        # the web page, at http://localhost:8080
node src/cli.js '^\d+$'          # one pattern (single quotes in PowerShell and bash)
node src/cli.js --file p.txt     # a pattern from a file
node src/cli.js                  # asks for a pattern
node src/cli.js -i --mode fullmatch '^[a-z]+$' # compare options
node src/cli.js --json '^\w+$'   # machine-readable result
node src/cli.js --runtimes '^\d+$'   # JavaScript and every Python at once
node src/cli.js --tests out '^\d+$'  # those inputs as test files
node src/cli.js --schema my.schema.json  # every regex in a JSON Schema
npm test                         # the whole test suite, one command
```

**The web page** answers at once, then confirms every answer in two real engines running inside the page: this browser's own JavaScript, and **real CPython 3.14.2** compiled to WebAssembly ([Pyodide](https://pyodide.org/) 314.0.8). Pyodide is kept in [`vendor/pyodide`](vendor/pyodide) (13 MB, checked against the published checksum by [`test/vendor.test.js`](test/vendor.test.js)), so the page works with no internet connection. Strings are drawn as code-chart cells, so an invisible or look-alike character can't hide. Each DIFFERENT answer shows its portable version with the changed parts highlighted before and after, and buttons that copy it as JSON, as JavaScript or as a Python string. The address keeps the pattern, so any answer can be shared as a link. If PowerShell blocks `npm`, run `node serve.js` instead.

**Python is optional on the command line.** With Python 3.12, 3.13, 3.14 or 3.15 installed, the tool compares against that version (3.14 first, if several are installed) and checks every answer live in real Python. Without one, it compares against the newest table, 3.15, the calculated answer still appears, and the output says Python was not checked live. Choose a version with `--python 3.12`.

Exit codes, for scripts and CI: `0` SAME, `1` DIFFERENT (or only one language loads it), `2` NOT SUPPORTED or UNDECIDED, `3` neither language loads it or the input is unusable, `4` internal error.

## Every runtime at once

Each Python release brings a newer Unicode: 3.12 uses Unicode 15.0, 3.13 uses 15.1, 3.14 uses 16.0 and 3.15 uses 17.0. With every release `\w` gains letters (622, then 4,382, then 4,657) and `\d` gains digits (80 in 3.14, 10 in 3.15). So one regex can mean different things in JavaScript and in each Python. Add `--runtimes` to compare all five at once:

```text
$ node src/cli.js --runtimes '^\d+$'
every runtime  3 inputs tell apart all 9 pairs of runtimes that differ (of 10); no fewer can
               input                       JS    3.12  3.13  3.14  3.15
               "\ud807\udde0"              no*   no*   no*   no*   yes*
               "\ud803\udd40"              no*   no*   no*   yes*  yes*
               "\u0660"                    no*   yes*  yes*  yes*  yes*
               * run live here and agreed    ! run live here and DISAGREED
same always    3.12 = 3.13
```

The three inputs are U+11DE0 (a digit new in Unicode 17), U+10D40 GARAY DIGIT ZERO (new in Unicode 16) and U+0660 ARABIC-INDIC DIGIT ZERO. Put them in a regression test and it fails on any change of runtime that changes this regex's meaning.

[`src/runtimes.js`](src/runtimes.js) walks all five readings together over every string, shortest first, and records each pattern of yes and no answers the first time it appears, so each comes with its shortest string. The walk does not stop at the first difference: only once no new state appears is the list complete, and only then are the inputs called the fewest. Picking them is an exact search over every subset (at most 32 patterns of answers and 10 pairs). Before the grid is shown, every pair of runtimes is also compared by the ordinary two-way comparison: both must agree on whether the pair differs, and on the length of the shortest string that tells them apart. If they disagree, no grid is shown.

On the 50 real schema patterns in test 4, 49 walks finish (the 5,067-character one from `tsconfig.json` stops at its limit), and 35 patterns need at least one input: 28 need 1, one needs 2, five need 3, and `codecov.json`'s `^[\w\-.]+$` needs 4, one per Unicode version plus JavaScript. The page shows the same grid under every answer, with a switch per input: switch one off and it names the pairs of runtimes that no remaining input tells apart. JavaScript and Python 3.14 run live in the page.

### Take the inputs away as tests

`--tests <folder>` writes the grid's inputs as three files that need nothing from this project:

```text
$ node src/cli.js --tests out '^\d+$'
$ node --test out/regex.test.mjs        # JavaScript: this Node
$ cd out && python -m unittest test_regex   # each Python checks its own column
$ node tools/replay.mjs out/evidence.json
pattern  "^\\d+$"
ran   JavaScript (Node 24.15.0)
ran   Python 3.12 (Python 3.12.10)
ran   Python 3.13 (Python 3.13.17)
ran   Python 3.14 (Python 3.14.11)
ran   Python 3.15 (Python 3.15.3)
15 of 15 cells matched, 0 disagreed, 0 not run
```

`evidence.json` holds the pattern, how each language is called, and each input as exact code points with the answer each runtime should give, plus a SHA-256 of its own contents so a hand edit is caught. [`tools/replay.mjs`](tools/replay.mjs) is the second opinion: one file that imports only Node's own modules, so it can be copied anywhere with the evidence. It runs every cell in the real runtimes and names any cell that disagrees. It exits 0 only when every cell was run and matched; 1 when a cell disagrees or the file is broken, edited or empty; 2 when nothing disagreed but a runtime is not installed, because a cell that was not run never counts as a pass. The page has the same three files as downloads under the grid.

`--versions` still prints the older report: each Python against JavaScript, and what changes on each upgrade.

## Whole schemas

A JSON Schema's `pattern` is meant as a JavaScript regex, matched anywhere in the string, but Python validators such as `jsonschema` run it with `re.search`. So a schema can accept a value in a Python service that the same schema rejects in a JavaScript one. `--schema` checks every regex in a schema file, as validators use them:

```text
$ node src/cli.js --schema pubspec.json
schema         pubspec.json: 8 patterns, 8 distinct
compared       re.search(pattern, text) in Python 3.14 against new RegExp(pattern, "u").test(text)
verdicts       DIFFERENT 7    SAME 1

DIFFERENT      ^.+\.(png|jpg|gif|webp)$
               at /properties/screenshots/items/properties/path/pattern
               "\r.gif" matches only in Python 3.14
               run live: both engines agree
               portable: ^[^\n\r\u2028\u2029]+\.(png|jpg|gif|webp)(?![\s\S])
...
```

[`src/schema.js`](src/schema.js) finds each `pattern` value and each `patternProperties` key by following JSON Schema's own keywords (`properties`, `items`, `allOf`, `if`/`then`/`else`, `$defs`, `definitions` and the rest), so a property that happens to be named `pattern`, or a pattern quoted in `examples`, `enum`, `default` or `const`, is never taken for a rule. Each place is given as a JSON Pointer, with `~` and `/` in keys escaped. The file is read by a strict reader instead of `JSON.parse`, because `JSON.parse` silently keeps the last of two equal keys, so a rule could hide behind a duplicate: a duplicate key is refused with its line and column. Files over 20 MB, nesting deeper than 256 levels and more than 20,000 regexes are refused with a message. Each distinct regex is compared once, and every DIFFERENT string is run live. The page has the same check: drop a schema file under the examples, and it is read in the page, never uploaded.

### The census

[`tools/census.mjs`](tools/census.mjs) runs that check over every schema in SchemaStore at the commit test 4 uses, leaving out the 15 files opened while building the tool. The file list, [docs/census-files.txt](docs/census-files.txt), was fixed before the first run. It writes [docs/census.md](docs/census.md) and one row per distinct regex in [docs/census.json](docs/census.json). Every string it shows, the Python 3.14 difference and every cell of the five-runtime grid, is run in Node and each installed Python.

| | |
|---|---|
| Schemas | 1,048 unseen; 508 contain regexes, none refused |
| Regexes | 8,539, of which 1,277 distinct |
| DIFFERENT, Python 3.14 against JavaScript | 1,085 (85%), used 4,688 times in 419 schemas |
| Portable version proved | 1,084 of the 1,085 |
| SAME, proved | 166 |
| WON'T LOAD | 24, all JavaScript-only syntax: `(?<name>...)` groups and `\p{...}` classes |
| UNDECIDED | 2, at 5,067 and 46,277 characters, past the 4,096 limit |
| Change across Python 3.12 to 3.15 | 131 |
| Live cells, Node and Python 3.12 to 3.15 | 21,980, 0 disagreements |

To make it again: clone SchemaStore, check out commit `b195a869342b6510a541edaddae4b863a30ce188`, and run `node tools/census.mjs <checkout>` (about a minute). Test 15 checks the committed results without the checkout: the file list leaves out every development file, the numbers add up, and every 25th row gives the same verdict and string with the code as it is now.

## Comparison options

The browser controls and CLI switches select matching semantics before parsing. Use `-i` or `--ignore-case` for case-insensitive matching, `-m` or `--multiline` for line anchors, and `-s` or `--dotall` for dot-all. `--ascii` applies Python's ASCII flag. `--mode match` and `--mode fullmatch` constrain Python's operation while JavaScript continues to use RegExp.test. Flags can be combined and are included in the shareable browser URL and JSON response.

```text
$ node src/cli.js -m '^a$'
pattern        ^a$
compared       re.search(pattern, text, re.M) against new RegExp(pattern, "um").test(text)
DIFFERENT      JavaScript matches, Python 3.14 does not
shortest       "a\r"
why            With multi-line on, Python's $ matches before LF or at the end. JavaScript's also matches before CR, U+2028 and U+2029.
portable       none. With multi-line on, JavaScript's ^ also matches after CR, U+2028 and U+2029. Matching that in Python would need a lookbehind, which this tool does not write.
```

When no portable version exists, the output names the option behind the difference: case folding, multi-line `^`, the Python operation, or JavaScript's legacy mode.

The case tables in src/tables are generated from each CPython's own case mapping and checked using native re. JavaScript casing candidates come from the running engine and are confirmed through Unicode RegExp. Negated classes are complemented after case expansion. The native checks include all scalar values for selected classes in Unicode and ASCII ignore-case mode.

The portable rewrite proofs use the selected options. Copies include the relevant JavaScript flags and Python call when options differ from the default. JSON copies contain the pattern string alone, so external schema configurations must provide any necessary matching semantics separately.

The JavaScript matcher probes whether its engine recognizes zero-width matches between the UTF-16 halves of an astral character. Both matching directions account for that behavior on scalar inputs.

## JavaScript without Unicode mode

Try `node src/cli.js --no-u '^.$'`. Python treats an emoji as one code point. Legacy JavaScript reads its two UTF-16 code units, so its anchored single dot rejects it. Other differences include `\Afoo\Z`, which JavaScript reads as the literal text AfooZ in legacy mode, and `^\uD83D\uDE00$`, which matches a real emoji only in JavaScript.

The search alphabet still consists of Unicode scalar values, so breadth-first search measures shortest witnesses in code points. For legacy JavaScript, the alphabet is refined by the character-set membership of each UTF-16 half. Each scalar transition then performs one or two unit transitions in its own unit alphabet. Backward search takes the units in the opposite order. This preserves the same witness metric, while assertions and repeats run at the actual JavaScript code-unit positions.

The parser handles Annex B identity escapes, octal escapes, incomplete brace quantifiers, character-class ranges, control escapes and quantified lookaheads. Legacy case folding follows single-unit uppercase canonicalization and the ASCII restriction. Backreferences, lookbehind, property escapes in Unicode mode and inline flag groups retain their existing explicit refusals. Rewrites still require the two proofs under the selected options.

## What it compares

| | Python | JavaScript |
|---|---|---|
| Call | `re.search`, `re.match` or `re.fullmatch` | `new RegExp(pattern, flags).test(text)` (Unicode mode plus selected flags) |
| Version | 3.12, 3.13, 3.14 and 3.15, each with its own character table | the running Node |

- **The question:** does the pattern match anywhere in the string? Captured groups, match positions and speed are **not** compared.
- **The strings:** every Unicode string of any length, except strings containing lone surrogates.
- **"Shortest"** counts Unicode characters, not JavaScript's `.length`. Ties are broken in a fixed order: digits, lowercase, uppercase, other ASCII, then the rest, reading left to right. Answers for lookaheads are found right to left, so their ties are broken from the end.
- **The `u` flag** comes first because the JSON Schema standard recommends it for `pattern`. Use the browser checkbox or `--no-u` to compare with UTF-16 code-unit matching and legacy JavaScript syntax.

## The five verdicts

| Verdict | Meaning |
|---|---|
| **SAME** | Proved for every string. Also checked on 500 strings built from the pattern, in both real engines. |
| **DIFFERENT** | A real string that one language matches and the other doesn't, and no shorter one exists. Shown with its cause, more causes if there are several, the shortest string the other way round if there is one, and a **portable version** proved to mean the same in both (or the reason there is none). |
| **WON'T LOAD** | One or both languages reject the pattern. Says which, with each engine's own error. |
| **NOT SUPPORTED** | Both load it, but it uses a feature False Friends can't reason about yet. The feature is named. |
| **UNDECIDED** | A limit was reached. Says which, and the longest string length fully checked. |

If a calculated answer ever disagrees with a real engine, the tool prints **ERROR** and no verdict. A wrong SAME would be the worst possible failure, so it is never guessed.

## How it works

1. **Read the pattern twice.** One parser reads it with Python's rules and again with JavaScript's. The rules that differ sit side by side in [`src/dialects.js`](src/dialects.js), each with a link to its documentation. Python's `\d`, `\w` and `\s` are not typed in by hand: [`tools/make-tables.py`](tools/make-tables.py) asks Python's own `re` about every Unicode character, once per version. The 3.14 table was made by running that same script inside Pyodide's Python 3.14.2 ([`tools/make-tables.html`](tools/make-tables.html)), the Python the page will run.
2. **Shortcut, checked.** If both readings are identical piece by piece, they behave identically. For the answer shown, the walks below still run, as a check on that shortcut; inside the fix proofs the shortcut is used alone.
3. **Build two machines.** Each reading becomes a machine that follows every possible match at once, without backtracking ([`src/machine.js`](src/machine.js)). Characters that behave the same everywhere in both machines are grouped, so a million characters become a handful of groups.
4. **Walk them side by side** ([`src/compare.js`](src/compare.js)), shortest strings first. Each pair of machine states stands for every string that leads to it. When no new pairs appear, every string has been covered: that is the proof of SAME. The first pair where one machine accepts and the other doesn't gives the shortest string that splits them.
5. **Explain** ([`src/explain.js`](src/explain.js)). Switch one Python rule at a time to JavaScript's and test the witness string only. The rule that flips the answer is the cause. Keep it switched and compare again to find the next cause. On SemVer this finds `$` first (`"0.0.0\n"`), then `\d` (`"0.0.1\u0660"`).
6. **Check in the real engines** ([`src/live.js`](src/live.js)). On the command line ([`src/engines.js`](src/engines.js)), JavaScript runs in a worker thread and Python in one long-running process. On the page ([`web/engines.js`](web/engines.js)), JavaScript runs in a web worker and Python in a Pyodide worker, with a **spare Python worker** ready. Each request has a 1.5-second limit: a pattern that freezes an engine gets that engine stopped and replaced, and the tool keeps answering. Both sides send the same requests to the same Python code, [`src/python-helper.py`](src/python-helper.py).

7. **Write the portable version** ([`src/fix.js`](src/fix.js)). Rewrite the parsed pattern, never the raw text: each part a found cause points to gets JavaScript's meaning spelled out so Python reads it the same way. `\d` becomes `[0-9]`, `.` becomes `[^\n\r\u2028\u2029]`, `$` becomes `(?![\s\S])` ("nothing may follow"), and a bracket class containing `\d`, `\w` or `\s` becomes the exact set JavaScript gives it, written as ranges. Everything else stays as typed, including `[$]`. Then **two proofs** over every string: Python and JavaScript agree on the new pattern, and JavaScript accepts exactly what it accepted before. Proof 1 alone is not enough: `^0(?![\s\S])` is portable, but it is no fix for `^\d$`. Only then is it shown, with the shortest string Python stops matching (and starts matching, if any), and it is checked again in both real engines.

Python's `$` needed the most care. It matches at the end **or just before a final newline**, so the machine notes, for each active position, whether the rest of the string may still be anything, may only be one final `"\n"`, or must be nothing. Along one path the stricter note wins; where two paths meet, the looser one does. That is why `(?:a$|a)b` is correctly SAME.

## Lookaheads and the second search

Try `^(?=.*[A-Z])(?=.*\d).{8,}$` in the password example. A positive lookahead requires its body to match at the current cursor. A negative lookahead requires it to fail there. Neither moves the cursor.

[The reverse matcher](src/backward.js) builds its own graph from the parsed expression. At each position it records which parts can finish on the known suffix. It evaluates nested lookaheads from the inside out before following their parent edges. Each successful position enters the worklist once per cursor, even in a nullable loop. The next prepended character settles word boundaries and the beginning of the input.

The two methods share the parser, the character groups and the side-by-side walk, but each builds its own machine and works out its own steps. For the answer shown, left to right runs first, because its states are cheap. Right to left then checks it on a budget of 4,096 states, or takes over with the full budget when left to right runs out. When both finish, their verdicts and shortest lengths must agree, and every string either one found is replayed on both; any disagreement gives ERROR instead of a verdict. Lookaheads go right to left only. The follow-up searches (the other way round, the causes, the fix proofs) use only the method that settled the answer. The output says which: "Proved two ways", or "Proved one way" and why.

Each method is small where the other is huge. For `(?:a|b)*a(?:a|b){20}$`, left to right runs out of states; right to left finds a shortest difference of 22 characters, including the final newline. For `^(?:a|b){20}a` it is the other way round.

## How the code is organised

[DESIGN.md](DESIGN.md) maps the modules and which way they depend on each other, lists the rules every module follows, and says where to start reading. The calculation in `src/` runs unchanged in Node and in the browser, with no dependencies and no build step. Test 16 keeps the code readable: no line over 120 characters, no function over 80 lines, and every module opens with a comment saying what it is for. The longest function outside the tests is 72 lines.

## Tests

`npm test` runs everything with `node --test`, with no skipped tests: about a minute with Python installed, about 15 seconds on the recorded answers.

| Test | File | What it proves |
|---|---|---|
| 1. Answer key | [`test/answer-key.test.js`](test/answer-key.test.js) | 58 rows (56 patterns) with answers found in the real engines, never by this tool: verdict, string length and direction, for each Python version, confirmed live |
| 2. Every character | [`test/every-character.test.js`](test/every-character.test.js) | `\d \w \s`, the dot and the `\b` word set match each real engine on all 1,112,064 characters, and each version's table matches answers recorded from that version |
| Options | [`test/options.test.js`](test/options.test.js) | Real-engine checks for flag combinations, match modes and every Unicode scalar for selected case-insensitive classes across Python 3.12 through 3.15 and Node |
| Without the u flag | [`test/legacy.test.js`](test/legacy.test.js) | Native legacy syntax and match answers, both search directions, UTF-16 case equivalence over all 65,536 units, and exhaustive astral partition checks |
| 3. Small world | [`test/small-world.test.js`](test/small-world.test.js) | 2,652 generated patterns on all 585 strings of length 0 to 3 over 8 tricky characters give each engine's real answer; no SAME where the engines split |
| 4. Long strings | [`test/long-strings.test.js`](test/long-strings.test.js) | 4,642 strings of up to 40 characters, built by walking each of 103 patterns and changing a character or two, with a fixed seed: both methods give each real engine's answer, and every SAME is backed by both engines agreeing on all of its strings. The patterns are the answer key, the lookaheads, and 50 real patterns from 11 [SchemaStore](https://github.com/SchemaStore/schemastore) JSON schemas, each with a source link pinned to one commit ([`test/support/real-patterns.js`](test/support/real-patterns.js)) |
| 5. Hostile input | [`test/hostile-input.test.js`](test/hostile-input.test.js) | Empty, malformed, huge and ambiguous input: a clear message and a documented exit code, never a crash |
| 6. Break it on purpose | [`test/break-it.test.js`](test/break-it.test.js) | Each of the 7 language rules, and the 3.14 `\z` rule, is switched off in turn; the answer key catches every one on a named row |
| 7. Reading | [`test/reading.test.js`](test/reading.test.js) | 3,366 patterns load (or fail) exactly as in Python and V8; shape (shortest and longest match, number of groups) equals Python's own parser `re._parser`; behaviour equals both engines on the small-world strings |
| 8. Two methods | [`test/two-methods.test.js`](test/two-methods.test.js) | Left to right and right to left give the same verdict and shortest length on every answer-key and small-world pattern; 22 lookaheads, nested, negative and nullable, match both real engines on every small-world string; right to left answers where left to right runs out, and limits give UNDECIDED |
| 9. Shortest | [`test/small-world.test.js`](test/small-world.test.js) | For 2,652 generated patterns and the lookaheads, brute force over all 585 small-world strings finds no split shorter than the tool's string |
| 10. Fix | [`test/fix.test.js`](test/fix.test.js) | Both proofs are required (the bad fix `^0(?![\s\S])` is rejected); a portable pattern is left alone; every answer-key DIFFERENT row gets a proved portable version, or the reason `\b` or `\B` has none; every class the fix writes means exactly its set on all 1,112,064 characters in both real engines; all three copy formats give back the exact pattern, read by real Python and Node |
| 11. Plain source | [`test/plain-source.test.js`](test/plain-source.test.js) | No file contains a non-ASCII or invisible character |
| 12. Upgrades | [`test/upgrades.test.js`](test/upgrades.test.js) | For each upgrade, 3.12 to 3.13 to 3.14 to 3.15, and 66 patterns (the 50 real ones among them): a SAME is backed by real Python on both sides agreeing on all 19,322 strings made from the characters an upgrade adds, and every string the tool shows splits the two real Pythons the way it says. Answers are recorded from all four Pythons, and the installed one is run live |
| 13. Every runtime | [`test/runtimes.test.js`](test/runtimes.test.js) | For 75 patterns (the 50 real ones among them), every input the grid shows gets exactly the claimed answer from all five real runtimes: Node live, each Python recorded from that real Python and the installed one live; the fewest inputs equal a brute-force search over every subset; each pair differs exactly when the two-way comparison says so |
| 14. Take-away tests | [`test/evidence.test.js`](test/evidence.test.js) | For 10 patterns across every option, the exported evidence passes `tools/replay.mjs` copied alone into an empty folder, and the exported `node:test` and `unittest` files pass in Node and the installed Python. A flipped answer fails, naming the exact cell; so does a changed pattern; a hand edit is caught by the digest before anything runs; an empty case list and seven kinds of broken file fail with a clear message; a runtime that is not installed gives exit 2, never a pass. The checker imports only `node:` modules |
| 15. Whole schemas | [`test/schema.test.js`](test/schema.test.js) | The walk finds patterns in every kind of subschema, escapes `~` and `/` in pointers, and ignores a property named `pattern` and patterns quoted in `examples`, `enum`, `default` or `const`; the strict reader matches `JSON.parse` on valid JSON, refuses duplicate keys with their line, and gives a line and column for 15 kinds of malformed file; size, depth and count limits; the tsconfig pattern ends UNDECIDED; `--schema` text, JSON and exit codes. The committed census: file list, totals, and a sample rerun against the code as it is now |
| 16. Readable code | [`test/style.test.js`](test/style.test.js) | No line over 120 characters, every module opens with a comment saying what it is for, and no function over 80 lines, in every source, web, tool and test file; it also prints the largest file and the longest function |
| Versions | [`test/versions.test.js`](test/versions.test.js) | The answers recorded from Python 3.12 to 3.15 differ only where the two version rules say they should |
| Vendored Pyodide | [`test/vendor.test.js`](test/vendor.test.js) | Every file in `vendor/pyodide` matches the checksum recorded when it was fetched, and it is Python 3.14.2 |
| Answer key in the browser | [`test/browser.html`](test/browser.html) | Open it after `npm start`: every answer-key row for Python 3.14, run live in Pyodide and the browser (58 checks, including each portable version), plus a frozen JavaScript regex and a frozen Python regex, each stopped after 1.5 seconds with the next check still answered |

Expected answers come from the real engines or from reasoning, never from False Friends itself. **Which Python:** if Python 3.12 to 3.15 is installed, the tests use it live (`FALSE_FRIENDS_PYTHON=3.12 npm test` picks one). If not, they use answers recorded from real Python 3.12.10, 3.13.17, 3.14.11 and 3.15.3 by [`test/record.js`](test/record.js) and print `Python not found: using recorded answers from 3.15`. Every version's table and answer-key rows are tested in every run either way. CI runs the suite live against each of the four versions, and once with no Python at all.

The recordings also show what changed between versions, which is exactly what the version rules in [`src/dialects.js`](src/dialects.js) predict: 3.12 answers all 6,143 recorded patterns as 3.13 does, and 3.14 and 3.15 differ from them only on `\B` and `\z`. The 3.14 table made in Pyodide's 3.14.2 is identical to one made by an installed 3.14.11.

## Edge cases

**Covered, each by a test:**

- **Empty:** the empty pattern, a pattern of spaces, `()`, `a|`, empty standard input.
- **Malformed:** `[`, `(`, `a**`, a trailing backslash, invalid UTF-8, a null byte, unknown options, two patterns, an unknown Python version, a missing file.
- **Huge:** 100,000 characters, 10,000 nested groups, `a{999999999}`.
- **Ambiguous:** `/^\d+$/` with its slashes ("did you mean `^\d+$`?"), `/x/i`, a pasted newline at the end, the newline `echo` adds to a pipe, `(a+)+$`.
- **Lone surrogates** in the pattern are refused by name.
- **Portable versions:** `[$]` left alone; classes such as `[a\D]` and `[^\w-]` rewritten as their exact set; the empty and the full set (never `[]` or `[^]`, which the languages read differently); characters special inside brackets; `&`, `|` and `~`, which Python warns about when doubled, written as `\x26`, `\x7c` and `\x7e`; ranges across the surrogate gap; characters above U+FFFF, which have no escape both languages read, so they are written as themselves; copy formats for patterns with quotes, a trailing backslash, tabs, newlines and characters above U+FFFF.
- **Syntax the languages read differently:** `a++`, `(?>a)`, `\A`, `\Z`, `a{,2}`, `[]a]`, `[]`, `[^]`, `\p{L}`, `\cA`, `\u{61}`, `(?P<n>a)` against `(?<n>a)`, duplicate group names, octal and group-reference escapes, and more: 94 rows in [`test/support/reading-patterns.js`](test/support/reading-patterns.js).

**Not covered yet,** each answered NOT SUPPORTED or UNDECIDED rather than guessed:

- Inline flag groups such as `(?i)`. Use the shared controls or CLI switches for whole-pattern flags.
- Python versions other than 3.12 to 3.15. A Python version is checked live only where it is installed (and 3.14 on the page); elsewhere through answers recorded from it.
- Possessive repeats `a++` and atomic groups `(?>...)` in Python, `\N{...}` names, `\p{...}` properties, conditional groups.
- **Never supported:** backreferences and lookbehind. They need a different kind of machine, and they are rare in the patterns people share between the two languages.
- **Limits:** 4,096 pattern characters, repeats up to 1,000, nesting of 64. Each walk gets 25,000 states and two seconds; right to left also stops at 12,000 graph positions or 30 million steps of work. A check by the second method gets 4,096 states, and so do the searches for extras (the string the other way round, strings Python starts matching after the fix), which are left out if they don't finish. If no walk finishes and the readings differ, the answer is UNDECIDED.
- Strings containing lone surrogates.
- **No portable version** where the cause is `\b` or `\B`: there is no simple replacement that means the same in both languages, so the tool says so instead of offering one.

## Main decisions

- **Prove, don't sample.** Random testing almost never finds `"\u0660"`. Walking both machines over every string either proves SAME or finds the shortest counterexample.
- **The real engines are the referee.** Every verdict is checked live, and a disagreement stops the tool with an error. JavaScript's "does it load?" always comes from the engine itself.
- **One parser, two rule sets.** Reading both languages with one parser keeps every difference in one visible table. Test 7 guards against the risk that comes with it: a misreading shared by both languages could hide a difference.
- **Two methods that share no matching code.** A mistake in one is unlikely to be repeated in the other, so where both finish they check each other, and each covers patterns that overload the other.
- **A fix needs two proofs.** A rewrite that makes the languages agree can still change what the pattern means. The portable version is shown only when JavaScript's meaning is also proved unchanged, so pasting it never changes how a JavaScript validator behaves.
- **No dependencies.** Plain JavaScript modules, run by Node directly, so `git clone` then `node src/cli.js` just works.
- **Plain ASCII everywhere.** Witnesses are often invisible characters, so output and source escape everything outside printable ASCII.

## How AI tools were used

I used Claude Code for the initial implementation and tests. OpenAI Codex implemented the reverse matcher, lookahead support, option semantics, native verification and additional tests. Claude Code then reviewed that work, made the follow-up searches fast again, and rebuilt test 4 around real patterns. Planning and exploratory checks preceded kickoff. The submitted implementation was developed during the competition. Every expected answer in the tests comes from real Python and real JavaScript, never from the tool or from an AI.
