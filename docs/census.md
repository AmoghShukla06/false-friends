# Census of unseen SchemaStore schemas

Every regex in 1,048 JSON Schemas from [SchemaStore](https://github.com/SchemaStore/schemastore/tree/b195a869342b6510a541edaddae4b863a30ce188/src/schemas/json) that False Friends was not built on, compared as validators use them: `re.search(pattern, text)` in Python 3.14 against `new RegExp(pattern, "u").test(text)`. Made by `node tools/census.mjs <schemastore checkout>`; the file list is [census-files.txt](census-files.txt), fixed before the first run, and every row is in [census.json](census.json).

## Headline

- **1,085 of 1,277 distinct regexes (85.0%) accept a different set of strings in Python 3.14 than in JavaScript.** They are used 4,688 times, in 419 of the 508 schemas that have any regex.
- 815 of the 1,085 differ only because Python's `$` also matches before a newline at the very end, so Python accepts `"abc\n"` where JavaScript rejects it. The other 270 differ for another reason as well: digits, `.`, spaces or word characters.
- A portable version, proved to mean the same in both languages and to keep JavaScript's meaning, was found for 1,085 of the 1,085.
- Across all five runtimes (JavaScript, Python 3.12, 3.13, 3.14, 3.15), 131 regexes also change meaning from one Python version to another.
- **Live check:** 21,980 strings shown by the tool were run in the real runtimes (Node, Python 3.12.10, Python 3.13.17, Python 3.14.11, Python 3.15.3). Disagreements with the tool: **0**.

## Verdicts, Python 3.14 against JavaScript

| Verdict | Distinct regexes |
|---|---:|
| Same, proved for every string | 166 |
| Different | 1,085 |
| Won't load in one or both | 24 |
| Undecided (stopped at a limit) | 2 |

Of the regexes that won't load: 0 load in Python only, 24 in JavaScript only, 0 in neither. 11 of them name a group as `(?<name>...)`, which Python accepts only as `(?P<name>...)`; the other 13 use `\p{...}` Unicode property classes, which Python's `re` does not have. The two undecided regexes are 5,067 and 46,277 characters long, past the 4,096-character limit.

## What causes the differences

A regex can have more than one cause, so the counts add up to more than the total.

| Cause | Regexes |
|---|---:|
| Python's $ also matches just before a newline at the very end. JavaScript's $ matches only at the end. | 1,019 |
| Python's \d accepts digits from many scripts. JavaScript's is 0-9 only. | 104 |
| Python's . excludes only \n. JavaScript's also excludes \r, U+2028 and U+2029. | 93 |
| Python's \s and JavaScript's \s list different space characters. | 63 |
| Python's \w accepts letters and digits from every script. JavaScript's is A-Z, a-z, 0-9 and _ only. | 29 |
| \b and \B use each language's own idea of a word character. Python counts letters from every script. JavaScript counts A-Z, a-z, 0-9 and _ only. | 1 |

In 1,049 of the 1,085, the shortest difference is a string that Python accepts and JavaScript rejects.

## Tests that tell all five runtimes apart

For 1,250 regexes the five-runtime walk finished. The fewest inputs that tell apart every pair of runtimes that differ:

| Inputs needed | Regexes |
|---:|---:|
| 0 | 166 |
| 1 | 953 |
| 2 | 2 |
| 3 | 100 |
| 4 | 29 |

## Most used regexes that differ

| Regex | Uses | Shortest difference | First seen |
|---|---:|---|---|
| `^[a-zA-Z][a-zA-Z0-9-]*[a-zA-Z0-9]?$` | 782 | `a\n` Python only | jreleaser-1.10.0.json |
| `^([Pp][Rr][Ee][Ss][Ee][Nn][Tt]\|[Aa][Bb][Ss][Ee][Nn][Tt])$` | 237 | `absent\n` Python only | utcm-monitor.json |
| `^(?:#\|(&#x23;))[0-9a-fA-F]{6}$` | 176 | `#000000\n` Python only | expo-37.0.0.json |
| `^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-5][0-9a-fA-F]{3}-[89abA...` | 144 | `00000000-0000-1000-8000-000000000000\n` Python only | sarif-2.1.0-rtm.0.json |
| `.*\{\{.*\}\}.*` | 109 | `{{\r}}` Python only | kestra-0.19.0.json |
| `^.+$` | 106 | `\r` Python only | azure-iot-edge-deployment-1.0.json |
| `^\d{4}-(0[1-9]\|1[0-2])-01$` | 82 | `000\u0660-01-01` Python only | abc-clinical-demand-forecast-1.0.0.json |
| `^[a-zA-Z0-9_-]+$` | 80 | `0\n` Python only | abc-inventory-module-data-1.0.0.json |
| `\S` | 75 | `\u001c` JavaScript only | cinnamon-spice-metadata.json |
| `^(#\|&#x23;)[0-9a-fA-F]{6,8}$` | 65 | `#000000\n` Python only | expo-53.0.0.json |
| `^([Nn][Oo][Nn][Ee]\|[Ii][Nn][Cc][Ll][Uu][Dd][Ee]\|[Ee][Xx][...` | 61 | `none\n` Python only | utcm-monitor.json |
| `^(#[Mm][Ii][Cc][Rr][Oo][Ss][Oo][Ff][Tt]\.[Gg][Rr][Aa][Pp]...` | 61 | `#microsoft.graph.groupassignmenttarget\n` Python only | utcm-monitor.json |
| `^([Nn][Oo][Tt][Cc][Oo][Nn][Ff][Ii][Gg][Uu][Rr][Ee][Dd]\|[E...` | 54 | `enabled\n` Python only | utcm-monitor.json |
| `^.*$` | 53 | `\n` Python only | abc-supply-plan-10.0.0.json |
| `^\[([^\[].*)?\]$` | 49 | `[]\n` Python only | azure-containerapp-template.json |
