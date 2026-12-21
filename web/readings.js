// The picture at the top of the page: one pattern, read twice. The shortest string that
// splits the two languages travels in from the left and the road forks: one arm for Python,
// one for JavaScript. An arm that matches is solid and ends in a filled dot; an arm that
// does not is dashed and ends in a ring. When the languages agree, the two arms part and
// meet again, because every string gets the same answer. A refusal ends the road at a bar,
// with the reason. Everything here is drawn from the same result the answer below shows.

import { el } from './dom.js';
import { cellsFor, namesLine } from './characters.js';

const SVG = 'http://www.w3.org/2000/svg';

function svgNode(tag, attributes) {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, String(value));
  return node;
}

// The road, in a 200 x 200 box stretched to fit; strokes keep their width when stretched.
function road(kind) {
  const svg = svgNode('svg', { viewBox: '0 0 200 200', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  svg.classList.add('road');
  const path = (d, className) => {
    const node = svgNode('path', { d, 'vector-effect': 'non-scaling-stroke' });
    node.classList.add(...className.split(' '));
    svg.append(node);
  };
  if (kind === 'refused') {
    path('M0 100 H150', 'stem');
    path('M150 55 V145', 'bar');
    return svg;
  }
  path('M0 100 H40', 'stem');
  if (kind === 'same') {
    path('M40 100 C90 100 90 45 130 45 S170 100 200 100', 'arm python matches');
    path('M40 100 C90 100 90 155 130 155 S170 100 200 100', 'arm javascript matches');
    return svg;
  }
  const [pythonClass, javascriptClass] = kind;
  path('M40 100 C110 100 110 40 200 40', `arm python ${pythonClass}`);
  path('M40 100 C110 100 110 160 200 160', `arm javascript ${javascriptClass}`);
  return svg;
}

function endLabel(language, name, matches, live) {
  const box = el('div', `end ${language} ${matches ? 'matches' : 'no-match'}`);
  box.append(el('span', 'end-dot'), el('span', 'end-name', name));
  box.append(el('span', 'end-word', matches ? 'matches' : 'no match'));
  box.append(el('span', 'end-how', live === undefined ? 'calculated' : 'confirmed live'));
  return box;
}

const REFUSED_WORDS = {
  'wont-load': "Won't load",
  'not-supported': 'Not supported',
  undecided: 'Undecided',
  error: 'No verdict',
};

function refusalReason(result) {
  if (result.verdict === 'wont-load') {
    const side = result.javascriptLoads === false ? 'JavaScript' : `Python ${result.python}`;
    return `${side} rejects the syntax, so there is nothing to compare.`;
  }
  if (result.verdict === 'not-supported') return `It uses ${result.feature}: no verdict rather than a guess.`;
  if (result.verdict === 'undecided') return `Stopped: ${result.reason}. No verdict rather than a guess.`;
  return result.error ?? 'The calculation stopped.';
}

/** Redraws the picture for a result, or for "working" while there is none yet. */
export function drawReadings(figure, result, names = null) {
  figure.replaceChildren();
  figure.className = 'readings';
  if (!result) {
    figure.classList.add('working');
    figure.append(el('p', 'readings-head', 'Reading it both ways...'));
    return;
  }
  const python = `Python ${result.python}`;
  if (result.verdict === 'different') {
    figure.classList.add('different');
    const live = result.live?.strings?.[0];
    const pythonMatches = result.matchedBy === 'python';
    figure.append(el('p', 'readings-head', 'Different: the shortest string that splits them'));
    const scene = el('div', 'scene');
    const start = el('div', 'start');
    const witnessNames = names?.get(result.witness) ?? null;
    start.append(cellsFor(result.witness, witnessNames));
    const line = namesLine(result.witness, witnessNames);
    if (line) start.append(line);
    scene.append(start, road([pythonMatches ? 'matches' : 'no-match', pythonMatches ? 'no-match' : 'matches']));
    scene.append(endLabel('python', python, pythonMatches, live?.python));
    scene.append(endLabel('javascript', 'JavaScript', !pythonMatches, live?.javascript));
    figure.append(scene);
    const foot = 'No shorter string splits them. Each arm is one engine reading the same text.';
    figure.append(el('p', 'readings-foot', foot));
    return;
  }
  if (result.verdict === 'same') {
    figure.classList.add('same');
    figure.append(el('p', 'readings-head', 'Same: proved for every string'));
    const scene = el('div', 'scene');
    scene.append(el('div', 'start every', 'every string'), road('same'));
    const end = el('div', 'end both');
    end.append(el('span', 'end-name', `${python} and JavaScript`), el('span', 'end-word', 'give the same answer'));
    scene.append(end);
    figure.append(scene);
    const { checked, samplesAgree } = result.live ?? {};
    const where = samplesAgree
      ? 'in both real engines here'
      : 'in this browser\'s JavaScript; Python follows when it loads';
    figure.append(el('p', 'readings-foot', checked
      ? `A proof, not a sample. ${checked} strings built from it were also run ${where}.`
      : 'A proof, not a sample: both matching machines were walked side by side.'));
    return;
  }
  figure.classList.add('refused');
  figure.append(el('p', 'readings-head', REFUSED_WORDS[result.verdict] ?? result.verdict));
  const scene = el('div', 'scene');
  scene.append(el('div', 'start every', 'the pattern'), road('refused'));
  scene.append(el('div', 'end stop', refusalReason(result)));
  figure.append(scene);
  figure.append(el('p', 'readings-foot', 'Refused by name, never guessed.'));
}
