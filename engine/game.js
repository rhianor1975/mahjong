/**
 * Ultimate Mahjong — game engine.
 *
 * A `Game` drives one hand of a ruleset: wall construction, dealing, draws,
 * discards, claim resolution (chow/pong/kong/ron), kongs with replacement
 * draws, riichi, missing-suit declaration, blood-battle continuation and
 * scoring. It is ruleset-driven: every variant difference lives in the
 * ruleset object (see engine/rulesets/base.js).
 *
 * The engine is deterministic for a given seed and exposes:
 *   game.start()
 *   game.act(seat, action)       apply a validated action
 *   game.actionsFor(seat)        legal actions for a seat right now
 *   game.snapshot(seat)          redacted view for one seat (or null = spectator)
 *   game.currentSeats()          seats that must act right now
 */

import {
  TILE_TYPES, BONUS_FIRST, JOKER_FIRST, JOKER_COUNT,
  EXTRA_BONUS_GROUPS,
  isSuited, isHonor, rankOf, suitOf, codeOf, isBonus, isJoker,
  WIND_EAST,
} from './tiles.js';
import { makeRng, hashSeed } from './rng.js';
import { makeMeld, meldSize, meldTiles, chowOptions, canChowWith } from './melds.js';
import { winningShape, decomposeStandard, waitsFor, shanten, waitShape } from './hand.js';

export const PHASES = {
  IDLE: 'idle',
  MISSING_SUIT: 'missingSuit', // Sichuan: choose your void suit
  DRAW: 'draw',
  DISCARD: 'discard',
  CLAIMS: 'claims',
  ENDED: 'ended',
};

const SEAT_WINDS = [27, 28, 29, 30]; // E S W N



export class Game {
  /**
   * @param {object} opts
   * @param {object} opts.ruleset           ruleset object (see rulesets/)
   * @param {number} [opts.seed]
   * @param {Array}  [opts.players]         [{ name, isAI }] length == ruleset.seats
   * @param {number} [opts.dealerSeat]
   * @param {number} [opts.roundWind]       0..3 → E S W N
   * @param {Array}  [opts.scores]          starting scores
   */
  constructor(opts) {
    const {
      ruleset, seed = 1, players, dealerSeat = 0, roundWind = 0, scores = null,
    } = opts;
    if (!ruleset) throw new Error('Game needs a ruleset');
    this.ruleset = ruleset;
    this.rules = ruleset.rules;
    this.seed = typeof seed === 'string' ? hashSeed(seed) : seed;

    const seatCount = ruleset.seats;
    this.seatCount = seatCount;
    this.dealerSeat = dealerSeat % seatCount;
    this.roundWind = SEAT_WINDS[roundWind % 4];

    this.players = [];
    for (let s = 0; s < seatCount; s++) {
      const p = players?.[s] ?? {};
      this.players.push({
        seat: s,
        name: p.name ?? `Player ${s + 1}`,
        isAI: !!p.isAI,
        wind: SEAT_WINDS[(s - this.dealerSeat + 4) % 4],
        isDealer: s === this.dealerSeat,
        score: scores?.[s] ?? 0,
        out: false,
      });
    }

    this.state = {
      phase: PHASES.IDLE,
      turn: this.dealerSeat,
      wall: [],
      deadWall: [],
      doraIndicators: [],
      hands: [],
      discards: [],
      bonusRevealed: [],
      lastDiscard: null,
      pending: null,
      kanCount: 0,
      turnNumber: 0,
      isFirstGoAround: true,
      result: null,
      log: [],
      rules: {}, // variant scratch space
    };
  }

  /* ------------------------------------------------------------------ *
   * Setup
   * ------------------------------------------------------------------ */

  buildTilePool() {
    const ts = this.ruleset.tileSet;
    const omit = new Set(ts.omit ?? []);
    const pool = [];
    const copies = ts.copies ?? 4;
    for (const suit of ts.suits ?? [0, 1, 2]) {
      for (let r = 0; r < 9; r++) {
        const t = suit * 9 + r;
        if (omit.has(t)) continue;
        for (let c = 0; c < copies; c++) pool.push(t);
      }
    }
    if (ts.honors !== false) {
      for (let t = 27; t < 34; t++) {
        if (omit.has(t)) continue;
        for (let c = 0; c < copies; c++) pool.push(t);
      }
    }
    for (let i = 0; i < (ts.flowers ?? 0); i++) pool.push(BONUS_FIRST + i);
    for (let i = 0; i < (ts.jokers ?? 0); i++) pool.push(JOKER_FIRST + i);
    // regional bonus quartets (Malaysian Four Arts/Professions, Vietnamese
    // Four Emperors/Empresses)
    for (const group of ts.extras ?? []) {
      const spec = EXTRA_BONUS_GROUPS[group];
      if (!spec) continue;
      for (let i = 0; i < spec.kinds; i++) {
        for (let c = 0; c < spec.copies; c++) pool.push(spec.first + i);
      }
    }
    return pool;
  }

  start() {
    const rng = makeRng(this.seed);
    const st = this.state;
    st.wall = rng.shuffle(this.buildTilePool());
    st.discards = this.players.map(() => []);
    st.hands = this.players.map(() => ({
      concealed: new Array(TILE_TYPES).fill(0),
      jokers: 0,
      melds: [],
      bonus: [],
      riichi: false,
      ippatsu: false,
      doubleRiichi: false,
      temporaryFuriten: false,
      permanentFuriten: false,
    }));
    st.kanCount = 0;
    st.turnNumber = 0;
    st.bonusRevealed = [];
    st.result = null;
    st.pending = null;
    st.lastDiscard = null;

    // Dead wall (riichi): the last 14 tiles are never drawn normally.
    const dead = this.rules.deadWall || 0;
    st.deadWall = dead ? st.wall.splice(st.wall.length - dead) : [];
    st.doraIndicators = dead ? [st.deadWall[0]] : [];

    // Deal: dealer receives handSize+1, others handSize.
    const handSize = this.ruleset.handSize;
    for (let round = 0; round < handSize; round++) {
      for (let s = 0; s < this.seatCount; s++) {
        const order = (this.dealerSeat + s) % this.seatCount;
        this._drawInto(order, false);
      }
    }
    // dealer's extra tile
    this._drawInto(this.dealerSeat, false);

    this.ruleset.setupHand?.(this);

    if (this.rules.missingSuit) {
      st.phase = PHASES.MISSING_SUIT;
      st.turn = this.dealerSeat;
    } else {
      st.phase = PHASES.DISCARD;
      st.turn = this.dealerSeat;
    }
    this._changed();
    return this;
  }

