// Draws every image in docs/media from the tool's own output, so no picture can drift from what the
// tool says. Run `node tools/make-media.mjs` to rewrite them, or add --check to compare without writing
// (test 17 does this). Each image comes in a light and a dark version; animations play once, hold their
// last frame, and are switched off for readers who ask for reduced motion.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const EXAMPLE = '^\\d+$';
const PYTHON = '3.14';

// Python and JavaScript are the two inks; rose marks a false friend, cyan an agreement. The pairs were
// checked for colour-blind separation on these surfaces.
const THEMES = {
  light: {
    paper: '#f6f7fb', panel: '#ffffff', ink: '#1a1d33', muted: '#5a6079', rule: '#d9dce8',
    python: '#3b5bdb', javascript: '#b7791f', different: '#c2255c', same: '#1098ad',
    pythonTint: '#edf1ff', javascriptTint: '#fbf3e6', differentTint: '#fcebf1', sameTint: '#e3f5f8',
  },
  dark: {
    paper: '#0e1124', panel: '#161a33', ink: '#e8eaf6', muted: '#9ca2c0', rule: '#2b3052',
    python: '#748ffc', javascript: '#d9922e', different: '#e64980', same: '#15aabf',
    pythonTint: '#1b2350', javascriptTint: '#2e2414', differentTint: '#33152a', sameTint: '#0f2d36',
  },
};

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const SERIF = 'Charter, Cambria, Georgia, serif';
const SANS = '-apple-system, BlinkMacSystemFont, Segoe UI, Helvetica, Arial, sans-serif';

/** The tool's answer for the example, calculated only, so every run draws the same picture. */
function answers() {
  const run = (args) => spawnSync(process.execPath, ['src/cli.js', '--python', PYTHON, '--no-live', ...args],
    { cwd: root, encoding: 'utf8' }).stdout;
  const json = JSON.parse(run(['--runtimes', '--json', EXAMPLE]));
  const transcript = (pattern) => ['$ node src/cli.js \'' + pattern + '\'', ...run([pattern]).trimEnd().split('\n')];
  return { json, terminal: [...transcript(EXAMPLE), '', ...transcript(json.fix.pattern)] };
}

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A string as the reader should see it: printable ASCII as is, anything else as a character reference. */
function glyphs(s) {
  return [...s].map((ch) => {
    const cp = ch.codePointAt(0);
    if (ch === '\n') return '\\n';
    return cp >= 0x20 && cp < 0x7f ? escape(ch) : '&#x' + cp.toString(16) + ';';
  }).join('');
}

// Official names for the characters the example draws, from Unicode 17 (checked with Python 3.15's
// unicodedata). The newest digits have no glyph in common fonts, so the images name them instead.
const NAMES = { 0x660: 'ARABIC-INDIC DIGIT ZERO', 0x10d40: 'GARAY DIGIT ZERO', 0x11de0: 'TOLONG SIKI DIGIT ZERO' };

const codePoints = (s) => [...s].map((ch) => 'U+' + ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'));

/** The shared opening: size, title for screen readers, background, and the animation rules. */
function frame(t, width, height, title, extraCss = '') {
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"`
      + ' role="img" xml:space="preserve">',
    `<title>${escape(title)}</title>`,
    '<style>',
    `text { white-space: pre; } .mono { font-family: ${MONO}; } .serif { font-family: ${SERIF}; }`,
    `.sans { font-family: ${SANS}; }`,
    '@keyframes rise { from { opacity: 0; transform: translateY(10px); } to { opacity: 1; transform: none; } }',
    '@keyframes fade { from { opacity: 0; } to { opacity: 1; } }',
    '@keyframes type { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }',
    '@keyframes ring { 0% { opacity: 0; stroke-width: 10; } 60% { opacity: 1; stroke-width: 5; }'
      + ' 100% { opacity: 1; stroke-width: 3; } }',
    '@keyframes grow { from { transform: scaleX(0); } to { transform: scaleX(1); } }',
    '.rise { animation: rise .55s cubic-bezier(.2,.7,.2,1) both; transform-box: fill-box; }',
    '.fade { animation: fade .5s ease-out both; }',
    '.type { animation: type 1.2s steps(28) both; }',
    '.ring { animation: ring 1s ease-out both; }',
    '.grow { animation: grow .9s cubic-bezier(.2,.7,.2,1) both; transform-box: fill-box; transform-origin: left; }',
    extraCss,
    '@media (prefers-reduced-motion: reduce) { * { animation: none !important; } }',
    '</style>',
    `<rect width="${width}" height="${height}" rx="18" fill="${t.paper}" stroke="${t.rule}"/>`,
  ];
}

