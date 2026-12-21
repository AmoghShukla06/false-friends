// Runs real JavaScript regexes off the main thread, so a pattern that freezes
// (such as (a+)+b on a long run of a's) can be stopped without stopping the tool.
import { parentPort as port } from 'node:worker_threads';

// This file only ever runs as a worker (see engines.js), where the port always exists.
const parentPort = /** @type {import('node:worker_threads').MessagePort} */ (port);

parentPort.on('message', ({ id, pattern, strings, flags }) => {
  let regex;
  try {
    regex = new RegExp(pattern, flags);
  } catch (error) {
    parentPort.postMessage({ id, loads: false, error: /** @type {Error} */ (error).message });
    return;
  }
  // .test() on a regex without the g or y flag always starts at the beginning,
  // so reusing one regex for many strings is safe.
  parentPort.postMessage({ id, loads: true, results: strings.map((s) => regex.test(s)) });
});
