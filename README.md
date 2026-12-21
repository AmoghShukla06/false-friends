<p align="center"><a href="https://amoghshukla06.github.io/false-friends/"><img width="100%" src="docs/screenshots/banner.png" alt="False Friends. Does this regex mean the same in Python and JavaScript? Proved the same for every string, or split by the shortest one. Beside it, the live page on ^\d+$: Python 3.14 matches U+0660 ARABIC-INDIC DIGIT ZERO and JavaScript does not, both confirmed live."></a></p>

<p align="center"><b><a href="https://amoghshukla06.github.io/false-friends/docs/video/false-friends-explainer.mp4">Watch the explainer (2:30)</a></b> &nbsp;|&nbsp; <b><a href="https://amoghshukla06.github.io/false-friends/">Open the live demo</a></b> &nbsp;|&nbsp; <b><a href="https://amoghshukla06.github.io/false-friends/story.html">Read how it was built</a></b> &nbsp;|&nbsp; <code>npm run judge</code></p>

# False Friends

[![Test workflow](https://github.com/AmoghShukla06/false-friends/actions/workflows/test.yml/badge.svg)](https://github.com/AmoghShukla06/false-friends/actions/workflows/test.yml)
[![Live demo on GitHub Pages](https://github.com/AmoghShukla06/false-friends/actions/workflows/pages.yml/badge.svg)](https://amoghshukla06.github.io/false-friends/)
![Node 22 or newer](docs/readme/node.svg)
![Zero npm dependencies](docs/readme/packages.svg)
![Python 3.12 to 3.15](docs/readme/pythons.svg)
![Plain ASCII source](docs/readme/ascii.svg)

**Discipline: Precision** | Code Olympics Winter Championship 2026 | Node 22+, no install, Python 3.12 to 3.15 optional. Run `npm start` to explore or `npm run verify` to check.

**1,130 tests, 0 failures | 97.5% of lines covered | 20,000 held-out attacks, 0 contradicted | 8,929,245 exhaustive comparisons, 0 wrong | 151 real SchemaStore edits replayed | real Python and JavaScript on Linux, Windows and macOS.** Each number links to its record in the table below.

Would your Python backend accept a value your JavaScript form rejects?
Try `^\d+$`. Arabic-Indic zero passes Python but fails JavaScript. See the shortest counterexample, test a rewrite, and prove it preserves the JavaScript rule.

**What it proves.** Not a sample: for **every string of any length** over all 1,112,064 Unicode scalars, either the two languages accept exactly the same strings, or here is the shortest one they split on, checked in the real engines. When it cannot finish inside its stated limits it says so and never guesses.

| At a glance | Result | Record |
|---|---|---|
| Tests | 1,130 tests in 40 files, 0 failures, from one command: `npm test` | [scorecard](docs/scorecard.json) |
| Coverage of `src/` | 97.5% lines, 91.7% branches, 98.4% functions | [coverage](docs/coverage.json) |
| Held-out attack, committed before it ran | 20,000 generated cases against real CPython and Node, 0 contradicted; claims the engines could not check are counted, not hidden | [held-out](docs/heldout.json) |
| Exhaustive comparison | 8,929,245 pattern and string pairs, 0 wrong answers | [exhaustive](docs/exhaustive.json) |
| Planted bugs | 32 of 32 caught, across parser, dialects, solver, rewrites and CLI | [mutation matrix](docs/mutants.json) |
| Mechanical mutants | Public CI flips 300 sampled operators in the proof core: 272 caught on the current code, up from 235 on the first run. Of the 17 left, 6 cannot change any answer and 11 are open, all listed | [first run](https://github.com/AmoghShukla06/false-friends/actions/runs/50826031043), [current run](https://github.com/AmoghShukla06/false-friends/actions/runs/50838963142), [record](docs/mutation-ci.json) |
| Real history | 151 real SchemaStore edits replayed; their exported tests pass 302 of 302 in stock Node and CPython | [replay](docs/historical-replay.json) |
| In the browser | 124 of 124 checks with real CPython 3.14 (Pyodide) and the browser's own JavaScript | [browser results](docs/browser-results.json) |
| Independent engines | Answers re-run in real CPython 3.12, 3.13, 3.14 and 3.15, Node 22 and 24, Pyodide and the browser's JavaScript; CI on Linux, Windows and macOS | [test workflow](.github/workflows/test.yml), [its runs on main](https://github.com/AmoghShukla06/false-friends/actions/workflows/test.yml?query=branch%3Amain) |
| Dependencies | None. Node 22+; Python is optional and only adds live cross-checks | [package.json](package.json) |

Every correctness claim names the test that proves it, under [Claims and proof](#claims-and-proof); the suite fails if a named test is missing. What it does not handle is under [Not handled](#not-handled), and the hostile inputs are under [Try to break it](#try-to-break-it).

| Start here | |
|---|---|
| **Live demo** | No install: **[open False Friends](https://amoghshukla06.github.io/false-friends/)** and press the seven-step tour. Straight to a stop: [a false friend, `^\d+$`](https://amoghshukla06.github.io/false-friends/#p=%5E%5Cd%2B%24&python=3.14), [a real SchemaStore edit and its wrong repair](https://amoghshukla06.github.io/false-friends/#p=%5CS&python=3.14&fix=%5B%5E%5Ct-%5Cr%20%5D), [a hand-written fix, refused](https://amoghshukla06.github.io/false-friends/#p=%5E%40%5Cw%2B%24&python=3.14&fix=%5E%40%5Cw%2B%28%3F%21%5B%5Cs%5CS%5D%29), [the Regression Lab](https://amoghshukla06.github.io/false-friends/#regression-lab). Real CPython runs in your browser (Pyodide), so **Run the challenge** tests every proof against both engines. |
| **Release** | [v1.0.0](https://github.com/AmoghShukla06/false-friends/releases/tag/v1.0.0): release notes, with the explainer video and its subtitles attached |
| **Judge it** | `git clone https://github.com/AmoghShukla06/false-friends && cd false-friends && npm run judge`: 12 fresh checks in about 7 s on Node 22 or newer, nothing to install (without Python, the three live ones are skipped by name). Then follow [Try it in 60 seconds](#try-it-in-60-seconds). |
| **Evidence** | [Scorecard](docs/scorecard.json), [SchemaStore census](docs/census.md), [composed attacks](docs/attack.json), [held-out attack](docs/heldout.json) and its [protocol](docs/heldout-protocol.md), [exhaustive check](docs/exhaustive.json), [mutation matrix](docs/mutants.json), [12 years of SchemaStore history](docs/history.md), [coverage](docs/coverage.json), [repair benchmark](docs/repair-benchmark.json), and the [release manifest](docs/release.json) that pins each one to its commit. |
| **How it works** | [The story of the build, in eight chapters](docs/STORY.md), [The proof](docs/GUIDE.md#the-proof-lookaheads-and-the-second-search), [CI recipe](docs/GUIDE.md#ci-recipe-copy-paste), [Limits](docs/LIMITS.md), [Threats](docs/THREATS.md), [Build log](docs/BUILD_LOG.md), [How AI tools were used](#how-ai-tools-were-used), [License (MIT)](LICENSE). |

## Real examples

**Reproduce a real historical regression.** In [a 2021 Dart schema edit](https://github.com/SchemaStore/schemastore/commit/7244add3efa7d7fc5428f25720bf2bb0887b6279), making a prefix optional caused Python to accept U+00AA while JavaScript rejected it. From a clone run `npm run case -- --id dart-build --out ./case-checks`. Both validators rejected the old witness. The proposed repair rejects it again and keeps a valid key accepted. The generated folder contains case data and standalone Node and Python replay scripts. Run `node case-checks/case-replay.mjs case-checks/cases.json` and `python3.14 case-checks/case-replay.py case-checks/cases.json` (on Windows use `py -3.14`). Try `--id linutil-tabs` for the opposite acceptance direction. Both the suite (`npm test`) and case runner need Node 22+, with Python 3.14 for the full native historical replay.

**151 distinct historical edits, 302 balanced regression inputs.** The 273 recorded regression locations collapse to 162 exact before/after pairs. Eleven began with invalid syntax in at least one runtime. For each of the other 151, replay the recorded witness and an opposite JavaScript answer. The generated repairs passed all 151 pairs in both engines. The terminal-dollar plus digit rewrite passed 132 and failed 19 on these same examples. Constant acceptance and rejection both failed every pair. Run `npm run case -- --all`, or `node examples/run-case.mjs --all --json` for a machine-readable report. [Recorded replay with source locations](docs/historical-replay.json). This is a retrospective test on selected inputs. Universal repair claims are made by the two automata proofs for supported patterns.

**Browser verification:** 124 of 124 checks passed in Chromium with real CPython 3.14.2 (Pyodide), including the interactive challenge, timeout recovery and withdrawal of disputed exports. Reproduce by opening `/test/browser.html` after `npm start`. [Named results and runtime](docs/browser-results.json).

**Then try a real edit.** In August 2026 a SchemaStore schema ([`linutil-tabs.json`, commit `5857071`](https://github.com/SchemaStore/schemastore/commit/5857071898099235af50efb62a14605414e370cf)) changed a rule from `[^ ]` to `\S`, and Python and JavaScript began to disagree on six characters. The obvious repair, `[^\t-\r ]`, makes them agree again while changing what JavaScript accepts on 19 characters, the first U+00A0 NO-BREAK SPACE. **[Watch False Friends refuse it](https://amoghshukla06.github.io/false-friends/#p=%5CS&python=3.14&fix=%5B%5E%5Ct-%5Cr%20%5D)** and offer a repair that passes both proofs, or run `node src/cli.js --python 3.14 '\S' --fix-candidate '[^\t-\r ]'`. Both counts come from the real engines over all 1,112,064 Unicode scalars, in [a test](test/every-character.test.js) that uses none of the tool's own code.

**Then keep three tests.** Under that edit the page shows the four behaviours in play (the old rule, Python's `\S`, JavaScript's `\S` and the hand-written repair) and the three inputs that tell every pair apart: U+0009, U+FEFF and U+00A0. No two inputs can, which a test proves over every string. Remove one to see which behaviours become indistinguishable. Export the three inputs and a positive control as a JavaScript or Python test file.

**Can a million checks miss one input?** [Try to fool the proof](https://amoghshukla06.github.io/false-friends/#p=%5CS&python=3.14&fix=%5B%5E%5Ct-%5Cr%20%5Cu00a0%5Cu1680%5Cu2000-%5Cu200a%5Cu2028%5Cu2029%5Cu202f%5Cu205f%5Cu3000%5Cufeff%5D%7C%5E%5Cx20%7B32%7D%28%3F!%5B%5Cs%5CS%5D%29). A deliberately planted portable repair passes all 1,112,064 individual scalar checks in both real engines and all four existing regression checks, yet accepts a string of exactly 32 spaces. Choose your own length from 2 to 99. False Friends finds the counterexample through its existing solver. Add the missing check, see why four distinguishing inputs are now necessary, replay all five in real Python, and export a standalone test that rejects the flawed repair. The [native scalar checks](test/every-character.test.js) and [export tests](test/fix.test.js) reproduce the experiment. The exception is synthetic and the underlying SchemaStore edit is real.

**Try a second rule.** [An AVA timeout rewrite loses zero](https://amoghshukla06.github.io/false-friends/#p=%5E%28%5Cd%2B%28%3F%3A%5C.%5Cd%2B%29%3F%29%28ms%7Cs%7Cm%29%3F%24&python=3.14&fix=%5E%5B0-9%5D%2Bs%28%3F%21%5B%5Cs%5CS%5D%29). This time the exported regression test protects an input that should be accepted. Both examples use the same witness export. From a clone, run `npm run challenge` to reproduce the scalar checks, minimum suite and exported regression tests. Python checks that require a local interpreter are named and skipped if unavailable.

<a href="https://amoghshukla06.github.io/false-friends/#p=%5E%5Cd%2B%24&python=3.14"><img width="100%" src="docs/screenshots/demo.gif" alt="A recording of the live page. Typing ^\d+$ makes the two arms split on U+0660 ARABIC-INDIC DIGIT ZERO: Python 3.14 matches, JavaScript does not, both confirmed live. Then the real SchemaStore edit: the obvious repair is refused because JavaScript would now accept U+00A0."></a>

Recorded on the live page: type `^\d+$` and the real engines split on U+0660; then the real SchemaStore edit, where the obvious repair is refused.

<a href="https://amoghshukla06.github.io/false-friends/docs/video/false-friends-explainer.mp4"><img width="100%" src="docs/screenshots/video-card.png" alt="Watch the explainer: 2 minutes 30 seconds, narrated, subtitles in the video. Chapters: 0:03 a regex with two meanings; 0:20 why it matters; 0:33 85% of SchemaStore regexes differ; 0:53 Same, Different, or Refused; 1:09 the live page; 1:22 a real SchemaStore edit; 1:35 the wrong repair, refused; 1:56 why trust it; 2:16 try it yourself."></a>

Why trust the answers: [the evidence, each number with its record and its test](#why-the-answers-can-be-trusted).

### Judging in five minutes

1. `npm run judge` runs 12 fresh checks in about 7 s: a real census difference with its shortest witness checked natively, a proved fix and a refused one, a sabotaged model caught and its failing pattern shrunk, planted false claims rejected, tampered evidence rejected, an unsupported pattern refused by name, the fixed comment-parsing false SAME, three hand-written fixes of a real handle rule where each proof catches one the other passes, and a regression between two versions of a date rule caught and repaired. `npm run verify` runs the full scorecard and ends `RESULT: ok` (or `npm test` for `fail 0`). No install, no build.
2. `npm start`, open [localhost:8080](http://localhost:8080/) and follow the seven-step tour (**A false friend**, **The proved fix**, **Two proofs, three tries**, **Two projects, one rule**, **Break the model**, **Hunt in the wild**, **Regression lab**); after step 7, click **1. A false friend** and press **Python's meaning, in JavaScript** under **Translate**.
   Don't trust the proof? Under every SAME, **Run the challenge** runs thousands of strings through this browser's JavaScript and real CPython 3.14 (Pyodide). **Break it** removes one of Python's rules from the model and shows the real engines catching the wrong SAME. See [Challenge it in the page](#challenge-it-in-the-page).
3. [Claims and proof](#claims-and-proof) names a test for every correctness claim.
4. [Against hand-written tests](#against-hand-written-tests): 48 strings a careful tester might write catch 289 of the 1,085 real differences.
5. Evidence that does not depend on our own test choices: the [exhaustive record](docs/exhaustive.json) (every pattern of a published grammar against every short string, in the real engines) and the [held-out attack](docs/heldout.json), whose [protocol](docs/heldout-protocol.md) was committed before it ran.

[Try it](#try-it-in-60-seconds) | [Break it](#try-to-break-it) | [Challenge](#challenge-it-in-the-page) | [Fix](#try-your-own-fix) | [Two patterns](#two-patterns) | [Translate](#translate-with-a-proof) | [Claims](#claims-and-proof) | [Runtimes](#every-runtime-at-once) | [Tests](#tests) | [Guide](docs/GUIDE.md) | [Design](DESIGN.md) | [Log](docs/BUILD_LOG.md) | [AI use](#how-ai-tools-were-used)

## Try to break it

<details>
<summary>11 hostile inputs (every row runs with <code>--no-live</code>, under 5 s, replayed by test 17 and <code>npm run verify</code>)</summary>

| Try this | What happens | Exit |
|---|---|---:|
| `node src/cli.js --python 3.14 --no-live '('` | `WON'T LOAD`, `Python 3.14 rejects it, JavaScript rejects it` | 3 |
| `node src/cli.js --python 3.14 --no-live '\p{L}'` | `WON'T LOAD`, `Python 3.14 rejects it, JavaScript loads it` | 1 |
| `node src/cli.js --python 3.14 --no-live '\Afoo\Z'` | `WON'T LOAD`, `Python 3.14 loads it, JavaScript rejects it` | 1 |
| `node src/cli.js --python 3.14 --no-live '(a+)+$'` | `DIFFERENT`, `Python 3.14 matches, JavaScript does not` | 1 |
| `node src/cli.js --python 3.14 --no-live '(a)\1'` | `NOT SUPPORTED`, `Backreferences` | 2 |
| `node src/cli.js --python 3.14 --no-live 'a{1,10000000}'` | `UNDECIDED`, `a repeat count is above 1,000` | 2 |
| `node src/cli.js --python 3.14 --no-live --mode nope a` | `Use --mode search, match or fullmatch.` | 3 |
| `node src/cli.js --python 3.14 --no-live --translate python-to-js '(a)\1'` | `NOT SUPPORTED`, `backreferences, which cannot be translated` | 2 |
| `node src/cli.js --python 3.14 --no-live --js '(?<=\bab)c' 'x'` | `NOT SUPPORTED`, `Lookbehind with an anchor or lookaround inside` | 2 |
| `node src/cli.js --python 3.14 --no-live --schema docs/examples/broken.schema.json` | `WON'T LOAD`, `loads in neither` | 3 |
| `node src/cli.js --python 3.14 --no-live '^\d+$' --fix-candidate '^0(?![\s\S])'` | `REFUSED`, `"1" matched before and would not now` | 1 |

Inputs over 4,096 characters and over 64 nested groups stop as `UNDECIDED` (exit 2); see [test 5](test/hostile-input.test.js).

</details>

## Try it in 60 seconds

<picture>
  <img width="100%" src="docs/readme/hero.svg" alt="^\d+$ is a false friend. The string 0 matches in both languages. U+0660 ARABIC-INDIC DIGIT ZERO matches in Python 3.14 and not in JavaScript: the shortest string that splits them. 0 followed by a newline also matches only in Python. The portable rewrite ^[0-9]+(?![\s\S]) is SAME, proved for every string by two search methods.">
</picture>

The proof covers every Unicode scalar string in the stated profile. Both search directions share a reader. A separate check ([`tools/native-check.mjs`](tools/native-check.mjs)) runs the original patterns directly in Python and JavaScript on every string up to length four over the named characters. It can disprove a result. It cannot prove agreement beyond that set.

| From the repository root | What you should see | Time on a laptop |
|---|---|---|
| `npm run verify` | Scorecard table ending `RESULT: ok`, plus what it does not cover. | About 190 s live |
| `npm test` | A summary with `fail 0`. Without Python, live-dependent checks (and full-only) are skipped. | About 110 s live, 45 s recorded, on Node 22 or 24 (`npm run judge` takes about 7 s) |
| `npm start` | `False Friends is running at http://localhost:8080/  (Ctrl+C to stop)` | Under a second |

<picture>
  <img width="100%" src="docs/readme/census.svg" alt="Census of 1,048 SchemaStore schemas: of 1,277 distinct regexes, 1,085 are DIFFERENT (85%), 166 SAME, 24 won't load and 2 undecided. Causes of the differences: $ allows a final newline in 1,019 patterns, \d covers every script in 104, . and line breaks in 93, \s in 63, \w in 29, \b in 1. 21,980 live answers, 0 disagreements.">
</picture>

<p>
  <img width="49%" src="docs/media/page-light.png" alt="The page in light mode at 1366 by 768: ^\d+$ is Different, with U+0660 and 0 plus a newline, confirmed live.">
  <img width="49%" src="docs/screenshots/page-edit.png" alt="The real SchemaStore edit on the page: the obvious repair [^\t-\r ] is refused, because JavaScript would now accept U+00A0; proof 1 passes, proof 2 fails, and the tool shows its proved version.">
</p>

**Try [`^\d+$`](https://amoghshukla06.github.io/false-friends/#p=%5E%5Cd%2B%24&python=3.14)** (calculated with `--no-live`; drop `--no-live` to run both real engines too; exit 1 means a difference):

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

**Then check the rewrite, [`^[0-9]+(?![\s\S])`](https://amoghshukla06.github.io/false-friends/#p=%5E%5B0-9%5D%2B%28%3F%21%5B%5Cs%5CS%5D%29&python=3.14)** (exit 0 means SAME):

```text
$ node src/cli.js --python 3.14 --no-live '^[0-9]+(?![\s\S])'
pattern        ^[0-9]+(?![\s\S])
SAME           Python 3.14 and JavaScript agree on every string
proof          both languages read the pattern identically
               Two matchers agree: left to right and right to left each cover every string.
```

<picture>
  <img width="100%" src="docs/readme/terminal.svg" alt="Terminal: node src/cli.js '^\d+$' prints DIFFERENT, the shortest string U+0660, why, another cause, the portable rewrite and its proof; node src/cli.js on the rewrite prints SAME.">
</picture>

## Why the answers can be trusted

- **Deterministic work limits.** Given the same supported pattern, options, runtime profile and solver budget, the solver counts work and produces the same calculated verdict, string and fix. Native replay has a 1.5-second limit per request and browser workers have an outer deadline, so a live check or browser request can report that it did not finish. [A test](test/deterministic.test.js) makes the clock jump an hour on every call and checks that the solver answer stays the same.
- **32 of 32 planted bugs caught by the tests** ([mutation matrix](docs/mutants.json)): spread across the parser, the language rules, the solver, the rewrite proofs, translation, the judge, live replay, the schema scan and diff, exit codes, Python isolation and the history study. A test run that is killed or times out counts as an error, never as a catch.
- **The tests run 97.52% of the lines, 91.67% of the branches and 98.38% of the functions in `src/`** ([record](docs/coverage.json), `npm run coverage`: Node's own coverage, no packages).
- **Type-checked:** the TypeScript compiler reads `src/` from its JSDoc with every strict option on except `noImplicitAny` and reports 0 errors ([tsconfig.json](tsconfig.json), [test](test/typecheck.test.js), a CI job). It is never installed for you: `npm install --no-save typescript@7.1.2 @types/node@24.19.5`, then `npm run typecheck`.
- **Real engines referee every claim below:** each number comes from running the strings in Node and CPython, not from the tool's own model.

**In 1,048 held-out SchemaStore schemas, 1,085 of 1,277 distinct regexes (85%) differed between Python 3.14 and JavaScript; the final-newline rule was the only identified cause for 815, and 270 had at least one other identified cause. Every one of the 1,085 had a proved portable rewrite.** **The common two-step fix (`$` to `(?![\s\S])`, then `\d` to `[0-9]`) still failed on 194 of them.** [Census and method](docs/census.md)

**Every one of the 4,271 SchemaStore commits that changed a schema, 2014-11-17 to 2026-12-18, read with `--diff-schema`'s four-machine walk: 15 edits turned a regex that meant the same in Python 3.14 and JavaScript into a false friend (the first, `408486d` in 2017, was package.json's `name` rule) and 1 turned one back; 273 of 352 regex edits added a string the two languages disagree on. All 2,057 strings shown were run in Node and CPython: 2,057 agreed, 0 contradicted.**

**Of the 169 regex uses in CPython 3.14's standard library, 140 translate to JavaScript with a proof, including 32 that JavaScript cannot even load; the other 29 are refused by name. Run in both engines: 69,588 answers, 0 disagreements.** [Translation census](docs/translate.md)

**4,000 composed attacks of the kind a reviewer tries first (astral characters, negative lookarounds, KELVIN SIGN and long s under case folding, JavaScript without `u`, multi-line, dot-all, match modes, Python-only syntax, lookbehinds of several characters) across Python 3.12 to 3.15: 3,301 of the 3,302 SAME, DIFFERENT and won't-load claims were checked in the real engines by a checker that imports nothing from `src/`, and 0 were contradicted; the other one, on Python 3.12, is listed in the record as unchecked because Python backtracked past its 3 s limit (1,897 witnesses also checked to be shortest, 21 too large to enumerate; 305 proved fixes and 2,856 translations agreed, 0 contradicted, 2 unchecked for the same reason, one since rechecked with a 60 s limit and agreed).** [Attack record](docs/attack.json) | `npm run attack`

**Exhaustive over a stated finite domain: 700 generated patterns (grammar `exhaustive-v1`) times all 1,885 strings of up to 3 characters, on Python 3.12 to 3.15: 8,929,245 comparisons with the real engines, 0 failures. Every SAME held on every string, every witness split the engines and none was beaten by a shorter string, and every fix and translation kept its meaning on the whole domain.** [Record](docs/exhaustive.json) | `node tools/exhaustive.mjs`

**A held-out attack, its seeds and rules committed (`e06b8cd`) before it first ran, then re-run unchanged on the release code: 20,000 new cases over 5 never-used seeds and Python 3.12 to 3.15, 0 contradicted. 16,849 verdicts, 1,163 proved fixes and 14,166 translations agreed in the real engines; 593 claims on 10 distinct patterns (mostly empty alternatives inside nested repeats, such as `^(?:(|a)+)+$`) stayed unchecked because a real engine backtracked past its time limit (Python 3 s; JavaScript 1.5 s, once), each listed with its reason. The first run also had 0 contradicted (579 unchecked).** [Protocol](docs/heldout-protocol.md) | [Record](docs/heldout.json)

## Challenge it in the page

The page lets you test the tool against the real engines yourself, with no install.

| Under the answer | What it does | Code |
|---|---|---|
| **Challenge this proof** (every SAME) | Runs every string up to length 6 over characters you choose, starting from the same 4,681 strings as `tools/native-check.mjs`, in this browser's JavaScript and in CPython 3.14 compiled to WebAssembly. Any disagreement is reported as a bug in False Friends. | [src/challenge.js](src/challenge.js), a character-for-character copy of the native check's scan, pinned by a test |
| **Break the model** (one pattern) | Replaces one of Python's rules (`$`, `\d`, `\w`, `\s`, `.`, `\b`) with JavaScript's in the solver. The broken model then says SAME on `^\d+(?![\s\S])`, and the real engines catch it on U+0660. This shows the challenge has teeth. | [src/sabotage.js](src/sabotage.js), the same switch as test 6 |
| **Hunt in the wild** | Loads a random DIFFERENT regex from the 1,085 in the SchemaStore census, with a link to the schema file and path it came from, then calculates it again live. You can filter for causes other than the final newline (270). | [web/census-hunt.js](web/census-hunt.js) |

<picture>
  <img width="100%" src="docs/media/lab-light.png" alt="Break the model on ^\d+(?![\s\S]): with Python's \d read as JavaScript's, the broken model says SAME. Caught: on U+0660 Python 3.14.2 (Pyodide) matches and JavaScript (this browser) does not, so SAME is wrong; the real engines found it among 4,681 strings.">
</picture>

## Try your own fix

Give False Friends the fix *you* would write; it is held to the same two proofs. On SchemaStore's [AVA timeout rule](https://github.com/SchemaStore/schemastore/blob/b195a869342b6510a541edaddae4b863a30ce188/src/schemas/json/ava.json), a tempting rewrite drops `"0"` because the unit was optional:

```text
$ node src/cli.js --python 3.14 --no-live '^(\d+(?:\.\d+)?)(ms|s|m)?$' --fix-candidate '^[0-9]+s(?![\s\S])'
pattern        ^(\d+(?:\.\d+)?)(ms|s|m)?$
candidate      ^[0-9]+s(?![\s\S])
REFUSED        It would change what JavaScript accepts: "0" matched before and would not now.
proof 1        passed: Python 3.14 and JavaScript agree on the candidate, for every string
proof 2        failed: "0" matched before and does not now
try instead    ^([0-9]+(?:\.[0-9]+)?)(ms|s|m)?(?![\s\S])  (passes both proofs)
```

[Open with the fix typed in](https://amoghshukla06.github.io/false-friends/#p=%5E%28%5Cd%2B%28%3F%3A%5C.%5Cd%2B%29%3F%29%28ms%7Cs%7Cm%29%3F%24&python=3.14&fix=%5E%5B0-9%5D%2Bs%28%3F%21%5B%5Cs%5CS%5D%29) | [Candidate checker](src/candidate.js)

## Two patterns

`--js` compares two texts of one rule with the same proof. [Home Assistant](https://github.com/home-assistant/core/blob/8b4af9a7/homeassistant/core.py)'s backend and [frontend](https://github.com/home-assistant/frontend/blob/0d515e23/src/common/entity/valid_entity_id.ts) split both ways ([test 20](test/pairs.test.js)):

```text
$ node src/cli.js --python 3.14 --no-live --mode match --no-u --js '^(\w+)\.(\w+)$' '^(?!.+__)(?!_)[\da-z_]+(?<!_)\.(?!_)[\da-z_]+(?<!_)\Z'
for Python     ^(?!.+__)(?!_)[\da-z_]+(?<!_)\.(?!_)[\da-z_]+(?<!_)\Z
for JavaScript ^(\w+)\.(\w+)$
compared       re.match(pattern, text) against new RegExp(pattern, "").test(text)
DIFFERENT      JavaScript matches, Python 3.14 does not
shortest       "A.0"
               Proved one way, right to left: only that method reads lookaheads.
other way      "\u0660.0"  U+0660  (Python 3.14 only)
```

## Translate, with a proof

`--translate python-to-js` (or `js-to-python`) proves the translation before showing it and then checks both in the real engines. Refusals name the feature or the string that broke the closest attempt:

```text
$ node src/cli.js --python 3.14 --no-live --translate python-to-js '^\d+$'
pattern        ^\d+$  (Python 3.14)
TRANSLATED     JavaScript, keeping Python 3.14's meaning
translation    ^(?:(?![\u{11de0}-\u{11de9}])\p{Nd})+(?=\n?$)
```

Python 3.14 has Unicode 16.0 and Node 24 has 17.0, so the ten digits new in 17.0 are excluded; for Python 3.15 it is `^\p{Nd}+(?=\n?$)`. The census translated 1,104 of the 1,111 SchemaStore patterns Python reads differently or cannot load. [Method, tables and census](docs/translate.md) | [Test 19](test/translate.test.js)

## Against hand-written tests

[benchmark.mjs](tools/benchmark.mjs) runs three hand-written lists against every census pattern in real Python 3.14 and real JavaScript ([stored results](docs/benchmark.json) | [test 18](test/benchmark.test.js)):

| Hand-written list | Real differences it catches | Differences it reports in patterns proved SAME |
|---|---:|---:|
| 16 strings of ordinary values: `""`, `"0"`, `"abc"`, `"example.com"`, `"x@y.z"`... | 0 of 1,085 | 0 of 166 |
| 32 strings: the same, each also with a final newline | 279 of 1,085 | 0 of 166 |
| 48 strings: plus 16 Unicode and control characters, including `\u0660` and `\u2028` | 289 of 1,085 | 0 of 166 |
| A ten-line linter: flag any `\d \w \s \b` (or capital), or an unescaped `$` or `.` | 1,085 of 1,085 | 42 of 166 (false alarms) |
| False Friends: one shortest string per pattern, built for that pattern | 1,085 of 1,085 | 0 of 166 |

The linter flags one SAME pattern in four and gives neither a witness nor a fix. Hand lists miss cases like `^[a-z]+-\d+$`, which needs `"a-0\n"`.

**Repair baselines over the 1,085 differing census regexes** ([`repair-benchmark.mjs`](tools/repair-benchmark.mjs) | [results](docs/repair-benchmark.json)): replacing only a terminal `$` with `(?![\s\S])` (B1) still leaves **281** confirmed failures (0 of 270 non-dollar-only cases fixed); adding `\d` to `[0-9]` / `0-9` (B2) still leaves **194** confirmed failures (87 of 270 fixed). False Friends produced a verified repair for all **1,085** (270 of 270 other cases), replayed live over 27,851 pattern/input pairs with 0 disagreements and 0 errors. Worked example from `abc-clinical-demand-forecast-1.0.0.json` (`^\d{4}-(0[1-9]|1[0-2])-01$`, 82 uses): B1 gives `^\d{4}-(0[1-9]|1[0-2])-01(?![\s\S])`, still `DIFFERENT` on `"000\u0660-01-01"`; False Friends gives `^[0-9]{4}-(0[1-9]|1[0-2])-01(?![\s\S])`, `ACCEPTED`.

## Every runtime at once

<picture>
  <img width="100%" src="docs/readme/runtimes-grid.svg" alt="^\d+$ in five runtimes. U+11DE0 TOLONG SIKI DIGIT ZERO matches only in Python 3.15. U+10D40 GARAY DIGIT ZERO matches in Python 3.14 and 3.15. U+0660 ARABIC-INDIC DIGIT ZERO matches in all four Pythons. JavaScript matches none of them. Three strings tell apart all 9 pairs of runtimes that differ.">
</picture>

Run `node src/cli.js --runtimes '^\d+$'` (or `--versions`) for the fewest inputs separating JavaScript and Python 3.12 to 3.15. [Method in the guide](docs/GUIDE.md#every-runtime-at-once-the-method)

**Mechanical mutation testing, in public.** The [mutants workflow](.github/workflows/mutants.yml) flips one operator or literal at a time in `src/` and runs the tests against each copy, on the same 300 sampled sites every time. The [first run](https://github.com/AmoghShukla06/false-friends/actions/runs/50826031043) caught 235: 56 survived, 4 timed out and 5 could not be classified. Each survivor then got a pinned test in [test/deterministic.test.js](test/deterministic.test.js), and the [run on the current code](https://github.com/AmoghShukla06/false-friends/actions/runs/50838963142) caught 272 (263 by the fast files, 9 more by the full suite): 17 survived, 4 timed out and 7 could not be classified. Of the 17, 6 cannot change any answer, each with the reason, and 11 are open. All are listed in [docs/mutation-ci.json](docs/mutation-ci.json). The planted-bug matrix is separate: 32 of 32 deliberate defects caught.

**The earlier local run, superseded by the public one.** The [historical report](docs/mutation.json) records 300 attempted sites, with 295 itemized across 11 files. It lists 170 fast-suite failure labels, 52 full-suite failure labels, 73 explicit timeouts and zero recorded survivors. Five interleaved log lines could not be recovered. The original fallback runner grouped timeouts and test failures, so this report cannot establish a detection rate. The 73 timed-out sites are listed in [mutation-timeouts.txt](docs/mutation-timeouts.txt); `node test/support/mutation.mjs --retest docs/mutation-timeouts.txt` reruns only those. The reproducible mutation evidence is the public CI runs above and the 32 deliberately planted defects.

## Claims and proof

| Claim | Where in the code | Test that proves it | Limit |
|---|---|---|---|
| SAME covers every string in the domain by structural equality or exhausting reachable state pairs. | [Walk](src/compare.js#L43) | [the tool never says SAME when the real engines split on a small-world string](test/small-world.test.js) | Boolean matching over Unicode scalar strings. |
| Breadth-first search finds a shortest distinguishing string. | [Queue](src/compare.js#L57) | [a shortest witness survives exhaustive comparison with shorter strings](test/small-world.test.js#L46) | Length counts code points. Ties can have several answers. |
| In the real SchemaStore edit, three inputs (U+0009, U+FEFF, U+00A0) are the fewest that tell the old rule, Python's `\S`, JavaScript's `\S` and the hand-written repair apart, over every string. | [Pinned answers](web/keep-tests.js) | [linutil-tabs: three inputs are the fewest that tell the four behaviours apart, over every string](test/every-character.test.js) | These four patterns only: one character class under search, read from the real engines on every scalar. |
| The test picker returns a smallest set of inputs that tells apart every pair of behaviours any input tells apart; an unknown answer never counts as a rejection. | [Selector](web/minimal-suite.js) | [minimal suite: matches a brute-force minimum on all 4,096 binary matrices of 4 inputs by 3 behaviours](test/fix.test.js) | At most 24 inputs and 6 behaviours; a smallest set over the inputs given, not over unseen strings. |
| The two matching directions must agree when both finish. | [Cross-check](src/analyze.js#L184) | [both directions agree on every eligible answer-key pattern](test/two-methods.test.js) | Shared parser. Lookaheads require reverse search. |
| A conflicting native answer replaces the single-pattern verdict with ERROR. | [Replay](src/live.js#L69) | [live replay checks each displayed witness and rejects a conflicting answer](test/answer-key.test.js#L49) | Only completed live checks count. Missing versions and timeouts are reported. |
| A rewrite must preserve JS and agree across engines. | [Both proofs](src/fix.js#L162) | [`both proofs are required: ^0(?![\s\S]) is portable, but it is no fix for ^\d$`](test/fix.test.js) | Applies to the selected flags and boolean acceptance. |
| The grid matches recordings from CPython 3.12 through 3.15. | [Runtime map](src/runtimes.js#L47) | [every string shown gets the claimed answer from all five real runtimes](test/runtimes.test.js) | Node runs live. Installed Python supplements the recordings. |
| The fewest tests distinguish all differing runtime pairs. | [Selection](src/runtimes.js#L245) | [the fewest inputs equal a brute-force search over every subset](test/runtimes.test.js) | Only a complete walk certifies minimality. |
| An independent checker replays exported cells without importing the solver. | [Standalone checker](tools/replay.mjs) | [exported evidence passes the independent checker in every installed runtime](test/evidence.test.js) | Replay checks examples. Missing runtimes prevent a full pass. |
| A separate bounded native check runs the raw patterns directly in Python and JavaScript on SAME verdicts and standalone away from the repo. | [Native check](tools/native-check.mjs) | [standalone native-check.mjs runs outside the repo and catches the cat pair](test/native-check.test.js) | Up to 5,000 strings over named characters; can disprove, cannot prove beyond that set. |
| A hand-written fix must pass the same two proofs. | [Candidate checker](src/candidate.js) | [a hand-written fix is held to both proofs: the AVA timeout candidate loses "0"](test/fix.test.js) | The same limits as the tool's own rewrites. |
| A hand-written fix whose proof cannot finish is UNDECIDED (exit 2), never REFUSED. | [Candidate checker](src/candidate.js) | [a hand-written fix whose proof cannot finish is UNDECIDED, never REFUSED, and keeps the reason](test/fix.test.js) | REFUSED needs a string that shows the change. |
| The page's challenge runs the same strings as the native check. | [Page challenge](src/challenge.js) | [the page challenge and native-check.mjs share one scan and enumeration, character for character](test/native-check.test.js) | Bounded; can disprove, cannot prove beyond its strings. |
| A lookbehind longer than one character, such as `(?<=USD)` or `(?<!foo)`, is followed left to right as sequences of characters. | [Sequences](src/parse.js) | [the tool never says SAME when the real engines split on a small-world string](test/small-world.test.js) | Characters, classes, fixed repeats and alternatives only; proved left to right only; not together with a lookahead. |
| Composed attacks are judged by the independent native check: every SAME challenged, every witness and load claim replayed. | [Attack sweep](tools/attack.mjs) | [composed attacks: the native judge contradicts a planted wrong SAME, witness and load claim](test/native-check.test.js) | Seeded; bounded strings per SAME; 698 of 4,000 attacks are refused by name (lookbehind without `u`, a long lookbehind beside a lookahead, inline flags) and not judged. |
| Every rule the page lets you break gives a wrong SAME that the real engines catch. | [Break the model](src/sabotage.js) | [every rule the page lets a visitor break gives a wrong SAME that the real engines catch](test/break-it.test.js) | One example per rule; Python 3.14 already reads `\B` as JavaScript does, so it is not offered there. |
| Mutation matrix checks 32 planted defects across the parser, both dialects, the solver, rewrites, translation, judge, replay, schema scan and diff, CLI exit codes, Python isolation, freshness, limits and the history study. | [Mutation matrix](tools/mutants.mjs) | [mutation matrix covers all required defects with zero survivors and matches README](test/mutants.test.js) | 32 detected, 0 survived, 0 excluded. A test run that is killed or times out counts as an error, never as a catch. |
| The same supported pattern, options, runtime profile and work budget get the same calculated verdict. | [Work meter](src/compare.js#L14) | [the slowest census regex gets the same verdict and fix with a lying clock](test/deterministic.test.js) | Real engine replay and the browser's outer worker deadline may stop a request. |
| Schema traversal reads regex keywords at schema positions. | [Walker](src/schema.js#L180) | [the walk finds pattern values and patternProperties keys in every kind of subschema](test/schema.test.js) | Local declarations in supported keywords. |
| `src/` passes the TypeScript compiler's strict checks (all but `noImplicitAny`): null and undefined, catch variables, function types. | [tsconfig.json](tsconfig.json) | [tsc reports no errors in src/](test/typecheck.test.js) | Runs where TypeScript is installed (CI installs it); skipped by name elsewhere. |
| `--diff-schema old new` flags cross-language regressions via a 4-machine walk. | [Schema diff](src/diff-schema.js) | [diffSchemas classifies every category and replays regression witnesses natively](test/diff-schema.test.js) | Cut-off walks exit 2 (`UNDECIDED`), never 0. |
| The schema diff holds up on 12 years of real edits: every SchemaStore commit that changed a schema, every string it shows replayed live. | [History study](tools/history.mjs) | [the history record reads the census commit and adds up](test/history.test.js) | Python 3.14 against JavaScript; file versions that are not valid JSON are skipped and counted in [the record](docs/history.json). |
| A schema rule that neither engine loads fails the run with exit code 3. | [Exit codes](src/cli.js) | [a schema rule that neither engine can load fails the run with exit code 3](test/schema.test.js) | A difference anywhere still reports 1. |
| An example or a property named pattern stays data. | [Walker](src/schema.js#L180) | [a property named "pattern" is a property; patterns in examples, enum, default or const are not rules](test/schema.test.js) | External references stay external. |
| Hostile cases return a verdict or a named refusal. | [Input checks](src/analyze.js#L83) | [hostile input: analyze() never throws, whatever it is given](test/hostile-input.test.js) | Tested adversarial corpus and resource bounds below. |
| Every "try to break it" row matches its exit code and quoted output within 5 s. | [CLI](src/cli.js) | [every "try to break it" row gives the exit code and verdict shown](test/readme.test.js) | Calculated offline with `--no-live`. |
| Seeded fuzzing never throws, respects bounds, and checks SAME/DIFFERENT live. | [Fuzzer](test/support/fuzz.js) | [seeded fuzz: analyze() never throws, stays bounded, and witnesses match live engines](test/fuzz.test.js) | 2,000 patterns in `npm test`; 20,000 with `npm run verify -- --full` (last run: 6,348 SAME, 5,437 DIFFERENT, 0 disagreements). |
| The scorecard covers every test file and fails any section with zero checks. | [Scorecard](tools/verify.mjs) | [a section with zero checks fails the report](test/verify.test.js) | Live checks require installed Pythons. |
| Every file reachable from `index.html` and `web/` is copied by the Pages workflow. | [Pages workflow](.github/workflows/pages.yml) | [every reference reachable from index.html and web/ exists and is copied by pages.yml](test/pages.test.js) | Does not run the browser itself. |
| No hand-written test string splits a pattern proved SAME, and benchmark numbers rerun. | [Benchmark](tools/benchmark.mjs) | [benchmark: run again in the real engines, it gives the stored numbers](test/benchmark.test.js) | Three fixed lists; needs Python 3.14 to rerun. |
| Every diagram in this README is drawn from the tool's own output, recoloured to the page's palette; the images of the page are screenshots of it. | [Image generator](tools/make-media.mjs) | [every image in docs/media is drawn from the current tool output](test/readme.test.js) | Calculated with Python 3.14 rules. |
| Project text uses printable ASCII, tabs and LF. | [File selection](test/plain-source.test.js) | [every source, test, table and recorded file is plain ASCII with no invisible characters](test/plain-source.test.js) | Vendored files and binary assets excluded. |
| A translation is printed only after source and translation are proved equal and checked live. | [Translator](src/translate.js) | [the second proof: pair mode calls each source and its translation SAME](test/translate.test.js) | Pair mode shares the parser/search; asymmetric options checked live. 300 fuzz patterns both ways (3,000 with `npm run verify -- --full`: last run 3,734 translations, 0 disagreements). |
| No translation is guessed: a feature without a proved form is refused by name. | [Translator](src/translate.js) | [a feature with no proved translation is refused by name, never guessed](test/translate.test.js) | Exact classes over 4,096 characters are refused as too long to prove. |
| Two texts of one rule get the same proof; Home Assistant differs both ways. | [Pairs](src/pair.js) | [Home Assistant: the frontend accepts "A.0", the backend accepts an Arabic-Indic zero](test/pairs.test.js) | Pinned to the two commits cited. |
| Modules explain their role and stay within line and function budgets. | [Style rules](test/style.test.js) | [every module opens with a comment that says what it is for](test/style.test.js) | JS and MJS scope in test 16. |

## Not handled

False Friends never guesses. See [exact versions and limits](docs/LIMITS.md) and the [threat model](docs/THREATS.md) (including the fixed astral-interior false `SAME` post-mortem).

- **NOT SUPPORTED:** a lookbehind with an anchor, lookaround or varying-length repeat inside (plain ones such as `(?<=USD)` or `(?<!foo)` are compared), a long lookbehind together with a lookahead, backreferences, inline flags, conditional groups, lone surrogates, `\p{...}` with ignore case, and limited atomic/possessive/`\N{...}` support.
- **WON'T LOAD:** reported first whenever either engine rejects the syntax (for example `\A` in JavaScript `u` mode).
- **UNDECIDED:** stops at 4,096 pattern chars, repeat count 1,000, nesting 64, 25,000 states / 16M steps of work per walk (4,096 states / 4M steps for cross-checks/extras); every limit counts work, never time, so a slow or busy machine gives the same answer, 60,000 forward nodes, and 12,000 reverse vertices / 30M steps.
- **Out of scope:** captures, match positions, backtracking speed, whole-document validation, and the JavaScript `v` flag.

## Tests

`npm test` runs the default suite (browser tests and full fuzz run separately; Node 22 or newer; 1130 tests across 40 files; [recorded scorecard](docs/scorecard.json) took 187.3 s live on commit `beec395`, `npm run verify`). Timing figures and timed tests assume an otherwise idle machine. Use `FALSE_FRIENDS_RECORDED=1 npm test` for recorded Python answers or `FALSE_FRIENDS_PYTHON=3.12 npm test` for one installed version. Full inventory (20 numbered tests and supporting suites): [docs/GUIDE.md](docs/GUIDE.md#test-inventory). Browser key after `npm start`: [localhost:8080/test/browser.html](http://localhost:8080/test/browser.html).

## Main decisions

- **Prove, then check.** The verdict comes from a proof; real engines referee it, and any disagreement becomes `ERROR`.
- **One parser, two dialects, side by side,** with every differing rule named once in `src/dialects.js`.
- **Two proofs for every rewrite:** both languages agree, and JavaScript's meaning is unchanged.
- **No dependencies and no build.** Plain ES modules, Pyodide vendored for offline use. Types live in JSDoc, so the TypeScript compiler can check `src/` without a build step or a runtime dependency.
- **Limits count work, never time.** A walk stops after 16 million steps of work, the same on a fast laptop and a loaded CI runner, so an answer never depends on the machine that gave it.

## How the code is organised

Start reading here: [`src/parse.js`](src/parse.js) -> [`src/interior.js`](src/interior.js) -> [`src/machine.js`](src/machine.js) -> [`src/backward.js`](src/backward.js) -> [`src/compare.js`](src/compare.js) -> [`src/analyze.js`](src/analyze.js) -> [`src/live.js`](src/live.js) -> [`src/fix.js`](src/fix.js), then [`test/answer-key.test.js`](test/answer-key.test.js).

[DESIGN.md](DESIGN.md) | [GUIDE.md](docs/GUIDE.md) | [THREATS.md](docs/THREATS.md) | [LIMITS.md](docs/LIMITS.md) | [BUILD_LOG.md](docs/BUILD_LOG.md) | [Where things stand in the scorecard](docs/scorecard.json)

## How AI tools were used

I used Claude Code for the first implementation, the tests, the engine work on real schema cases and the visual design. OpenAI Codex contributed the reverse matcher, lookaheads, options, legacy JavaScript, native verification, the hidden regression challenge, exported tests and documentation. Before kickoff I only planned and measured how the engines differ. All the code, tests and documentation here were written during the competition window, as the commit history shows. The bundled Pyodide is an unmodified third-party release. The recorded answers come from the real engines, and the [replay tool](tools/replay.mjs) lets anyone check exported examples independently.

## License

[MIT](LICENSE). The vendored Pyodide runtime in [`vendor/pyodide`](vendor/pyodide) keeps its own [MPL-2.0 license](vendor/pyodide/LICENSE).
