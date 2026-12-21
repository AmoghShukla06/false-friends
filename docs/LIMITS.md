# Limits and tested versions

This page summarises what False Friends proves, what it deliberately refuses or leaves out of scope, and the exact runtime versions tested. See also the [Not handled section in the README](../README.md#not-handled) and the [threat model](THREATS.md).

## Versions tested

| Component | Tested version | Unicode version |
|---|---|---|
| Node.js | `>=22` declared; tested locally on `24.15.0` | Engine built-in |
| Python 3.12 | `3.12.10` (table and local live checks) | `15.0.0` |
| Python 3.13 | `3.13.17` (table and local live checks) | `15.1.0` |
| Python 3.14 | `3.14.11` locally; table built on `3.14.2` | `16.0.0` |
| Python 3.15 | `3.15.3` (table and local live checks) | `17.0.0` |
| Pyodide (offline page) | `314.0.8` (CPython `3.14.2`, vendored in `vendor/pyodide/`) | `16.0.0` |

Other Python versions (for example 3.11 or 3.16) are refused with exit code 3 rather than guessed against the wrong character table.

## Dialects and flags

- **JavaScript flags:** `u` mode by default, plus legacy non-`u` mode (`--no-u`), `i`, `m` and `s`. The JavaScript `v` flag (`unicodeSets`) is **not** supported and is out of scope.
- **Python operations:** `re.search` (default), `re.match` and `re.fullmatch`, with `re.I`, `re.M`, `re.S` and `re.ASCII`.
- **Domain:** boolean match vs no-match over strings of Unicode scalar values (`U+0000` to `U+10FFFF`, excluding lone surrogates `U+D800` to `U+DFFF`).
- **Out of scope:** capture group contents, match start/end positions, backtracking performance, whole-document validation, and inline mode flags inside the pattern.

## Features refused (`NOT SUPPORTED`)

When a pattern uses a feature the prover does not model, False Friends names it and exits with code 2 instead of guessing:

- a lookbehind with an anchor or lookaround inside (`(?<=\bab)`), with a repeat of varying length (`(?<=a{1,2})b`, JavaScript only), longer than 16 characters over all its alternatives, or in JavaScript without the `u` flag; a lookbehind longer than one character together with a lookahead in the same pattern. Lookbehinds made only of characters, such as `(?<=[a-z])`, `(?<!\d)`, `(?<=USD)`, `(?<!foo)`, `(?<=ab|cd)` or `(?<=[a-z]{2})`, are compared under `u` mode; longer ones are proved left to right only, because right to left their characters have not been read yet
- backreferences (`\1`, `\k<name>`, `(?P=name)`)
- inline flags (`(?i)`, `(?m:...)`): use the CLI or page option switches for whole-pattern flags
- conditional groups (`(?(id)yes|no)`)
- non-ASCII named groups
- lone surrogate characters inside the pattern
- JavaScript's `\p{...}` with ignore case; without it, `\p{...}` is read from the running engine, so its sets are that engine's Unicode version, which the answer names (Python has no `\p` and rejects it)
- limited support for atomic groups, possessive quantifiers and Python character names (`\N{...}`)

`WON'T LOAD` takes precedence whenever an engine rejects the syntax (for example `\A` in JavaScript `u` mode). When `--no-live` is used and the parser stops before reaching the end of Python's reading (such as `(?i)abc`), Python's load status is reported as `not known` (exit 2) rather than assumed. In `--translate`, inline flags stop at the parser with exit 2 without asking Python whether it loads the source, whereas live pair mode (`--js`) asks Python and may report `WON'T LOAD` (exit 1).

## Resource budgets (`UNDECIDED`)

Every solver budget counts work, never time: the same pattern, options and Python version get the same verdict, string and fix on any machine, however slow or busy. The real engines that replay those answers keep their own timeouts (above), and a replay that runs out is reported as unchecked, never as agreement. [deterministic.test.js](../test/deterministic.test.js) makes the clock jump an hour on every call and checks that no answer changes.

| Stage | Limit | Where |
|---|---|---|
| Pattern length | 4,096 characters | [src/parse.js](../src/parse.js#L42) |
| Quantifier repeat bound | 1,000 | [src/parse.js](../src/parse.js#L44) |
| Group nesting depth | 64 levels | [src/parse.js](../src/parse.js#L45) |
| Full state-pair walk | 25,000 states; 16,000,000 steps of work | [src/compare.js](../src/compare.js#L14) |
| Second check and optional searches | 4,096 states; 4,000,000 steps of work | [src/compare.js](../src/compare.js#L22) |
| Schema scan or schema diff | 5,000 distinct patterns analysed | [src/schema.js](../src/schema.js#L25) |
| Forward matcher graph | 60,000 nodes; alphabet work 8,000,000 | [src/machine.js](../src/machine.js#L52) |
| Reverse matcher graph | 12,000 vertices; 30,000,000 work steps | [src/backward.js](../src/backward.js#L52) |
| Whole JSON Schema | 20 MiB, depth 256, 20,000 pattern occurrences | [src/schema.js](../src/schema.js#L19) |
| Live engine call | 1,500 ms per check | [src/engine-timeout.js](../src/engine-timeout.js#L5) |
| Browser proof workers (candidate, translate) | 15 s outer budget | [web/candidate-box.js](../web/candidate-box.js#L18), [web/translate-box.js](../web/translate-box.js#L13) |
| Evidence replay (`replay.mjs`) | 10,000 cases; 10 s JS timeout; 30 s Python timeout | [tools/replay.mjs](../tools/replay.mjs#L25) |

Timing figures and timed tests (Python oracle 120 s, README subprocess 5 s, 2,000 ms proof budget) assume an otherwise idle machine; running suites concurrently can make a timed check fail without any wrong answer.

## Rewrite limits

`\b`, `\B` and multi-line `^` are rewritten with one-character lookarounds. No automatic rewrite is produced when the difference comes from Unicode case folding (`-i`), Python `match`/`fullmatch`, legacy UTF-16 mode (`--no-u`), V8's empty match between the two halves of an astral character, or when the proof budget runs out. The report states which rule stopped a rewrite.

## Translation limits

`--translate` (see [translate.md](translate.md)) refuses by name: backreferences, inline flags, verbose mode (`re.X`), conditional groups, `\N{...}`, the lookbehinds listed above, a longer lookbehind whose class JavaScript can write only with a correction, and `\p{...}` with ignore case. An exact class longer than 4,096 characters cannot be proved, so it is refused as `UNDECIDED`; most such cases are `\p{...}` sets translated to Python. A translation that uses `\p{...}` holds for the Unicode version of the engine it was proved with, which the answer names. Python's `re.compile` patterns in the census are read as `re.search`.

## Known verification gaps

- The browser page is tested manually via `http://localhost:8080/test/browser.html`, not inside `npm run verify`.
- Full SchemaStore census reruns require an external SchemaStore checkout at commit `b195a869342b6510a541edaddae4b863a30ce188`.
- Windows and macOS GitHub Actions jobs are gated on the repository becoming public.
