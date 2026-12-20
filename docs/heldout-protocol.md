# Held-out attack protocol

Committed before any held-out run. The commit order proves the seeds, families, and thresholds were fixed prior to seeing any result.

## Generator

`tools/heldout.mjs` calls `heldoutPatterns()` in `tools/attack.mjs` (50% general composed attacks, 50% cycling across seven targeted families):

1. Python `(?#...)` comments with escaped delimiters inside alternation.
2. Non-ASCII and decomposed Python group names (`U+00E9`, `e + U+0301`, `a + U+200C`, `n + U+0308`, `a + U+30FB`).
3. Lookbehinds with astral characters (`U+1F600`, `U+10D40`) under JavaScript without the `u` flag (`--no-u`).
4. Case-insensitive matching with Unicode `\b` (`U+017F`, `U+212A`, `U+00E9`, `U+0130`, `U+0131`, `k`, `s`).
5. Negative lookaheads with the final newline under multi-line (`-m`).
6. Empty alternatives inside nested repeats.
7. Unsupported syntax mixed with malformed syntax (classification-order test).

## Seeds and scale

- Seeds (never previously used in this repository): `31415927`, `27182819`, `16180339`, `42424243`, `98765431`.
- Cases per seed per Python version: `1,000` (across Python `3.12`, `3.13`, `3.14`, `3.15` = `20,000` total cases).
- Judgement mode: strict (every verdict, proved fix, and proved translation is judged by `tools/native-check.mjs`).

## Publication rules

- Every result is published in `docs/heldout.json`, including any contradiction or unchecked claim.
- Seeds are never replaced after running.
- Any contradiction is treated as a P0 defect, fixed on its root cause with a permanent regression test, and kept in `docs/heldout.json` with a `fixed in <commit>` note.
- Every unchecked claim keeps its exact reason (for example, engine timeout).
- If the measured first-seed run shows the full 5-seed run cannot finish by `Mon 21 Dec 09:00 UTC`, the per-seed count is lowered in a new protocol commit *before* the full run, never after seeing results.