  /**
   * Draw one usable tile for `seat` from the live wall.
   * Flowers/seasons are set aside and replaced (when the ruleset says so);
   * jokers go to the joker pool. Returns the tile, or null if the wall ran dry.
   */
  _drawInto(seat, announce = true) {
    const st = this.state;
    const hand = st.hands[seat];
    let guard = 0;
    while (st.wall.length && guard++ < 32) {
      const tile = st.wall.pop();
      if (isBonus(tile)) {
        hand.bonus.push(tile);
        st.bonusRevealed.push({ seat, tile });
        if (this.rules.flowerReplacement) continue; // take a replacement
        return tile;
      }
      if (isJoker(tile)) { hand.jokers++; return tile; }
      hand.concealed[tile]++;
      return tile;
    }
    return null;
  }

  /* ------------------------------------------------------------------ *
   * Queries
   * ------------------------------------------------------------------ */

  isActive(seat) {
    return !this.players[seat].out;
  }

  activeSeats() {
    return this.players.filter((p) => !p.out).map((p) => p.seat);
  }

  /** Seats that must act right now. */
  currentSeats() {
    const st = this.state;
    if (st.phase === PHASES.MISSING_SUIT) return [st.turn];
    if (st.phase === PHASES.CLAIMS) {
      return st.pending.seats.filter((s) => !st.pending.responses[s]);
    }
    if (st.phase === PHASES.DISCARD || st.phase === PHASES.DRAW) return [st.turn];
    return [];
  }

  concealedOf(seat) {
    return this.state.hands[seat].concealed;
  }

  /** Tile count of the concealed hand (excluding melds and bonus tiles). */
  concealedCount(seat) {
    const h = this.state.hands[seat];
    return h.concealed.reduce((a, b) => a + b, 0) + h.jokers;
  }

  nextSeat(seat) {
    let s = seat;
    for (let i = 0; i < this.seatCount; i++) {
      s = (s + 1) % this.seatCount;
      if (!this.players[s].out) return s;
    }
    return seat;
  }

  /** Seat to the left of `seat` (the only one who may chow from it). */
  leftOf(seat) {
    return this.nextSeat(seat);
  }

  /** Options for the hand-analysis helpers, derived from this ruleset. */
  _handOpts(hand) {
    return {
      meldCount: hand.melds.length,
      jokers: hand.jokers ?? 0,
      allowSevenPairs: this.rules.winForms.includes('sevenPairs'),
      allowThirteenOrphans: this.rules.winForms.includes('thirteenOrphans'),
      legalTiles: this.legalTileTypes(),
      setsTotal: this.ruleset.setsTotal ?? 4,
    };
  }

  /**
   * Is this seat one tile from a win?
   *
   * Called both on a 13-tile hand (draw-time / noten penalty) and on a 14-tile
   * hand at the discard decision — where tenpai means "some discard leaves the
   * hand tenpai". Getting this wrong silently disables riichi, because the
   * riichi action is gated on it.
   */
  isTenpai(seat) {
    const h = this.state.hands[seat];
    const opts = this._handOpts(h);
    const need = this.ruleset.handSize;
    const total = this.concealedCount(seat);
    const concealedTotal = h.concealed.reduce((a, b) => a + b, 0);

    if (total === need) {
      // 13-tile hand: the waits are whatever completes it
      return waitsFor(h.concealed, opts).length > 0;
    }

    if (total === need + 1) {
      // 14-tile hand: can we shed a tile and stay tenpai?
      const counts = h.concealed.slice();
      for (let t = 0; t < TILE_TYPES; t++) {
        if (counts[t] === 0) continue;
        counts[t]--;
        const ok = waitsFor(counts, opts).length > 0;
        counts[t]++;
        if (ok) return true;
      }
      // discarding a joker leaves the concrete tiles untouched
      if (h.jokers > 0 && concealedTotal === need) {
        return waitsFor(h.concealed, opts).length > 0;
      }
      return false;
    }

    return false;
  }

  /**
   * Does declaring a concealed kong of `tile` leave the waits untouched?
   * Riichi only permits an ankan that keeps the same wait set:
   *   before — the waits after discarding one copy of the tile (13-tile hand)
   *   after  — the waits once the four copies become a meld
   * Comparing on the 14-tile hand would be meaningless (it never has waits).
   */
  kanPreservesWait(seat, tile) {
    const h = this.state.hands[seat];
    const opts = this._handOpts(h);
    if (h.concealed[tile] !== 4) return false;

    const asDiscard = h.concealed.slice();
    asDiscard[tile]--;
    const before = waitsFor(asDiscard, opts);

    const asKong = h.concealed.slice();
    asKong[tile] -= 4;
    const after = waitsFor(asKong, { ...opts, meldCount: opts.meldCount + 1 });

    // both empty means the kong would leave a dead hand: refuse it
    if (!before.length || !after.length) return false;
    if (before.length !== after.length) return false;
    const a = before.slice().sort((x, y) => x - y);
    const b = after.slice().sort((x, y) => x - y);
    return a.every((v, i) => v === b[i]);
  }

  /** Would discarding `tile` keep this seat in tenpai? (riichi legality) */
  keepsTenpaiAfter(seat, tile) {
    const h = this.state.hands[seat];
    const opts = this._handOpts(h);
    const counts = h.concealed.slice();
    if (isJoker(tile)) {
      return h.jokers > 0 && waitsFor(counts, opts).length > 0;
    }
    if (counts[tile] < 1) return false;
    counts[tile]--;
    return waitsFor(counts, opts).length > 0;
  }

