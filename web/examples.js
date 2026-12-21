// Ready-made examples for the page. Each one shows something different.
import { plantedCandidate } from './hidden-regression.js';
const raw = String.raw;

// The official SemVer pattern, numbered-groups version, from semver.org.
// In three parts: the version, the pre-release label and the build label.
export const SEMVER = [
  raw`^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)`,
  raw`(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?`,
  raw`(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$`,
].join('');

export const FIRST = raw`^\d+$`;

// SchemaStore's anywork-ac-1.0.json (/allOf/0/then/...): a handle such as @team. Three fixes a
// person might try. The first still splits the languages on @ and U+00AA, the second agrees but
// stops JavaScript accepting @0, and only the third passes both proofs. npm run judge checks all three.
export const HANDLE = raw`^@\w+$`;
export const HANDLE_ATTEMPTS = [
  { label: 'Try 1: fix the ending', candidate: raw`^@\w+(?![\s\S])` },
  { label: 'Try 2: ASCII letters', candidate: raw`^@[a-zA-Z]+(?![\s\S])` },
  { label: 'Try 3: the proved fix', candidate: raw`^@[0-9A-Z_a-z]+(?![\s\S])` },
];

// Home Assistant's entity-id rule, written twice: homeassistant/core.py at 8b4af9a7
// (VALID_ENTITY_ID, used with re.match) and the frontend's src/common/entity/valid_entity_id.ts at
// 0d515e23 (a literal with no flags, used with .test). Test 20 checks the answer.
export const HOME_ASSISTANT = {
  python: raw`^(?!.+__)(?!_)[\da-z_]+(?<!_)\.(?!_)[\da-z_]+(?<!_)\Z`,
  javascript: raw`^(\w+)\.(\w+)$`,
  options: { mode: 'match', legacy: true },
};

// The tour shown above the examples: a false friend, the proved fix, three hand-written fixes held to
// both proofs, one rule written twice, the model broken on purpose, a regex from the wild, and a
// regression caught between two versions of a rule.
export const TOUR = [
  { label: '1. A false friend', pattern: FIRST },
  { label: '2. The proved fix', pattern: raw`^[0-9]+(?![\s\S])`, action: 'challenge' },
  // Opens with the first try already checked, so its refusal shows at once and the link carries it.
  {
    label: '3. Two proofs, three tries', pattern: HANDLE, attempts: HANDLE_ATTEMPTS,
    candidate: HANDLE_ATTEMPTS[0].candidate,
  },
  {
    label: '4. Two projects, one rule', pattern: HOME_ASSISTANT.python, js: HOME_ASSISTANT.javascript,
    options: HOME_ASSISTANT.options,
  },
  // The page breaks its own model and the real engines catch it (web/proof-lab.js).
  { label: '5. Break the model', pattern: raw`^\d+(?![\s\S])`, action: 'break' },
  // A regex from a real public schema whose difference is not only the final newline (web/census-hunt.js).
  { label: '6. Hunt in the wild', hunt: 'other' },
  // Compare Before and After of a regex change (web/regression-lab.js).
  { label: '7. Regression lab', regression: true },
];

export const EXAMPLES = [
  { label: 'SemVer: two causes', pattern: SEMVER },
  // The pattern CSAF 2.0 uses for document tracking IDs.
  { label: 'CSAF document ID: splits both ways', pattern: raw`^[\S](.*[\S])?$` },
  { label: 'A word boundary after a letter', pattern: raw`\bcaf` + String.fromCodePoint(0xe9) + raw`\b` },
  { label: 'Password lookaheads', pattern: raw`^(?=.*[A-Z])(?=.*\d).{8,}$` },
  { label: 'Lookbehind: price after USD', pattern: raw`(?<=USD)\d+` },
  { label: 'Case-insensitive letters', pattern: '^[a-z]+$', options: { ignoreCase: true } },
  { label: 'Multiline on Windows', pattern: '^a$', options: { multiline: true } },
  { label: 'Emoji without u', pattern: '^.$', options: { legacy: true } },
  { label: 'Legacy escapes', pattern: String.raw`\Afoo\Z`, options: { legacy: true } },
];

// The row under the question at the top: inputs a sceptical visitor tries first. Some split the
// languages, some are proved the same, and some must be refused by name rather than guessed.
export const FOOL = [
  { label: 'Find the hidden regression', pattern: raw`\S`, candidate: plantedCandidate(32) },
  { label: 'A real SchemaStore edit, and a wrong fix', pattern: String.raw`\S`, candidate: String.raw`[^\t-\r ]` },
  { label: 'AVA timeout: keep zero valid', pattern: raw`^(\d+(?:\.\d+)?)(ms|s|m)?$`,
    candidate: raw`^[0-9]+s(?![\s\S])` },
  { label: 'Digits', pattern: String.raw`^\d+$` },
  { label: 'End of the line', pattern: '^[a-z]+$' },
  { label: 'A word boundary', pattern: String.raw`\bcat\b` },
  { label: 'An email check', pattern: String.raw`^[\w.-]+@[\w-]+\.[a-z]{2,}$` },
  { label: 'KELVIN SIGN, ignoring case', pattern: 'k', options: { ignoreCase: true } },
  { label: 'Any character at all', pattern: String.raw`[\s\S]` },
  { label: 'A backreference', pattern: String.raw`(a)\1` },
  { label: 'Python-only syntax', pattern: String.raw`\A[a-z]` },
  { label: 'A repeat over 1,000', pattern: 'a{1001}' },
];
