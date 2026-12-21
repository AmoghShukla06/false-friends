// Recolours the README diagrams to the page's palette (paper, ink, Python blue, JavaScript amber, red).
// The originals in docs/media stay exactly as tools/make-media.mjs draws them; test/readme.test.js checks
// that each file in docs/readme is its original with only these colours swapped.
// Run `node test/support/readme-media.js` to rewrite docs/readme after the generator changes.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** Old diagram colour to the page's colour (web/style.css, light theme). */
export const PALETTE = {
  '#1a1d33': '#18191c', // ink
  '#5a6079': '#5c6068', // muted
  '#d9dce8': '#dddfe3', // rule
  '#f6f7fb': '#f5f6f7', // paper
  '#c2255c': '#b42318', // different
  '#fcebf1': '#fbeae9', // different tint
  '#1098ad': '#18191c', // same is shown in ink on the page
  '#e3f5f8': '#eef0f2', // same tint
  '#b7791f': '#95621a', // JavaScript
};

/** [original in docs/media, recoloured copy in docs/readme] */
export const DIAGRAMS = [
  ['hero-light.svg', 'hero.svg'], ['census-light.svg', 'census.svg'], ['terminal-light.svg', 'terminal.svg'],
  ['runtimes-grid-light.svg', 'runtimes-grid.svg'], ['node.svg', 'node.svg'], ['packages.svg', 'packages.svg'],
  ['pythons.svg', 'pythons.svg'], ['ascii.svg', 'ascii.svg'],
];

/** Swap every old colour for the page's colour; nothing else in the picture changes. */
export function recolor(svg) {
  let out = svg;
  for (const [from, to] of Object.entries(PALETTE)) out = out.split(from).join(to).split(from.toUpperCase()).join(to);
  return out;
}

/** The recoloured copy of one original, read from docs/media. */
export function recolored(original) {
  return recolor(readFileSync(join(root, 'docs', 'media', original), 'utf8'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  mkdirSync(join(root, 'docs', 'readme'), { recursive: true });
  for (const [original, copy] of DIAGRAMS) writeFileSync(join(root, 'docs', 'readme', copy), recolored(original));
  console.log('wrote ' + DIAGRAMS.length + ' files to docs/readme');
}