  /**
   * Furiten (振り聴): a player may not claim a win on a discard when
   *   - one of their own winning tiles is already in their river (permanent), or
   *   - they passed on a winning tile earlier in the same go-around (temporary),
   *   - or they are in riichi and did either (permanent).
   * Self-draw wins are never affected.
   */
  isFuriten(seat) {
    if (!this.rules.furiten) return false;
    const hand = this.state.hands[seat];
    if (hand.permanentFuriten || hand.temporaryFuriten) return true;
    const waits = waitsFor(hand.concealed, this._handOpts(hand));
    if (!waits.length) return false;
    return this.state.discards[seat].some((d) => waits.includes(d.tile));
  }

  legalTileTypes() {
    const ts = this.ruleset.tileSet;
    const omit = new Set(ts.omit ?? []);
    const out = [];
    for (const suit of ts.suits ?? [0, 1, 2]) {
      for (let r = 0; r < 9; r++) {
        const t = suit * 9 + r;
        if (!omit.has(t)) out.push(t);
      }
    }
    if (ts.honors !== false) for (let t = 27; t < 34; t++) if (!omit.has(t)) out.push(t);
    return out;
  }

  /* ------------------------------------------------------------------ *
   * Legal actions
   * ------------------------------------------------------------------ */

  /**
   * @param {number} seat
   * @returns {Array<object>} action descriptors
   */
  actionsFor(seat) {
    const st = this.state;
    const out = [];
    if (!this.isActive(seat)) return out;

    if (st.phase === PHASES.MISSING_SUIT) {
      if (seat !== st.turn) return out;
      return (this.ruleset.tileSet.suits ?? [0, 1, 2]).map((suit) => ({
        type: 'missingSuit', suit,
      }));
    }

    if (st.phase === PHASES.CLAIMS && st.pending?.seats.includes(seat)) {
      const options = st.pending.options[seat] ?? [];
      const wins = options.filter((o) => o.type === 'ron');
      // some rulesets forbid declining a win
      if (this.rules.mustHu && wins.length) return wins;
      out.push({ type: 'pass' });
      for (const o of options) out.push(o);
      return out;
    }

    if (st.phase !== PHASES.DISCARD || seat !== st.turn) return out;

    const hand = st.hands[seat];
    const tiles = [];
    for (let t = 0; t < TILE_TYPES; t++) {
      for (let i = 0; i < hand.concealed[t]; i++) tiles.push(t);
    }
    for (let i = 0; i < hand.jokers; i++) tiles.push(JOKER_FIRST);

    for (const t of tiles) out.push({ type: 'discard', tile: t });

    // self-drawn win
    const win = this._hasDrawn() ? this.evaluateWin(seat, null, { isTsumo: true }) : null;
    if (win?.valid) out.push({ type: 'tsumo' });

    // concealed kong
    if (this.rules.concealedKong && this._canReplace()) {
      for (let t = 0; t < TILE_TYPES; t++) {
        if (hand.concealed[t] !== 4) continue;
        // A riichi concealed kong is only legal when it does not change the wait.
        if (hand.riichi && !this.kanPreservesWait(seat, t)) continue;
        out.push({ type: 'kan', tile: t, concealed: true });
      }
    }
    // added kong (kong onto an existing pong)
    if (this.rules.addedKong && this._canReplace()) {
      for (const meld of hand.melds) {
        if (meld.kind === 'pong' && !meld.concealed && hand.concealed[meld.tile] >= 1) {
          out.push({ type: 'kan', tile: meld.tile, added: true });
        }
      }
    }

    // riichi
    if (this.rules.riichi && !hand.riichi && this._closed(seat) && this.state.wall.length >= 4) {
      if (this.isTenpai(seat)) out.push({ type: 'riichi' });
    }

    // A riichi hand is locked: only discards that keep tenpai are legal.
    // The fallback guarantees a seat always has some legal discard, so a rules
    // edge case can never deadlock the table.
    if (this.rules.riichi && hand.riichi) {
      const hadDiscards = out.filter((a) => a.type === 'discard');
      if (hadDiscards.length) {
        const kept = out.filter((a) => a.type !== 'discard' || this.keepsTenpaiAfter(seat, a.tile));
        if (kept.some((a) => a.type === 'discard')) {
          out.length = 0;
          out.push(...kept);
        }
      }
    }

    // 喰い替え: you may not throw back the tile type you just claimed.
    if (this.rules.kuikaeForbidden && st.rules.claimedTile != null) {
      const blocked = st.rules.claimedTile;
      const kept = out.filter((a) => a.type !== 'discard' || a.tile !== blocked);
      out.length = 0;
      out.push(...kept);
    }

    // a player holding a void-suit tile must discard it first (Sichuan)
    if (st.rules.missingSuit != null) {
      const voidSuit = st.rules.missingSuit[seat];
      const forced = out.filter((a) => a.type === 'discard' && suitOf(a.tile) === voidSuit);
      if (forced.length) return forced;
    }

    return out;
  }

  /**
   * A self-drawn win needs a drawn tile. After a pong or chow the player holds
   * a claimed tile instead and must discard; a kong brings a replacement tile,
   * which does count as drawn.
   */
  _hasDrawn() {
    const st = this.state;
    return !st._claimed || st.rules.lastDrawn != null;
  }

  _closed(seat) {
    const h = this.state.hands[seat];
    return h.melds.every((m) => m.concealed);
  }

  /* ------------------------------------------------------------------ *
   * Win evaluation
   * ------------------------------------------------------------------ */

