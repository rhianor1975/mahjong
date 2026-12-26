/**
 * Ultimate Mahjong — server.
 *
 * Serves the browser app (web/) and the engine modules (engine/), exposes a
 * small JSON API, and hosts online rooms over a hand-rolled WebSocket.
 *
 *   node server/server.js [--port 8080] [--host 0.0.0.0]
 *
 * Zero dependencies: node:http + node:fs + node:crypto only.
 */

import http from 'node:http';
import path from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { attachWebSocket } from './ws.js';
import { RoomHub } from './rooms.js';
import { listRulesets, getRuleset } from '../engine/rulesets/index.js';
import { describeRuleset } from '../engine/rulesets/base.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

// Only these top-level folders are reachable over HTTP.
const ALLOWED_DIRS = new Set(['web', 'engine']);

function parseArgs(argv) {
  const out = { port: Number(process.env.PORT) || 8080, host: '0.0.0.0' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--port' || a === '-p') out.port = Number(argv[++i]) || out.port;
    else if (a === '--host') out.host = argv[++i] || out.host;
    else if (a === '--help' || a === '-h') {
      console.log('Usage: node server/server.js [--port 8080] [--host 0.0.0.0]');
      process.exit(0);
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const hub = new RoomHub();

/* ------------------------------------------------------------------ *
 * HTTP
 * ------------------------------------------------------------------ */

async function serveStatic(res, filePath) {
  try {
    const info = await stat(filePath);
    if (info.isDirectory()) {
      filePath = path.join(filePath, 'index.html');
    }
    const data = await readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] ?? 'application/octet-stream',
      // code must always be fresh; pictures are redrawn on every move, so keep them
      'Cache-Control': ext === '.png' ? 'public, max-age=86400' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(data);
  } catch (err) {
    if (err?.code === 'ENOENT') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    } else {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Server error');
    }
  }
}

function json(res, value, status = 200) {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
  });
  res.end(body);
}

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }

  const pathname = decodeURIComponent(url.pathname);

  if (pathname === '/' || pathname === '') {
    res.writeHead(302, { Location: '/web/' });
    res.end();
    return;
  }

  if (pathname === '/api/rulesets') {
    json(res, {
      rulesets: listRulesets().map((r) => ({
        id: r.id,
        name: r.name,
        family: r.family,
        description: r.description,
        tags: r.tags ?? [],
        seats: r.seats,
        handSize: r.handSize,
        summary: describeRuleset(r),
      })),
    });
    return;
  }

  if (pathname.startsWith('/api/ruleset/')) {
    const id = pathname.slice('/api/ruleset/'.length);
    try {
      const rs = getRuleset(id);
      json(res, { id: rs.id, name: rs.name, description: rs.description, rules: rs.rules, tileSet: rs.tileSet });
    } catch {
      json(res, { error: 'unknown ruleset' }, 404);
    }
    return;
  }

  if (pathname === '/api/health') {
    json(res, { ok: true, rooms: hub.rooms.size });
    return;
  }

  // ---- static files (restricted to web/ and engine/) -----------------
  const segments = pathname.split('/').filter(Boolean);
  if (!segments.length || !ALLOWED_DIRS.has(segments[0])) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }

  const resolved = path.join(ROOT, ...segments);
  if (!resolved.startsWith(ROOT + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  if (pathname === '/web' || pathname === '/web/') {
    res.writeHead(302, { Location: '/web/index.html' });
    res.end();
    return;
  }

  await serveStatic(res, resolved);
});

/* ------------------------------------------------------------------ *
 * WebSocket rooms
 * ------------------------------------------------------------------ */

attachWebSocket(server, {
  onConnection: (conn) => hub.handleConnection(conn),
});

/* ------------------------------------------------------------------ *
 * Housekeeping
 * ------------------------------------------------------------------ */

const TTL_MS = 3 * 60 * 60 * 1000;
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of hub.rooms) {
    const idle = now - room.lastActivity;
    if (room.connectedHumans().length === 0 && idle > 10 * 60 * 1000) {
      room.destroy();
      hub.rooms.delete(code);
    } else if (idle > TTL_MS) {
      room.destroy();
      hub.rooms.delete(code);
    }
  }
}, 60 * 1000).unref?.();

server.listen(args.port, args.host, () => {
  const rulesets = listRulesets();
  console.log('');
  console.log('  Ultimate Mahjong is running');
  console.log('  ─────────────────────────────────────────────');
  console.log(`  Play:      http://localhost:${args.port}/web/`);
  console.log(`  Rulesets:  ${rulesets.length} (${rulesets.map((r) => r.id).join(', ')})`);
  console.log(`  Rooms:     websocket at ws://localhost:${args.port}/`);
  console.log('  Press Ctrl+C to stop');
  console.log('');
});

let shuttingDown = false;
function shutdown(reason) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\nBye! (${reason})`);
  // stop accepting connections, then go
  try { server.close(); } catch { /* already closed */ }
  for (const room of hub.rooms.values()) room.destroy();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('Ctrl+C'));
process.on('SIGTERM', () => shutdown('terminated'));
process.on('SIGHUP', () => shutdown('terminal closed'));

// When the launcher started us it keeps a pipe open and writes a heartbeat.
// If it dies — closed terminal, Ctrl+C that only reached the parent, a kill —
// the pipe ends and we go with it, so no orphaned server keeps a port busy.
if (process.env.MAHJONG_LAUNCHER === '1') {
  const orphaned = () => shutdown('launcher gone');
  process.stdin.on('end', orphaned);
  process.stdin.on('close', orphaned);
  process.stdin.on('error', orphaned);
  try { process.stdin.resume(); } catch { /* ignore */ }
}

export { server, hub };
