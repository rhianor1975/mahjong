/**
 * Online play integration test: boots the real server on an ephemeral port and
 * drives two WebSocket clients through a complete room lifecycle.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(__dirname, '..');

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

async function startServer(port) {
  const child = spawn(process.execPath, [path.join(PROJECT, 'server', 'server.js'), '--port', String(port), '--host', '127.0.0.1'], {
    cwd: PROJECT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d.toString(); });
  child.stderr.on('data', (d) => { out += d.toString(); });

  // wait for the listening banner
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    if (/is running/.test(out)) return { child, getLog: () => out };
    await new Promise((r) => setTimeout(r, 60));
  }
  child.kill();
  throw new Error(`server did not start: ${out}`);
}

class Client {
  constructor(url, name) {
    this.name = name;
    this.messages = [];
    this.waiters = [];
    this.ws = new WebSocket(url);
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      this.messages.push(msg);
      for (const w of this.waiters.slice()) {
        if (w.match(msg)) {
          this.waiters = this.waiters.filter((x) => x !== w);
          w.resolve(msg);
        }
      }
    });
  }

  open() {
    return new Promise((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(this));
      this.ws.addEventListener('error', () => reject(new Error('socket error')));
    });
  }

  send(msg) { this.ws.send(JSON.stringify(msg)); }

  /** Resolve with the first message that satisfies `match`. */
  waitFor(match, label = 'message', timeout = 5000) {
    const found = this.messages.find(match);
    if (found) return Promise.resolve(found);
    return new Promise((resolve, reject) => {
      const waiter = { match, resolve };
      this.waiters.push(waiter);
      setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== waiter);
        reject(new Error(`timed out waiting for ${label}`));
      }, timeout);
    });
  }

  close() { try { this.ws.close(); } catch { /* ignore */ } }
}

test('online: create a room, join it, start, and exchange state', async () => {
  const port = await freePort();
  const { child } = await startServer(port);
  const url = `ws://127.0.0.1:${port}/`;

  const host = new Client(url, 'Host');
  const guest = new Client(url, 'Guest');

  try {
    await Promise.all([host.open(), guest.open()]);

    host.send({ t: 'join', name: 'Host', rulesetId: 'hongkong' });
    const joined = await host.waitFor((m) => m.t === 'joined', 'host joined');
    assert.equal(joined.created, true, 'the first player creates the room');
    assert.match(joined.room.code, /^[A-Z0-9]{4}$/, 'room code is four characters');
    assert.equal(joined.you, 0);

    const code = joined.room.code;
    guest.send({ t: 'join', name: 'Guest', room: code });
    const guestJoined = await guest.waitFor((m) => m.t === 'joined', 'guest joined');
    assert.equal(guestJoined.you, 1, 'second player takes seat 1');
    assert.equal(guestJoined.created, false);

    // both players see the lobby, the guest sees two occupied seats
    const lobby = await guest.waitFor((m) => m.t === 'lobby', 'lobby update');
    assert.equal(lobby.room.seats[0].name, 'Host');
    assert.equal(lobby.room.seats[1].name, 'Guest');

    // a non-host cannot start
    guest.send({ t: 'start' });
    const denied = await guest.waitFor((m) => m.t === 'error', 'host-only error');
    assert.match(denied.message, /host/i);

    // the host starts and everyone receives their own redacted state
    host.send({ t: 'start' });
    const hostState = await host.waitFor((m) => m.t === 'state', 'host state');
    const guestState = await guest.waitFor((m) => m.t === 'state', 'guest state');

    assert.equal(hostState.you, 0);
    assert.equal(guestState.you, 1);
    assert.ok(hostState.snap.hand.concealed.reduce((a, b) => a + b, 0) >= 13, 'host has a hand');
    assert.ok(guestState.snap.hand.concealed.reduce((a, b) => a + b, 0) >= 13, 'guest has a hand');
    // redaction: my snapshot must not contain the other player's tiles
    assert.equal(hostState.snap.players[1].concealed, undefined);
    assert.notDeepEqual(hostState.snap.hand, guestState.snap.hand, 'the two hands differ');

    // seats 2 and 3 were filled with bots by the server
    assert.equal(hostState.room.seats[2].isAI, true);
    assert.equal(hostState.room.seats[3].isAI, true);

    // an illegal action is rejected without crashing the room
    guest.send({ t: 'action', action: { type: 'tsumo' } });
    const err = await guest.waitFor((m) => m.t === 'error', 'illegal action error');
    assert.ok(err.message.length > 0);

    // wait until it is a human's turn, then have them act
    const deadline = Date.now() + 8000;
    let played = false;
    while (Date.now() < deadline && !played) {
      const latest = [...host.messages].reverse().find((m) => m.t === 'state');
      const snap = latest?.snap;
      if (snap && snap.phase === 'discard' && snap.turn === 0 && snap.actions.length) {
        const discard = snap.actions.find((a) => a.type === 'discard');
        const before = host.messages.length;
        host.send({ t: 'action', action: discard });
        // the server must answer with a fresh state
        await host.waitFor(() => host.messages.length > before && host.messages.at(-1).t === 'state', 'state after action');
        played = true;
      } else {
        await new Promise((r) => setTimeout(r, 120));
      }
    }
    assert.ok(played, 'the host played a discard and the server broadcast a new state');
  } finally {
    host.close();
    guest.close();
    child.kill();
  }
});

test('online: room codes are rejected when unknown and the API lists rulesets', async () => {
  const port = await freePort();
  const { child } = await startServer(port);
  const url = `ws://127.0.0.1:${port}/`;
  const client = new Client(url, 'Solo');

  try {
    await client.open();
    client.send({ t: 'join', name: 'Solo', room: 'ZZZZ' });
    const err = await client.waitFor((m) => m.t === 'error', 'unknown room error');
    assert.match(err.message, /not found/i);

    const res = await fetch(`http://127.0.0.1:${port}/api/rulesets`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.ok(data.rulesets.length >= 9, `expected at least 9 rulesets, got ${data.rulesets.length}`);
    const ids = data.rulesets.map((r) => r.id);
    for (const expected of ['hongkong', 'riichi', 'sichuan', 'american', 'mcr', 'taiwanese', 'singapore', 'classical', 'vietnamese']) {
      assert.ok(ids.includes(expected), `${expected} registered`);
    }

    // the app shell is served
    const page = await fetch(`http://127.0.0.1:${port}/web/index.html`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /Ultimate Mahjong/);

    // files outside web/ and engine/ are not reachable
    const secrets = await fetch(`http://127.0.0.1:${port}/package.json`);
    assert.equal(secrets.status, 404);
  } finally {
    client.close();
    child.kill();
  }
});