  /**
   * Evaluate a prospective win.
   * @param {number} seat
   * @param {number|null} extraTile tile claimed from a discard (or kong), else null
   * @param {object} opts { isTsumo, isRobKong, isLastTile }
   */
  evaluateWin(seat, extraTile, opts = {}) {
    const { isTsumo = false, isRobKong = false } = opts;
    const st = this.state;
    const hand = st.hands[seat];
    const concealed = hand.concealed.slice();
    let jokers = hand.jokers;
    if (extraTile != null && extraTile >= 0) {
      if (isJoker(extraTile)) jokers++;
      else concealed[extraTile]++;
    }
    const winTile = extraTile ?? this.state.rules.lastDrawn ?? extraTile;
    const player = this.players[seat];

    const ctx = {
      concealed,
      melds: hand.melds,
      jokers,
      winTile,
      isTsumo,
      isRobKong,
      isLastTile: st.wall.length === 0,
      isFirstTurn: st.isFirstGoAround,
      seat,
      seatWind: player.wind,
      roundWind: this.roundWind,
      dealer: player.isDealer,
      riichi: hand.riichi,
      doubleRiichi: hand.doubleRiichi,
      ippatsu: hand.ippatsu,
      doraIndicators: st.doraIndicators,
      kanCount: st.kanCount,
      ruleset: this.ruleset,
      state: st,
      game: this,
      winForms: this.rules.winForms,
      setsTotal: this.ruleset.setsTotal ?? 4,
      setAside: hand.bonus,
    };

    try {
      return this.ruleset.scoring.evaluate(ctx);
    } catch (err) {
      // A ruleset scorer must never crash the engine.
      return { valid: false, points: 0, breakdown: [], error: String(err?.message || err) };
    }
  }

  /* ------------------------------------------------------------------ *
   * Action dispatch
   * ------------------------------------------------------------------ */

  act(seat, action) {
    if (!action || !action.type) throw new Error('act() needs an action');
    const st = this.state;
    if (st.phase === PHASES.ENDED) throw new Error('hand is over');

    switch (action.type) {
      case 'missingSuit': return this._actMissingSuit(seat, action);
      case 'discard': return this._actDiscard(seat, action);
      case 'tsumo': return this._actTsumo(seat, action);
      case 'riichi': return this._actRiichi(seat, action);
      case 'kan': return this._actKan(seat, action);
      case 'pong': return this._actClaim(seat, action);
      case 'chow': return this._actClaim(seat, action);
      case 'kong': return this._actClaim(seat, action);
      case 'ron': return this._actClaim(seat, action);
      case 'pass': return this._actPass(seat, action);
      default: throw new Error(`Unknown action type: ${action.type}`);
    }
  }

  /**
   * Sichuan 定缺: each player names a suit they will play without. The tiles
   * are NOT shed here — the hand keeps its full size and the player is simply
   * forced to discard void-suit tiles first (see actionsFor).
   */
  _actMissingSuit(seat, action) {
    const st = this.state;
    if (st.phase !== PHASES.MISSING_SUIT || seat !== st.turn) throw new Error('not your turn to pick a suit');
    if (st.rules.missingSuit?.[seat] != null) throw new Error('suit already chosen');
    st.rules.missingSuit = st.rules.missingSuit ?? {};
    st.rules.missingSuit[seat] = action.suit;
    this.log({ type: 'missingSuit', seat, suit: action.suit });

    const declared = Object.keys(st.rules.missingSuit).length;
    if (declared >= this.seatCount) {
      // everyone has declared: the dealer discards first
      st.phase = PHASES.DISCARD;
      st.turn = this.dealerSeat;
      st.rules.lastDrawn = null;
    } else {
      st.turn = this.nextSeat(seat);
    }
    this._changed();
    return this;
  }

  _actDiscard(seat, action) {
    const st = this.state;
    if (st.phase !== PHASES.DISCARD || seat !== st.turn) throw new Error('not your discard');
    const hand = st.hands[seat];
    const tile = action.tile;

    // A riichi hand may not break tenpai, and 喰い替え blocks throwing back the
    // tile just claimed. Clients see these filtered already; this guards the
    // engine against a hand-built action.
    if (this.rules.riichi && hand.riichi && !this.keepsTenpaiAfter(seat, tile)) {
      throw new Error('riichi: that discard would break tenpai');
    }
    if (this.rules.kuikaeForbidden && st.rules.claimedTile === tile) {
      throw new Error('kuikae: you may not discard the tile you just claimed');
    }

    if (tile === JOKER_FIRST || isJoker(tile)) {
      if (hand.jokers < 1) throw new Error('no joker to discard');
      hand.jokers--;
    } else {
      if (hand.concealed[tile] < 1) throw new Error(`no ${codeOf(tile)} in hand`);
      hand.concealed[tile]--;
    }

    const wasRiichi = hand.riichi;
    st.discards[seat].push({
      tile, from: seat, turn: st.turnNumber, riichi: wasRiichi, tsumogiri: false,
    });
    st.lastDiscard = { tile, from: seat, turn: st.turnNumber, riichi: wasRiichi };
    hand.ippatsu = false;
    st.rules.lastDrawn = null;
    st.rules.claimedTile = null; // the kuikae restriction lasts one discard
    st._claimed = null;        // and the claim has been answered

    this.log({ type: 'discard', seat, tile });

    if (this._openClaims('discard', tile, seat)) {
      this._changed();
      return this;
    }
    this._advanceToDraw();
    this._changed();
    return this;
  }

  _actTsumo(seat) {
    const st = this.state;
    if (st.phase !== PHASES.DISCARD || seat !== st.turn) throw new Error('cannot win now');
    if (!this._hasDrawn()) throw new Error('no tile drawn since the claim');
    const result = this.evaluateWin(seat, null, { isTsumo: true });
    if (!result?.valid) throw new Error('hand does not qualify');
    this._finishWin({
      winner: seat, from: null, isTsumo: true, tile: st.rules.lastDrawn ?? result.winTile ?? null, result,
    });
    return this;
  }

