# Build log

Competition kickoff was **2026-12-18 18:00 UTC**. The first commit on `main` (`9a44d0c`) is timestamped `2026-12-19T00:32:37+05:30` (`2026-12-18T19:02:37Z`), 62 minutes after kickoff.

Verify directly from git:

```sh
git log --first-parent main --reverse --format="%h %aI %s"
```

| Commit | Timestamp (IST, UTC+05:30) | What landed |
|---|---|---|
| `9a44d0c` | 2026-12-19 00:32 | Added `.gitattributes` to enforce LF line endings on every system. |
| `59cf511` | 2026-12-19 00:33 | Added `package.json` and initial README naming the Precision discipline. |
| `81a02b9` | 2026-12-19 00:36 | Added `CharSet` code point sets and the Python 3.13 character table. |
| `2cbb5bf` | 2026-12-19 00:39 | Added the shared regex parser and side-by-side dialect rules. |
| `66fd66f` | 2026-12-19 00:45 | Added the forward matching machine, side-by-side walk, and verdict pipeline. |
| `1c3d3db` | 2026-12-19 00:51 | Added the CLI, real-engine runners, and live checking of every verdict. |
| `842f9ca` | 2026-12-19 01:06 | Added the stage 1 tests, recorded Python answers, CI workflow, and README. |
| `4a143e7` | 2026-12-19 01:13 | Added the Python 3.14 table generated from Pyodide's CPython 3.14.2. |
| `a2c9857` | 2026-12-19 01:21 | Added the browser page with both real engines running live. |
| `bb74f0c` | 2026-12-19 01:44 | Vendored Pyodide under `vendor/pyodide/` so the page runs offline. |
| `a24c368` | 2026-12-19 01:44 | Added Python 3.12 and 3.15 tables and live multi-version tests. |
| `2803c01` | 2026-12-19 02:04 | Added meaning-preserving portable rewrites proved two ways, with copy buttons. |
| `078742d` | 2026-12-19 02:20 | Added the reverse matcher, nested lookaheads, and two-direction cross-checks. |
| `48d16ec` | 2026-12-19 02:43 | Sped up stage 4 and rebuilt test 4 around pinned real SchemaStore patterns. |
| `906b82a` | 2026-12-19 03:14 | Added regex flags (`i`, `m`, `s`, `--ascii`) and Python `match`/`fullmatch` modes. |
| `cc8a216` | 2026-12-19 03:24 | Added legacy non-`u` JavaScript UTF-16 matching over Unicode scalar witnesses. |
| `adefdc0` | 2026-12-19 06:54 | Worded explanations for the active comparison options. |
| `79ddc50` | 2026-12-19 07:07 | Added `--versions` to compare every Python version and prove upgrade changes. |
| `092947e` | 2026-12-19 08:02 | Added `--runtimes` joint walk and minimum distinguishing input selection. |
| `2e5aeee` | 2026-12-19 08:14 | Added take-away test exports (`--tests`) and standalone `tools/replay.mjs`. |
| `101c57e` | 2026-12-19 08:33 | Added `--schema` JSON Schema scanning and the 1,048-schema SchemaStore census. |
| `bbf31a5` | 2026-12-19 09:12 | Cleaned up modules to meet line, function, and header comment rules (test 16). |
| `a503018` | 2026-12-19 09:46 | Named unsupported regex features in schema reports on the page and CLI. |
| `43f2990` | 2026-12-19 09:47 | Added local documentation link and image checks to the offline suite. |
| `f712086` | 2026-12-19 09:54 | Led README with a reproducible comparison and claim-to-test traceability table. |
| `ea2b2d6` | 2026-12-19 09:55 | Extended test 17 to check claim citations, census totals, and CLI transcripts. |
| `9cbb99c` | 2026-12-19 09:55 | Added manual public-main GitHub Pages deployment workflow with offline Pyodide. |
| `0168e19` | 2026-12-19 09:56 | Configured Ubuntu CI checks and gated Windows/macOS jobs on publication. |
| `a88369e` | 2026-12-19 09:58 | Recorded clean-clone timings and verified schema refusal in a real browser. |
| `dc78763` | 2026-12-19 10:00 | Aligned terminal columns and rewrite markers in generated README SVGs. |
| `71dd5dd` | 2026-12-19 12:55 | Added generated animated SVGs, two-ink page styling, and clearer README. |
| `de313bf` | 2026-12-19 13:35 | Added `--fix-candidate`, hand-written-test benchmark, and above-the-fold layout. |
| `c4face0` | 2026-12-19 16:40 | Added `npm run verify` scorecard, break-it table, seeded fuzzer, threat/limit docs, Tour and Pages test. |
| `a6dfe15` | 2026-12-19 16:53 | Tested the threat model's claims (`threats.test.js`), made the tour the first thing to click, and let `verify --record` run after a test change. |
| `6a6f860` | 2026-12-19 17:09 | Fuzzer: half the patterns now use only syntax both engines load (WON'T LOAD fell from 79% to 38%), and every SAME answer is checked on 38 probe strings in both real engines. 20,000 patterns, 0 disagreements. |
| `f04ada1` | 2026-12-19 17:53 | Fixed the blind-review bugs: a candidate is never blamed when the original cannot be compared, file errors are named, long numbers and huge schemas stay bounded, and the census linter row is honest. |
| `ac6b2c1` | 2026-12-19 18:13 | Compared one-character lookbehind in both languages; `\b`, `\B` and multi-line `^` are now rewritten, so every census difference has a proved fix. |
| `10d70b2` | 2026-12-19 18:16 | Added `--js`: a Python text against a JavaScript text of one rule, with Home Assistant's entity-id rule as test 20. |
| `1d5bbfc` | 2026-12-19 18:20 | Read JavaScript `\p{...}` sets from the running engine, so `\p{Nd}` is proved equal to Python 3.15's `\d`. |
| `113b2de` | 2026-12-19 18:40 | Added `--translate` both ways, every translation proved before it is shown; the standard-library and SchemaStore translation census; test 19. |
| `eff87f3` | 2026-12-19 18:45 | Page: Translate buttons under every answer, a box for a JavaScript text, and a fourth tour step. |
| `02e17ea` | 2026-12-19 18:48 | README tells the story; the reference half moved to `docs/GUIDE.md`, checked by test 17. |
| `803187d` | 2026-12-19 18:53 | Translated `\B` past V8's empty match inside an astral character: 3,751 fuzz translations, 0 disagreements. |
| `dafa243` | 2026-12-19 18:53 | Added build-log rows for step 8. |
| `8153c4b` | 2026-12-19 18:57 | Recorded the scorecard from clean `dafa243` and synced README counts. |
| `eb0b705` | 2026-12-19 23:08 | Failed closed on live translation contradictions and proof errors, rejected bad options, printed Python literals, counted scalar lengths, and dropped refused attempts from JSON (`D01`, `Q04`, `F01`, `F02`, `F05`, `F10`, `F13`, `F14`). |
| `64fcc7c` | 2026-12-19 23:16 | Pinned mutations M1-M4 with CLI and parser regression tests (`D03`, `D04`). |
| `d39cda1` | 2026-12-19 23:20 | Settled browser live checks before showing translations, auto-ran on ready, labelled 3.12 calculated-only, and noted empty `#js=` (`F03`, `F06`, `D02`). |
| `3857870` | 2026-12-19 23:23 | Aligned translation flag reasons, noted source `\p`, distinguished legacy lookbehind, made census writes atomic, and tightened translator fuzz pair assertions (`F04`, `F07`, `F08`, `D02`, `D06`, `D08`). |
| `f041550` | 2026-12-19 23:26 | Isolated `--fix-candidate` proof-2 JavaScript replay in a worker and capped stdin bytes while reading (`D05`, `D12`). |
| `4a846fa` | 2026-12-19 23:30 | Added 64-case seeded per-side differential test across lookbehind, negated property, and boundary families. |
| `e8e6eaf` | 2026-12-19 23:34 | Merged input notes through all CLI modes, expanded `--help` exit codes, qualified docs claims, and fixed links and tour text (`D07`-`D10`, `F09`, `F11`, `F12`, `Q01`, `Q02`). |
| `9b70294` | 2026-12-19 23:46 | Removed dead ternary and unused attempt fields in `src/translate.js` (`Q03`). |
| `407078f` | 2026-12-20 00:02 | Rejected lone-surrogate patterns in `translate()` after full translator fuzz caught `z` + U+FEFF + U+DC00. |
| `048b09e` | 2026-12-20 00:05 | Added build-log rows for the scorecard and F/D/Q hardening commits. |
| `2439553` | 2026-12-20 00:12 | Recorded the scorecard from clean `048b09e` and synced README counts. |
| `b4ffbac` | 2026-12-20 06:05 | Added idle-machine timing note, restored translator full-fuzz figure, and refreshed translation census (`1,103/1,111`, 0 disagreements). |
| `71ea789` | 2026-12-20 06:11 | Recorded scorecard from clean `b4ffbac` and synced README counts. |
| `58a2999` | 2026-12-20 06:27 | Recorded idle-machine scorecard (`114.1 s`) from clean `71ea789` and synced README. |
| `fc4a2e5` | 2026-12-20 07:30 | Fixed false SAME at V8 astral-interior position (`src/interior.js`) and added permanent 2.77M-comparison sweep. |
| `a2e30a3` | 2026-12-20 07:31 | Added `workflow_dispatch` trigger to `test.yml` and asserted workflow contract in `test/pages.test.js`. |
| `21dafa8` | 2026-12-20 07:34 | Added standalone `tools/native-check.mjs` and wired bounded native challenge into live CLI SAME checks. |
| `bf0afdb` | 2026-12-20 07:36 | Fixed tour panel resets and labels, honest 815/270 census headline, and translation refusal wording. |
| `fe2e357` | 2026-12-20 07:38 | Synced `#fix=` shared links, kept focus/caret on redraw, added atomic status and jump link, darkened light `--same`, and handled worker startup errors. |
| `50641a6` | 2026-12-20 07:41 | Added copy-paste CI recipe and contract test, trimmed README to 233 lines, added false-SAME post-mortem, and updated `DESIGN.md`. |
| `c471989` | 2026-12-20 07:42 | Added build-log rows for scorecard and the false-SAME fix commits. |
| `a7b7484` | 2026-12-20 07:54 | Recorded the scorecard (`118.5 s`) from clean `c471989` and synced README. |
| `819f126` | 2026-12-20 08:06 | Kept the astral, newline and digit sentinels in native-check alphabets; spoken verdicts in words; hero wording; build-log fix. |
| `54b4f3c` | 2026-12-20 08:54 | Added Challenge this proof and Break the model to the page; native-check probes U+001C and runs from ES-module callers; unfinished fix proofs are UNDECIDED, and editing a fix withdraws its verdict. |
| `24c4113` | 2026-12-20 09:02 | Added Hunt in the wild over the SchemaStore census, tour steps 5 and 6, the Challenge README section and screenshots. |
| `707f8e0` | 2026-12-20 09:06 | Recorded the scorecard (`116.9 s`) from clean `24c4113` and synced README. |
| `a9170f2` | 2026-12-20 09:27 | Added `tools/attack.mjs` (composed attacks judged by the native check), exact-string replay in native-check, and fold partners in case-insensitive challenges. |
| `865c168` | 2026-12-20 09:30 | Browser check that a case-insensitive SAME is challenged with KELVIN SIGN. |
| `d8f0b93` | 2026-12-20 09:36 | The attack judge checks the claimed side of a partial won't-load verdict. |
| `af7b8bb` | 2026-12-20 09:42 | Recorded 4,000 composed attacks (3,598 claims, 0 contradicted); README headline, claims row and THREATS table. |
| `09034ce` | 2026-12-20 09:47 | Recorded the scorecard (`116.8 s`) from clean `af7b8bb` and synced README. |
| `688fc7d` | 2026-12-20 10:22 | Compared lookbehinds longer than one character, such as `(?<=USD)` and `(?<!foo)`, left to right as character sequences; answer key, small world and recordings extended. |
| `571b8a3` | 2026-12-20 10:24 | Recordings cover 6,928 patterns per Python version. |
| `21a8c6d` | 2026-12-20 10:26 | GUIDE section on how long lookbehinds are proved. |
| `c6aa328` | 2026-12-20 10:31 | Re-recorded 4,000 composed attacks with longer lookbehinds (3,302 claims, 0 contradicted). |
| `4b799a3` | 2026-12-20 10:34 | Recorded scorecard from clean `c6aa328` and synced README. |
| `786c804` | 2026-12-20 14:39 | Recorded per-version Python `identStart`/`identContinue` tables (`3.12` to `3.15`). |
| `d623034` | 2026-12-20 14:39 | Matched CPython's `Tokenizer` for `(?#...)` comments and group names; added seeded tokenizer differential test and post-mortem. |
| `c4264f2` | 2026-12-20 14:42 | Implemented full independent judge contract, 12 negative controls, and caught uncaught `Unsupported` in `src/translate.js`. |
| `742d7f3` | 2026-12-20 14:47 | Added structure-aware native challenge generator, mirrored into `src/challenge.js` and proof lab, plus `comment-tokenizer` sabotage. |
| `7ed764b` | 2026-12-20 14:48 | Added greedy counterexample reducer (`src/reduce.js`) wired into `tools/attack.mjs` and `web/proof-lab.js`. |
| `8989ec1` | 2026-12-20 14:53 | Added repair benchmark vs B1/B2 baselines (`docs/repair-benchmark.json`) and `--diff-schema` 4-machine regression detection. |
| `c57f6b9` | 2026-12-20 14:59 | Added 11-defect mutation matrix (`docs/mutants.json`, 10 detected, 0 survived, 1 excluded) and 4.8 s `npm run judge`. |
| `933abe6` | 2026-12-20 15:38 | Re-recorded 4,000 composed attacks under full judge contract (`3,301` agreed, `0` contradicted, `1` unchecked) and synced docs. |
| `d3109e4` | 2026-12-20 15:45 | Recorded scorecard from clean `933abe6` and synced README. |
| `3b72d35` | 2026-12-20 16:00 | Fix and translation claims judged with structure-aware strings too; unchecked ones counted, so `--strict` fails on them. |
| `825283e` | 2026-12-20 16:19 | README states measured `npm test` times. |
| `38b9247` | 2026-12-20 16:58 | Re-recorded strict attack sweep (3,302 claims, 305 fixes, 2,857 translations, 0 contradicted). |
| `7d3e591` | 2026-12-20 17:04 | Recorded scorecard from clean `38b9247` and synced README. |
| `f10cd3c` | 2026-12-20 17:08 | The local server refuses backslashes in paths on every system (CI on Linux and macOS found 404 where Windows gave 403). |
| `82e911f` | 2026-12-20 20:21 | README: non-ASCII group names are compared now. |
| `1218e9a` | 2026-12-20 20:44 | JavaScript repeated group names follow the running engine; whole suite passes on Node 22.24 and 24.15; CI gains a Node 22 job. |
| `1170a92` | 2026-12-20 21:13 | One exit-code contract for `--schema` and `--diff-schema`: a live contradiction 4, a difference 1, an internal error 4, a pattern neither engine loads 3, one side only 2. |
| `649cc8e` | 2026-12-20 21:20 | `--diff-schema` replays every finding and proposed repair in the real engines. |
| `0ed72d9` | 2026-12-20 21:22 | Exhaustive check over a stated finite domain (grammar `exhaustive-v1`). |
| `7a6cdca` | 2026-12-20 21:24 | Recorded scorecard from clean `0ed72d9` and synced README. |
| `19a3549` | 2026-12-20 21:29 | `tools/attack.mjs --settle` reruns the one unchecked Python 3.15 translation with a 60 s limit. |
| `bdfd458` | 2026-12-20 21:33 | Seven held-out attack families and `tools/heldout.mjs`. |
| `e06b8cd` | 2026-12-20 21:33 | Held-out protocol (seeds, families, limits) committed before the run. |
| `6853887` | 2026-12-20 23:20 | Pre-registered held-out run: 20,000 cases, 0 contradicted, 579 unchecked (engine timeouts, each listed). |
| `92e92b3` | 2026-12-20 23:29 | Every skipped check names its reason and how to run it. |
| `37bacf1` | 2026-12-20 23:42 | Mutation matrix closed: 16 detected, 0 survived, 0 excluded. |
| `7db9d9d` | 2026-12-21 00:05 | Regression Lab in the page; a pattern that newly loads but disagrees is now a regression with a witness, in the CLI and the page. |
| `745a53e` | 2026-12-21 00:12 | Tour step 3, two proofs and three tries; judge checks 11 and 12. |
| `c02d7dc` | 2026-12-21 00:14 | README first screen quotes the two-step baseline (194 still failing), the exhaustive record and the held-out attack. |
| `e35dd53` | 2026-12-21 00:17 | Release candidate: `docs/release.json` pins each evidence file's commit and hash; a test fails if `src/` or `tools/` changed after it. |
| `37ede91` | 2026-12-21 02:05 | All evidence re-recorded on `e35dd53`: 0 contradicted in the attack, held-out and exhaustive runs; mutation matrix 16 of 16. |
| `52f1b34` | 2026-12-21 02:08 | Release manifest for the new evidence; scorecard recorded from clean `52f1b34` (634 checks, 0 failed). |
| `1815d51` | 2026-12-21 02:19 | Tour step 3 opens with the first try checked, so its refusal shows at once and the share link carries it; scorecard recorded from clean `1815d51`. |
| `ae78a13` | 2026-12-21 11:33 | Every limit counts work, never time: 16M steps per walk, a scan budget in patterns; a test with a clock that jumps an hour per call changes no answer. Same verdict, witness and fix on all 1,443 census and stdlib patterns as before. |
| `5766fed` | 2026-12-21 12:18 | Twelve years of SchemaStore history read with the schema diff (4,271 commits, 0 live contradictions); mutation matrix grows to 32 planted bugs; Node's own coverage published. |
| `6fd68ac` | 2026-12-21 12:19 | Coverage recording runs the suite the way `verify --record` does. |
| `c47ebc4` | 2026-12-21 13:08 | The TypeScript compiler's strict checks (all but `noImplicitAny`) pass on `src/`, from JSDoc alone. |
| `73d0564` | 2026-12-21 13:11 | `tsconfig.json`, a test and a CI job for the type check; package.json still has no dependencies. |
| `69bedcf` | 2026-12-21 14:46 | A real SchemaStore edit (`linutil-tabs.json`, `[^ ]` to `\S`) leads the README: the real engines alone, over every Unicode scalar, find the six characters the languages split on and the 19 the obvious repair changes; parser limits pinned at N and N + 1. |
| `7f3ba6f` | 2026-12-21 14:58 | The README evidence gets its own section after the first worked example. |
| `1a3dc91` | 2026-12-21 15:25 | All evidence re-recorded on the work-meter solver: held-out 20,000 cases, 0 contradicted; attack, exhaustive, history, 32 mutants and repair benchmark on the same code. |
| `9ca5544` | 2026-12-21 15:32 | The attack paragraph shows its one unchecked claim; a native check that times out under load is retried, never counted as a miss. |
| `ddea014` | 2026-12-21 15:33 | Coverage recorded with every test passing. |
| `35a0c24` | 2026-12-21 15:53 | The page opens on one question, the regex box and a live picture of the answer (two arms for two engines), with inputs to try to fool it and an evidence strip read from the records; the palette is cut to two language inks and one red. |
| `093e351` | 2026-12-21 15:55 | The README opens with a screenshot of the new page, light and dark. |
| `66e4c36` | 2026-12-21 16:46 | The README opens with a banner, a recording of the live page and a 2:25 narrated explainer video, published on Pages. |
| `bdc6a73` | 2026-12-21 16:51 | The README screenshots of the page and of Break the model are retaken on the current page, light and dark. |
| `3cde1bb` | 2026-12-21 16:57 | The story of the build, in eight chapters (`docs/STORY.md`), linked from the README and the page header. |
| `c11b7d7` | 2026-12-21 17:03 | Every README image in the page's light palette: diagrams recoloured from the generator's own output, checked by a test. |
| `aebb823` | 2026-12-21 17:03 | The story of the build as a page on the live site (`story.html`), with the video and a live check on every chapter. |
| `f4a3823` | 2026-12-21 17:14 | The original four behaviours and three distinguishing tests, with an exhaustive minimality check and portable exports. |
| `068f8ed` | 2026-12-21 18:21 | A partial mutation experiment records outcomes in three proof files, including timeouts. |
| `fc5a6d6` | 2026-12-21 18:40 | The planted portable exception, five-case exports, and a regression test generated from an independently replayed witness. Optimized Python exports explicitly raise on mismatches. |
| `0638e1a` | 2026-12-21 18:50 | Main-page challenge presets, real CPython browser replay, narrow-screen comparison, stale-view reset, native boundary checks and `npm run challenge`. |
| `3c4e4a2` | 2026-12-21 19:06 | Historical case runner, standalone native replay in both languages, balanced controls, and corrupt-export checks. |
| `a83af31` | 2026-12-21 19:06 | Style check correction. The complete historical replay was generated on this revision. |
| `0a92cd8` | 2026-12-21 19:08 | The balanced historical replay report and source-linked verification test. |
| `e32cbd4` | 2026-12-21 19:08 | Compact terminal witness, control and native outcomes, plus optimized Python replay. |
| `7c55ef6` | 2026-12-21 19:14 | Native replay of the complete historical corpus and two challenge browser scenarios. |
| `9ad75aa` | 2026-12-21 19:14 | Record 124 actual browser checks and their runtime. |
| `c84b1c3` | 2026-12-21 19:21 | Complete the exploratory mechanical mutation experiment and record the historical outcome labels. |
| `5db271c` | 2026-12-21 19:21 | Preserve Unicode data using ASCII JSON, and make recorded-only mode skip native checks. |
| `d912531` | 2026-12-21 19:22 | Integrate the mutation experiment and disclose its classification limits. |
| `85b6c1a` | 2026-12-21 19:24 | Classify timeouts, setup failures and test assertions separately, with subprocess fixtures. |
| `b64c57a` | 2026-12-21 19:25 | Record fresh native source coverage and clarify inconclusive historical mutation outcomes. |
| `69dc274` | 2026-12-21 19:29 | Integrated live scorecard recorded and the release manifest pinned to the refreshed evidence. |
| `e068203` | 2026-12-21 19:50 | README opens with what is proved and a table of the evidence; the explainer re-cut to 2:30 with aligned highlights and the three tests worth keeping. |
| `b3ed81c` | 2026-12-21 19:52 | README opening reordered: badges, what is proved, the evidence table and where to start come first; the worked examples move to Real examples. |
| `6b32df4` | 2026-12-21 19:57 | The exported Node replay compares real paths, so it runs from a macOS temp folder; the README lists every independent engine. |
| `a590b6a` | 2026-12-21 19:59 | Coverage recorded with every test passing. |
| `6924cd5` | 2026-12-21 20:03 | Version 1.0.0; the README quotes the new coverage record. |
| `ed5394e` | 2026-12-21 20:07 | Scorecard recorded on version 1.0.0: 1,151 checks passed, 0 failed. |
| `d71e781` | 2026-12-21 20:12 | Mutation testing runs in public CI in six shards of the same 300-site sample; the README links the v1.0.0 release. |
| `11d0916` | 2026-12-21 20:30 | Repo scan: a dead anchor fixed, the video length corrected, evidence rows matched to their records, and the live judge controls retried when a slow machine leaves a claim unchecked. |
| `662474f` | 2026-12-21 20:37 | Every code link in the docs opens the line it describes again; a seeded full fuzz run reproduced the published SAME and DIFFERENT counts, and the translator count was updated. |
| `c72efef` | 2026-12-21 20:39 | The README links the list of the 73 timed-out mutation sites and the command that reruns only those. |
| `efd41a1` | 2026-12-21 20:50 | The mutation runner copies only git-tracked files, so a local run checks the same files as CI. |
| `b151de5` | 2026-12-21 21:16 | Pinned tests for the 56 mutants that survived the first public CI mutation run; the rerun on the current code shows 39 of them caught. |
| `8976fd1` | 2026-12-21 21:21 | Scorecard recorded with the survivor tests: 1,156 checks passed, 0 failed, on commit beec395. |
| `49e6593` | 2026-12-21 21:47 | The README opens with its headline evidence in one line, every figure from a committed record. |
| `4e3b5ca` | 2026-12-21 21:51 | Mutation figures come from the public rerun: 272 of 300 caught, 17 survivors listed with their status. |
| `b18de85` | 2026-12-21 21:55 | Final scan: THREATS matches the attack record, DESIGN gives the real parser size, the README names both kinds of mutation evidence. |
| `0513243` | 2026-12-21 22:12 | The README links the test workflow runs on main. |
| `df4806b` | 2026-12-21 22:46 | The macOS job runs on manual runs of the test workflow, so a push no longer waits for a hosted macOS runner. |
