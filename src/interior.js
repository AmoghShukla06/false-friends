// Some JavaScript engines search zero-width assertions between the two
// UTF-16 code units of an astral character, even in Unicode mode. At that
// position neither half is a word character and a scalar cannot be consumed.
// Probe the running engine and model the extra possible empty match.
export const astralInterior = /\B/u.test('a' + String.fromCodePoint(0x1f600) + 'a');

export function hasInteriorMatch(ast, dialect) {
  if (dialect.lang !== 'javascript' || dialect.codeUnits || !astralInterior) return false;
  function nullable(node) {
    switch (node.type) {
      case 'empty': return true;
      case 'set': return false;
      // There the engine sees no character on either side: (?<!X) holds, (?<=X) fails.
      case 'assert':
        return node.kind === 'nonBoundary' || node.kind === 'notAfter' || (node.kind === 'end' && node.fromLookahead);
      case 'group': return nullable(node.item);
      case 'look': return nullable(node.item) !== node.negate;
      case 'seq': return node.items.every(nullable);
      case 'alt': return node.items.some(nullable);
      case 'repeat': return node.min === 0 || nullable(node.item);
      default: return false;
    }
  }
  return nullable(ast);
}
