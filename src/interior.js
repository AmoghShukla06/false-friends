// Some JavaScript engines search zero-width assertions between the two
// UTF-16 code units of an astral character, even in Unicode mode. At that
// position neither half is a word character and a scalar cannot be consumed.
// Probe the running engine and model the extra possible empty match.
export const astralInterior = /\B/u.test('a' + String.fromCodePoint(0x1f600) + 'a');

// At V8's astral-interior position (tested on Node 24.15 under u and um), the engine sees no
// character on either side and neither the real start nor the real end of the string:
//   start / lineStart (^)             -> false
//   end / lineEnd ($)                 -> false
//   end with fromLookahead (?![\s\S]) -> true (no scalar follows)
//   boundary (\b)                     -> false (neither side is a word char)
//   nonBoundary (\B)                  -> true (neither side is a word char)
//   after (?<=X)                      -> false (no scalar precedes)
//   notAfter (?<!X), (?<![\s\S])      -> true (no scalar precedes)
//   afterSeq / notAfterSeq (?<=XY)    -> as after / notAfter, unless an alternative is empty
//   look (?=X) / (?!X)                -> Boolean(nullable(X)) !== Boolean(negate)
export function hasInteriorMatch(ast, dialect) {
  if (dialect.lang !== 'javascript' || dialect.codeUnits || !astralInterior) return false;
  function nullable(node) {
    switch (node.type) {
      case 'empty': return true;
      case 'set': return false;
      case 'assert':
        return Boolean(
          node.kind === 'nonBoundary'
          || node.kind === 'notAfter'
          || (node.kind === 'notAfterSeq' && !node.seqs.some((seq) => seq.length === 0))
          || (node.kind === 'afterSeq' && node.seqs.some((seq) => seq.length === 0))
          || (node.kind === 'end' && node.fromLookahead === true),
        );
      case 'group': return Boolean(nullable(node.item));
      case 'look': return Boolean(nullable(node.item)) !== Boolean(node.negate);
      case 'seq': return node.items.every(nullable);
      case 'alt': return node.items.some(nullable);
      case 'repeat': return node.min === 0 || Boolean(nullable(node.item));
      default: return false;
    }
  }
  return Boolean(nullable(ast));
}
