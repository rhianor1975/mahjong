/**
 * Ultimate Mahjong — application controller.
 *
 * Owns the local game session (single-player vs AI and hotseat), drives the
 * table view, the coach, the tile counter, the move log, the privacy screen
 * and the end-of-hand dialogs.
 */

import { Game, PHASES } from '../../engine/game.js';
import { getRuleset, listRulesets } from '../../engine/rulesets/index.js';
import { chooseAction, visibleCounts } from '../../engine/ai.js';
import { makeRng } from '../../engine/rng.js';
import { TableView } from './table.js';
import { spokenName } from './tileart.js';
import { winningHandEl } from './winhand.js';
import { CoachPanel, TileCounter, MoveLog, hintPayload, describeLogEntry } from './coach.js';
import { CardPanel } from './card.js';
import { TurnTimer, HandClock } from './timer.js';
import { getSettings, setSetting, onSettingChange, aiDelay } from './settings.js';
import { sfx, unlockAudio } from './sound.js';
import { el, clear, toast, openModal, confirmDialog, fmtScore } from './ui.js';
import { saveGame } from './persistence.js';
import { showSettings } from './menu.js';

const CLAIM_WORD = { pong: 'pongs', chow: 'chows', kong: 'kongs', kan: 'declares a kong', ron: 'wins on', tsumo: 'wins by self-draw' };

/** A short, readable call-out for a meld so fast play cannot blur past it. */
function announceAction(game, seat, action) {
  const word = CLAIM_WORD[action.type];
  if (!word) return;
  const name = game?.players?.[seat]?.name ?? `Seat ${seat}`;
  const tile = action.tile != null && action.type !== 'chow' ? spokenName(action.tile) : null;
  toast(`${name} ${word}${tile ? ` ${tile}` : ''}`, 1800);
}

export class App {
  constructor() {
    this.menuRoot = document.getElementById('menu-root');
    this.tableRoot = document.getElementById('table-root');
    this.screenMenu = document.getElementById('screen-menu');
    this.screenGame = document.getElementById('screen-game');
    this.topbar = document.getElementById('topbar');

    // the table on the left; coach, card, counter, log and buttons beside it,
    // so nothing ever covers the tiles
    this.stage = el('div', { class: 'stage' });
    this.sideBody = el('div', { class: 'side-body' });
    this.sideHead = el('div', { class: 'side-head' });
    this.side = el('aside', { class: 'side' }, this.sideHead, this.sideBody, this.topbar);
    this.tableRoot.append(this.stage, this.side);

    this.table = new TableView(this.stage, {
      onAction: (action, meta) => this.handleAction(action, meta),
      getSettings: () => getSettings(),
    });
    this.coach = new CoachPanel(this.sideBody);
    this.cardPanel = new CardPanel(this.sideBody);
    this.counter = new TileCounter(this.sideBody);
    this.moveLog = new MoveLog(this.sideBody);
    this.turnTimer = new TurnTimer(this.stage);
    this.sideTitle = el('div', { class: 'side-title' });
    this.sideHead.append(this.sideTitle);
    this.handClock = new HandClock(this.sideHead);

    this.session = null;
    this.game = null;
    this.viewSeat = 0;
    this.revealedSeat = 0;
    this.aiTimer = null;
    this.privacyEl = null;
    this.hintCache = null;
    this.online = null;
    this.firstGameTipsShown = false;

    onSettingChange((key) => {
      if (!this.screenGame.classList.contains('active') || (!this.game && !this.online)) return;
      if (key === 'coach') this.coach.show(getSettings().coach && this.screenGame.classList.contains('active'));
      if (key === 'tileCounter') this.counter.show(getSettings().tileCounter);
      if (key === 'moveLog') this.moveLog.show(getSettings().moveLog);
      this.renderTopbar();
      this.render();
      // a panel that was just opened may sit below the fold
      const opened = { tileCounter: this.counter, moveLog: this.moveLog, showCard: this.cardPanel }[key];
      if (opened && getSettings()[key]) opened.node.scrollIntoView?.({ block: 'nearest' });
    });
  }

  /* ------------------------------------------------------------------ *
   * Screens
   * ------------------------------------------------------------------ */