const delay = (seconds) => `style="animation-delay:${seconds.toFixed(2)}s"`;

/** A filled disc with a tick for "matches", a ring with a bar for "no match": never colour alone. */
function mark(t, x, y, yes, colour, seconds) {
  const shape = yes
    ? `<circle cx="${x}" cy="${y}" r="15" fill="${colour}"/>`
      + `<path d="M${x - 7} ${y}l5 5 9-10" fill="none" stroke="${t.panel}" stroke-width="3.2"`
      + ' stroke-linecap="round" stroke-linejoin="round"/>'
    : `<circle cx="${x}" cy="${y}" r="13.5" fill="none" stroke="${t.muted}" stroke-width="2.5"/>`
      + `<path d="M${x - 6} ${y}h12" stroke="${t.muted}" stroke-width="2.5" stroke-linecap="round"/>`;
  const word = `<text x="${x}" y="${y + 36}" class="sans" font-size="15" text-anchor="middle"`
    + ` fill="${yes ? t.ink : t.muted}">${yes ? 'match' : 'no match'}</text>`;
  return `<g class="rise" ${delay(seconds)}>${shape}${word}</g>`;
}

/** The pattern with the rewritten spans underlined, as text pieces for one line. */
function underlined(t, pattern, changes, x, y, size, colour) {
  const width = size * 0.6;
  const lines = changes.map(({ newStart, newEnd }) =>
    `<path d="M${x + newStart * width} ${y + 9}h${(newEnd - newStart) * width}" stroke="${colour}"`
      + ' stroke-width="3" stroke-linecap="round"/>');
  // Pin the advance of every character so the underlines sit under exactly the changed characters.
  return `<text x="${x}" y="${y}" class="mono" font-size="${size}" fill="${t.ink}"`
    + ` textLength="${pattern.length * width}" lengthAdjust="spacing">${escape(pattern)}</text>`
    + lines.join('');
}

/** Hero: the example pattern, three strings, and what each language does with them; then the fix. */
function hero(t, { json }) {
  const both = json.runtimes.behaviours.find((b) => b.answers.every(Boolean)).witness;
  const [first, second] = json.causes;
  const columns = [
    { s: both, python: true, javascript: true, note: 'both languages|agree' },
    { s: first.witness, python: first.python, javascript: first.javascript, note: 'shortest string|that splits them' },
    { s: second.witness, python: second.python, javascript: second.javascript, note: 'another way|they split' },
  ];
  const W = 1000;
  const H = 570;
  const out = frame(t, W, H, `${EXAMPLE} is a false friend: Python ${PYTHON} matches ${codePoints(first.witness)[0]}`
    + ` and "0" followed by a newline, JavaScript matches neither. The rewrite ${json.fix.pattern} means the same`
    + ' in both, proved for every string.');
  out.push(
    `<text x="48" y="64" class="serif" font-size="21" font-style="italic" fill="${t.muted}">false friend, n.`
      + '  a regex that reads the same in two languages and accepts different strings</text>',
    `<text x="48" y="128" class="mono" font-size="52" font-weight="700" fill="${t.ink}">${escape(EXAMPLE)}</text>`,
    `<g class="fade" ${delay(0.3)}><rect x="250" y="94" rx="16" width="150" height="40" fill="${t.differentTint}"/>`
      + `<text x="325" y="121" class="sans" font-size="19" font-weight="700" text-anchor="middle"`
      + ` fill="${t.different}">DIFFERENT</text></g>`,
    `<text x="48" y="190" class="sans" font-size="15" fill="${t.muted}">three strings</text>`,
    `<text x="48" y="273" class="sans" font-size="18" font-weight="700" fill="${t.python}">Python ${PYTHON}</text>`,
    `<text x="48" y="347" class="sans" font-size="18" font-weight="700" fill="${t.javascript}">JavaScript</text>`,
  );
  columns.forEach((c, i) => out.push(column(t, c, 420 + i * 220, 0.9 + i * 1.3, i === 1)));
  out.push(fixLine(t, json, H));
  out.push('</svg>');
  return out.join('\n');
}

