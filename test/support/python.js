// Which real Python the tests compare against, and recorded answers when there is none.
//
// JavaScript is always live: Node is running the tests. Python is live when an
// installed version matches one of the character tables. Otherwise the tests use
// answers recorded from real Python by test/record.js, and say so.

import { readFileSync, existsSync } from 'node:fs';
import { PythonEngine, findPythons } from '../../src/engines.js';
import { availablePythonVersions } from '../../src/dialects.js';

const known = availablePythonVersions();
// FALSE_FRIENDS_RECORDED=1 runs the tests as if no Python were installed, which is
// how CI checks that the recorded answers alone are enough.
// FALSE_FRIENDS_PYTHON=3.12 tests that version: live if it is installed (the tests
// stop at once if it isn't), or its recorded answers with FALSE_FRIENDS_RECORDED=1.
const useRecorded = process.env.FALSE_FRIENDS_RECORDED === '1';
const wanted = process.env.FALSE_FRIENDS_PYTHON || undefined;
const install = useRecorded ? undefined : findPythons(wanted).find((found) => known.includes(found.minor));
if (wanted && !install && !useRecorded) {
  throw new Error(`FALSE_FRIENDS_PYTHON=${wanted}, but no installed Python ${wanted} with a character table was found`);
}

// Without live Python, test the newest version that has recorded answers.
const recordedVersions = known.filter((v) => existsSync(new URL(`../recorded/small-world-${v}.json`, import.meta.url)));

/** The Python version the tests analyse, such as '3.13'. */
export const VERSION = install ? install.minor : (wanted ?? recordedVersions[0]);

export const LIVE = Boolean(install);

export const NOTICE = LIVE
  ? `Python: live, ${install.version}`
  : `Python not found: using recorded answers from ${VERSION}`;

let started;

/** The live Python engine, or null when tests must use recorded answers. */
export function python() {
  if (!install) return Promise.resolve(null);
  started ??= new PythonEngine(install).ready();
  return started;
}

export async function stopPython() {
  if (started) (await started).stop();
}

/** Recorded answers for this Python version, written by test/record.js. */
export function recorded(name) {
  const file = new URL(`../recorded/${name}-${VERSION}.json`, import.meta.url);
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, 'utf8'));
}
