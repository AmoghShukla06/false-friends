// Runs patterns in the real engines: this Node's own RegExp, and an installed Python.
//
// The tool's answers are calculated, but every answer is also checked here against
// the engines people actually use. A pattern can freeze an engine with endless
// backtracking, so each engine runs out of process (Python) or off thread
// (JavaScript) and is stopped after a time limit.

import { spawn, spawnSync } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

export const ENGINE_TIME_LIMIT_MS = 1500;

const HELPER = fileURLToPath(new URL('./python-helper.py', import.meta.url));
const WORKER = new URL('./js-worker.js', import.meta.url);

/** Raised when an engine takes longer than the time limit on one request. */
export class EngineTimeout extends Error {
  constructor(engine) {
    super(`${engine} took longer than ${ENGINE_TIME_LIMIT_MS / 1000} seconds`);
    this.name = 'EngineTimeout';
  }
}

export class JavaScriptEngine {
  constructor() {
    this.name = `JavaScript (Node ${process.versions.node})`;
    this.worker = null;
    this.nextId = 1;
  }

  /** @returns {Promise<{loads: true, results: boolean[]} | {loads: false, error: string}>} */
  check(pattern, strings, flags = 'u') {
    if (!this.worker) {
      this.worker = new Worker(WORKER);
      this.worker.unref();
    }
    const worker = this.worker;
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        worker.off('message', onMessage);
        this.stop();
        reject(new EngineTimeout('JavaScript'));
      }, ENGINE_TIME_LIMIT_MS);
      const onMessage = (reply) => {
        if (reply.id !== id) return;
        clearTimeout(timer);
        worker.off('message', onMessage);
        delete reply.id;
        resolve(reply);
      };
      worker.on('message', onMessage);
      worker.postMessage({ id, pattern, strings, flags });
    });
  }

  stop() {
    if (this.worker) this.worker.terminate();
    this.worker = null;
  }
}

/** Ways to start Python, most specific first. */
function candidates(version) {
  const list = [];
  if (version) {
    list.push(['py', [`-${version}`]], [`python${version}`, []]);
  } else {
    for (const v of ['3.14', '3.15', '3.13', '3.12']) list.push(['py', [`-${v}`]]);
  }
  list.push(['python3', []], ['python', []]);
  return list;
}

/** Which Python versions can be started here, without keeping any open. */
export function findPythons(version) {
  const found = [];
  const seen = new Set();
  for (const [command, args] of candidates(version)) {
    const probe = spawnSync(command, [...args, '-c', 'import sys; print("%d.%d.%d" % sys.version_info[:3])'], {
      encoding: 'utf8',
      timeout: 5000,
      windowsHide: true,
    });
    if (probe.status !== 0 || !probe.stdout) continue;
    const full = probe.stdout.trim();
    const minor = full.split('.').slice(0, 2).join('.');
    if (seen.has(full)) continue;
    seen.add(full);
    if (!version || minor === version) found.push({ command, args, version: full, minor });
  }
  return found;
}

export class PythonEngine {
  /**
   * Start the first installed Python matching `version` ('3.13'), or any Python.
   * @returns {Promise<PythonEngine | null>} null when none is installed
   */
  static async start(version) {
    const [first] = findPythons(version);
    if (!first) return null;
    const engine = new PythonEngine(first);
    await engine.ready();
    return engine;
  }

  constructor({ command, args, version, minor }) {
    this.command = command;
    this.args = args;
    this.version = version;
    this.minor = minor;
    this.name = `Python ${version}`;
    this.process = null;
  }

  ready() {
    if (this.process) return this.starting;
    // -I: ignore the user's environment and current folder, so a stray re.py
    // next to the pattern can't replace the real module. -u: no buffering.
    const child = spawn(this.command, [...this.args, '-X', 'utf8', '-I', '-u', HELPER], {
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    });
    child.unref();
    child.stdin.on('error', () => {});
    this.process = child;
    // Each process has its own queue of callers waiting for a reply, so an old
    // process that exits late can never answer callers of its replacement.
    const waiting = [];
    this.waiting = waiting;
    createInterface({ input: child.stdout }).on('line', (line) => {
      const next = waiting.shift();
      if (next) next(line);
    });
    child.on('exit', () => {
      if (this.process === child) this.process = null;
      for (const pending of waiting.splice(0)) pending(null);
    });
    this.starting = this.read(5000).then((hello) => {
      if (!hello) throw new Error(`${this.command} ${this.args.join(' ')} could not run the helper`);
      this.unicode = JSON.parse(hello).unicode;
      return this;
    });
    return this.starting;
  }

  read(limit) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.stop();
        reject(new EngineTimeout('Python'));
      }, limit);
      this.waiting.push((line) => {
        clearTimeout(timer);
        resolve(line);
      });
    });
  }

  async request(message) {
    await this.ready();
    // Python reads requests in order and answers in order, so replies line up.
    const reply = this.read(ENGINE_TIME_LIMIT_MS);
    this.process.stdin.write(JSON.stringify(message) + '\n');
    const line = await reply;
    if (line === null) throw new Error('Python stopped unexpectedly');
    const parsed = JSON.parse(line);
    if (parsed.failure) throw new Error(`Python helper failed: ${parsed.failure}`);
    return parsed;
  }

  /** @returns {Promise<{loads: true, results: boolean[]} | {loads: false, error: string}>} */
  check(pattern, strings) {
    return this.request({ op: 'check', pattern, strings });
  }

  /** Python's own reading of the pattern: its width and group count (for tests). */
  shape(pattern) {
    return this.request({ op: 'shape', pattern });
  }

  /** Unicode names of each character, from Python's own unicodedata. */
  async names(text) {
    return (await this.request({ op: 'names', text })).names;
  }

  stop() {
    if (this.process) this.process.kill();
    this.process = null;
  }
}
