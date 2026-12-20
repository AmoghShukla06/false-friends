// Ready-made examples for the page. Each one shows something different.
const raw = String.raw;

// The official SemVer pattern, numbered-groups version, from semver.org.
// In three parts: the version, the pre-release label and the build label.
export const SEMVER = [
  raw`^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)`,
  raw`(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?`,
  raw`(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$`,
].join('');

export const FIRST = raw`^\d+$`;

const AVA_TIMEOUT = raw`^(\d+(?:\.\d+)?)(ms|s|m)?$`;
const AVA_CANDIDATE = raw`^[0-9]+s(?![\s\S])`;

// Home Assistant's entity-id rule, written twice: homeassistant/core.py at 8b4af9a7
// (VALID_ENTITY_ID, used with re.match) and the frontend's src/common/entity/valid_entity_id.ts at
// 0d515e23 (a literal with no flags, used with .test). Test 20 checks the answer.
export const HOME_ASSISTANT = {
  python: raw`^(?!.+__)(?!_)[\da-z_]+(?<!_)\.(?!_)[\da-z_]+(?<!_)\Z`,
  javascript: raw`^(\w+)\.(\w+)$`,
  options: { mode: 'match', legacy: true },
};

// Four-step tour shown above the examples: false friend, proved fix, refused fix, and one rule
// written twice. The AVA step is SchemaStore's AVA config schema, "timeout": the unit is optional,
// so "0" is valid, and the candidate is the fix a person might write, which the fix box refuses
// with "0".
export const TOUR = [
  { label: '1. A false friend', pattern: FIRST },
  { label: '2. The proved fix', pattern: raw`^[0-9]+(?![\s\S])`, action: 'challenge' },
  { label: '3. A wrong fix, refused', pattern: AVA_TIMEOUT, candidate: AVA_CANDIDATE },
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
