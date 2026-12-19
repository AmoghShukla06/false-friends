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

// Three-step tour shown above the examples: false friend, proved fix, refused fix.
export const TOUR = [
  { label: '1. A false friend', pattern: FIRST },
  { label: '2. The proved fix', pattern: raw`^[0-9]+(?![\s\S])` },
  { label: '3. A wrong fix, refused', pattern: AVA_TIMEOUT, candidate: AVA_CANDIDATE },
];

export const EXAMPLES = [
  { label: 'Digits only?', pattern: FIRST },
  { label: 'SemVer: two causes', pattern: SEMVER },
  // SchemaStore's AVA config schema, "timeout". The unit is optional, so "0" is valid; the
  // candidate is the fix a person might write, and the fix box refuses it with "0".
  { label: 'AVA timeout: a wrong fix refused', pattern: AVA_TIMEOUT, candidate: AVA_CANDIDATE },
  // The pattern CSAF 2.0 uses for document tracking IDs.
  { label: 'CSAF document ID: splits both ways', pattern: raw`^[\S](.*[\S])?$` },
  { label: 'A word boundary after a letter', pattern: raw`\bcaf` + String.fromCodePoint(0xe9) + raw`\b` },
  { label: 'Password lookaheads', pattern: raw`^(?=.*[A-Z])(?=.*\d).{8,}$` },
  { label: 'Case-insensitive letters', pattern: '^[a-z]+$', options: { ignoreCase: true } },
  { label: 'Multiline on Windows', pattern: '^a$', options: { multiline: true } },
  { label: 'Emoji without u', pattern: '^.$', options: { legacy: true } },
  { label: 'Legacy escapes', pattern: String.raw`\Afoo\Z`, options: { legacy: true } },
  { label: 'Proved the same', pattern: raw`^[0-9]+(?![\s\S])` },
];