  _actRiichi(seat) {
    const st = this.state;
    const hand = st.hands[seat];
    if (!this.rules.riichi) throw new Error('riichi not allowed');
    if (hand.riichi) throw new Error('already riichi');
    if (!this.isTenpai(seat)) throw new Error('not tenpai');
    hand.riichi = true;
    hand.doubleRiichi = st.isFirstGoAround && st.discards[seat].length === 0;
    hand.ippatsu = true;
    this.log({ type: 'riichi', seat });
    st.pendingRiichi = seat;
    this._changed();
    return this;
  }

  _actKan(seat, action) {
    const st = this.state;
    if (st.phase !== PHASES.DISCARD || seat !== st.turn) throw new Error('cannot kan now');
    const hand = st.hands[seat];
    const tile = action.tile;

    if (action.concealed) {
      if (hand.concealed[tile] !== 4) throw new Error('need four of a kind');
      hand.concealed[tile] = 0;
      hand.melds.push(makeMeld('kong', tile, { concealed: true }));
    } else if (action.added) {
      const idx = hand.melds.findIndex((m) => m.kind === 'pong' && m.tile === tile);
      if (idx < 0) throw new Error('no pong to extend');
      if (hand.concealed[tile] < 1) throw new Error('no tile to add');
      hand.concealed[tile]--;
      const meld = hand.melds[idx];
      meld.kind = 'kong';
      meld.added = true;
    } else {
      throw new Error('bad kan request');
    }
    st.kanCount++;
    this.log({ type: 'kan', seat, tile, concealed: !!action.concealed, added: !!action.added });

    // reveal a new dora indicator
    if (this.rules.kanDora) {
      const idx = st.doraIndicators.length;
      if (st.deadWall[1 + idx - 1] != null && idx < 4) {
        st.doraIndicators.push(st.deadWall[idx]);
      }
    }

    // Rob-the-kong window: an added kong can be snatched before it completes.
    // The kong is provisional until the claim window closes.
    if (action.added && this.rules.robKong && this._openClaims('addedKong', tile, seat)) {
      this._changed();
      return this;
    }

    this._completeKong(seat);
    this._changed();
    return this;
  }

  /** A kong nobody robbed: take the replacement tile, or end the hand if only flowers were left. */
  _completeKong(seat) {
    const st = this.state;
    if (this._drawKanReplacement(seat) === null) { this._finishDraw({ reason: 'wallEmpty' }); return; }
    st.phase = PHASES.DISCARD;
    st.turn = seat;
  }

  /** An added kong that was robbed: put the meld back to a pong. */
  _revertAddedKong(seat, tile) {
    const hand = this.state.hands[seat];
    const meld = hand.melds.find((m) => m.kind === 'kong' && m.added && m.tile === tile);
    if (meld) { meld.kind = 'pong'; meld.added = false; }
  }

  /** Is there a tile left to replace the fourth tile of a kong? */
  _canReplace() {
    return this.state.deadWall.length > 9 || this.state.wall.length > 0;
  }

  _drawKanReplacement(seat) {
    const st = this.state;
    const hand = st.hands[seat];
    let guard = 0;
    while (guard++ < 32) {
      let tile = null;
      if (st.deadWall.length > 9) tile = st.deadWall.pop();
      else if (st.wall.length) tile = st.wall.pop();
      if (tile == null) return null;
      if (isBonus(tile)) {
        hand.bonus.push(tile);
        st.bonusRevealed.push({ seat, tile });
        continue;
      }
      if (isJoker(tile)) { hand.jokers++; st.rules.lastDrawn = tile; return tile; }
      hand.concealed[tile]++;
      st.rules.lastDrawn = tile;
      return tile;
    }
    return null;
  }

  _actPass(seat) {
    const st = this.state;
    if (st.phase !== PHASES.CLAIMS) throw new Error('nothing to pass');
    return this._recordClaim(seat, { type: 'pass' });
  }

  _actClaim(seat, action) {
    return this._recordClaim(seat, action);
  }

  _recordClaim(seat, action) {
    const st = this.state;
    if (st.phase !== PHASES.CLAIMS) throw new Error('no claim pending');
    const pending = st.pending;
    if (!pending.seats.includes(seat)) throw new Error('not your claim');
    if (pending.responses[seat]) throw new Error('already responded');

    const legal = pending.options[seat].some((o) => this._sameAction(o, action));
    if (action.type !== 'pass' && !legal) throw new Error(`illegal claim ${action.type}`);

    // Passing on a tile that would have won is 同巡振り聴: the seat is furiten
    // until its next draw (permanently, if it is in riichi).
    if (action.type === 'pass' && this.rules.furiten) {
      const couldHaveWon = pending.options[seat].some((o) => o.type === 'ron');
      if (couldHaveWon) {
        const hand = this.state.hands[seat];
        hand.temporaryFuriten = true;
        if (hand.riichi) hand.permanentFuriten = true;
        this.log({ type: 'furiten', seat });
      }
    }

    pending.responses[seat] = action;

    const outstanding = pending.seats.filter((s) => !pending.responses[s]);
    if (outstanding.length === 0) this._resolveClaims();
    else if (!this.rules.forcedClaims) {
      // nothing else to wait for: allow early resolution when everyone with a
      // claim has answered; seats without options were never queued
    }
    this._changed();
    return this;
  }

  _sameAction(a, b) {
    return a.type === b.type && (a.tile ?? null) === (b.tile ?? null)
      && (a.concealed ?? false) === (b.concealed ?? false);
  }

  /* ------------------------------------------------------------------ *
   * Claims
   * ------------------------------------------------------------------ */