  showMenu() {
    this.stopAi();
    clearTimeout(this.aiTimer);
    this.screenMenu.classList.add('active');
    this.screenGame.classList.remove('active');
    this.coach.show(false);
    this.counter.show(false);
    this.moveLog.show(false);
    this.cardPanel.reset();
    this.turnTimer.stop();
    this.handClock.stop();
    this.online?.close?.();
    this.online = null;
    if (this.session && this.session.mode !== 'online') {
      // leaving the table keeps the save so the menu can offer a resume
    }
    this.renderTopbar();
    this.onMenuShown?.();
  }

  showGame() {
    this.screenMenu.classList.remove('active');
    this.screenGame.classList.add('active');
    this.renderTopbar();
  }

  renderTopbar() {
    const s = getSettings();
    const inGame = this.screenGame.classList.contains('active');
    clear(this.topbar);
    clear(this.sideTitle);
    if (this.session) {
      this.sideTitle.append(
        el('div', { class: 'name', text: this.session.rulesetName }),
        el('div', { class: 'info', text: `Hand ${this.session.handNumber}` }));
    }

    const button = (label, onclick, active = null, title = '') => el('button', {
      class: active ? 'on' : '',
      'aria-pressed': active == null ? null : String(!!active),
      title,
      text: label,
      onclick: () => { sfx.click(); onclick(); },
    });
    const toggle = (label, key, title) => button(label, () => setSetting(key, !getSettings()[key]), !!s[key], title);

    if (inGame && (this.game || this.online)) {
      if (this.currentRuleset()?.handCard?.length) this.topbar.append(toggle('Hand card', 'showCard'));
      this.topbar.append(
        toggle('Coach', 'coach', 'Shortcut: C'),
        button('Hint', () => this.forceHint(), null, 'Shortcut: H'),
        toggle('Tile counter', 'tileCounter', 'Shortcut: T'),
        toggle('Move log', 'moveLog', 'Shortcut: L'),
      );
    }
    this.topbar.append(
      button('Settings', () => showSettings(this)),
      button('Menu', () => { unlockAudio(); this.showMenu(); }),
    );
  }

  /* ------------------------------------------------------------------ *
   * Local session
   * ------------------------------------------------------------------ */

  /**
   * Start a local match.
   * @param {{rulesetId: string, mode: 'single'|'hotseat', aiLevel?: string, playerName?: string}} opts
   */
  startLocal({ rulesetId, mode, aiLevel = 'normal' }) {
    const ruleset = getRuleset(rulesetId);
    const s = getSettings();
    const seatCount = ruleset.seats;

    this.session = {
      rulesetId,
      rulesetName: ruleset.name,
      mode,
      scores: new Array(seatCount).fill(0),
      dealerSeat: 0,
      roundWind: 0,
      handNumber: 0,
      aiLevel: aiLevel ?? s.aiLevel,
      playerName: s.playerName || 'You',
    };

    this.resultShown = false;
    this.revealedSeat = null;
    this.showGame();
    this.dealNewHand();
  }

  dealNewHand() {
    const session = this.session;
    const ruleset = getRuleset(session.rulesetId);
    const seatCount = ruleset.seats;

    const names = [];
    if (session.mode === 'single') {
      names.push(session.playerName);
      const botNames = ['Aiko', 'Bram', 'Chen'];
      for (let i = 1; i < seatCount; i++) names.push(botNames[i - 1] ?? `Bot ${i}`);
    } else {
      for (let i = 0; i < seatCount; i++) names.push(`Player ${i + 1}`);
    }

    const players = names.map((name, seat) => ({
      name,
      isAI: session.mode === 'single' && seat !== 0,
    }));

    this.game = new Game({
      ruleset,
      seed: (Date.now() ^ (session.handNumber * 7919)) >>> 0,
      players,
      dealerSeat: session.dealerSeat,
      roundWind: session.roundWind,
      scores: session.scores,
    });
    this.rng = makeRng(this.game.seed);
    this.game.start();
    session.handNumber++;
    this.hintCache = null;

    this.viewSeat = session.mode === 'single' ? 0 : this.game.currentSeats()[0] ?? 0;
    // passing one device round: the dealer of a later hand may not be holding it
    if (session.mode === 'single' || this.revealedSeat == null) this.revealedSeat = this.viewSeat;
    this.handClock.start();
    this.turnTimer.stop();
    sfx.shuffle();
    this.persist();
    this.renderTopbar();
    this.render();
    this.afterAct();
  }

