// The legacy-mode test corpus: flag sets, patterns, strings and answer-key rows
// for JavaScript without the u flag, where surrogate halves are separate
// characters. Used by test/legacy.test.js and test/support/legacy-oracle.js.

import { allStrings } from './text.js';
const raw = String.raw;
const cp = String.fromCodePoint;
const emoji = cp(0x1f600);
export const legacyConfigs = [
  { legacy: true }, { legacy: true, ignoreCase: true },
  { legacy: true, multiline: true }, { legacy: true, dotAll: true },
  { legacy: true, ascii: true, ignoreCase: true },
  { legacy: true, mode: 'fullmatch' },
];
export const legacyPatterns = [
  '', '^.$', '^..$', '^...$', '^.{2,3}$', '.', raw`\B`, raw`\b`,
  raw`^\uD83D\uDE00$`, raw`\uD83D`, raw`\uDE00`,
  raw`^[\ud800-\udbff][\udc00-\udfff]$`, raw`^[^\ud800-\udbff]+$`,
  raw`^\ud83d[\ude00-\ude0f]$`, raw`^[\ud83d\ude00]$`,
  raw`^[\ud800-\ud83e][\udc01-\udfff]$`,
  raw`^\uDE00a`, raw`\uDE00$`, raw`\b\uD83D`, raw`\uDE00\B`,
  raw`(?=\uD83D)\uD83D`, raw`(?=\uD83D\uDE00).`,
  raw`^(?![\s\S])`, raw`(?=^a$)a`, raw`(?=.)*a`, raw`(?!.).`,
  raw`\Afoo\Z`, raw`\d+$`, raw`\w+`, raw`\W`, raw`\s`, raw`\S`,
  raw`[\d-a]`, raw`[a-\d]`, '[]', '[^]', '{', '}', ']', 'a{', 'a{,2}', 'a{2}',
  raw`\k<z>`, raw`\08`, raw`\012`, raw`\101`, raw`\377`, raw`\400`,
  raw`\8`, raw`\9`, raw`[\7-\11]`, raw`[\8]`, raw`[\c1]`,
  raw`\a`, raw`\xq`, raw`\u{2}`, raw`\uqqqq`,
  raw`\p{L}`, raw`\cA`, raw`\c`, raw`\c1`, raw`\c*`, raw`[\c]`, raw`[\c-]`, raw`[\c_]`,
  '^[a-z]$', '^[^a-z]$', raw`^\w$`, raw`\b[a-z]\b`,
  '^'+emoji+'$', '^'+emoji+'+$', '^['+emoji+']$', '^(?:'+emoji+')+$',
];
const alphabet = ['a','A','0','z','\n','\r',' ',cp(0),cp(1),cp(8),cp(9),
  cp(0x17f),cp(0x212a),cp(0x130),cp(0x660),cp(0x10000),cp(0x10400),emoji,
  cp(0x1f60f),cp(0x1f610),cp(0x1fa00),cp(0x10ffff)];
export const legacyStrings = [...new Set([...allStrings(alphabet, 2),
  'foo','AfooZ','a{,2}','a{','k<z>','\\c','\\c1','\\cc','\\','c','uu','uqqqq','p{L}','a'+emoji+'a',
  emoji+'\n',emoji+'\r', 'a\r\nb',emoji+cp(0x1f60f)+'a', cp(32)+'0',
])];
export const legacyCases = legacyPatterns.flatMap(pattern => legacyConfigs.map(options => [pattern,options]));
export const legacyRows = [
  {pattern: raw`\Afoo\Z`, text:'foo', only:'python', other:'AfooZ'},
  {pattern: '^.$', text:emoji, only:'python'},
  {pattern: raw`^\uD83D\uDE00$`, text:emoji, only:'javascript'},
  {pattern: '^..$', text:emoji, only:'javascript'},
  {pattern: '^'+emoji+'$', same:true, options:{mode:'fullmatch'}},
  {pattern: raw`^[a-z](?![\s\S])`, text:cp(0x130), only:'python', options:{ignoreCase:true}},
];
