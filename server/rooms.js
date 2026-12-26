/**
 * Ultimate Mahjong — room management for online play.
 *
 * The server is authoritative: it owns the `Game`, applies validated actions,
 * and pushes each player a redacted snapshot. AI seats fill empty chairs so a
 * room can start with one human, and the same engine drives them.
 */

import { Game, PHASES } from '../engine/game.js';
import { getRuleset } from '../engine/rulesets/index.js';
import { chooseAction, hintFor, visibleCounts } from '../engine/ai.js';
import { makeRng, hashSeed } from '../engine/rng.js';
import { TILE_TYPES } from '../engine/tiles.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const AI_NAMES = ['Aiko', 'Bram', 'Chen', 'Dara'];

function makeCode() {
  let code = '';
  for (let i = 0; i < 4; i++) code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
  return code;
}

export class Room {
  constructor(code, rulesetId) {
    this.code = code;
    this.rulesetId = rulesetId;
    this.ruleset = getRuleset(rulesetId);
    this.seatCount = this.ruleset.seats;
    this.seats = new Array(this.seatCount).fill(null); // { name, conn, isAI, connected }
    this.game = null;
    this.rng = makeRng(hashSeed(code));
    this.handNumber = 0;
    this.dealerSeat = 0;
    this.roundWind = 0;
    this.scores = new Array(this.seatCount).fill(0);
    this.aiTimer = null;
    this.started = false;
    this.readyNext = new Set();
    this.lastActivity = Date.now();
  }

  get hostSeat() {
    return this.seats.findIndex((s) => s && !s.isAI && s.connected);
  }

  humanSeats() {
    return this.seats.map((s, i) => (s && !s.isAI ? i : null)).filter((i) => i !== null);
  }

  connectedHumans() {
    return this.seats.filter((s) => s && !s.isAI && s.connected);
  }

  /**
   * Seat a human player. Someone returning under the same name gets their old
   * chair back; two people who merely share a name (everyone starts out as
   * "You") each get their own.
   */
  addPlayer(name, conn) {
    const mine = (s) => s && !s.isAI && s.joinName === name;
    let seat = this.seats.findIndex((s) => mine(s) && !s.connected);
    const free = this.seats.findIndex((s) => s === null);
    // no chair left: a dropped line may not have been noticed yet, so let the
    // same name take over its own chair
    if (seat < 0 && free < 0) seat = this.seats.findIndex(mine);
    if (seat >= 0) {
      this.seats[seat].conn = conn;
      this.seats[seat].connected = true;
      return seat;
    }
    if (free < 0) return -1;
    this.seats[free] = { name: this.shownName(name, free), joinName: name, conn, isAI: false, connected: true };
    return free;
  }

  /** The name the table sees: never "You", and never the same one twice. */
  shownName(name, seat) {
    if (name === 'You' || name === 'Player') return `Player ${seat + 1}`;
    const taken = (n) => this.seats.some((s) => s?.name === n);
    let shown = name;
    for (let n = 2; taken(shown); n++) shown = `${name} ${n}`;
    return shown;
  }

  /** Seats the computer plays: bots, and anyone who has dropped out for now. */
  isAuto(seat) {
    const s = this.seats[seat];
    return !!s && (s.isAI || !s.connected);
  }

  /**
   * A player's connection dropped. The chair is held so they can rejoin with
   * the same name.
   * @returns {{humansLeft:number}} how many humans are still connected
   */
  disconnect(seat) {
    const s = this.seats[seat];
    if (!s || s.isAI) return { humansLeft: this.connectedHumans().length };
    s.connected = false;
    s.conn = null;
    return { humansLeft: this.connectedHumans().length };
  }

  /** Fill empty chairs with AI and begin the match. */
  start() {
    if (this.started) return false;
    for (let i = 0; i < this.seatCount; i++) {
      if (!this.seats[i]) this.seats[i] = { name: AI_NAMES[i] ?? `Bot ${i}`, conn: null, isAI: true, connected: true };
    }
    this.started = true;
    this.newHand();
    return true;
  }