  /** Write the current local game to storage so it can be resumed. */
  persist() {
    if (!this.game || !this.session) return;
    if (this.session.mode === 'online' || this.online) return;
    saveGame({
      session: this.session,
      game: this.game,
      viewSeat: this.viewSeat,
      revealedSeat: this.revealedSeat,
    });
  }

  /** Take over a restored game (see persistence.resumeSaved). */
  adoptGame({ game, session, viewSeat = 0, revealedSeat = 0 }) {
    this.game = game;
    this.session = session;
    this.rng = makeRng((game.seed ^ 0x5f3759df) >>> 0);
    this.viewSeat = viewSeat;
    this.revealedSeat = revealedSeat;
    this.resultShown = false;
    this.hintCache = null;
    this.online = null;
    this.onlineSnapshot = null;
    this.showGame();
    this.handClock.start();
    this.renderTopbar();
    this.render();
    this.afterAct();
    toast('Game resumed');
  }

  /* ------------------------------------------------------------------ *
   * Input
   * ------------------------------------------------------------------ */

  handleAction(action, meta) {
    unlockAudio();
    if (this.online) return this.online.sendAction(action);
    if (!this.game || this.game.state.phase === PHASES.ENDED) return;
    try {
      this.game.act(this.viewSeat, action);
    } catch (err) {
      toast(`Illegal move: ${err.message}`);
      return;
    }
    this.hintCache = null;
    this.persist();
    if (action.type === 'discard') sfx.discard();
    else if (action.type === 'tsumo' || action.type === 'ron') sfx.win();
    else if (action.type === 'riichi') sfx.riichi();
    else if (['pong', 'chow', 'kong', 'kan'].includes(action.type)) sfx.claim();
    else sfx.click();
    this.afterAct();
  }

  /** Called after every state change: privacy, AI scheduling, rendering. */
  afterAct() {
    if (!this.game) return;
    const st = this.game.state;

    if (st.phase === PHASES.ENDED) {
      this.turnTimer.stop();
      this.handClock.stop();
      this.render();
      this.showResult();
      return;
    }

    // hotseat privacy: hand the device over before revealing a new hand
    if (this.session?.mode === 'hotseat') {
      const next = this.game.currentSeats()[0];
      if (next != null && next !== this.revealedSeat) {
        this.showPrivacy(next);
        return;
      }
    } else if (this.session?.mode === 'single') {
      this.viewSeat = 0;
    }

    this.render();
    this.scheduleAi();
  }

  showPrivacy(seat) {
    const name = this.game.players[seat].name;
    this.turnTimer.stop();
    this.privacyEl?.remove();
    const node = el('div', { class: 'privacy-screen' },
      el('div', {},
        el('h2', { text: `Pass the device to ${name}` }),
        el('p', { text: 'The table is hidden until you are ready.' }),
        el('button', {
          class: 'btn btn-primary',
          text: `I'm ${name} — show my hand`,
          onclick: () => {
            node.remove();
            this.privacyEl = null;
            this.revealedSeat = seat;
            this.viewSeat = seat;
            sfx.click();
            this.render();
            this.scheduleAi();
          },
        }),
      ));
    document.body.append(node);
    this.privacyEl = node;
    this.viewSeat = seat;
  }

  stopAi() {
    if (this.aiTimer) { clearTimeout(this.aiTimer); this.aiTimer = null; }
  }

  scheduleAi() {
    this.stopAi();
    const g = this.game;
    if (!g || g.state.phase === PHASES.ENDED) return;
    const seats = g.currentSeats();
    const aiSeat = seats.find((s) => g.players[s].isAI);
    if (aiSeat == null) return;

    const base = aiDelay();
    let delay = base;
    if (g.state.phase === PHASES.CLAIMS) {
      // answering a discard is a reaction: a little quicker than a full turn,
      // but still slow enough to read what was thrown
      delay = Math.round(base * 0.8);
    } else if (g.state._claimed && g.state.turn === aiSeat) {
      // a claim just landed: hold a beat so the table shows who took the tile
      delay = Math.round(base * 1.5);
    }
    if (delay <= 0) delay = 1;
    this.aiTimer = setTimeout(() => {
      const current = this.game?.currentSeats() ?? [];
      const seat = current.find((s) => this.game.players[s].isAI);
      if (seat == null) return;
      const action = chooseAction(this.game, seat, { level: this.session?.aiLevel ?? 'normal', rng: this.rng });
      if (!action) return;
      try {
        this.game.act(seat, action);
      } catch {
        // fall back to the first legal action so the game never stalls
        const fallback = this.game.actionsFor(seat)[0];
        if (fallback) this.game.act(seat, fallback);
      }
      if (action.type === 'discard') sfx.discard();
      else if (['pong', 'chow', 'kong', 'kan', 'riichi'].includes(action.type)) {
        sfx.claim();
        announceAction(this.game, seat, action);
      } else if (action.type === 'tsumo' || action.type === 'ron') sfx.win();
      this.hintCache = null;
      this.persist();
      this.afterAct();
    }, delay);
  }

