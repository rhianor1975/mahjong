#!/usr/bin/env node
/**
 * Ultimate Mahjong — desktop launcher.
 *
 * Starts the local server on a free port and opens the game in the default
 * browser. On macOS/Windows/Linux the page installs as a real desktop app
 * (PWA): Chrome/Edge → "Install app", Safari → "Add to Dock".
 *
 *   node tools/launcher.js [--port 8080] [--no-open]
 */

import { spawn } from 'node:child_process';
import path from 'node:path';
import net from 'node:net';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT = path.resolve(__dirname, '..');

const argv = process.argv.slice(2);
const noOpen = argv.includes('--no-open');
const portArgIndex = argv.findIndex((a) => a === '--port' || a === '-p');
const requestedPort = portArgIndex >= 0 ? Number(argv[portArgIndex + 1]) : 8080;

function isFree(port) {
  return new Promise((resolve) => {
    const tester = net.createServer();
    tester.once('error', () => resolve(false));
    tester.once('listening', () => tester.close(() => resolve(true)));
    tester.listen(port, '127.0.0.1');
  });
}

async function pickPort(start) {
  for (let port = start; port < start + 40; port++) {
    if (await isFree(port)) return port;
  }
  throw new Error('No free port found');
}

function openBrowser(url) {
  const platform = process.platform;
  let cmd;
  let args;
  if (platform === 'darwin') { cmd = 'open'; args = [url]; }
  else if (platform === 'win32') { cmd = 'cmd'; args = ['/c', 'start', '', url]; }
  else { cmd = 'xdg-open'; args = [url]; }
  try {
    spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
  } catch {
    console.log(`Open this URL in your browser: ${url}`);
  }
}

const port = await pickPort(requestedPort);
const url = `http://localhost:${port}/web/`;

const server = spawn(process.execPath, [path.join(PROJECT, 'server', 'server.js'), '--port', String(port)], {
  cwd: PROJECT,
  stdio: ['pipe', 'inherit', 'inherit'],
  env: { ...process.env, MAHJONG_LAUNCHER: '1' },
});

server.on('exit', (code) => {
  if (code !== 0 && code !== null) console.error(`Server exited with code ${code}`);
  process.exit(code ?? 0);
});

// Heartbeat: keeps the child's stdin open. If this launcher goes away for any
// reason — Ctrl+C, closed terminal, kill — the pipe closes and the server
// shuts itself down instead of lingering as an orphan on the port.
const heartbeat = setInterval(() => {
  try { server.stdin.write('.'); } catch { /* child already gone */ }
}, 1000);
if (heartbeat.unref) heartbeat.unref();

let stopping = false;
function stop(reason, signal) {
  if (stopping) return;
  stopping = true;
  clearInterval(heartbeat);
  try { server.stdin.end(); } catch { /* already closed */ }
  try { server.kill(signal ?? 'SIGINT'); } catch { /* already gone */ }
  // never hang waiting for the child
  setTimeout(() => process.exit(0), 1500).unref?.();
}

process.on('SIGINT', () => stop('Ctrl+C', 'SIGINT'));
process.on('SIGTERM', () => stop('terminated', 'SIGTERM'));
process.on('SIGHUP', () => stop('terminal closed', 'SIGHUP'));
process.on('exit', () => {
  clearInterval(heartbeat);
  try { server.kill('SIGKILL'); } catch { /* already gone */ }
});

setTimeout(() => {
  if (!noOpen) openBrowser(url);
}, 700);
