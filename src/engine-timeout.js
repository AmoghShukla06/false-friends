// Raised when a real engine takes longer than the time limit on one request.
// Kept apart from engines.js so the browser page can share live.js, which needs
// this class but none of Node's process and thread code.

export const ENGINE_TIME_LIMIT_MS = 1500;

export class EngineTimeout extends Error {
  constructor(engine) {
    super(`${engine} took longer than ${ENGINE_TIME_LIMIT_MS / 1000} seconds`);
    this.name = 'EngineTimeout';
  }
}