  /* ------------------------------------------------------------------ *
   * Rendering
   * ------------------------------------------------------------------ */

  render() {
    const s = getSettings();
    if (this.online) {
      if (!this.onlineSnapshot) return;
      this.renderFromSnapshot(this.onlineSnapshot, s);
      return;
    }
    if (!this.game) return;
    const seat = this.viewSeat;
    const snap = this.game.snapshot(seat);

    // ---- danger / safe tile cues --------------------------------------
    const safe = new Set();
    const riichiOpponents = snap.players.filter((p) => p.seat !== seat && !p.out && p.riichi);
    for (const p of riichiOpponents) {
      for (const d of snap.discards[p.seat] ?? []) safe.add(d.tile);
    }

    // ---- coach ---------------------------------------------------------
    const myTurnToDiscard = snap.phase === PHASES.DISCARD && snap.turn === seat;
    let payload = null;
    if (s.coach && myTurnToDiscard) {
      payload = this.hintCache ?? (this.hintCache = hintPayload(this.game, seat));
    } else if (s.coach && snap.phase === PHASES.CLAIMS && snap.pending?.seats.includes(seat)) {
      payload = null;
    }

    this.table.setOverlay({
      hintTile: s.coach && payload?.best ? payload.best.tile : null,
      dangerTiles: [],
      safeTiles: s.coach ? [...safe] : [],
    });
    this.table.render(snap);

    this.coach.show(s.coach);
    if (s.coach && !myTurnToDiscard) this.coachNote(snap);
    if (s.coach && myTurnToDiscard) {
      this.coach.render(payload, {
        showShanten: s.showShanten,
        tileLabels: s.tileLabels,
        onTileClick: (tile) => this.handleAction({ type: 'discard', tile }),
      });
    }

    // The card panel and the tile counter share the left edge, so the counter
    // stands down while a hand card is open (American mahjong plays off the
    // card, not off tile counting).
    const cardOpen = !!(this.currentRuleset()?.handCard?.length && (s.showCard ?? true));
    this.counter.show(s.tileCounter && !cardOpen);
    if (s.tileCounter && !cardOpen) {
      const seen = visibleCounts(this.game, seat);
      this.counter.render(seen.map((n) => Math.max(0, 4 - n)));
    }

    this.moveLog.show(s.moveLog);
    if (s.moveLog) {
      const lines = (snap.log ?? []).map((e) => describeLogEntry(e, snap.players)).filter(Boolean);
      this.moveLog.render(lines);
    }

    if (s.coach && myTurnToDiscard && !this.firstGameTipsShown && this.session?.handNumber === 1) {
      this.firstGameTipsShown = true;
    }

    this.renderCardPanel(snap, s);
    this.syncTurnTimer(snap);
  }

  /** What the coach says when it is not your turn to discard. */
  coachNote(snap) {
    const seat = snap.viewer ?? 0;
    const pending = snap.phase === PHASES.CLAIMS ? snap.pending : null;
    const choices = (snap.actions ?? []).filter((a) => a.type !== 'pass');
    if (pending && choices.length) {
      const what = `${snap.players[pending.from]?.name ?? 'Someone'} discarded ${spokenName(pending.tile)}.`;
      if (choices.some((a) => a.type === 'ron')) this.coach.note('Take the win', `${what} It completes your hand.`);
      else this.coach.note('You can claim this tile', `${what} Claiming it shows that set to everyone.`);
    } else if (snap.phase === PHASES.MISSING_SUIT && snap.turn === seat) {
      this.coach.note('Pick a suit to give up', 'You cannot win while you still hold tiles of that suit. Your shortest suit is usually best.');
    } else if (snap.phase === PHASES.ENDED) {
      this.coach.note('Hand over');
    } else {
      this.coach.note(`${snap.players[snap.turn]?.name ?? 'The table'} is playing`);
    }
  }

