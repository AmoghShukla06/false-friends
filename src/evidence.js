// Tests you can take away. From the five-runtime grid (src/runtimes.js), three
// files that need nothing from this project to run:
//
//   evidence.json    the pattern, how each language is called, and each input
//                    as exact code points with the answer every runtime should
//                    give. tools/replay.mjs runs it in the real runtimes.
//   test_regex.py    a unittest file: python -m unittest test_regex
//   regex.test.mjs   a node:test file: node --test regex.test.mjs
//
// The inputs are the fewest that tell every differing pair of runtimes apart.
// When all runtimes agree, they are one input per behaviour instead (such as ""
// and "abc"), so the files still pin the meaning down.
//
// evidence.json carries a SHA-256 of its own contents, so an edit made by hand
// shows up before anything is run. It is a check against mistakes, not a
// signature: the real proof is running the inputs, which the checker does.
//
// Every file written is plain ASCII. Works in Node and in the browser.

import { jsFlags, pythonCall } from './options.js';
import { asciiJson } from './format.js';

export const FORMAT = 'false-friends-evidence/1';

const PYTHON_FLAG_NAMES = [
  ['ignoreCase', 'IGNORECASE'], ['multiline', 'MULTILINE'], ['dotAll', 'DOTALL'], ['ascii', 'ASCII'],
];

/** Why no files can be made for this report, or null when they can. */
export function cannotExport(report) {
  if (report.status === 'complete' || report.status === 'partial') return null;
  const what = {
    'wont-load': 'a runtime does not load the pattern',
    'not-supported': 'the pattern uses a feature the comparison does not cover',
    undecided: 'the comparison stopped',
    error: 'the two ways of comparing runtimes disagree',
  }[report.status] ?? report.status;
  return `No tests to write: ${what}${report.reason ? ` (${report.reason})` : ''}.`;
}

/**
 * @param {Record<string, any>} report a runtimeMap result with status complete or partial
 * @returns {Promise<Record<string, any>>} the evidence, ready for JSON
 */
export async function buildEvidence(report) {
  const problem = cannotExport(report);
  if (problem) throw new Error(problem);
  const options = report.options;
  const picked = report.tests.length ? report.tests : report.behaviours.map((_, i) => i);
  const body = {
    format: FORMAT,
    pattern: report.pattern,
    javascript: { call: 'new RegExp(pattern, flags).test(input)', flags: jsFlags(options) },
    python: {
      call: pythonCall(options).replace('(pattern, text', '(pattern, input'),
      function: options.mode ?? 'search',
      flags: PYTHON_FLAG_NAMES.filter(([key]) => options[key]).map(([, name]) => name),
    },
    runtimes: report.runtimes.map((r) => r.id),
    complete: report.status === 'complete',
    fewest: report.fewest && report.tests.length > 0,
    cases: picked.map((i) => {
      const b = report.behaviours[i];
      return {
        input: Array.from(b.witness, (c) => c.codePointAt(0)),
        expect: Object.fromEntries(report.runtimes.map((r, k) => [r.id, b.answers[k]])),
      };
    }),
  };
  return { ...body, sha256: await digest(body) };
}

/** SHA-256 of the JSON with every object's keys in sorted order. */
export async function digest(body) {
  const bytes = new TextEncoder().encode(canonical(body));
  const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function evidenceJson(evidence) {
  return asciiJson(evidence, 2) + '\n';
}

// A JSON string with no single quotes, so it can sit inside r'''...''' in Python.
function quoted(text) {
  return asciiJson(text).replaceAll("'", '\\' + 'u0027');
}

const codePoint = (c) => `U+${c.toString(16).toUpperCase().padStart(4, '0')}`;
const describe = (codes) => (codes.length ? codes.map(codePoint).join(' ') : 'the empty string');

/** A unittest file. Each Python checks its own column and skips the rest. */
export function pythonTests(evidence) {
  const flags = evidence.python.flags.map((f) => `re.${f}`).join(' | ') || '0';
  const pythons = evidence.runtimes.filter((r) => r !== 'javascript');
  const rows = evidence.cases.map((c) => {
    const answers = pythons.map((v) => `"${v}": ${c.expect[v] ? 'True' : 'False'}`).join(', ');
    return `    ([${c.input.map((n) => `0x${n.toString(16)}`).join(', ')}], {${answers}}),  # ${describe(c.input)}`;
  });
  return `# Made by False Friends from evidence.json. Run: python -m unittest test_regex
# Checks ${evidence.python.call} for each input, with the answer
# this Python version should give. Inputs are code points, so the file is plain ASCII.
import json
import re
import sys
import unittest

PATTERN = json.loads(r'''${quoted(evidence.pattern)}''')
FLAGS = ${flags}
CASES = [
${rows.join('\n')}
]


class RegexMeaning(unittest.TestCase):
    def test_every_input(self):
        version = "%d.%d" % sys.version_info[:2]
        if version not in CASES[0][1]:
            self.skipTest("no expected answers recorded for Python " + version)
        regex = re.compile(PATTERN, FLAGS)
        for codes, expect in CASES:
            text = "".join(map(chr, codes))
            with self.subTest(input=codes):
                self.assertEqual(regex.${evidence.python.function}(text) is not None, expect[version])


if __name__ == "__main__":
    unittest.main()
`;
}

/** A node:test file for JavaScript. */
export function javascriptTests(evidence) {
  const rows = evidence.cases.map((c) => {
    const codes = c.input.map((n) => `0x${n.toString(16)}`).join(', ');
    return `  [[${codes}], ${c.expect.javascript}], // ${describe(c.input)}`;
  });
  return `// Made by False Friends from evidence.json. Run: node --test regex.test.mjs
// Checks ${evidence.javascript.call} with flags "${evidence.javascript.flags}" for each input.
// Inputs are code points, so the file is plain ASCII.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const PATTERN = ${quoted(evidence.pattern)};
const FLAGS = ${JSON.stringify(evidence.javascript.flags)};
const CASES = [
${rows.join('\n')}
];

test('the regex gives the recorded answer for every input', () => {
  const regex = new RegExp(PATTERN, FLAGS);
  for (const [codes, expected] of CASES) {
    assert.equal(regex.test(String.fromCodePoint(...codes)), expected, \`input \${JSON.stringify(codes)}\`);
  }
});
`;
}

/** All three files, by name. */
export async function evidenceFiles(report) {
  const evidence = await buildEvidence(report);
  return {
    'evidence.json': evidenceJson(evidence),
    'test_regex.py': pythonTests(evidence),
    'regex.test.mjs': javascriptTests(evidence),
  };
}
