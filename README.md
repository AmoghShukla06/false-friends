# False Friends

*__false friend__, n. a word that looks the same in two languages but means something different.*

A regex can read the same in Python and JavaScript and still accept different strings. **False Friends proves that the two languages agree on every possible string, or hands you the shortest string that splits them, the rule behind it, and a rewrite that is proved to mean the same in both.** Every string it shows is then rerun in the real engines.

**Discipline: Precision** | Code Olympics Winter Championship 2026

[![Test workflow](https://github.com/AmoghShukla06/false-friends/actions/workflows/test.yml/badge.svg)](https://github.com/AmoghShukla06/false-friends/actions/workflows/test.yml)
![Node 22 or newer](docs/media/node.svg)
![Zero npm dependencies](docs/media/packages.svg)
![Python 3.12 to 3.15](docs/media/pythons.svg)
![Plain ASCII source](docs/media/ascii.svg)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/hero-dark.svg">
  <img width="100%" src="docs/media/hero-light.svg" alt="^\d+$ is a false friend. The string 0 matches in both languages. U+0660 ARABIC-INDIC DIGIT ZERO matches in Python 3.14 and not in JavaScript: the shortest string that splits them. 0 followed by a newline also matches only in Python. The portable rewrite ^[0-9]+(?![\s\S]) is SAME, proved for every string two independent ways.">
</picture>

**In 1,048 held-out SchemaStore schemas, 1,085 of 1,277 distinct regexes (85%) differed between Python 3.14 and JavaScript, and every one of them had a proved portable rewrite.** [Census and method](docs/census.md)

**Judging in five minutes**

1. `npm run verify` runs the scorecard and ends `RESULT: ok` (or `npm test` for `fail 0`). No install, no build.
2. `npm start`, open [localhost:8080](http://localhost:8080/) and follow the three-step tour (**A false friend**, **The proved fix**, **A wrong fix, refused**).
3. [Claims and proof](#claims-and-proof) names a test for every correctness claim.
4. [Against hand-written tests](#against-hand-written-tests): 48 strings a careful tester might write catch 289 of the 1,085 real differences.

[Try it](#try-it-in-60-seconds) | [Break it](#try-to-break-it) | [Fix](#try-your-own-fix) | [Claims](#claims-and-proof) | [Limits](docs/LIMITS.md) | [Threats](docs/THREATS.md) | [Runtimes](#every-runtime-at-once) | [Schemas](#whole-schemas) | [Tests](#tests) | [Design](DESIGN.md) | [Log](docs/BUILD_LOG.md) | [AI use](#how-ai-tools-were-used)

## Try to break it

Every row runs with `--no-live`, finishes in under 5 s, and is replayed by test 17 and `npm run verify`.

| Try this | What happens | Exit |
|---|---|---:|
| `node src/cli.js --python 3.14 --no-live '('` | `WON'T LOAD`, `Python 3.14 rejects it, JavaScript rejects it` | 3 |
| `node src/cli.js --python 3.14 --no-live '[z-a]'` | `WON'T LOAD`, `bad character range z-a` | 3 |
| `node src/cli.js --python 3.14 --no-live '\p{L}'` | `WON'T LOAD`, `Python 3.14 rejects it, JavaScript loads it` | 1 |
| `node src/cli.js --python 3.14 --no-live '\Afoo\Z'` | `WON'T LOAD`, `Python 3.14 loads it, JavaScript rejects it` | 1 |
| `node src/cli.js --python 3.14 --no-live '(a+)+$'` | `DIFFERENT`, `Python 3.14 matches, JavaScript does not` | 1 |
| `node src/cli.js --python 3.14 --no-live '(a)\1'` | `NOT SUPPORTED`, `Backreferences` | 2 |
| `node src/cli.js --python 3.14 --no-live 'a{1,10000000}'` | `UNDECIDED`, `a repeat count is above 1,000` | 2 |
| `node src/cli.js --python 3.14 --no-live --mode nope a` | `Use --mode search, match or fullmatch.` | 3 |
| `node src/cli.js --python 2.7 --no-live a` | `Python 2.7 is not supported.` | 3 |
| `node src/cli.js --python 3.14 --no-live --schema docs/examples/broken.schema.json` | `WON'T LOAD`, `loads in neither` | 3 |
| `node src/cli.js --python 3.14 --no-live '^\d+$' --fix-candidate '^0(?![\s\S])'` | `REFUSED`, `"1" matched before and would not now` | 1 |

Inputs over 4,096 characters (5,000 `a`s) and over 64 nested groups (65 deep) stop as `UNDECIDED` (exit 2); see [test 5](test/hostile-input.test.js).

## Why this matters

The same regex often has to work in two places: a JSON Schema checked by a Python service and by a JavaScript form, a validation rule shared between a backend and a browser, a pattern copied from a Stack Overflow answer written for the other language. The two regex dialects look alike, so nobody notices when they disagree. The disagreements are small and specific: Python's `\d` accepts digits from every script, Python's `$` also accepts a final newline, `\w`, `\s`, `\b` and `.` each draw their lines differently. A test suite written by hand rarely contains the one string that exposes them.

False Friends does not sample. It turns each pattern into a matching machine for each language and walks the two machines side by side over every reachable pair of states. If the walk finishes without finding a split, the patterns agree on **every** string. If it finds one, breadth-first order guarantees it is a shortest one. A second, independent method (matching right to left) must reach the same answer before the tool says so.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/census-dark.svg">
  <img width="100%" src="docs/media/census-light.svg" alt="Census of 1,048 SchemaStore schemas: of 1,277 distinct regexes, 1,085 are DIFFERENT (85%), 166 SAME, 24 won't load and 2 undecided. Causes of the differences: $ allows a final newline in 1,019 patterns, \d covers every script in 104, . and line breaks in 93, \s in 63, \w in 29, \b in 1. 21,980 live answers, 0 disagreements.">
</picture>

## Try it in 60 seconds

You need Node 22 or newer. There is nothing to install and no build step. Python 3.12 to 3.15 is optional: with it, every answer is also checked in real CPython; without it, the tests use answers recorded from those Pythons.

| From the repository root | What you should see | Time on a laptop |
|---|---|---|
| `npm run verify` | Scorecard table ending `RESULT: ok`, plus what it does not cover. | About 80 s live |
| `npm test` | A summary with `fail 0`. Without Python, two live checks are skipped. | About 30 s live, 49 s recorded |
| `npm start` | `False Friends is running at http://localhost:8080/  (Ctrl+C to stop)` | Under a second |

### Calculated, recorded or run live

| Kind | What it is | Where |
|---|---|---|
| Proved by calculation | Every verdict, shortest witness, cause and portable rewrite proof. | [compare.js](src/compare.js), [fix.js](src/fix.js) |
| Run in real engines | CLI live checks (Node and installed Pythons); browser JS and bundled CPython 3.14 (Pyodide). | [engines.js](src/engines.js), [web/engines.js](web/engines.js) |
| Recorded answers | Python versions not installed locally, and tests under `FALSE_FRIENDS_RECORDED=1`. | [test/recorded](test/recorded), [python.js](test/support/python.js) |
| Real-world data | 1,048 held-out SchemaStore schemas at commit `b195a869342b6510a541edaddae4b863a30ce188`. | [census.json](docs/census.json), [census.md](docs/census.md) |

Open [localhost:8080](http://localhost:8080/), type a pattern, and the page answers as you type. It runs real JavaScript (your browser) and real CPython 3.14 (bundled through [Pyodide](vendor/pyodide), so it works offline). Every pattern link in this README opens that page with the pattern filled in: the links go live with [GitHub Pages](https://amoghshukla06.github.io/false-friends/) when the repository is published. Until then, `npm start` gives you the same page.

<p>
  <img width="49%" src="docs/media/page-light.png" alt="The page in light mode at 1366 by 768: the question on the left, and on the first screen ^\d+$ is Different, with U+0660 and 0 plus a newline, Python matches, JavaScript no match, confirmed live.">
  <img width="49%" src="docs/media/page-dark.png" alt="The page in dark mode: the AVA timeout pattern, its proved portable version, and a hand-written fix refused because JavaScript would stop accepting 0.">
</p>

**Try [`^\d+$`](https://amoghshukla06.github.io/false-friends/#p=%5E%5Cd%2B%24&python=3.14)** from the command line. It looks like "digits only" in both languages. The output below is calculated with Python 3.14's rules and `--no-live`, so it is the same on every machine; drop `--no-live` and the tool also runs each string in the engines it finds. The exit code is 1, meaning a difference.

```text
$ node src/cli.js --python 3.14 --no-live '^\d+$'
pattern        ^\d+$
DIFFERENT      Python 3.14 matches, JavaScript does not
shortest       "\u0660"  U+0660
               Two matchers agree: left to right and right to left find the same shortest length.
why            Python's \d accepts digits from many scripts. JavaScript's is 0-9 only.
also           "0\n"  (Python 3.14 only)
               Python's $ also matches just before a newline at the very end. JavaScript's $ matches only at the end.
portable       ^[0-9]+(?![\s\S])
                ^^^^^ ^^^^^^^^^^
proof          Python 3.14 and JavaScript agree on it, and JavaScript's meaning is unchanged
```

**Then check the rewrite, [`^[0-9]+(?![\s\S])`](https://amoghshukla06.github.io/false-friends/#p=%5E%5B0-9%5D%2B%28%3F%21%5B%5Cs%5CS%5D%29&python=3.14).** The class keeps digits to ASCII and the final assertion means "the true end of the input" in both languages. Exit code 0 means they agree.

```text
$ node src/cli.js --python 3.14 --no-live '^[0-9]+(?![\s\S])'
pattern        ^[0-9]+(?![\s\S])
SAME           Python 3.14 and JavaScript agree on every string
proof          both languages read the pattern identically
               Two matchers agree: left to right and right to left each cover every string.
```

Each command took under 0.2 s on Windows with Node 24. Single quotes work in both PowerShell and Bash. With the engines live, the same run ends like this:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/terminal-dark.svg">
  <img width="100%" src="docs/media/terminal-light.svg" alt="Terminal: node src/cli.js '^\d+$' prints DIFFERENT, the shortest string U+0660, why, another cause, the portable rewrite and its proof; node src/cli.js on the rewrite prints SAME.">
</picture>

## Try your own fix

A tool that only shows its own rewrite asks you to trust it. Give False Friends the fix *you* would write, and it is held to the same two proofs: the two languages must agree on it for every string, and JavaScript must accept exactly the strings it accepted before. A fix that fails either is refused with the shortest string that shows why.

The [AVA test runner's config schema](https://github.com/SchemaStore/schemastore/blob/b195a869342b6510a541edaddae4b863a30ce188/src/schemas/json/ava.json) validates its `timeout` setting with [`^(\d+(?:\.\d+)?)(ms|s|m)?$`](https://amoghshukla06.github.io/false-friends/#p=%5E%28%5Cd%2B%28%3F%3A%5C.%5Cd%2B%29%3F%29%28ms%7Cs%7Cm%29%3F%24&python=3.14). Python's [jsonschema](https://github.com/python-jsonschema/jsonschema) checks `pattern` with `re.search`, and [Ajv](https://ajv.js.org/) uses JavaScript's `u` flag, so the two read it differently: `3\u0660s` (an Arabic-Indic zero) and `30s` followed by a newline pass in Python only. A plausible fix keeps ASCII digits and pins the end, and it does make the two languages agree. It also stops accepting `"0"`, a timeout the original allowed, because the unit was optional:

```text
$ node src/cli.js --python 3.14 --no-live '^(\d+(?:\.\d+)?)(ms|s|m)?$' --fix-candidate '^[0-9]+s(?![\s\S])'
pattern        ^(\d+(?:\.\d+)?)(ms|s|m)?$
candidate      ^[0-9]+s(?![\s\S])
REFUSED        It would change what JavaScript accepts: "0" matched before and would not now.
proof 1        passed: Python 3.14 and JavaScript agree on the candidate, for every string
proof 2        failed: "0" matched before and does not now
try instead    ^([0-9]+(?:\.[0-9]+)?)(ms|s|m)?(?![\s\S])  (passes both proofs)
```

Exit code 1 means refused; 0 means the fix passes both proofs. Without `--no-live`, the CLI also runs the original and the candidate on `"0"` in real JavaScript, and the candidate in both engines. On the page, the same check sits under the portable version: [open this example with the fix already typed in](https://amoghshukla06.github.io/false-friends/#p=%5E%28%5Cd%2B%28%3F%3A%5C.%5Cd%2B%29%3F%29%28ms%7Cs%7Cm%29%3F%24&python=3.14&fix=%5E%5B0-9%5D%2Bs%28%3F%21%5B%5Cs%5CS%5D%29). [Candidate checker](src/candidate.js)

## Against hand-written tests

Could ordinary tests have caught these differences? [benchmark.mjs](tools/benchmark.mjs) runs three hand-written lists of test strings against every census pattern, in real Python 3.14 (`re.search`) and real JavaScript (`new RegExp(pattern, "u").test`). A list catches a pattern when one of its strings gets a different answer from the two engines.

| Hand-written list | Real differences it catches | Differences it reports in patterns proved SAME |
|---|---:|---:|
| 16 strings of ordinary values: `""`, `"0"`, `"abc"`, `"example.com"`, `"x@y.z"`... | 0 of 1,085 | 0 of 166 |
| 32 strings: the same, each also with a final newline | 279 of 1,085 | 0 of 166 |
| 48 strings: plus 16 Unicode and control characters, including `\u0660` and `\u2028` | 289 of 1,085 | 0 of 166 |
| A ten-line linter: flag any `\d \w \s \b` (or capital), or an unescaped `$` or `.` | 1,085 of 1,085 | 42 of 166 (false alarms) |
| False Friends: one shortest string per pattern, built for that pattern | 1,085 of 1,085 | 0 of 166 |

The linter is the cheap alternative, and on SchemaStore it finds every difference, because almost every schema pattern ends in `$`. But it is wrong about one SAME pattern in four, it cannot say SAME at all, and it gives neither the string that splits the languages nor a fix. False Friends' row lists the patterns it proved DIFFERENT, each confirmed in the real engines; that row checks consistency, not recall. The hand lists miss most cases even with the newline: `$` is a cause in 1,019 patterns, but `"abc\n"` exposes it only where `"abc"` already matched. A pattern like `^[a-z]+-\d+$` needs `"a-0\n"`, and nobody writes that test by hand. The right-hand column checks the proofs from the other side: no hand-written string ever splits a pattern the tool called SAME. [Stored results](docs/benchmark.json) | [Test 18](test/benchmark.test.js)

## Claims and proof

Every claim the README makes about correctness has a test behind it. The proof comes from the algorithm; the tests check that the implementation does what the algorithm says, against the real engines.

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
| A hand-written fix must pass the same two proofs. The [AVA timeout](#try-your-own-fix) candidate is refused with `"0"`. | [Candidate checker](src/candidate.js) | [a hand-written fix is held to both proofs: the AVA timeout candidate loses "0"](test/fix.test.js) | The same limits as the tool's own rewrites. |
| Schema traversal reads regex keywords at schema positions. | [Walker](src/schema.js#L155) | [the walk finds pattern values and patternProperties keys in every kind of subschema](test/schema.test.js) | Local declarations in supported keywords. |
| A schema rule that neither engine loads fails the run with exit code 3, so a CI gate never passes on a broken rule. | [Exit codes](src/cli.js) | [a schema rule that neither engine can load fails the run with exit code 3](test/schema.test.js) | A difference anywhere still reports 1. |
| An example or a property named pattern stays data. | [Walker](src/schema.js#L155) | [a property named "pattern" is a property; patterns in examples, enum, default or const are not rules](test/schema.test.js) | External references stay external. |
| Hostile cases return a verdict or a named refusal. | [Input checks](src/analyze.js#L85) | [hostile input: analyze() never throws, whatever it is given](test/hostile-input.test.js) | Tested adversarial corpus and resource bounds below. |
| Every "try to break it" row matches its exit code and quoted output within 5 s. | [CLI](src/cli.js) | [every "try to break it" row gives the exit code and verdict shown](test/readme.test.js) | Calculated offline with `--no-live`. |
| Seeded fuzzing never throws, respects bounds, every DIFFERENT witness matches the real engines, and every SAME pattern gets one answer from both real engines on 38 probe strings. | [Fuzzer](test/support/fuzz.js) | [seeded fuzz: analyze() never throws, stays bounded, and witnesses match live engines](test/fuzz.test.js) | 2,000 patterns in `npm test`; 20,000 with `--full` (last run: 6,348 SAME, 5,427 DIFFERENT, 0 disagreements). |
| The scorecard covers every test file and fails any section with zero checks. | [Scorecard](tools/verify.mjs) | [a section with zero checks fails the report](test/verify.test.js) | Live checks require installed Pythons. |
| Every file reachable from `index.html` and `web/` is copied by the Pages workflow. | [Pages workflow](.github/workflows/pages.yml) | [every reference reachable from index.html and web/ exists and is copied by pages.yml](test/pages.test.js) | Does not run the browser itself. |
| No hand-written test string splits a pattern proved SAME, and the benchmark numbers rerun exactly. | [Benchmark](tools/benchmark.mjs) | [benchmark: run again in the real engines, it gives the stored numbers](test/benchmark.test.js) | Three fixed lists of 16, 32 and 48 strings. Needs Python 3.14 to rerun. |
| Every image in this README is drawn from the tool's own output. | [Image generator](tools/make-media.mjs) | [every image in docs/media is drawn from the current tool output](test/readme.test.js) | Calculated answers with Python 3.14 rules; the live runs are tested separately. |
| Project text uses printable ASCII, tabs and LF. | [File selection](test/plain-source.test.js) | [every source, test, table and recorded file is plain ASCII with no invisible characters](test/plain-source.test.js) | Vendored files and binary assets excluded. |
| Modules explain their role and stay within line and function budgets. | [Style rules](test/style.test.js) | [every module opens with a comment that says what it is for](test/style.test.js) | JS and MJS scope in test 16. |

## Not handled

False Friends never guesses. When it cannot give a proved answer, it says which of these stopped it. See [exact versions and limits](docs/LIMITS.md) and the [threat model](docs/THREATS.md).

- **NOT SUPPORTED** names the feature: [lookbehind longer than one character](https://amoghshukla06.github.io/false-friends/#p=%28%3F%3C%3Dab%29c&python=3.14), [backreferences](https://amoghshukla06.github.io/false-friends/#p=%28a%29%5C1&python=3.14), inline flags, conditional groups, non-ASCII group names and lone surrogate characters in a pattern. The reader also limits atomic groups, possessive quantifiers, Unicode property escapes and Python character names. For whole-pattern flags, use the option switches instead of inline flags.
- **WON'T LOAD** comes first whenever an engine rejects the syntax. For example, JavaScript in Unicode mode rejects [Python's start anchor `\A`](https://amoghshukla06.github.io/false-friends/#p=%5CAfoo&python=3.14). If the live JavaScript engine accepts a pattern that the parser reads differently, the tool refuses by name rather than answer.
- **UNDECIDED** names the resource that ran out. The parser accepts up to 4,096 pattern characters, repeat counts up to 1,000 and 64 levels of nesting. Each full walk gets 25,000 states and two seconds; the second check and optional searches get 4,096 states. A completed proof still stands when an optional search runs out. [Parser](src/parse.js#L42) | [Budgets](src/compare.js) | [Search policy](src/analyze.js)
- The [forward machine](src/machine.js) caps graph expansion and alphabet work; the [reverse machine](src/backward.js) caps graph positions at 12,000 and work at 30 million steps.
- **Out of scope:** captured groups, match positions, speed, and validating whole documents. The comparison is "does it match at all", over strings of Unicode scalars (lone surrogates are left out).
- **No rewrite** happens when a case-folding rule, the selected matching operation, a JavaScript-only quirk (V8 also tries an empty match between the two halves of an emoji) or the proof budget stops a safe edit. The report says which. `\b`, `\B` and multi-line `^` are rewritten with one-character lookarounds.

## How it is judged, and where to look

| Criterion | Where the evidence is |
|---|---|
| Functionality | The [CLI](src/cli.js), the [offline page](index.html) and the [take-away tests](#take-away-tests) that replay anywhere. |
| Discipline Mastery | [Hostile input](test/hostile-input.test.js), [checks in five real runtimes](test/runtimes.test.js), and [rules broken on purpose](test/break-it.test.js) that the answer key must catch. |
| Code Quality | The [module guide](DESIGN.md), [source rules](test/style.test.js) and [README checks](test/readme.test.js). |
| Innovation | The [fewest distinguishing inputs](src/runtimes.js#L251), [meaning-preserving rewrites](src/fix.js#L142), [checking your own fix](#try-your-own-fix), the [held-out census](docs/census.md) and the [benchmark against hand-written tests](#against-hand-written-tests). |

## Every runtime at once

One walk covers JavaScript and Python 3.12, 3.13, 3.14 and 3.15 together, and returns the fewest strings that tell every pair of runtimes apart. For `^\d+$` there are three, one for each place where the meaning shifts:

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/media/runtimes-grid-dark.svg">
  <img width="100%" src="docs/media/runtimes-grid-light.svg" alt="^\d+$ in five runtimes. U+11DE0 TOLONG SIKI DIGIT ZERO matches only in Python 3.15. U+10D40 GARAY DIGIT ZERO matches in Python 3.14 and 3.15. U+0660 ARABIC-INDIC DIGIT ZERO matches in all four Pythons. JavaScript matches none of them. Three strings tell apart all 9 pairs of runtimes that differ.">
</picture>

Run `node src/cli.js --runtimes '^\d+$'` for the [digits example](https://amoghshukla06.github.io/false-friends/#p=%5E%5Cd%2B%24&python=3.14). Python 3.12 and 3.13 agree on this pattern, so 9 of the 10 pairs can differ. Try [`^[\w\-.]+$`](https://amoghshukla06.github.io/false-friends/#p=%5E%5B%5Cw%5C-.%5D%2B%24&python=3.14), taken from Codecov's schema, to see four inputs. Use `--versions` to see what each Python upgrade changes. On the page, switch a row off and it names the pairs the remaining inputs no longer tell apart.

<details>
<summary>Why three inputs are enough, and why no fewer will do</summary>

The [joint walk](src/runtimes.js#L144) visits every reachable tuple of states and records a shortest input for each combination of yes and no answers. Each input separates some pairs. A dynamic program keeps the smallest set of inputs for each set of covered pairs, preferring fewer characters when counts tie. A separate pairwise search checks every distinction and its shortest length. A partial walk leaves the unresolved pairs open instead of claiming minimality.

The [version tables](src/tables) track Unicode 15.0, 15.1, 16.0 and 17.0. U+0660, U+10D40 and U+11DE0 separate three successive groups of engines, and each row is the only one that separates its group. The page runs your browser's JavaScript and the bundled CPython 3.14.2; the other Python columns are calculated. The CLI runs every Python you have installed.

</details>

## Take-away tests

<details>
<summary>Export the digits example and check it without False Friends</summary>

Run these from the repository root for [`^\d+$`](https://amoghshukla06.github.io/false-friends/#p=%5E%5Cd%2B%24&python=3.14). The export returns exit code 1 because the pattern differs. Run each line on its own.

```sh
node src/cli.js --tests out '^\d+$'
node --test out/regex.test.mjs
python -m unittest discover -s out -p test_regex.py
node tools/replay.mjs out/evidence.json
```

The two test files use each language's standard test runner. The evidence file stores the pattern, the options, the exact code points of every input, the expected answer in each runtime, and a SHA-256 digest that exposes edits. [replay.mjs](tools/replay.mjs) imports nothing from the tool: copy it and the JSON into an empty folder and it still checks every cell. A mismatch names the cell; a missing runtime makes the replay incomplete with exit code 2. See the [tampering tests](test/evidence.test.js).

</details>

## Whole schemas

Drop a JSON Schema onto the page, or run `node src/cli.js --schema my.schema.json`. The [reader](src/schema.js) visits `pattern` values and `patternProperties` keys (which apply to property names) wherever a validator would use them. It groups repeated regexes, lists their JSON Pointers, and leaves examples, defaults, constants and enum values alone, because those are data. The file never leaves your browser. Select a row to run that pattern in the engines.

<details>
<summary>Schema limits, and the census of 1,048 real schemas</summary>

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

The [file list](docs/census-files.txt) was fixed before the run and leaves out the schemas used while building the tool. Test 15 checks the stored [results](docs/census.json) and reruns a sample. For a full rerun, use a [SchemaStore checkout at the pinned revision](https://github.com/SchemaStore/schemastore/tree/b195a869342b6510a541edaddae4b863a30ce188), all four Pythons and `node tools/census.mjs <checkout>`. See the [method](docs/census.md) and the [generator](tools/census.mjs).

</details>

## Comparison options

<details>
<summary>Calls, flags, legacy JavaScript and exit codes</summary>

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

Without the u flag, JavaScript reads UTF-16 code units, so one astral character drives two steps of the machine (in reverse order for the backward matcher), while the outer search still counts Unicode scalars. The [reader](src/parse.js) handles legacy identity and octal escapes, incomplete braces, class ranges, control escapes and quantified lookaheads. The [case logic](src/case.js) covers the single-unit uppercase rules, and [interior matching](src/interior.js) handles zero-width behaviour between the two halves of a surrogate pair.

[Generated Python tables](tools/make-tables.py) and native checks cover the character classes. Negated classes are complemented after case expansion. Copy buttons give JSON, JavaScript or Python text; keep the selected operation and flags when you move a pattern to another system.

Exit codes for one pattern: 0 SAME, 1 a difference or only one side loads, 2 unresolved, 3 unusable input or both reject it, 4 an internal error. [CLI implementation](src/cli.js)

</details>

## The five verdicts

| Verdict | What it means |
|---|---|
| SAME | Proved: both answer the same on every input in scope. Live samples cross-check the proof. |
| DIFFERENT | A shortest string that splits them, which side matches, the causes with documentation links, an example the other way round where one exists, and a proved rewrite where one exists. |
| WON'T LOAD | An engine rejects the syntax, with its own error message. |
| NOT SUPPORTED | A named feature prevents a proof. |
| UNDECIDED | A resource budget ran out before a proof, and the answer says which. |

If a real engine disagrees with a single-pattern answer, the result becomes ERROR, with no verdict. The runtime grid marks each live confirmation and discrepancy separately. A missing runtime or a timeout is reported, never hidden.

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
  classDef same fill:#e3f5f8,stroke:#0c8599,color:#1a1d33
  class A,B,C py
  class D,E diff
  class F,G same
```

<details>
<summary>The proof, lookaheads and the second search</summary>

A shared parser reads each dialect with [its own rules](src/dialects.js). If the two readings are identical once normalised, they agree, and the proof is immediate. Otherwise the search groups the characters that drive every transition the same way. Each pair of states stands for every prefix that reaches it. Breadth-first order makes the first disagreement a shortest counterexample; running out of pairs with every end decision matching proves equality. When several characters would do, it shows the friendliest: digits, then lower case, upper case, other printable ASCII, then everything else.

The [forward machine](src/machine.js) remembers what may follow Python's end anchor: any suffix, just a final newline, or nothing. The constraints tighten in sequence. Where paths meet, it keeps the looser one, which preserves the alternative that succeeds, as in [this branch example](https://amoghshukla06.github.io/false-friends/#p=%28%3F%3Aa%24%7Ca%29b&python=3.14).

### Lookaheads and the second search

The [reverse machine](src/backward.js) already knows the suffix, so it evaluates nested lookaheads from the inside out. Try the [password example](https://amoghshukla06.github.io/false-friends/#p=%5E%28%3F%3D.%2A%5BA-Z%5D%29%28%3F%3D.%2A%5Cd%29.%7B8%2C%7D%24&python=3.14). A positive lookahead needs a match at the cursor and a negative one needs a failure; neither consumes a character.

The two methods build their transitions separately but share the parser, alphabet and comparison loop, so they guard against a wrong matcher, not a wrong parse. The parse is checked a different way: the fuzzer and the small-world test run every verdict in the real engines, and the [standalone checker](tools/replay.mjs) replays exported cases without importing any of this code. The reverse walk checks the forward answer, or takes over with the full budget. Patterns with lookaheads use the reverse search alone. Where both finish, they must agree on the verdict and the shortest length, and both replay their witnesses. Follow-up searches use whichever method settled the result.

[Explanations](src/explain.js) switch individual rules off on the specific witness to find each cause. The [rewriter](src/fix.js) changes parsed tokens, keeps literal dollar signs intact and writes exact ranges for classes. Every rewrite must pass two proofs: the two languages agree on it, and JavaScript's original meaning is unchanged. The report can also show a string Python will start or stop accepting.

</details>

## Tests

`npm test` runs everything (401 tests across 25 files; [recorded scorecard](docs/scorecard.json) took 81.0 s live on commit `6a6f860`, `npm run verify`). For recorded Python answers, use `FALSE_FRIENDS_RECORDED=1 npm test` in Bash, or set `$env:FALSE_FRIENDS_RECORDED='1'` before `npm test` in PowerShell (clear it with `Remove-Item Env:FALSE_FRIENDS_RECORDED`). To pick one installed Python, set `FALSE_FRIENDS_PYTHON` to its version, such as `3.12`. [How Python is chosen](test/support/python.js)

<details>
<summary>20 numbered tests, seven supporting suites, and what each checks</summary>

| Test | File | What it checks |
|---|---|---|
| 1. Answer key | [`test/answer-key.test.js`](test/answer-key.test.js) | Verdicts, shortest lengths and directions across all supported versions. |
| 2. Every character | [`test/every-character.test.js`](test/every-character.test.js) | Digit, word, space, dot and boundary sets across all 1,112,064 Unicode scalars. |
| 3. Small world | [`test/small-world.test.js`](test/small-world.test.js) | Generated regexes against both engines on 585 strings up to length three. |
| 4. Long strings | [`test/long-strings.test.js`](test/long-strings.test.js) | Seeded mutations, lookaheads and pinned [real patterns](test/support/real-patterns.js). |
| 5. Hostile input | [`test/hostile-input.test.js`](test/hostile-input.test.js) | Empty, malformed, huge and ambiguous input, the messages, and exit codes. |
| 6. Break it on purpose | [`test/break-it.test.js`](test/break-it.test.js) | Switch off each language rule; the answer key must catch every change. |
| 7. Reading | [`test/reading.test.js`](test/reading.test.js) | Load status, parsed shape and behaviour against Python and JavaScript. |
| 8. Two methods | [`test/two-methods.test.js`](test/two-methods.test.js) | Reverse search, nested assertions, and agreement wherever both searches finish. |
| 9. Shortest | [`test/small-world.test.js`](test/small-world.test.js) | Exhaustive comparisons of shorter strings confirm the witness length. |
| 10. Fix | [`test/fix.test.js`](test/fix.test.js) | Both rewrite proofs, hand-written candidates, changed spans, class membership and copy round trips. |
| 11. Plain source | [`test/plain-source.test.js`](test/plain-source.test.js) | ASCII source, tests, documentation and recorded answers. |
| 12. Upgrades | [`test/upgrades.test.js`](test/upgrades.test.js) | Adjacent Python versions against stored engine answers and installed Python. |
| 13. Every runtime | [`test/runtimes.test.js`](test/runtimes.test.js) | The fewest inputs against brute force, pairwise comparison and native cells. |
| 14. Take-away tests | [`test/evidence.test.js`](test/evidence.test.js) | Standalone replay, generated tests, tampering, missing runtimes and malformed data. |
| 15. Whole schemas | [`test/schema.test.js`](test/schema.test.js) | Keyword locations, duplicate keys, limits, CLI output and census consistency. |
| 16. Readable code | [`test/style.test.js`](test/style.test.js) | Module purpose comments, line lengths and function lengths. |
| 17. README claims are real | [`test/readme.test.js`](test/readme.test.js) | Relative links, cited tests, census totals, CLI excerpts and images drawn from the tool. |
| 18. Against hand-written tests | [`test/benchmark.test.js`](test/benchmark.test.js) | The stored benchmark adds up, quotes match, and a rerun in the real engines gives the same numbers. |
| 19. Translations are proved | [`test/translate.test.js`](test/translate.test.js) | Every row of both translation tables gives the text expected; pair mode calls each SAME, and the real engines agree on the probe strings. |
| 20. Two patterns | [`test/pairs.test.js`](test/pairs.test.js) | A Python text against a JavaScript text, including the Home Assistant entity-id rule and the engine's own `\p{...}` sets. |
| Options | [`test/options.test.js`](test/options.test.js) | Flags, match modes and case folding against native engines. |
| Without the u flag | [`test/legacy.test.js`](test/legacy.test.js) | Legacy syntax, UTF-16 case mapping, astral partitions and both search directions. |
| Versions | [`test/versions.test.js`](test/versions.test.js) | Recording coverage and differences across Python profiles. |
| Bundled Pyodide | [`test/vendor.test.js`](test/vendor.test.js) | Recorded SHA-256 and file inventory for the offline Python. |
| Scorecard | [`test/verify.test.js`](test/verify.test.js) | Section coverage, zero-check failure, TAP/replay/table parsers and recorded scorecard checks. |
| Seeded fuzzing | [`test/fuzz.test.js`](test/fuzz.test.js) | 2,000 random regexes (20,000 under `--full`), half built only from syntax both engines load so most reach a full comparison; SAME and DIFFERENT answers checked in live engines; 100 CLI runs. |
| Pages bundle | [`test/pages.test.js`](test/pages.test.js) | Every asset and import reachable from `index.html` and `web/` is copied by `pages.yml`. |
| Threat model | [`test/threats.test.js`](test/threats.test.js) | The page never writes HTML or opens its own connections; a stray `re.py` cannot replace Python's `re`; the local server refuses encoded `..` paths. |

</details>

For a browser check after `npm start`, open [the live answer key](http://localhost:8080/test/browser.html). It exercises Pyodide, schema rendering and worker recovery after a timeout.

## Edge cases

<details>
<summary>Inputs worth trying</summary>

- Empty input, empty alternatives, zero repetitions, nullable loops, [word boundaries](https://amoghshukla06.github.io/false-friends/#p=%5Cbcaf%C3%A9%5Cb&python=3.14), leading or final line breaks and embedded control characters.
- [Astral characters](https://amoghshukla06.github.io/false-friends/#p=%5E.%24&python=3.14&legacy=1), combining marks, Unicode whitespace, mixed classes, literal anchors, quotes and JSON escaping. The portable copies round-trip through both languages.
- Malformed escapes, reversed ranges, unmatched groups, oversized repetitions, duplicate JSON keys and deeply nested input. See the [parser cases](test/support/reading-patterns.js) and [CLI tests](test/hostile-input.test.js).
- Pasted regex delimiters, accidental trailing newlines and [ambiguous repetitions](https://amoghshukla06.github.io/false-friends/#p=%28a%2B%29%2B%24&python=3.14). Native checks run in workers or a Python subprocess, with time limits.

</details>

## Main decisions

- **Prove, then check.** The verdict comes from a proof; the real engines are there to catch modelling errors, and a disagreement turns the answer into ERROR.
- **One parser, two dialects, side by side,** so every difference between the languages is a reviewable rule, tested against the real engines.
- **Two proofs for every rewrite:** the languages agree on it, and JavaScript's meaning is unchanged.
- **No dependencies and no build.** Plain ES modules, with Pyodide bundled so the page works offline.
- **Show what you cannot see.** Invisible characters are escaped in evidence and drawn as code-chart cells on the page.

## How the code is organised

Start reading here: [`src/parse.js`](src/parse.js) -> [`src/machine.js`](src/machine.js) -> [`src/compare.js`](src/compare.js) -> [`src/analyze.js`](src/analyze.js) -> [`src/fix.js`](src/fix.js), then [`test/answer-key.test.js`](test/answer-key.test.js).

[DESIGN.md](DESIGN.md) maps the parser, matching machines, search, evidence and interfaces. See also [THREATS.md](docs/THREATS.md), [LIMITS.md](docs/LIMITS.md) and [BUILD_LOG.md](docs/BUILD_LOG.md). The page and the CLI share one core. [Test 16](test/style.test.js) checks that every module opens with a comment saying what it is for, lines stay within 120 characters and functions within 80 lines, with one stated exception for verbatim schema fixtures. The README images are drawn by [make-media.mjs](tools/make-media.mjs) from the tool's own output, and test 17 fails if any of them drifts.

## How AI tools were used

I used Claude Code for the first implementation, the tests, the engine work on real schema cases and the visual design. OpenAI Codex contributed the reverse matcher, lookaheads, options, legacy JavaScript, native verification, tests and documentation. Before kickoff I only planned and measured how the engines differ. All the code, tests and documentation here were written during the competition window, as the commit history shows; the bundled Pyodide is an unmodified third-party release. The recorded answers come from the real engines, and the [replay tool](tools/replay.mjs) lets anyone check exported examples independently.