  /**
   * Compute who may claim a tile and open the claim window.
   * @returns {boolean} true when at least one seat has an option
   */
  _openClaims(kind, tile, fromSeat) {
    const st = this.state;
    const options = {};
    const seats = [];

    for (let s = 0; s < this.seatCount; s++) {
      if (s === fromSeat) continue;
      const p = this.players[s];
      if (p.out) continue;
      const hand = st.hands[s];
      const list = [];

      if (kind === 'discard') {
        // ron
        const win = this.evaluateWin(s, tile, { isTsumo: false });
        if (win?.valid && this._mayWin(s)) list.push({ type: 'ron', tile });
        // A riichi hand is closed and frozen: no pong, kong or chow claims.
        const mayClaimMeld = !hand.riichi;
        // pong / kong
        if (mayClaimMeld && this.rules.pong && hand.concealed[tile] >= 2) list.push({ type: 'pong', tile });
        if (mayClaimMeld && this.rules.kong && hand.concealed[tile] >= 3 && this._canReplace()) list.push({ type: 'kong', tile });
        if (mayClaimMeld && this.rules.chow) {
          const isLeft = this.rules.chowFromLeftOnly ? s === this.leftOf(fromSeat) : true;
          if (isLeft && isSuited(tile)) {
            for (const lo of chowOptions(tile)) {
              const meld = makeMeld('chow', lo);
              if (canChowWith(hand.concealed, meld, tile)) list.push({ type: 'chow', tile: lo, claimed: tile });
            }
          }
        }
        // kuikae restriction: cannot claim with the same tile from a pong
      } else if (kind === 'addedKong') {
        const win = this.evaluateWin(s, tile, { isTsumo: false, isRobKong: true });
        if (win?.valid && this._mayWin(s)) list.push({ type: 'ron', tile });
      }

      if (list.length) { options[s] = list; seats.push(s); }
    }

    if (!seats.length) return false;

    st.pending = { kind, tile, from: fromSeat, options, seats, responses: {} };
    st.phase = PHASES.CLAIMS;
    return true;
  }

  _mayWin(seat) {
    if (this.isFuriten(seat)) return false;
    return true;
  }

  _resolveClaims() {
    const st = this.state;
    const pending = st.pending;
    st.pending = null;
    const fromSeat = pending.from;

    const responses = pending.seats
      .map((s) => ({ seat: s, action: pending.responses[s] }))
      .filter((r) => r.action && r.action.type !== 'pass');

    const orderFrom = (seat) => (seat - fromSeat + this.seatCount) % this.seatCount;

    // 1. wins
    const wins = responses.filter((r) => r.action.type === 'ron')
      .sort((a, b) => orderFrom(a.seat) - orderFrom(b.seat));
    if (wins.length) {
      const winners = this.rules.multipleRon ? wins : [wins[0]];
      this._resolveWinClaims(winners, pending);
      return;
    }

    // 2. kongs and pongs
    const heavy = responses.filter((r) => r.action.type === 'kong' || r.action.type === 'pong')
      .sort((a, b) => orderFrom(a.seat) - orderFrom(b.seat));
    if (heavy.length) {
      const pick = heavy[0];
      this._applyClaim(pick.seat, pick.action, pending);
      return;
    }

    // 3. chows (only the left neighbour can have offered one)
    const chows = responses.filter((r) => r.action.type === 'chow')
      .sort((a, b) => orderFrom(a.seat) - orderFrom(b.seat));
    if (chows.length) {
      this._applyClaim(chows[0].seat, chows[0].action, pending);
      return;
    }

    // nobody claimed
    if (pending.kind === 'addedKong') {
      this._completeKong(pending.from);
      return;
    }
    this._advanceToDraw();
  }

  _resolveWinClaims(winners, pending) {
    const st = this.state;
    if (pending.kind === 'addedKong') this._revertAddedKong(pending.from, pending.tile);
    const results = [];
    for (const w of winners) {
      const result = this.evaluateWin(w.seat, pending.tile, {
        isTsumo: false, isRobKong: pending.kind === 'addedKong',
      });
      results.push({ winner: w.seat, from: pending.from, tile: pending.tile, isTsumo: false, result });
    }
    this._finishWinMulti(results, pending);
  }

  _applyClaim(seat, action, pending) {
    const st = this.state;
    const hand = st.hands[seat];
    const tile = pending.tile;
    const fromSeat = pending.from;

    // remove the tile from the discarder's river (it is claimed)
    const river = st.discards[fromSeat];
    for (let i = river.length - 1; i >= 0; i--) {
      if (river[i].tile === tile && !river[i].claimed) {
        river[i].claimed = true;
        river[i].claimedBy = seat;
        break;
      }
    }

    if (action.type === 'pong') {
      hand.concealed[tile] -= 2;
      hand.melds.push(makeMeld('pong', tile, { from: fromSeat }));
    } else if (action.type === 'kong') {
      hand.concealed[tile] -= 3;
      hand.melds.push(makeMeld('kong', tile, { from: fromSeat }));
      st.kanCount++;
      if (this.rules.kanDora) {
        const idx = st.doraIndicators.length;
        if (st.deadWall[idx] != null && idx < 4) st.doraIndicators.push(st.deadWall[idx]);
      }
    } else if (action.type === 'chow') {
      const lo = action.tile;
      const need = [lo, lo + 1, lo + 2];
      for (const t of need) {
        if (t !== tile) hand.concealed[t]--;
      }
      hand.melds.push(makeMeld('chow', lo, { from: fromSeat }));
    }

    // claiming breaks ippatsu and closed-ness
    hand.ippatsu = false;
    this.log({ type: 'claim', seat, from: fromSeat, kind: action.type, tile });

    st.lastDiscard = null;
    st.turn = seat;
    st.phase = PHASES.DISCARD;
    st._claimed = { seat, tile, kind: action.type };

    if (action.type === 'kong') {
      if (this._drawKanReplacement(seat) === null) { this._finishDraw({ reason: 'wallEmpty' }); return; }
      // after a kong the player may also win on the replacement tile
      const win = this.evaluateWin(seat, null, { isTsumo: true });
      st.rules.kongReplacementWin = win?.valid ? true : false;
    }

    // the claimer discards next
    st.rules.claimBlockTile = this.rules.kuikaeForbidden ? tile : null;
    if (this.rules.kuikaeForbidden) st.rules.claimedTile = tile;
  }

