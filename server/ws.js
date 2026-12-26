/**
 * Ultimate Mahjong — a small, dependency-free WebSocket server (RFC 6455).
 *
 * Only what a turn-based game needs: text frames, ping/pong, close, and
 * backpressure-free sending. Errors on one socket never take down the server.
 */

import { createHash } from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function acceptKey(key) {
  return createHash('sha1').update(key + GUID).digest('base64');
}

/** Encode a server → client text frame (unmasked). */
function encodeText(text) {
  const payload = Buffer.from(text, 'utf8');
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x81;
    header[1] = 127;
    header.writeUInt32BE(0, 2);
    header.writeUInt32BE(len, 6);
  }
  return Buffer.concat([header, payload]);
}

function encodeClose(code = 1000) {
  const buf = Buffer.alloc(4);
  buf[0] = 0x88;
  buf[1] = 2;
  buf.writeUInt16BE(code, 2);
  return buf;
}

class Connection {
  constructor(socket, req) {
    this.socket = socket;
    this.req = req;
    this.buffer = Buffer.alloc(0);
    this.open = true;
    this.handlers = { message: [], close: [] };
    this.fragments = [];
    this.fragmentOpcode = null;

    socket.on('data', (chunk) => this.onData(chunk));
    socket.on('error', () => this.destroy());
    socket.on('close', () => this.destroy());
    socket.setNoDelay?.(true);
  }

  on(event, fn) {
    if (this.handlers[event]) this.handlers[event].push(fn);
    return this;
  }

  emit(event, ...args) {
    for (const fn of this.handlers[event] ?? []) {
      try { fn(...args); } catch (err) { console.error('[ws] handler error', err); }
    }
  }

  send(data) {
    if (!this.open) return;
    const text = typeof data === 'string' ? data : JSON.stringify(data);
    try {
      this.socket.write(encodeText(text));
    } catch {
      this.destroy();
    }
  }

  close(code = 1000) {
    if (!this.open) return;
    this.open = false;
    try { this.socket.write(encodeClose(code)); } catch { /* ignore */ }
    try { this.socket.end(); } catch { /* ignore */ }
    this.emit('close');
  }

  destroy() {
    if (!this.open) return;
    this.open = false;
    try { this.socket.destroy(); } catch { /* ignore */ }
    this.emit('close');
  }

  onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    // cap: a malicious or broken client must not exhaust memory
    if (this.buffer.length > 4 * 1024 * 1024) { this.close(1009); return; }

    for (;;) {
      const buf = this.buffer;
      if (buf.length < 2) return;
      const fin = (buf[0] & 0x80) !== 0;
      const opcode = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f;
      let offset = 2;

      if (len === 126) {
        if (buf.length < offset + 2) return;
        len = buf.readUInt16BE(offset);
        offset += 2;
      } else if (len === 127) {
        if (buf.length < offset + 8) return;
        const high = buf.readUInt32BE(offset);
        const low = buf.readUInt32BE(offset + 4);
        len = high * 4294967296 + low;
        offset += 8;
      }
      if (len > 4 * 1024 * 1024) { this.close(1009); return; }

      let mask = null;
      if (masked) {
        if (buf.length < offset + 4) return;
        mask = buf.subarray(offset, offset + 4);
        offset += 4;
      }
      if (buf.length < offset + len) return;

      const payload = buf.subarray(offset, offset + len);
      const data = masked ? unmask(payload, mask) : payload;
      this.buffer = buf.subarray(offset + len);

      if (opcode === 0x8) { // close
        this.close(1000);
        return;
      }
      if (opcode === 0x9) { // ping → pong
        this.writeFrame(0xA, data);
        continue;
      }
      if (opcode === 0xA) continue; // pong

      if (opcode === 0x1 || opcode === 0x2) {
        if (fin) this.emit('message', data.toString('utf8'), opcode);
        else { this.fragments = [data]; this.fragmentOpcode = opcode; }
      } else if (opcode === 0x0) {
        this.fragments.push(data);
        if (fin) {
          const full = Buffer.concat(this.fragments);
          this.fragments = [];
          this.emit('message', full.toString('utf8'), this.fragmentOpcode);
        }
      }
    }
  }

  writeFrame(opcode, payload) {
    if (!this.open) return;
    const len = payload.length;
    let header;
    if (len < 126) {
      header = Buffer.alloc(2);
      header[0] = 0x80 | opcode;
      header[1] = len;
    } else {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    }
    try { this.socket.write(Buffer.concat([header, payload])); } catch { this.destroy(); }
  }
}

function unmask(payload, mask) {
  const out = Buffer.allocUnsafe(payload.length);
  for (let i = 0; i < payload.length; i++) out[i] = payload[i] ^ mask[i & 3];
  return out;
}

/**
 * Attach a WebSocket upgrade handler to an existing http.Server.
 * @param {import('node:http').Server} server
 * @param {{onConnection: (conn: Connection) => void}} opts
 */
export function attachWebSocket(server, { onConnection }) {
  server.on('upgrade', (req, socket) => {
    const key = req.headers['sec-websocket-key'];
    const upgrade = String(req.headers.upgrade || '').toLowerCase();
    if (upgrade !== 'websocket' || !key) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }
    const headers = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${acceptKey(key)}`,
      '\r\n',
    ];
    socket.write(headers.join('\r\n'));
    const conn = new Connection(socket, req);
    onConnection(conn);
  });
}

export { Connection };
