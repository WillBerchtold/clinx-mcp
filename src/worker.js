// The web door, shaped for an edge host (a Cloudflare Worker).
//
// Not deployed anywhere yet. This file exists so that hosting the server is a small step when
// that is decided: the host calls `fetch` below for each request to /mcp or /mcp/clinic. It is public and
// read-only, holds no key, sets no cookie and stores nothing about who asked.

import { doorAt } from './core.js';
import { respond } from './http.js';
import { makeTables } from './tables.js';

const tables = makeTables();

export default {
  async fetch(request) {
    const door = doorAt(new URL(request.url).pathname);
    if (!door) return new Response('The server is at /mcp and /mcp/clinic\n', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    return respond(request, { tables, origins: 'any', door });
  },
};
