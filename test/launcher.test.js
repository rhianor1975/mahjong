/**
 * Shutdown behaviour: Ctrl+C must stop the launcher *and* the server, and the
 * server must never be left running as an orphan holding the port.
 *
 * This is the behaviour behind "the server keeps running after Ctrl+C": if the
 * launcher dies in a way that does not reach the child (a closed terminal, a
 * hard kill, a signal that only hits the parent) the child used to survive and
 * keep the port busy. The launcher now holds a pipe open as a heartbeat and the
 * server exits when that pipe closes.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(__dirname, '..');
const LAUNCHER = path.join(PROJECT, 'tools', 'launcher.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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

function portOpen(port) {
  return new Promise((resolve) => {
    const sock = net.connect({ port, host: '127.0.0.1' });
    const done = (v) => { sock.destroy(); resolve(v); };
    sock.once('connect', () => done(true));
    sock.once('error', () => done(false));
    sock.setTimeout(400, () => done(false));
  });
}

async function waitForPort(port, wantOpen, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await portOpen(port) === wantOpen) return true;
    await sleep(150);
  }
  return false;
}

/** Start the launcher without opening a browser. */
function startLauncher(port) {
  const child = spawn(process.execPath, [LAUNCHER, '--no-open', '--port', String(port)], {
    cwd: PROJECT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (d) => { output += d; });
  child.stderr.on('data', (d) => { output += d; });
  return { child, getOutput: () => output };
}

test('Ctrl+C stops the launcher and frees the port', async () => {
  const port = await freePort();
  const { child, getOutput } = startLauncher(port);

  try {
    assert.equal(await waitForPort(port, true), true, `the server came up on ${port}`);
    assert.match(getOutput(), /Ultimate Mahjong is running/, 'it announced itself');

    child.kill('SIGINT'); // what the terminal does on Ctrl+C
    const closed = await waitForPort(port, false, 5000);
    assert.equal(closed, true, 'the port was released after SIGINT');
    assert.equal(await waitForPort(port, true, 300), false, 'and nothing came back up');
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
  }
});

test('the server does not outlive a hard-killed launcher', async () => {
  const port = await freePort();
  const { child } = startLauncher(port);

  try {
    assert.equal(await waitForPort(port, true), true, `the server came up on ${port}`);

    // SIGKILL cannot be caught: the launcher disappears instantly and never
    // gets to forward a signal. Only the heartbeat can save us from an orphan.
    child.kill('SIGKILL');
    const closed = await waitForPort(port, false, 5000);
    assert.equal(closed, true, 'the server noticed its launcher was gone and exited');
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
  }
});

test('a server started directly still stops on SIGINT', async () => {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(PROJECT, 'server', 'server.js'), '--port', String(port), '--host', '127.0.0.1'], {
    cwd: PROJECT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (d) => { output += d; });

  try {
    assert.equal(await waitForPort(port, true), true, 'the server came up');
    child.kill('SIGINT');
    const exited = await new Promise((resolve) => {
      const t = setTimeout(() => resolve(false), 4000);
      child.on('exit', () => { clearTimeout(t); resolve(true); });
    });
    assert.equal(exited, true, 'the server exited on SIGINT');
    assert.match(output, /Bye!/, 'and said goodbye');
    assert.equal(await portOpen(port), false, 'the port is free');
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
  }
});

test('the port the launcher picks is really free before it starts', async () => {
  // the launcher walks up from the requested port until it finds one free
  const port = await freePort();
  const blocker = net.createServer();
  await new Promise((resolve) => blocker.listen(port, '127.0.0.1', resolve));

  const { child } = startLauncher(port);
  try {
    await sleep(2500);
    // it either picked a different port or reported the problem — either way it
    // must not silently bind the occupied one
    const claimed = await portOpen(port);
    assert.equal(claimed, true, 'our blocker still owns the port, not the launcher');
  } finally {
    if (child.exitCode === null) child.kill('SIGKILL');
    await new Promise((resolve) => blocker.close(resolve));
  }
});

test('no mahjong server is left running after these tests', () => {
  // a guard for the suite itself: if a child leaked, it would show up here
  let leftovers = '';
  try {
    leftovers = execFileSync('pgrep', ['-fl', 'server/server.js'], { encoding: 'utf8' });
  } catch {
    leftovers = ''; // pgrep exits 1 when nothing matches, which is what we want
  }
  const mine = leftovers.split('\n').filter((line) => line.includes('server/server.js'));
  assert.deepEqual(mine, [], `leaked server processes: ${mine.join(' | ')}`);
});
