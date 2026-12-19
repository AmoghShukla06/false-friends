// The real engines, as the page runs them: this browser's own RegExp, and CPython
// 3.14 in Pyodide. Both have the same check(pattern, strings) shape as the Node
// engines in src/engines.js, so src/live.js checks answers the same way everywhere.

import { EngineTimeout, ENGINE_TIME_LIMIT_MS } from '../src/engine-timeout.js';

let nextId = 1;

/** Send one request to a worker; reject with EngineTimeout after the time limit. */
function ask(worker, message, engineName) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      worker.removeEventListener('message', onMessage);
      reject(new EngineTimeout(engineName));
    }, ENGINE_TIME_LIMIT_MS);
    function onMessage({ data }) {
      if (data.id !== id) return;
      clearTimeout(timer);
      worker.removeEventListener('message', onMessage);
      resolve(data);
    }
    worker.addEventListener('message', onMessage);
    worker.postMessage({ id, ...message });
  });
}

export class BrowserJavaScriptEngine {
  constructor() {
    this.name = 'JavaScript (this browser)';
    this.worker = null;
  }

  async check(pattern, strings, flags = 'u') {
    this.worker ??= new Worker(new URL('./workers/javascript.js', import.meta.url));
    try {
      const { id, ...reply } = await ask(this.worker, { pattern, strings, flags }, 'JavaScript');
      return reply;
    } catch (error) {
      // A frozen regex: end the worker. A new one starts instantly next time.
      this.worker.terminate();
      this.worker = null;
      throw error;
    }
  }
}

/** One Pyodide worker and the promise that it has started. */
function startPython() {
  const worker = new Worker(new URL('./workers/python.js', import.meta.url), { type: 'module' });
  const ready = new Promise((resolve, reject) => {
    worker.addEventListener('message', function onReady({ data }) {
      if (data.type === 'ready') resolve(data);
      else if (data.type === 'failed') reject(new Error(data.error));
      else return;
      worker.removeEventListener('message', onReady);
    });
    const failed = (event) => reject(new Error(event.message || 'the Python worker failed to start'));
    worker.addEventListener('error', failed);
  });
  return { worker, ready };
}

export class PyodideEngine {
  /** @param {(state: {state: string, detail?: string}) => void} onStatus */
  constructor(onStatus = () => {}) {
    this.onStatus = onStatus;
    this.name = 'Python (Pyodide)';
    this.version = null;
    this.minor = null;
    this.active = startPython();
    this.spare = null;
    onStatus({ state: 'loading' });
    this.active.ready.then(
      (hello) => this.becameReady(hello),
      (error) => onStatus({ state: 'failed', detail: error.message }),
    );
  }

  becameReady({ version }) {
    this.version = version;
    this.minor = version.split('.').slice(0, 2).join('.');
    this.name = `Python ${version} (Pyodide)`;
    this.onStatus({ state: 'ready', detail: version });
    // Start the spare only now, so it never slows down the first load.
    this.spare ??= startPython();
  }

  /** Resolves once Python can answer. */
  ready() {
    return this.active.ready.then(() => this);
  }

  async request(message) {
    await this.active.ready;
    const current = this.active;
    try {
      const { reply } = await ask(current.worker, { request: message }, 'Python');
      if (reply.failure) throw new Error(`Python helper failed: ${reply.failure}`);
      return reply;
    } catch (error) {
      if (error instanceof EngineTimeout && this.active === current) this.replaceFrozen();
      throw error;
    }
  }

  // The regex froze Python. End that worker, switch to the spare, start a new spare.
  replaceFrozen() {
    this.active.worker.terminate();
    this.active = this.spare ?? startPython();
    this.spare = null;
    this.onStatus({ state: 'restarting' });
    this.active.ready.then(
      (hello) => this.becameReady(hello),
      (error) => this.onStatus({ state: 'failed', detail: error.message }),
    );
  }

  check(pattern, strings, options = {}) {
    return this.request({ op: 'check', pattern, strings, options });
  }

  async names(text) {
    return (await this.request({ op: 'names', text })).names;
  }
}