  newHand() {
    const players = this.seats.map((s, seat) => ({ name: s.name, isAI: s.isAI }));
    this.game = new Game({
      ruleset: this.ruleset,
      seed: (Date.now() ^ (this.handNumber * 7919)) >>> 0,
      players,
      dealerSeat: this.dealerSeat,
      roundWind: this.roundWind,
      scores: this.scores.slice(),
    });
    this.game.start();
    this.handNumber++;
    this.readyNext.clear();
    this.broadcast();
    this.pumpAi();
  }

  roomInfo() {
    return {
      code: this.code,
      rulesetId: this.rulesetId,
      rulesetName: this.ruleset.name,
      handNumber: this.handNumber,
      started: this.started,
      seats: this.seats.map((s, seat) => ({
        seat,
        name: s?.name ?? null,
        isAI: !!s?.isAI,
        connected: !!s?.connected,
      })),
    };
  }

  /** Send every connected human their own redacted view (or the lobby). */
  broadcast() {
    if (!this.game) {
      // not started yet: everyone just needs the up-to-date seat list
      this.lastActivity = Date.now();
      for (const seat of this.humanSeats()) {
        const s = this.seats[seat];
        s?.conn?.send({ t: 'lobby', room: this.roomInfo(), you: seat });
      }
      return;
    }
    for (const seat of this.humanSeats()) {
      const s = this.seats[seat];
      if (!s?.conn?.open) continue;
      s.conn.send({
        t: 'state',
        room: this.roomInfo(),
        snap: this.game.snapshot(seat),
        hint: this.hintForSeat(seat),
        you: seat,
      });
    }
  }

  /** Coaching payload for a seat, computed only when it is their decision. */
  hintForSeat(seat) {
    const g = this.game;
    if (!g) return null;
    const snapActions = g.actionsFor(seat);
    if (!snapActions.some((a) => a.type === 'discard')) return null;
    try {
      const hint = hintFor(g, seat);
      const hand = g.state.hands[seat];
      const seen = visibleCounts(g, seat);
      return {
        advice: hint.advice,
        why: hint.why,
        danger: hint.danger,
        remaining: seen.map((n) => Math.max(0, 4 - n)),
        best: hint.best ? { tile: hint.best.tile, shanten: hint.best.shanten, ukeire: hint.best.ukeire } : null,
        candidates: hint.candidates.slice(0, 5).map((c) => ({
          tile: c.tile, shanten: c.shanten, ukeire: c.ukeire, score: c.score,
        })),
        shanten: hint.best?.shanten ?? null,
        waits: hint.best?.waits ?? [],
      };
    } catch {
      return null;
    }
  }

  /** Apply a validated player action. */
  applyAction(seat, action) {
    const g = this.game;
    if (!g) return { error: 'not started' };
    if (g.state.phase === PHASES.ENDED) return { error: 'hand is over' };
    const legal = g.actionsFor(seat);
    const ok = legal.some((l) => l.type === action.type
      && (l.tile ?? null) === (action.tile ?? null)
      && (l.concealed ?? false) === (action.concealed ?? false)
      && (l.suit ?? null) === (action.suit ?? null));
    if (!ok) {
      // a bare `pass` may arrive when the seat has no options left
      if (!(action.type === 'pass' && legal.length === 0)) {
        return { error: 'illegal action' };
      }
    }
    try {
      g.act(seat, action);
    } catch (err) {
      return { error: err.message };
    }
    this.lastActivity = Date.now();
    this.broadcast();
    this.pumpAi();
    return {};
  }

  /** Let AI seats act, one step at a time, with a visible delay. */
  pumpAi() {
    clearTimeout(this.aiTimer);
    const g = this.game;
    // with nobody watching the table simply waits
    if (!g || g.state.phase === PHASES.ENDED || !this.connectedHumans().length) return;
    const pending = g.currentSeats();
    const aiSeat = pending.find((s) => this.isAuto(s));
    if (aiSeat == null) return;
    this.aiTimer = setTimeout(() => {
      const cur = this.game?.currentSeats() ?? [];
      const seat = cur.find((s) => this.isAuto(s));
      if (seat == null) return;
      const action = chooseAction(this.game, seat, { level: 'normal', rng: this.rng });
      const fallback = this.game.actionsFor(seat)[0];
      const chosen = action ?? fallback;
      if (!chosen) return;
      try {
        this.game.act(seat, chosen);
      } catch {
        if (fallback) { try { this.game.act(seat, fallback); } catch { /* give up this step */ } }
      }
      this.broadcast();
      this.pumpAi();
    }, g.state.phase === PHASES.CLAIMS ? 420 : 700);
  }

