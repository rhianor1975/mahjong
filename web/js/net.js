/**
 * Ultimate Mahjong — online client.
 *
 * Connects to the WebSocket room server, shows a lobby until the host starts,
 * and forwards snapshots into the app. All game logic stays on the server; this
 * module only moves messages.
 */

import { el, toast, openModal, confirmDialog, clear } from './ui.js';
import { getSettings } from './settings.js';

export function connect(app, { name, rulesetId, room }) {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const url = `${proto}://${location.host}/`;
  let ws;

  const online = {
    rulesetId,
    rulesetName: rulesetId,
    rulesetFamily: undefined,
    name,
    handNumber: 1,
    socket: null,
    sendAction(action) {
      ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ t: 'action', action }));
    },
    requestHint() {
      ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ t: 'hint' }));
    },
    sendReady() {
      ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ t: 'next' }));
    },
    sendStart() {
      ws?.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ t: 'start' }));
    },
    close() {
      try { ws?.close(); } catch { /* ignore */ }
    },
  };

  try {
    ws = new WebSocket(url);
  } catch (err) {
    toast('Could not reach the game server');
    return online;
  }
  online.socket = ws;

  ws.addEventListener('open', () => {
    ws.send(JSON.stringify({ t: 'join', name, rulesetId, room: room || null }));
  });

  ws.addEventListener('message', (event) => {
    let msg;
    try { msg = JSON.parse(event.data); } catch { return; }

    if (msg.t === 'joined') {
      online.rulesetId = msg.room.rulesetId;
      online.rulesetName = msg.room.rulesetName;
      online.handNumber = msg.room.handNumber ?? 1;
      online.you = msg.you;
      app.attachOnline(online);
      app.session.rulesetName = msg.room.rulesetName;
      app.renderTopbar();
      if (msg.created) toast(`Room ${msg.room.code} created — share this code`);
      showLobby(online, msg.room, msg.you);
      return;
    }

    if (msg.t === 'lobby') {
      online.rulesetName = msg.room.rulesetName;
      online.handNumber = msg.room.handNumber ?? 1;
      if (!app.online) {
        app.attachOnline(online);
        app.session.rulesetName = msg.room.rulesetName;
        app.renderTopbar();
      }
      showLobby(online, msg.room, msg.you);
      return;
    }

    if (msg.t === 'state') {
      hideLobby();
      online.rulesetName = msg.room.rulesetName;
      online.rulesetId = msg.room.rulesetId;
      app.session.rulesetName = msg.room.rulesetName;
      app.applyOnlineSnapshot(msg.snap, msg.hint, msg.room);
      return;
    }

    if (msg.t === 'hint') {
      app.onlineHint = msg.hint;
      app.render();
      return;
    }

    if (msg.t === 'error') {
      toast(msg.message);
      return;
    }

    if (msg.t === 'chat') {
      toast(`${msg.from}: ${msg.text}`);
    }
  });

  ws.addEventListener('close', () => {
    hideLobby();
    if (app.online === online) {
      toast('Disconnected from the room');
      app.detachOnline();
      app.showMenu();
    }
  });

  ws.addEventListener('error', () => {
    toast('Connection error');
  });

  return online;
}

/* ------------------------------------------------------------------ *
 * Lobby
 * ------------------------------------------------------------------ */

let lobbyEl = null;
let lobbyRoom = null;

function hideLobby() {
  lobbyEl?.remove();
  lobbyEl = null;
  lobbyRoom = null;
}

function showLobby(online, room, you) {
  lobbyRoom = room;
  if (!lobbyEl) {
    lobbyEl = el('div', { class: 'modal-backdrop' });
    document.body.append(lobbyEl);
  }
  clear(lobbyEl);

  const isHost = you === room.seats.findIndex((s) => !s.isAI && s.connected);
  const list = el('div', { style: { display: 'grid', gap: '6px', margin: '12px 0' } });
  for (const seat of room.seats) {
    const filled = seat.name != null;
    list.append(el('div', {
      class: 'ruleset-card',
      style: { cursor: 'default', display: 'flex', justifyContent: 'space-between', alignItems: 'center' },
    },
      el('span', { text: `${seat.seat + 1}. ${filled ? seat.name : 'empty'}` }),
      el('span', { class: 'fam', text: seat.seat === you ? 'you' : (seat.isAI ? 'bot' : (filled ? (seat.connected ? 'ready' : 'offline') : '')) })));
  }

  const modal = el('div', { class: 'modal', style: { width: 'min(92vw, 480px)' } },
    el('h2', { text: 'Room lobby' }),
    el('div', { class: 'sub', text: `${room.rulesetName} · share the code below` }),
    el('div', {
      style: {
        fontSize: '34px', fontWeight: '900', letterSpacing: '0.18em', textAlign: 'center',
        color: 'var(--accent)', padding: '10px', background: 'rgba(0,0,0,0.3)', borderRadius: '12px',
      },
      text: room.code,
    }),
    list,
    el('div', { class: 'row' },
      el('button', { class: 'btn', text: 'Leave', onclick: () => { hideLobby(); online.close(); } }),
      el('button', {
        class: 'btn btn-primary',
        text: isHost ? 'Start the game' : 'Waiting for the host…',
        disabled: !isHost,
        onclick: () => online.sendStart(),
      }),
    ),
  );

  lobbyEl.append(modal);
}

/** Re-render the lobby when the seat list changes. */
export function refreshLobby(room, you) {
  if (lobbyEl && lobbyRoom) showLobby({ }, room, you);
}

export { hideLobby };
