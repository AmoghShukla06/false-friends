#!/usr/bin/env node
// A tiny local web server for the page: `npm start`, then open the address shown.
//
// Browsers refuse to load JavaScript modules and workers from a double-clicked
// file, so the page needs a server. This one only serves files from this folder,
// only to this computer, and needs no install.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const PORT = Number(process.env.PORT) || 8080;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.py': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.zip': 'application/zip',
  '.whl': 'application/zip',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};

const server = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    const decoded = decodeURIComponent(url.pathname);
    let path = normalize(join(ROOT, decoded));
    // Never serve anything outside this folder, whatever the request says. A backslash is a separator on
    // Windows and a plain name character elsewhere, so it is refused everywhere: one answer on every system.
    const outside = path !== ROOT.replace(/[\\/]$/, '') && !path.startsWith(ROOT.endsWith(sep) ? ROOT : ROOT + sep);
    if (outside || decoded.includes('\\')) {
      response.writeHead(403).end('Forbidden');
      return;
    }
    if ((await stat(path)).isDirectory()) path = join(path, 'index.html');
    const body = await readFile(path);
    const type = TYPES[extname(path)] ?? 'application/octet-stream';
    response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-cache' });
    response.end(body);
  } catch {
    response.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found');
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`False Friends is running at http://localhost:${PORT}/  (Ctrl+C to stop)`);
});
