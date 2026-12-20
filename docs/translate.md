# Translate, with a proof

`--translate python-to-js` writes a JavaScript regex that means what the Python one means;
`--translate js-to-python` does the reverse. A translation is printed only after it is proved:
the source, read with its own language's rules, and the translation, read with the other
language's rules, are compared over every string, by the same walk that compares one pattern
(`src/compare.js`). If the proof fails, the next form is tried; if every form fails, the answer is
a refusal with the shortest string the best attempt still gets wrong. Nothing unproved is shown.

```
$ node src/cli.js --python 3.14 --translate python-to-js '^\d+$'
pattern        ^\d+$  (Python 3.14)
TRANSLATED     JavaScript, keeping Python 3.14's meaning
translation    ^(?:(?![\u{11de0}-\u{11de9}])\p{Nd})+(?=\n?$)
use            new RegExp(translation, "u").test(text)
changed        \d -> (?:(?![\u{11de0}-\u{11de9}])\p{Nd})
                 Python's \d: every Unicode decimal digit
               $ -> (?=\n?$)
                 Python's $ also matches before a final newline
proof          the pattern in Python 3.14 and the translation in JavaScript agree on every string
               Proved one way, right to left: only that method reads lookaheads.
run live       512 strings: Python 3.14.11 and JavaScript (Node 24.15.0) agree
note           The \p{...} forms were proved with Unicode 17.0, this engine's; an engine with another version may differ.
```

Python 3.14 has Unicode 16.0, and Node 24 has 17.0: ten digits (U+11DE0 to U+11DE9) are new in
17.0, so JavaScript's `\p{Nd}` has them and Python 3.14's `\d` does not. The translation takes
them out. For Python 3.15, which has Unicode 17.0, the same pattern translates to
`^\p{Nd}+(?=\n?$)`.

## Method

1. Parse the source with its own language's rules (`src/parse.js`), with Python's `match` or
   `fullmatch` written in as anchors.
2. Print the parse tree in the target's syntax (`src/translate.js`). A character set keeps its
   original text when the target reads that text as exactly the same set; otherwise it is written
   out: in JavaScript, the shortest of a bracket class built on `\p{Nd}`, `\p{L}\p{N}_`, `\s`,
   `\d` or `\w`, with a lookahead taking out what the base has too much of; in Python, an exact
   class. Anchors, word boundaries and lookbehinds become lookarounds that mean the same.
3. Prove it: source against translation over every string, with both search methods where both
   apply. A translation the target engine will not load is a failed proof.
4. With ignore case, try the target's own case flag first; if case folding differs (Python's
   `re.I` folds U+0130 and U+0131 with `i`, JavaScript's does not), write every letter's cases
   out and try again with no flag.
5. On the command line, run source and translation in the real engines on the strings the proof
   built and on the 38 probe strings (`src/probes.js`). A disagreement exits 4 and says not to
   use the translation.

JavaScript's `\p{...}` sets are read from the running engine, by testing every Unicode scalar
with the engine's own `\p{...}`, so the proof holds for that engine's Unicode version, and the
answer says which version that was.

## Tables

Python to JavaScript, keeping Python's meaning, for `new RegExp(translation, "u").test(text)`:

| Python | JavaScript |
|---|---|
| `\d`, `\w`, `\s` and their complements | the target's own text if it means the same; else a `\p{...}`, `\s`, `\d` or `\w` class with exact corrections |
| `.` | `[^\n]`; with re.S, `[\s\S]` |
| `$` | `(?=\n?$)`; with re.M, `(?=\n\|$)` |
| `^` with re.M | `(?:^\|(?<=\n))` |
| `\A`, `\Z` (and `\z` on 3.14+) | `^`, `$` |
| `\b`, `\B` | lookarounds over Python's word set (and Python 3.12 and 3.13's empty-string rule for `\B`) |
| `(?P<n>...)` | `(?<n>...)` |
| needless escapes such as `\'`, `\-` outside a class | the plain character |
| lone `]`, `}`, and `{` that is not a repeat | `\]`, `\}`, `\{` |
| `{,n}` | `{0,n}` |
| octal escapes, `\U0001F600` | the character, or `\u{1f600}` |
| re.I | flag `i` when folding agrees; else each letter's cases written out |
| re.A | ASCII classes |
| `re.match`, `re.fullmatch` | anchored with `^`, and `$` for fullmatch |

