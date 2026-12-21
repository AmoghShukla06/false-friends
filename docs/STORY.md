# The story of False Friends

How a tool that proves whether a regex means the same in Python and JavaScript was built in
72 hours, told in eight chapters. Each chapter names the commits where it happened, and ends
with a way to check it yourself, in the live page or in one command. Nothing here asks to be
taken on trust: every number links back to a record in this repository. The same story, with the explainer video and
a button on every chapter that opens the live page at that point, is at
[amoghshukla06.github.io/false-friends/story.html](https://amoghshukla06.github.io/false-friends/story.html).

Times are those of the commits, in IST (UTC+05:30), as [the build log](BUILD_LOG.md) records
them. The competition opened on 18 December 2026 at 23:30 IST (18:00 UTC).

| Chapter | When | What changed |
|---|---|---|
| [1. Two words that look alike](#1-two-words-that-look-alike) | before the first commit | The question, and one example to carry through the story |
| [2. The first night](#2-the-first-night) | 19 Dec, 00:32 to 01:44 | From an empty repo to both real engines answering in a browser |
| [3. Proof, not samples](#3-proof-not-samples) | 19 Dec, 02:04 to 08:14 | Every answer becomes a proof over every string |
| [4. Out into the world](#4-out-into-the-world) | 19 Dec, 08:33 | 1,048 real schemas, and the size of the problem |
| [5. The day it was wrong](#5-the-day-it-was-wrong) | 20 Dec, 07:30 and 14:39 | Two false answers, found, fixed and guarded |
| [6. Trying to break it on purpose](#6-trying-to-break-it-on-purpose) | 20 Dec, 09:27 to 21 Dec, 00:05 | Attacks written down before they ran |
| [7. Twelve years in an afternoon](#7-twelve-years-in-an-afternoon) | 21 Dec, 12:18 to 14:46 | 4,271 SchemaStore commits replayed, and one real edit |
| [8. One question on one page](#8-one-question-on-one-page) | 21 Dec, 15:53 | The page, the README and the video |

## 1. Two words that look alike

Linguists call a word that looks the same in two languages but means something different a
*false friend*. Regexes have them too. The one this story follows is `^\d+$`, a check that a
form field holds only digits.

A JavaScript form runs `/^\d+$/u.test(text)`. A Python server runs `re.search(r"^\d+$", text)`.
They look identical. They are not: Python's `\d` accepts every Unicode decimal digit, so it
accepts U+0660 ARABIC-INDIC DIGIT ZERO, and JavaScript's `\d` accepts only `0` to `9`. The two
halves of one rule disagree, and nobody sees it until a value slips past the form or a real user
is turned away.

The goal was set before any code: for any regex, answer **Same** (proved for every possible
string), **Different** (with the shortest string that splits them), or **refuse**, and say why.
Never guess.

**Check it yourself:** [open `^\d+$` in the live page](https://amoghshukla06.github.io/false-friends/#p=%5E%5Cd%2B%24&python=3.14).
Both engines run in the page, and both arms say "confirmed live".

## 2. The first night

The first commit, [`9a44d0c`](https://github.com/AmoghShukla06/false-friends/commit/9a44d0c),
landed at 00:32, 62 minutes after the start. It only fixed line endings, because the tests
compare strings that contain `\n` and `\r`, and Git must never rewrite them.

The next 50 minutes built the core in order:

- [`81a02b9`](https://github.com/AmoghShukla06/false-friends/commit/81a02b9) (00:36): sets of
  code points, and Python 3.13's table of which characters are digits, letters and spaces.
- [`2cbb5bf`](https://github.com/AmoghShukla06/false-friends/commit/2cbb5bf) (00:39): one
  parser that reads a regex twice, once by Python's rules and once by JavaScript's.
- [`66fd66f`](https://github.com/AmoghShukla06/false-friends/commit/66fd66f) (00:45): a
  matching machine for each reading, walked side by side to look for a string they disagree on.
- [`1c3d3db`](https://github.com/AmoghShukla06/false-friends/commit/1c3d3db) (00:51): the
  command line, and the rule that every answer is also replayed in the real engines.

By 01:21 ([`a2c9857`](https://github.com/AmoghShukla06/false-friends/commit/a2c9857)) the page
ran real CPython (Pyodide) next to the browser's own JavaScript, and by 01:44
([`bb74f0c`](https://github.com/AmoghShukla06/false-friends/commit/bb74f0c)) that Python was
vendored into the repo, so the page needs no network and no install.

**Check it yourself:** `git log --first-parent main --reverse --format="%h %aI %s" | head -12`
prints these commits with their own timestamps.

## 3. Proof, not samples

Running both engines on many strings finds differences, but it cannot show that there are none.
So the side-by-side walk became a proof: it explores every state the two machines can reach
together, which covers every possible string, however long.

- [`2803c01`](https://github.com/AmoghShukla06/false-friends/commit/2803c01) (02:04): when the
  answer is Different, the tool offers a portable rewrite, and proves it two ways before
  showing it.
- [`078742d`](https://github.com/AmoghShukla06/false-friends/commit/078742d) (02:20): a second
  machine that reads backwards, for lookaheads, and cross-checks between the two directions.
- [`a24c368`](https://github.com/AmoghShukla06/false-friends/commit/a24c368) and
  [`79ddc50`](https://github.com/AmoghShukla06/false-friends/commit/79ddc50) (01:44, 07:07):
  Python 3.12 to 3.15, each from tables generated from real CPython, and a mode that proves
  what changes when you upgrade.

**Check it yourself:** `npm run judge` runs 12 fresh checks in about 7 s, including a proved fix
and a refused one.

## 4. Out into the world

A tool like this is only worth building if the problem is real. At 08:33
([`101c57e`](https://github.com/AmoghShukla06/false-friends/commit/101c57e)) it learned to read
JSON Schema files, and it read all 1,048 schemas in [SchemaStore](https://www.schemastore.org/),
the catalogue editors use to check config files.

The answer was larger than expected: **1,085 of the 1,277 distinct regexes there mean something
different in Python and JavaScript, 85%.** Hand-written test lists, the usual defence, caught
at most 289 of them ([the benchmark](benchmark.json)). False Friends found all 1,085, each with its shortest witness.

**Check it yourself:** the [census](census.md) lists every schema and pattern; in the page, *Hunt
in the wild* loads a random one of the 1,085 and checks it again live.

## 5. The day it was wrong

On 20 December at 07:30 the tool was caught giving a wrong answer. A sweep that compared the
model against V8, pair by pair, found 16 mismatches in 2,762,535 comparisons: at one rare
position, inside a character outside the Basic Multilingual Plane, a plain `$` inside a
lookahead was read wrongly, and a pattern that differs was called Same.

The fix ([`fc4a2e5`](https://github.com/AmoghShukla06/false-friends/commit/fc4a2e5)) was one
line. The guard was bigger: the sweep became a permanent test, and a standalone native check now
turns the old false Same into an error.

The second false Same came from an outside review: Python reads `\)` inside a `(?#...)` comment
as one escaped character, so the comment ends later than it seems. Both proof directions shared
the same parser, so both were wrong together, and the native challenge only tried strings up to
length 4, while the witness `b1234` has length 5. The parser now follows CPython's tokenizer
([`d623034`](https://github.com/AmoghShukla06/false-friends/commit/d623034)), and the challenge
builds strings from the pattern's own structure
([`742d7f3`](https://github.com/AmoghShukla06/false-friends/commit/742d7f3)).

Both are written up in full, with the exact pattern and the tests that pin them, in
[the threat model's post-mortems](THREATS.md#post-mortem-fixed-false-same). Saying so in public
is the point: a tool that claims proofs must show what happened when a proof was wrong.

## 6. Trying to break it on purpose

After that, the work turned to attacking the tool before anyone else could.

- [`a9170f2`](https://github.com/AmoghShukla06/false-friends/commit/a9170f2) (20 Dec, 09:27):
  composed attacks, judged only by the real engines, never by the model.
- [`e06b8cd`](https://github.com/AmoghShukla06/false-friends/commit/e06b8cd) (21:33): a
  held-out attack, its seeds, families and limits **committed before it first ran**, so the
  result could not be tuned. It ran at 23:20
  ([`6853887`](https://github.com/AmoghShukla06/false-friends/commit/6853887)): 20,000 cases,
  none contradicted, every unchecked case listed with its reason.
- [`c57f6b9`](https://github.com/AmoghShukla06/false-friends/commit/c57f6b9) and
  [`37bacf1`](https://github.com/AmoghShukla06/false-friends/commit/37bacf1): planted bugs, each
  a small change that makes the model wrong. The test suite must catch every one. It now catches
  32 of 32.
- [`0ed72d9`](https://github.com/AmoghShukla06/false-friends/commit/0ed72d9): an exhaustive
  check over a stated finite domain, now 8,929,245 comparisons with zero failures.

**Check it yourself:** [the held-out protocol](heldout-protocol.md), [its results](heldout.json)
and [the planted bugs](mutants.json). In the page, *Break the model* swaps one of Python's rules
for JavaScript's and lets the real engines catch the broken model.

## 7. Twelve years in an afternoon

If the tool works, it should have caught real mistakes in real history. On 21 December
([`5766fed`](https://github.com/AmoghShukla06/false-friends/commit/5766fed), 12:18) it replayed
4,271 SchemaStore commits, 2014 to 2026, comparing every regex before and after each edit.

One edit became the README's lead
([`69bedcf`](https://github.com/AmoghShukla06/false-friends/commit/69bedcf), 14:46). In August
2026, [`linutil-tabs.json`](https://github.com/SchemaStore/schemastore/commit/5857071898099235af50efb62a14605414e370cf)
changed "not a space", `[^ ]`, to `\S`. After that edit Python and JavaScript disagree on six
characters. The obvious repair, `[^\t-\r ]`, makes them agree again, but quietly changes what
JavaScript accepts on 19 other characters, starting with the no-break space. False Friends
refuses that repair, and offers one that passes both proofs.

**Check it yourself:** [open the real edit with the obvious repair](https://amoghshukla06.github.io/false-friends/#p=%5CS&python=3.14&fix=%5B%5E%5Ct-%5Cr%20%5D)
and watch it get refused, live.

## 8. One question on one page

The last day was about the people who would judge it. The page
([`35a0c24`](https://github.com/AmoghShukla06/false-friends/commit/35a0c24), 15:53) now opens on
one question, one input and one picture of the answer: two arms for two engines, splitting at
the string that tells them apart. The README opens with that page, a recording of it, and a
[2-minute explainer video](https://amoghshukla06.github.io/false-friends/docs/video/false-friends-explainer.mp4)
narrated over the same example this story began with.

**Check it yourself:** `git clone https://github.com/AmoghShukla06/false-friends && cd false-friends && npm run judge`.
Node 22 or newer, nothing to install.

## What it does not do

It refuses backreferences, a repeat count above 1,000 and anything it cannot prove, and it
names the reason each time. [LIMITS.md](LIMITS.md) lists the exact versions and limits, and
[THREATS.md](THREATS.md) lists what could still go wrong and how each risk is checked.