  /** The ruleset in play, whichever mode we are in. */
  currentRuleset() {
    const id = this.session?.rulesetId ?? this.online?.rulesetId;
    if (!id) return null;
    try {
      return getRuleset(id);
    } catch {
      return null;
    }
  }

  /** Draw (or hide) the hand-card panel for card-driven rulesets. */
  renderCardPanel(snap, s = getSettings()) {
    const ruleset = this.currentRuleset();
    const wants = !!ruleset?.handCard?.length && (s.showCard ?? true);
    this.cardPanel.show(wants);
    if (wants) this.cardPanel.render(snap, ruleset);
    else this.cardPanel.clear();
  }

  /** Render a snapshot that came from the server (no local game object). */
  renderFromSnapshot(snap, s = getSettings()) {
    const seat = snap.viewer ?? 0;
    this.viewSeat = seat;
    const safe = new Set();
    const riichiOpponents = snap.players.filter((p) => p.seat !== seat && !p.out && p.riichi);
    for (const p of riichiOpponents) {
      for (const d of snap.discards[p.seat] ?? []) safe.add(d.tile);
    }
    const payload = s.coach ? this.onlineHint : null;
    this.table.setOverlay({
      hintTile: s.coach && payload?.best ? payload.best.tile : null,
      dangerTiles: [],
      safeTiles: s.coach ? [...safe] : [],
    });
    this.table.render(snap);

    this.coach.show(s.coach);
    if (s.coach && !payload) this.coachNote(snap);
    if (s.coach && payload) {
      this.coach.render(payload, {
        showShanten: s.showShanten,
        tileLabels: s.tileLabels,
        onTileClick: (tile) => this.handleAction({ type: 'discard', tile }),
      });
    }
    const cardOpen = !!(this.currentRuleset()?.handCard?.length && (s.showCard ?? true));
    this.counter.show(s.tileCounter && !cardOpen);
    if (s.tileCounter && !cardOpen && payload?.remaining) this.counter.render(payload.remaining);
    this.moveLog.show(s.moveLog);
    if (s.moveLog) {
      const lines = (snap.log ?? []).map((e) => describeLogEntry(e, snap.players)).filter(Boolean);
      this.moveLog.render(lines);
    }
    this.renderCardPanel(snap, s);
  }

  /**
   * Keep the per-turn countdown in step with the table. It runs only while a
   * human has a decision to make locally, and auto-plays when it expires.
   */
  syncTurnTimer(snap) {
    const s = getSettings();
    const seconds = Number(s.turnTimer) || 0;
    if (!seconds || this.online || snap.phase === PHASES.ENDED) {
      this.turnTimer.stop();
      return;
    }
    const seat = snap.viewer;
    const deciding = (
      (snap.phase === PHASES.DISCARD && snap.turn === seat)
      || (snap.phase === PHASES.CLAIMS && (snap.pending?.seats ?? []).includes(seat))
      || (snap.phase === PHASES.MISSING_SUIT && snap.turn === seat)
    );
    if (!deciding) {
      this.turnTimer.stop();
      return;
    }
    const key = `${snap.phase}:${snap.turn}:${snap.version}`;
    this.turnTimer.start(key, seconds, () => this.handleTimeout(snap));
  }

  /** The countdown ran out: play the coach's choice, or pass. */
  handleTimeout(snap) {
    if (!this.game || this.game.state.phase === PHASES.ENDED) return;
    const seat = this.viewSeat;

    if (snap.phase === PHASES.DISCARD) {
      const payload = this.hintCache ?? hintPayload(this.game, seat);
      const actions = this.game.actionsFor(seat);
      const tile = payload?.best?.tile;
      if (tile != null && actions.some((a) => a.type === 'discard' && a.tile === tile)) {
        toast('Time up — discarded the coach\'s pick');
        this.handleAction({ type: 'discard', tile });
        return;
      }
      const anyDiscard = actions.find((a) => a.type === 'discard');
      if (anyDiscard) {
        toast('Time up — discarded automatically');
        this.handleAction(anyDiscard);
        return;
      }
    }

    if (snap.phase === PHASES.MISSING_SUIT) {
      const actions = this.game.actionsFor(seat);
      if (actions.length) {
        toast('Time up — void suit chosen for you');
        this.handleAction(actions[0]);
      }
      return;
    }

    if (snap.phase === PHASES.CLAIMS) {
      const actions = this.game.actionsFor(seat);
      const pass = actions.find((a) => a.type === 'pass');
      if (pass) {
        toast('Time up — passed');
        this.handleAction(pass);
      }
    }
  }