  /** A player is done reading the result; advance when everyone is ready. */
  markReady(seat) {
    if (this.game?.state.phase !== PHASES.ENDED) return { advanced: false, ready: [...this.readyNext] };
    if (seat != null) this.readyNext.add(seat);
    // nobody waits for a player who has left
    const waitingFor = this.humanSeats().filter((s) => this.seats[s].connected);
    if (waitingFor.length && waitingFor.every((s) => this.readyNext.has(s))) {
      this.nextHand();
      return { advanced: true };
    }
    return { advanced: false, ready: [...this.readyNext] };
  }

  nextHand() {
    const res = this.game?.state.result;
    const dealerWon = res?.type === 'win' && res.winners?.includes(this.dealerSeat);
    if (!dealerWon) {
      this.dealerSeat = (this.dealerSeat + 1) % this.seatCount;
      if (this.dealerSeat === 0) this.roundWind = (this.roundWind + 1) % 4;
    }
    this.scores = this.game ? this.game.players.map((p) => p.score) : this.scores;
    this.newHand();
  }

  destroy() {
    clearTimeout(this.aiTimer);
  }
}

export class RoomHub {
  constructor() {
    this.rooms = new Map();
    this.connections = new Map(); // conn -> { room, seat }
  }

  createRoom(rulesetId) {
    let code = makeCode();
    while (this.rooms.has(code)) code = makeCode();
    const room = new Room(code, rulesetId);
    this.rooms.set(code, room);
    return room;
  }

  getRoom(code) {
    return this.rooms.get(String(code || '').toUpperCase());
  }

  /** Handle one client connection. */
  handleConnection(conn) {
    let joined = null;

    conn.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (!msg || typeof msg.t !== 'string') return;

      try {
        if (msg.t === 'join') {
          const name = String(msg.name || 'Player').slice(0, 24) || 'Player';
          let room = msg.room ? this.getRoom(msg.room) : null;
          let created = false;
          if (!room) {
            if (msg.room) { conn.send({ t: 'error', message: 'Room not found' }); return; }
            room = this.createRoom(msg.rulesetId || 'hongkong');
            created = true;
          }
          const seat = room.addPlayer(name, conn);
          if (seat < 0) { conn.send({ t: 'error', message: 'Room is full' }); return; }
          joined = { room, seat };
          this.connections.set(conn, joined);
          conn.send({ t: 'joined', room: room.roomInfo(), you: seat, created });
          room.broadcast();
          room.pumpAi();
          return;
        }

        if (!joined) { conn.send({ t: 'error', message: 'join a room first' }); return; }
        const { room, seat } = joined;

        if (msg.t === 'start') {
          if (seat !== room.hostSeat) { conn.send({ t: 'error', message: 'only the host can start' }); return; }
          if (!room.start()) conn.send({ t: 'error', message: 'already started' });
          return;
        }
        if (msg.t === 'action') {
          const res = room.applyAction(seat, msg.action || {});
          if (res.error) conn.send({ t: 'error', message: res.error });
          return;
        }
        if (msg.t === 'next') {
          room.markReady(seat);
          room.broadcast();
          return;
        }
        if (msg.t === 'hint') {
          conn.send({ t: 'hint', hint: room.hintForSeat(seat) });
          return;
        }
        if (msg.t === 'chat') {
          const text = String(msg.text || '').slice(0, 200);
          for (const s of room.humanSeats()) {
            room.seats[s]?.conn?.send({ t: 'chat', from: room.seats[seat]?.name, text });
          }
          return;
        }
      } catch (err) {
        conn.send({ t: 'error', message: 'server error' });
        console.error('[room]', err);
      }
    });

    conn.on('close', () => {
      this.connections.delete(conn);
      if (!joined) return;
      const { room, seat } = joined;
      // this chair may already belong to the same player's newer connection
      if (room.seats[seat]?.conn !== conn) return;
      const { humansLeft } = room.disconnect(seat);
      // a room with no connected humans left is cleaned up
      if (humansLeft === 0 && !room.game) {
        room.destroy();
        this.rooms.delete(room.code);
      } else {
        room.broadcast();
        room.pumpAi();
        room.markReady(null);
      }
    });
  }
}