JavaScript to Python, keeping JavaScript's meaning, for `re.search(translation, text)`: the same
rules the other way. `\d` becomes `[0-9]`, `\w` `[0-9A-Z_a-z]` (with `iu`, also U+017F and
U+212A, which JavaScript then matches), `\s` and `.` exact classes, `$` `\Z`, `\u{...}` Python's
`\U` escape, `[^]` `[\s\S]`, `[]` `[^\s\S]`, `(?<n>` `(?P<n>`, and `\p{...}` the exact class from
the engine, if that is short enough to prove (4,096 characters, the longest pattern this tool
reads).

Refused by name: backreferences, inline flags, verbose mode (re.X), conditional groups, `\N{...}`,
a lookbehind with an anchor, lookaround or varying-length repeat inside, and `\p{...}` with ignore case.

## The standard library, translated

`tools/stdlib-corpus.py` reads CPython 3.14.11's standard library with `ast` (test suites, idlelib
and site-packages skipped; nothing executed) and writes distinct literal `(pattern, flags, call)`
triples for four direct `re` APIs (`re.compile`, `re.search`, `re.match`, `re.fullmatch`) to
[`stdlib-patterns.json`](stdlib-patterns.json): 169 triples after exclusions. A pattern given to
`re.compile` is read as `re.search`. The patterns are quoted from CPython, copyright Python Software
Foundation, under the PSF License Agreement.

`tools/translate-census.mjs` translates each to JavaScript and writes
[`translate-census.json`](translate-census.json):

| Before (one pattern, both languages) | Uses | Translated and proved | Refused |
|---|---:|---:|---:|
| SAME | 53 | 53 | 0 |
| DIFFERENT | 56 | 55 | 1 (translation over 4,096 characters) |
| JavaScript cannot load it | 35 | 32 | 3 (2 inline flags, 1 backreference) |
| NOT SUPPORTED by the tool | 25 | 0 | 25 (21 verbose mode, 3 flags given as variables, 1 backreference) |
| **All** | **169** | **140** | **29** |

Every translation was then run in Node 24.15.0 and Python 3.14.11 on the strings its proof built
and on the 38 probe strings: 69,588 string comparisons (each string counted once per comparison,
unlike GUIDE runtime cells), 0 disagreements.

## SchemaStore, translated to Python

JSON Schema patterns are ECMA-262 regexes, so their meaning is JavaScript's. Of the 1,277 distinct
SchemaStore patterns in the [census](census.md), 1,111 are not SAME in Python: 1,085 match
differently, 24 do not load in Python, and 2 were undecided (those 2 remain unknown). Translated to Python, keeping
JavaScript's meaning: 1,104 proved; 7 refused (5 whose exact Python classes for `\p{...}` would be
over 4,096 characters, 2 whose proof did not finish). Run live: 555,284 string comparisons, 0 disagreements.

## Tests

Test 19 ([`test/translate.test.js`](../test/translate.test.js)) checks every table row, both
ways, against the exact text expected; checks each eligible translation again in pair mode (where
both sides share the same options; asymmetric options are checked live); runs each in the real
engines on the probe strings when Python is installed; translates 300 seeded random patterns both
ways (3,000 with `FALSE_FRIENDS_FULL=1`), requiring `same` in pair mode with `states: 2000`; and
translates 50 distinct eligible rows of each census corpus (shuffled by seed, no replacement, at
matching Unicode 17.0) to confirm the stored results.

## Limits

- A `\p{...}` translation holds for the engine's Unicode version, which the answer names. Node 24
  and Python 3.15 have Unicode 17.0; Python 3.12 to 3.14 do not.
- Without the u flag, JavaScript reads UTF-16 code units; a translation is printed only if the
  proof passes over code units too.
- A translation can be long: Python 3.14's `\w`, written for an engine with Unicode 17.0, carries
  about 30 ranges of letters that are new in 17.0. It is exact, not pretty.
- A refusal means none of the forms tried passed, not that no equivalent exists. You can test a
  hand-written form with `--js`, for example (on matching hosts only, not built into the translator):
  - Legacy `^.$` (without `u`): `node src/cli.js --python 3.14 --no-u --js '^.$' '^[^\n\r\u2028\u2029\U00010000-\U0010ffff]\Z'`
    (BMP scalars only, no `m`/`s` flags).
  - Bare `\B` on a host where V8 matches inside an astral scalar (e.g. Node 24, not Chrome):
    `node src/cli.js --python 3.14 --js '\B' '(?<=[A-Za-z0-9_])(?=[A-Za-z0-9_])|(?<![A-Za-z0-9_])(?![A-Za-z0-9_])|[\U00010000-\U0010ffff]'`.