  forceHint() {
    if (!this.game && !this.online) return;
    const seat = this.viewSeat;
    const snap = this.online ? this.onlineSnapshot : this.game.snapshot(seat);
    if (snap?.phase !== PHASES.DISCARD || snap.turn !== seat) {
      toast('Hints are for your turn to discard');
      return;
    }
    if (this.online) {
      if (!getSettings().coach) setSetting('coach', true);
      this.online.requestHint();
      return;
    }
    this.hintCache = hintPayload(this.game, seat);
    const payload = this.hintCache;
    if (!getSettings().coach) setSetting('coach', true);
    this.coach.show(true);
    this.coach.render(payload, { tileLabels: getSettings().tileLabels, showShanten: getSettings().showShanten });
  }

  /* ------------------------------------------------------------------ *
   * End of hand
   * ------------------------------------------------------------------ */

  /**
   * Build the end-of-hand report. Shared by local and online play so the
   * breakdown, payments and score deltas look identical in both modes.
   */
  buildResultBody(players, res, rulesetName) {
    const body = el('div', { class: 'win-banner' });
    const payments = [];

    // a blood battle can have several winners, one after another
    const wins = res.history ?? res.results ?? [];
    if (wins.length) {
      for (const entry of wins) {
        const winner = players[entry.winner];
        const r = entry.result ?? {};
        const block = el('div', { style: { marginBottom: '18px' } });
        block.append(el('div', {
          text: `${winner?.name ?? 'Winner'} ${winner?.name === 'You' ? 'win' : 'wins'}${entry.isTsumo ? ' by self-draw' : ` on ${players[entry.from]?.name === 'You' ? 'your' : `${players[entry.from]?.name ?? ''}'s`} discard`}`,
        }));
        block.append(el('div', { class: 'hand-name', text: r.handName ?? 'Win' }));
        block.append(el('div', { class: 'fan' }, String(r.fan ?? r.points ?? 0),
          el('small', { text: ` ${this.familyUnit()}` })));
        if (entry.hand) block.append(winningHandEl(entry));

        const list = el('ul', { class: 'breakdown' });
        for (const b of r.breakdown ?? []) {
          list.append(el('li', {}, el('span', { text: b.name }), el('b', { text: String(b.value) })));
        }
        if (list.childElementCount) block.append(list);
        for (const p of entry.payments ?? []) payments.push(p);
        body.append(block);
      }
    }
    if (res.type !== 'win') {
      body.append(el('div', { class: 'hand-name', text: 'Exhaustive draw' }));
      body.append(el('div', { text: res.reason === 'wallEmpty' ? `The wall ran out with no ${wins.length ? 'further ' : ''}winner.` : 'Nobody could claim a win.' }));
    }

    if (payments.length) {
      const pay = el('div', { class: 'payments' });
      const net = new Map();
      for (const p of payments) {
        if (p.from != null) net.set(p.from, (net.get(p.from) ?? 0) - p.amount);
        net.set(p.to, (net.get(p.to) ?? 0) + p.amount);
      }
      for (const [seat, delta] of net) {
        const p = players[seat];
        pay.append(el('div', {},
          el('span', { text: `${p?.name ?? `Seat ${seat}`}: ` }),
          el('span', { class: delta >= 0 ? 'gain' : 'loss', text: `${fmtScore(delta)} → ${p?.score ?? ''}` })));
      }
      body.append(pay);
    }

    if (res.type === 'draw') {
      const tenpaiList = Object.entries(res.tenpai ?? {})
        .filter(([, v]) => v).map(([seat]) => players[seat]?.name).filter(Boolean);
      if (tenpaiList.length) body.append(el('div', { class: 'payments', text: `Tenpai: ${tenpaiList.join(', ')}` }));
    }

    return body;
  }