  _advanceToDraw() {
    const st = this.state;
    const next = this.nextSeat(st.lastDiscard?.from ?? st.turn);
    st.turn = next;
    if (this.activeSeats().length <= 1) {
      this._finishDraw({ reason: 'onlyOneLeft' });
      return;
    }
    if (!st.wall.length) {
      this._finishDraw({ reason: 'wallEmpty' });
      return;
    }
    st.turnNumber++;
    if (st.turnNumber >= this.seatCount) st.isFirstGoAround = false;
    this._doDraw(next);
  }

  _doDraw(seat) {
    const st = this.state;
    const hand = st.hands[seat];
    const tile = this._drawInto(seat, false);
    if (tile === null) { this._finishDraw({ reason: 'wallEmpty' }); return; }
    st.rules.lastDrawn = tile;
    // ippatsu survives only until the player's next discard
    hand.ippatsu = hand.riichi && hand.ippatsu;
    // 同巡振り聴 clears when the player next draws
    hand.temporaryFuriten = false;
    st.phase = PHASES.DISCARD;
    st.turn = seat;
    this.log({ type: 'draw', seat, tile });
  }

  /* ------------------------------------------------------------------ *
   * End of hand
   * ------------------------------------------------------------------ */

  _withoutHands(result) {
    const strip = (list) => list?.map(({ hand, ...r }) => r);
    return { ...result, results: strip(result.results), history: strip(result.history) };
  }

  /** The winner's whole hand, winning tile included, for the end-of-hand report. */
  _shownHand({ winner, tile, isTsumo }) {
    const h = this.state.hands[winner];
    const concealed = h.concealed.slice();
    let jokers = h.jokers;
    if (!isTsumo && tile != null) {
      if (isJoker(tile)) jokers++;
      else concealed[tile]++;
    }
    return {
      concealed, jokers, tile, melds: h.melds.map((m) => ({ ...m })), bonus: h.bonus.slice(),
      setsTotal: this.ruleset.setsTotal ?? 4,
    };
  }

  _finishWinMulti(winList, pending) {
    const st = this.state;
    const results = [];
    for (const w of winList) {
      const settleCtx = {
        result: {
          winner: w.winner, from: w.from, isTsumo: w.isTsumo, points: w.result.points, fan: w.result.fan,
        },
        state: st, ruleset: this.ruleset, game: this,
      };
      const payments = this.ruleset.scoring.settle(settleCtx) ?? [];
      for (const p of payments) this.players[p.to].score += p.amount;
      for (const p of payments) {
        if (p.from === null || p.from === undefined) continue;
        this.players[p.from].score -= p.amount;
      }
      results.push({ ...w, payments });
    }

    st.result = {
      ...(st.result?.history ? { history: st.result.history } : {}),
      type: 'win',
      winners: results.map((r) => r.winner),
      results: results.map((r) => ({ ...r, hand: this._shownHand(r) })),
      tile: pending.tile,
      from: pending.from,
      isTsumo: false,
    };
    this.log({ type: 'win', results });

    if (this.rules.bloodBattle) {
      this._continueBloodBattle(results);
      return;
    }
    st.phase = PHASES.ENDED;
    this.ruleset.onHandEnd?.(this);
  }

  _finishWin(info) {
    const st = this.state;
    const settleCtx = {
      result: {
        winner: info.winner, from: info.from, isTsumo: info.isTsumo,
        points: info.result.points, fan: info.result.fan,
      },
      state: st, ruleset: this.ruleset, game: this,
    };
    const payments = this.ruleset.scoring.settle(settleCtx) ?? [];
    for (const p of payments) this.players[p.to].score += p.amount;
    for (const p of payments) {
      if (p.from === null || p.from === undefined) continue;
      this.players[p.from].score -= p.amount;
    }

    const entry = { ...info, payments };
    st.result = {
      ...(st.result?.history ? { history: st.result.history } : {}),
      type: 'win',
      winners: [info.winner],
      results: [{ ...entry, hand: this._shownHand(entry) }],
      tile: info.tile,
      from: info.from,
      isTsumo: info.isTsumo,
    };
    this.log({ type: 'win', results: [entry] });

    if (this.rules.bloodBattle) {
      this._continueBloodBattle([entry]);
      return;
    }
    st.phase = PHASES.ENDED;
    this.ruleset.onHandEnd?.(this);
    this._changed();
  }

  /** Sichuan blood battle: the winner leaves; play continues among the rest. */
  _continueBloodBattle(results) {
    const st = this.state;
    for (const r of results) {
      this.players[r.winner].out = true;
      st.hands[r.winner].out = true;
    }
    st.result.history = st.result.history ?? [];
    st.result.history.push(...st.result.results);
    const remaining = this.activeSeats();
    if (remaining.length <= 1) {
      st.phase = PHASES.ENDED;
      st.result.type = 'win';
      st.result.bloodBattleOver = true;
      this.ruleset.onHandEnd?.(this);
      this._changed();
      return;
    }
    // the next active seat draws
    st.turn = this.nextSeat(results[results.length - 1].winner);
    st.pending = null;
    if (!st.wall.length) {
      this._finishDraw({ reason: 'wallEmpty' });
      return;
    }
    st.phase = PHASES.DISCARD;
    this._doDraw(st.turn);
    this._changed();
  }

  _finishDraw(detail = {}) {
    const st = this.state;
    const tenpai = {};
    for (const p of this.players) {
      tenpai[p.seat] = !p.out && this.isTenpai(p.seat);
    }
    st.result = {
      ...(st.result?.history ? { history: st.result.history } : {}),
      type: 'draw',
      reason: detail.reason ?? 'wallEmpty',
      tenpai,
    };

    // noten penalty (riichi)
    if (this.ruleset.scoring.settleDraw) {
      const payments = this.ruleset.scoring.settleDraw({ state: st, ruleset: this.ruleset, game: this, tenpai }) ?? [];
      for (const p of payments) {
        this.players[p.to].score += p.amount;
        if (p.from != null) this.players[p.from].score -= p.amount;
      }
      st.result.payments = payments;
    }
    st.phase = PHASES.ENDED;
    this.ruleset.onHandEnd?.(this);
    this._changed();
  }