/** A code-chart cell: the string's characters on top, their code points underneath. */
function cell(t, x, top, s, stroke) {
  const codes = [...s].map((ch) => ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')).join(' ');
  const width = Math.max(78, codes.length * 8.4 + 24);
  return `<rect x="${x - width / 2}" y="${top}" width="${width}" height="82" rx="8" fill="${t.panel}"`
    + ` stroke="${stroke}" stroke-width="1.6"/>`
    + `<text x="${x}" y="${top + 46}" class="mono" font-size="36" text-anchor="middle" fill="${t.ink}">`
    + `${glyphs(s)}</text><path d="M${x - width / 2} ${top + 58}h${width}" stroke="${t.rule}"/>`
    + `<text x="${x}" y="${top + 75}" class="mono" font-size="13" text-anchor="middle" fill="${t.muted}">`
    + `${codes}</text>`;
}

/** One string of the hero: its code-chart cell, each language's answer, and what the column shows. */
function column(t, c, x, start, loud) {
  const [line1, line2] = c.note.split('|');
  const parts = [
    `<g class="rise" ${delay(start)}>${cell(t, x, 152, c.s, loud ? t.different : t.ink)}</g>`,
    mark(t, x, 266, c.python, t.python, start + 0.35),
    mark(t, x, 340, c.javascript, t.javascript, start + 0.6),
    `<g class="fade" ${delay(start + 0.8)}><text x="${x}" y="408" class="sans" font-size="15" text-anchor="middle"`
      + ` fill="${loud ? t.different : t.muted}" font-weight="${loud ? 700 : 400}">${line1}</text>`
      + `<text x="${x}" y="428" class="sans" font-size="15" text-anchor="middle"`
      + ` fill="${loud ? t.different : t.muted}" font-weight="${loud ? 700 : 400}">${line2 ?? ''}</text></g>`,
  ];
  if (loud) {
    parts.unshift(`<rect x="${x - 100}" y="140" width="200" height="302" rx="14" fill="${t.differentTint}"`
      + ` stroke="${t.different}" class="ring" ${delay(start + 0.8)}/>`);
  }
  return parts.join('\n');
}

/** The bottom band: the proved rewrite and the SAME verdict. */
function fixLine(t, json, H) {
  const y = H - 92;
  return [
    `<g class="rise" ${delay(5.2)}>`,
    `<rect x="32" y="${y - 30}" width="936" height="96" rx="14" fill="${t.panel}" stroke="${t.rule}"/>`,
    `<text x="56" y="${y}" class="sans" font-size="15" fill="${t.muted}">`
      + 'portable rewrite, changed parts underlined</text>',
    underlined(t, json.fix.pattern, json.fix.changes, 56, y + 38, 30, t.same),
    `<rect x="640" y="${y - 4}" rx="16" width="104" height="40" fill="${t.sameTint}"/>`,
    `<text x="692" y="${y + 23}" class="sans" font-size="19" font-weight="700" text-anchor="middle"`
      + ` fill="${t.same}">SAME</text>`,
    `<text x="760" y="${y + 13}" class="sans" font-size="15" fill="${t.ink}">proved for every string,</text>`,
    `<text x="760" y="${y + 35}" class="sans" font-size="15" fill="${t.ink}">by two search methods</text>`,
    '</g>',
  ].join('\n');
}

/** Terminal: the real CLI transcript for the example and its rewrite, typed then printed. */
function terminal(t, { terminal: transcript }) {
  const lines = transcript.flatMap((line) => wrap(line, 88));
  const W = 1000;
  const lineHeight = 27;
  const H = 86 + lines.length * lineHeight;
  const out = frame(t, W, H, 'Terminal: node src/cli.js on ' + EXAMPLE + ' prints DIFFERENT with the shortest string,'
    + ' the cause and a portable rewrite; the rewrite prints SAME.');
  out.push(`<path d="M0 50H${W}" stroke="${t.rule}"/>`,
    ...['#e8590c', '#f59f00', '#37b24d'].map((c, i) => `<circle cx="${32 + i * 22}" cy="25" r="6" fill="${c}"/>`),
    `<text x="${W / 2}" y="31" class="sans" font-size="15" text-anchor="middle" fill="${t.muted}">`
      + `false-friends, calculated with Python ${PYTHON} rules</text>`);
  let seconds = 0.2;
  lines.forEach((line, i) => {
    const y = 86 + i * lineHeight;
    const command = line.startsWith('$ ');
    const colour = command ? t.python : lineColour(t, line);
    const weight = /^(DIFFERENT|SAME)/.test(line) ? ' font-weight="700"' : '';
    const cls = command ? 'type' : 'fade';
    out.push(`<text x="32" y="${y}" class="mono ${cls}" font-size="18" fill="${colour}"${weight} ${delay(seconds)}>`
      + `${escape(line)}</text>`);
    seconds += command ? 1.4 : line ? 0.28 : 0.6;
  });
  out.push('</svg>');
  return out.join('\n');
}

/** A terminal wraps long lines; this wraps at a space and keeps the label column clear. */
function wrap(line, width) {
  const out = [];
  let rest = line;
  while (rest.length > width) {
    const cut = rest.lastIndexOf(' ', width);
    out.push(rest.slice(0, cut));
    rest = ' '.repeat(15) + rest.slice(cut + 1);
  }
  return [...out, rest];
}

function lineColour(t, line) {
  if (line.startsWith('DIFFERENT')) return t.different;
  if (line.startsWith('SAME')) return t.same;
  if (/^(portable|proof)\b/.test(line) || /^ +\^/.test(line)) return t.same;
  if (/^(pattern|shortest)\b/.test(line)) return t.ink;
  return t.muted;
}

/** Runtime grid: the fewest strings that tell every pair of runtimes apart, and each runtime's answer. */
function grid(t, { json }) {
  const map = json.runtimes;
  const rows = map.tests.map((i) => map.behaviours[i]);
  const differ = map.pairs.filter((p) => p.differ).length;
  const W = 1000;
  const H = 150 + rows.length * 92 + 40;
  const out = frame(t, W, H, `${EXAMPLE} in five runtimes: ` + rows.map((r) => codePoints(r.witness).join(' ')
    + ' matches in ' + (map.runtimes.filter((_, i) => r.answers[i]).map((x) => x.label).join(', ') || 'none'))
    .join('; ') + '.');
  out.push(`<text x="40" y="58" class="mono" font-size="30" font-weight="700" fill="${t.ink}">`
    + `${escape(EXAMPLE)}</text>`,
    `<text x="180" y="57" class="sans" font-size="18" fill="${t.muted}">${rows.length} strings tell apart all ${differ}`
      + ` pairs of runtimes that differ</text>`);
  map.runtimes.forEach((r, i) => {
    const colour = r.id === 'javascript' ? t.javascript : t.python;
    out.push(`<text x="${340 + i * 130}" y="122" class="sans" font-size="16" font-weight="700" text-anchor="middle"`
      + ` fill="${colour}">${escape(r.label.replace('Python ', 'Py '))}</text>`);
  });
  rows.forEach((row, r) => {
    const y = 150 + r * 92;
    const start = 0.4 + r * 0.9;
    out.push(`<g class="rise" ${delay(start)}><rect x="28" y="${y}" width="944" height="78" rx="12"`
      + ` fill="${t.panel}" stroke="${t.rule}"/>`
      + `<text x="52" y="${y + 36}" class="mono" font-size="22" font-weight="700" fill="${t.ink}">`
      + `${codePoints(row.witness).join(' ')}</text>`
      + `<text x="52" y="${y + 60}" class="sans" font-size="13" fill="${t.muted}">`
      + `${[...row.witness].map((ch) => NAMES[ch.codePointAt(0)] ?? '').join(' ')}</text></g>`);
    row.answers.forEach((yes, i) => {
      const colour = map.runtimes[i].id === 'javascript' ? t.javascript : t.python;
      out.push(mark(t, 340 + i * 130, y + 28, yes, colour, start + 0.15 + i * 0.08));
    });
  });
  out.push(`<text x="40" y="${H - 22}" class="sans" font-size="15" fill="${t.muted}">JavaScript's \\d is 0-9 only;`
    + ' each Python release adds digits from a newer Unicode. Proved by a walk of every reachable state.</text>',
  '</svg>');
  return out.join('\n');
}

/** Census: how 1,277 distinct SchemaStore regexes fared, and what made the different ones differ. */
function census(t) {
  const c = JSON.parse(readFileSync(new URL('docs/census.json', root), 'utf8'));
  const count = (v) => c.rows.filter((r) => r.verdict === v).length;
  const fmt = (n) => n.toLocaleString('en');
  const total = c.rows.length;
  const segments = [
    { label: 'DIFFERENT', n: count('different'), colour: t.different },
    { label: 'SAME', n: count('same'), colour: t.same },
    { label: "WON'T LOAD", n: count('wont-load'), colour: t.muted },
    { label: 'UNDECIDED', n: count('undecided'), colour: t.rule },
  ];
  const causes = {};
  for (const row of c.rows.filter((r) => r.verdict === 'different')) {
    for (const cause of row.causes) causes[cause] = (causes[cause] ?? 0) + 1;
  }
  const W = 1000;
  const H = 560;
  const out = frame(t, W, H, `Census of ${fmt(c.files.read)} SchemaStore schemas: ` + segments.map((s) =>
    `${fmt(s.n)} ${s.label}`).join(', ') + ` of ${fmt(total)} distinct regexes.`);
  out.push(`<text x="40" y="58" class="sans" font-size="24" font-weight="700" fill="${t.ink}">${fmt(total)}`
    + ` distinct regexes from ${fmt(c.files.read)} schemas the tool was never tuned on</text>`);
  out.push(...partBar(t, segments, total, fmt));
  out.push(...causeBars(t, causes, fmt));
  const cells = Object.values(c.live.cells).reduce((a, b) => a + b, 0);
  out.push(`<text x="40" y="${H - 26}" class="sans" font-size="15" fill="${t.muted}">Every shown string was rerun`
    + ` in JavaScript and Python 3.12 to 3.15: ${fmt(cells)} answers, ${c.live.disagreements.length} disagreements.`
    + ' Python rules: ' + c.python + '.</text>', '</svg>');
  return out.join('\n');
}

function partBar(t, segments, total, fmt) {
  const x0 = 40;
  const width = 920;
  let x = x0;
  const out = [];
  segments.forEach((s, i) => {
    const w = Math.max(3, (s.n / total) * width - 2);
    out.push(`<rect x="${x.toFixed(1)}" y="88" width="${w.toFixed(1)}" height="44" rx="4" fill="${s.colour}"`
      + ` class="grow" ${delay(0.2 + i * 0.25)}/>`);
    x += w + 2;
  });
  const [different, same] = segments;
  const rest = segments.slice(2).map((s) => `${fmt(s.n)} ${s.label.toLowerCase()}`).join(', ');
  out.push(`<text x="${x0}" y="164" class="sans" font-size="17" fill="${t.ink}"><tspan font-weight="700">`
    + `${fmt(different.n)} DIFFERENT (${Math.round(100 * different.n / total)}%)</tspan>  accept another set of`
    + ' strings in Python than in JavaScript</text>',
  `<text x="${x0}" y="190" class="sans" font-size="15" fill="${t.muted}">${fmt(same.n)} SAME, ${rest}</text>`);
  return out;
}

function causeBars(t, causes, fmt) {
  const NAMES = { dollar: '$ allows a final newline', digit: '\\d covers every script', dot: '. and line breaks',
    space: '\\s covers different spaces', word: '\\w covers different letters', boundary: '\\b and non-ASCII letters' };
  const sorted = Object.entries(causes).sort((a, b) => b[1] - a[1]);
  const max = sorted[0][1];
  const out = [`<text x="40" y="244" class="sans" font-size="17" font-weight="700" fill="${t.ink}">Why they differ`
    + `</text><text x="190" y="244" class="sans" font-size="15" fill="${t.muted}">(a pattern can have several`
    + ' causes)</text>'];
  sorted.forEach(([cause, n], i) => {
    const y = 268 + i * 38;
    const w = Math.max(4, (n / max) * 560);
    out.push(`<text x="40" y="${y + 19}" class="mono" font-size="15" fill="${t.ink}">${escape(NAMES[cause] ?? cause)}`
      + '</text>',
    `<rect x="320" y="${y + 3}" width="${w.toFixed(1)}" height="22" rx="4" fill="${t.different}" class="grow"`
      + ` ${delay(0.9 + i * 0.12)}/>`,
    `<text x="${(330 + w).toFixed(1)}" y="${y + 20}" class="sans" font-size="15" fill="${t.ink}">${fmt(n)}</text>`);
  });
  return out;
}

/** A small flat badge: a label and a value, in the page's inks. */
function badge(label, value, colour) {
  const w1 = 12 + label.length * 7;
  const w2 = 12 + value.length * 7.4;
  return [`<svg xmlns="http://www.w3.org/2000/svg" width="${w1 + w2}" height="22" role="img">`,
    `<title>${escape(label)}: ${escape(value)}</title>`,
    `<rect width="${w1 + w2}" height="22" rx="6" fill="#1a1d33"/>`,
    `<rect x="${w1}" width="${w2}" height="22" rx="6" fill="${colour}"/><rect x="${w1}" width="8" height="22"`
      + ` fill="${colour}"/>`,
    `<g font-family="${SANS}" font-size="12" fill="#ffffff"><text x="6" y="15">${escape(label)}</text>`,
    `<text x="${w1 + 6}" y="15" font-weight="700">${escape(value)}</text></g></svg>`].join('\n');
}

function favicon() {
  const t = THEMES.light;
  return [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">`,
    `<rect width="64" height="64" rx="14" fill="${t.ink}"/>`,
    `<circle cx="25" cy="32" r="14" fill="none" stroke="${t.python}" stroke-width="6"/>`,
    `<circle cx="39" cy="32" r="14" fill="none" stroke="${t.javascript}" stroke-width="6"/>`,
    `<circle cx="32" cy="32" r="4" fill="${t.different}"/></svg>`].join('\n');
}

/** Every file this script owns, with its contents. */
function images() {
  const data = answers();
  const files = {
    'favicon.svg': favicon(),
    'node.svg': badge('node', '22 or newer', THEMES.light.python),
    'packages.svg': badge('dependencies', '0', THEMES.light.same),
    'pythons.svg': badge('python', '3.12 to 3.15', THEMES.light.python),
    'ascii.svg': badge('source', 'plain ASCII', THEMES.light.javascript),
  };
  for (const [name, t] of Object.entries(THEMES)) {
    files[`hero-${name}.svg`] = hero(t, data);
    files[`terminal-${name}.svg`] = terminal(t, data);
    files[`runtimes-grid-${name}.svg`] = grid(t, data);
    files[`census-${name}.svg`] = census(t);
  }
  return Object.entries(files).map(([name, text]) => [new URL('docs/media/' + name, root), text + '\n']);
}

const check = process.argv.includes('--check');
const stale = [];
for (const [url, text] of images()) {
  if (/[^\x20-\x7e\n]/.test(text)) throw new Error('not plain ASCII: ' + url.pathname);
  if (check) {
    if (!existsSync(url) || readFileSync(url, 'utf8') !== text) stale.push(url.pathname);
  } else {
    writeFileSync(url, text);
  }
}
if (stale.length) {
  console.error('out of date (run node tools/make-media.mjs):\n' + stale.join('\n'));
  process.exit(1);
}
console.log(check ? 'docs/media is up to date' : 'docs/media written');