  familyUnit() {
    const family = this.currentRuleset()?.family;
    return family === 'japanese' ? 'han' : 'fan';
  }

  async showResult() {
    const st = this.game.state;
    const res = st.result;
    if (!res || this.resultShown) return;
    this.resultShown = true;

    const body = this.buildResultBody(this.game.players, res, this.session?.rulesetName);
    const canContinue = !!this.session;

    const answer = await openModal({
      title: res.type === 'win' ? 'Hand complete' : 'Draw',
      width: res.type === 'win' || res.history ? 'min(94vw, 860px)' : null,
      subtitle: `${this.session?.rulesetName ?? ''}`,
      body,
      dismissible: false,
      buttons: canContinue
        ? [
          { label: 'Back to menu', value: 'menu' },
          { label: 'Next hand', value: 'next', className: 'btn-primary', focus: true },
        ]
        : [{ label: 'Close', value: 'close', className: 'btn-primary' }],
    });

    if (answer === 'next') {
      this.advanceHand();
    } else if (answer === 'menu') {
      this.resultShown = false;
      this.showMenu();
    } else {
      this.resultShown = false;
    }
  }

  /** End-of-hand report for an online game, built from the server snapshot. */
  async showResultFrom(snap) {
    if (this.resultShown) return;
    this.resultShown = true;
    const res = snap.result;
    const body = this.buildResultBody(snap.players, res, this.session?.rulesetName);

    const answer = await openModal({
      title: res.type === 'win' ? 'Hand complete' : 'Draw',
      width: res.type === 'win' || res.history ? 'min(94vw, 860px)' : null,
      subtitle: this.session?.rulesetName ?? '',
      body,
      dismissible: false,
      buttons: [
        { label: 'Back to menu', value: 'menu' },
        { label: 'Ready for next hand', value: 'next', className: 'btn-primary' },
      ],
    });

    if (answer === 'next') this.online?.sendReady();
    else if (answer === 'menu') { this.resultShown = false; this.showMenu(); }
    else this.resultShown = false;
  }

  advanceHand() {
    const session = this.session;
    const res = this.game.state.result;
    // dealer keeps the seat after winning; otherwise it moves on
    const dealerWon = res?.type === 'win' && res.winners.includes(session.dealerSeat);
    const seatCount = getRuleset(session.rulesetId).seats;
    if (!dealerWon) {
      session.dealerSeat = (session.dealerSeat + 1) % seatCount;
      if (session.dealerSeat === 0) session.roundWind = (session.roundWind + 1) % 4;
    }
    session.scores = this.game.players.map((p) => p.score);
    this.resultShown = false;
    this.dealNewHand();
  }

  /* ------------------------------------------------------------------ *
   * Online hookup (see net.js)
   * ------------------------------------------------------------------ */

  attachOnline(online) {
    this.online = online;
    this.game = null;
    this.onlineSnapshot = null;
    this.onlineHint = null;
    this.resultShown = false;
    this.session = {
      rulesetId: online.rulesetId,
      rulesetName: online.rulesetName ?? online.rulesetId,
      mode: 'online',
      handNumber: online.handNumber ?? 1,
      scores: [],
      playerName: online.name,
    };
    this.showGame();
    this.renderTopbar();
  }

  /** The server pushed a new redacted state for us. */
  applyOnlineSnapshot(snap, hint, roomInfo) {
    if (roomInfo) {
      this.session.rulesetName = roomInfo.rulesetName;
      this.session.handNumber = roomInfo.handNumber;
      this.session.rulesetId = roomInfo.rulesetId;
    }
    const wasOver = this.onlineSnapshot?.result;
    this.onlineSnapshot = snap;
    this.onlineHint = hint;
    this.renderTopbar();
    this.render();
    const nowOver = snap.phase === PHASES.ENDED && snap.result;
    if (nowOver && !this.resultShown) this.showResultFrom(snap);
    else if (!nowOver && wasOver) this.resultShown = false;
  }

  detachOnline() {
    this.online = null;
    this.onlineSnapshot = null;
    this.onlineHint = null;
    this.game = null;
    this.resultShown = false;
    // the end-of-hand window belongs to the room that just went away
    document.querySelectorAll('.modal-backdrop').forEach((n) => n.remove());
  }
}