  /* ------------------------------------------------------------------ *
   * Logging & snapshots
   * ------------------------------------------------------------------ */

  log(entry) {
    this.state.log.push(entry);
    if (this.state.log.length > 500) this.state.log.splice(0, 100);
  }

  _changed() {
    this.state.version = (this.state.version ?? 0) + 1;
    for (const fn of this.listeners ?? []) fn(this);
  }

  onChange(fn) {
    this.listeners = this.listeners ?? [];
    this.listeners.push(fn);
    return () => { this.listeners = this.listeners.filter((f) => f !== fn); };
  }

  /** Public view of a meld for a client (never leaks hidden info). */
  _publicMeld(meld, ownerSeat, viewer) {
    const shown = meld.kind === 'kong' && meld.concealed && viewer !== ownerSeat;
    return {
      kind: meld.kind,
      tile: shown ? null : meld.tile,
      concealed: !!meld.concealed,
      added: !!meld.added,
      from: meld.from,
      redacted: shown,
    };
  }

  /**
   * Redacted snapshot for one seat (or null for a spectator).
   */
  snapshot(viewer = 0) {
    const st = this.state;
    const seat = viewer;

    const players = this.players.map((p) => {
      const h = st.hands[p.seat];
      return {
        seat: p.seat,
        name: p.name,
        isAI: p.isAI,
        wind: p.wind,
        isDealer: p.isDealer,
        score: p.score,
        out: p.out,
        riichi: h?.riichi ?? false,
        melds: h ? h.melds.map((m) => this._publicMeld(m, p.seat, seat)) : [],
        tileCount: h ? this.concealedCount(p.seat) : 0,
        bonusCount: h ? h.bonus.length : 0,
        bonus: h ? (p.seat === seat ? h.bonus.slice() : h.bonus.map(() => -1)) : [],
        hasRiichi: h?.riichi ?? false,
      };
    });

    let hand = null;
    if (seat != null && st.hands[seat]) {
      const h = st.hands[seat];
      hand = {
        concealed: h.concealed.slice(),
        jokers: h.jokers,
        melds: h.melds.map((m) => ({ ...m })),
        bonus: h.bonus.slice(),
        riichi: h.riichi,
        drawn: st.rules.lastDrawn ?? null,
      };
    }

    return {
      rulesetId: this.ruleset.id,
      phase: st.phase,
      turn: st.turn,
      viewer: seat,
      seatCount: this.seatCount,
      wallRemaining: st.wall.length + st.deadWall.length,
      liveWall: st.wall.length,
      deadWall: st.deadWall.length,
      doraIndicators: st.doraIndicators.slice(),
      players,
      hand,
      discards: st.discards.map((river) => river.map((d) => ({ ...d }))),
      lastDiscard: st.lastDiscard,
      bonusRevealed: st.bonusRevealed.slice(),
      roundWind: this.roundWind,
      kanCount: st.kanCount,
      turnNumber: st.turnNumber,
      pending: st.pending
        ? {
          kind: st.pending.kind,
          tile: st.pending.tile,
          from: st.pending.from,
          seats: st.pending.seats.slice(),
          options: seat != null ? Object.fromEntries(
            Object.entries(st.pending.options).map(([s, list]) => [s, s === String(seat) ? list : list.map((o) => ({ type: o.type }))]),
          ) : {},
          responded: Object.keys(st.pending.responses),
        }
        : null,
      actions: seat != null ? this.actionsFor(seat) : [],
      // in a blood battle play goes on after a win: keep that hand private till the end
      result: st.result && st.phase !== PHASES.ENDED ? this._withoutHands(st.result) : st.result,
      missingSuit: st.rules.missingSuit ?? null,
      version: st.version ?? 0,
      log: st.log.slice(-40),
    };
  }
  /* ------------------------------------------------------------------ *
   * Serialisation (save / resume)
   * ------------------------------------------------------------------ */

  /**
   * A complete, JSON-safe snapshot of the hand — everything needed to resume
   * it exactly, including the wall order, all hands, the claim window and the
   * per-variant scratch space.
   */
  toJSON() {
    return {
      format: 'ultimate-mahjong.game',
      version: 1,
      rulesetId: this.ruleset.id,
      seed: this.seed,
      dealerSeat: this.dealerSeat,
      roundWind: this.roundWind,
      seatCount: this.seatCount,
      players: this.players.map((p) => ({ ...p })),
      state: JSON.parse(JSON.stringify(this.state)),
    };
  }

  /**
   * Rebuild a game from `toJSON()` output.
   * @param {object} data
   * @param {object} ruleset the ruleset object (must match `data.rulesetId`)
   */
  static fromJSON(data, ruleset) {
    if (!data || data.format !== 'ultimate-mahjong.game') {
      throw new Error('not a saved Ultimate Mahjong game');
    }
    if (!ruleset) throw new Error('fromJSON needs the ruleset');
    if (ruleset.id !== data.rulesetId) {
      throw new Error(`ruleset mismatch: saved ${data.rulesetId}, got ${ruleset.id}`);
    }

    const game = new Game({
      ruleset,
      seed: data.seed,
      players: data.players.map((p) => ({ name: p.name, isAI: p.isAI })),
      dealerSeat: data.dealerSeat,
      // roundWind is stored as a tile type; convert back to the 0..3 index
      roundWind: Math.max(0, SEAT_WINDS.indexOf(data.roundWind)),
      scores: data.players.map((p) => p.score),
    });

    // players keep their exact identity (wind, dealer flag, score, out)
    game.players = data.players.map((p) => ({ ...p }));
    game.state = JSON.parse(JSON.stringify(data.state));
    // a resumed game is never listening to stale handlers
    game.listeners = [];
    return game;
  }
}

export function createGame(opts) {
  return new Game(opts);
}

export { winningShape, decomposeStandard, waitsFor, shanten, waitShape, isHonor, rankOf };
