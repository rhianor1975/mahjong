/**
 * Ultimate Mahjong — table renderer.
 *
 * Draws one snapshot from the engine (`game.snapshot(seat)`) as a 4-seat table
 * and reports user intent through `onAction`. It is deliberately stateless: the
 * snapshot is the single source of truth, which keeps hotseat, single-player
 * and online views identical.
 */

import { TILE_TYPES, isSuited, suitOf } from '../../engine/tiles.js';
import { tileEl, hiddenHandEl, spokenName } from './tileart.js';
import { el, clear } from './ui.js';

const WINDS = ['E', 'S', 'W', 'N'];
const WIND_NAMES = ['East', 'South', 'West', 'North'];
const VOID_NAMES = ['萬', '條', '筒'];

/** How many columns the discard block needs so its box never changes size. */
function pileLayout(count) {
  if (count <= 84) return 'pile-14';
  return count <= 112 ? 'pile-16' : 'pile-18';
}

/** Every discard still on the table, in the order it was played. */
export function discardPile(snap) {
  return (snap.discards ?? [])
    .flatMap((river, seat) => river.map((d) => ({ ...d, from: d.from ?? seat })))
    .filter((d) => !d.claimed)
    .sort((a, b) => a.turn - b.turn);
}

function tileListFromCounts(counts, jokers = 0) {
  const out = [];
  for (let t = 0; t < TILE_TYPES; t++) {
    for (let i = 0; i < (counts[t] || 0); i++) out.push(t);
  }
  for (let i = 0; i < jokers; i++) out.push(42);
  return out;
}

export class TableView {
  /**
   * @param {HTMLElement} root
   * @param {{onAction: Function, getSettings: Function}} opts
   */
  constructor(root, opts = {}) {
    this.root = root;
    this.onAction = opts.onAction ?? (() => {});
    this.getSettings = opts.getSettings ?? (() => ({}));
    this.table = el('div', { class: 'table' });
    this.root.append(this.table);
    this.snap = null;
    this.hintTile = null;
    this.dangerTiles = new Set();
    this.safeTiles = new Set();
  }

  setOverlay({ hintTile, dangerTiles, safeTiles }) {
    this.hintTile = hintTile ?? null;
    this.dangerTiles = new Set(dangerTiles ?? []);
    this.safeTiles = new Set(safeTiles ?? []);
  }

  /** Render a full snapshot. */
  render(snap) {
    this.snap = snap;
    const settings = this.getSettings();
    clear(this.table);

    const viewer = snap.viewer ?? 0;
    const seatCount = snap.seatCount ?? snap.players.length;

    // ---- seats ----------------------------------------------------------
    // Play runs counter-clockwise, so the next player sits on our right. With
    // three players there is no seat at the top of the table.
    const positions = seatCount === 4
      ? ['me', 'right', 'top', 'left']
      : ['me', 'right', 'left'];

    for (let offset = 0; offset < seatCount; offset++) {
      const seat = (viewer + offset) % seatCount;
      const pos = positions[offset];
      const player = snap.players[seat];
      if (!player) continue;
      const seatEl = el('div', { class: `seat seat-${pos}` });
      if (offset === 0) {
        this.renderMyArea(seatEl, snap, player, settings);
      } else {
        this.renderOpponent(seatEl, snap, player);
      }
      this.table.append(seatEl);
    }

    // ---- center console --------------------------------------------------
    this.table.append(this.renderConsole(snap));
  }

  /* ------------------------------------------------------------------ */

  profileEl(snap, player) {
    const isTurn = snap.turn === player.seat
      && ['discard', 'draw', 'missingSuit'].includes(snap.phase);
    const cls = ['profile', `wind-${WINDS[(player.wind - 27 + 4) % 4]}`];
    if (isTurn) cls.push('active');
    if (player.riichi) cls.push('riichi');
    if (player.out) cls.push('is-out');
    const tags = [];
    if (player.isDealer) tags.push(el('span', { class: 'tag dealer', text: 'Dealer' }));
    if (player.riichi) tags.push(el('span', { class: 'tag', text: 'Riichi' }));
    if (player.out) tags.push(el('span', { class: 'tag out', text: 'Out' }));
    const voided = snap.missingSuit?.[player.seat];
    if (voided != null) tags.push(el('span', { class: 'tag out', text: `No ${VOID_NAMES[voided] ?? voided}` }));
    if (player.bonusCount && player.seat !== snap.viewer) {
      tags.push(el('span', { class: 'tag flowers', title: 'Flowers collected', text: `✿ ${player.bonusCount}` }));
    }

    const wind = WIND_NAMES[(player.wind - 27 + 4) % 4] ?? '?';
    return el('div', { class: cls.join(' '), title: `${player.tileCount} tiles in hand` },
      el('div', { class: 'avatar' },
        el('img', { src: `assets/tiles/faces/${player.wind}.png`, alt: wind, decoding: 'sync' })),
      el('div', { class: 'who' },
        el('div', { class: 'name', text: player.name }),
        el('div', { class: `info${String(player.score).length > 4 ? ' long' : ''}` }, `${wind} · `, el('span', { class: 'score', text: String(player.score).length < 3 ? `${player.score} pts` : String(player.score) }))),
      tags.length ? el('div', { class: 'tags' }, ...tags) : null,
    );
  }

  meldsEl(melds) {
    const wrap = el('div', { class: 'melds' });
    for (const meld of melds) {
      const m = el('div', { class: `meld${meld.kind === 'kong' ? ' meld-kong' : ''}` });
      if (meld.redacted) {
        for (let i = 0; i < 4; i++) m.append(el('div', { class: 'tile tile-static tile-down' }));
        wrap.append(m);
        continue;
      }
      const tiles = [];
      if (meld.kind === 'chow') tiles.push(meld.tile, meld.tile + 1, meld.tile + 2);
      else if (meld.kind === 'pong') tiles.push(meld.tile, meld.tile, meld.tile);
      else tiles.push(meld.tile, meld.tile, meld.tile, meld.tile);
      tiles.forEach((t, i) => {
        // a concealed kong lies with its two outer tiles face down
        const faceDown = meld.concealed && meld.kind === 'kong' && (i === 0 || i === 3);
        m.append(tileEl(t, { className: 'tile-static', faceDown }));
      });
      wrap.append(m);
    }
    return wrap;
  }

  /** Tiles a player has on show or in hand; the CSS sizes the row to fit. */
  rowCount(player) {
    return player.tileCount
      + player.melds.reduce((n, m) => n + (m.kind === 'kong' || m.redacted ? 4 : 3), 0);
  }

  renderOpponent(seatEl, snap, player) {
    const row = el('div', { class: 'seat-row' });
    row.style.setProperty?.('--n', String(this.rowCount(player) + player.melds.length * 0.3));
    if (player.melds.length) row.append(this.meldsEl(player.melds));
    row.append(hiddenHandEl(player.tileCount));
    seatEl.append(this.profileEl(snap, player), row);
  }

  /* ------------------------------------------------------------------ */

  renderMyArea(seatEl, snap, player, settings) {
    const actions = snap.actions ?? [];
    // melds + bonus tiles, beside the nameplate
    const shown = el('div', { class: 'my-melds' });
    if (player.melds?.length) shown.append(this.meldsEl(player.melds));
    if (snap.hand?.bonus?.length) {
      const bonus = el('div', { class: 'my-bonus' });
      for (const t of snap.hand.bonus) bonus.append(tileEl(t, { className: 'tile-static' }));
      shown.append(bonus);
    }
    const shownCount = this.rowCount(player) - player.tileCount + (snap.hand?.bonus?.length ?? 0);
    shown.style.setProperty?.('--n', String(Math.max(1, shownCount + (player.melds?.length ?? 0) * 0.3)));

    // hand
    const handWrap = el('div', { class: 'my-hand' });
    const discardActions = actions.filter((a) => a.type === 'discard');
    const playable = new Set(discardActions.map((a) => a.tile));
    const canDiscard = playable.size > 0;

    const tiles = tileListFromCounts(snap.hand.concealed, snap.hand.jokers);
    handWrap.style.setProperty?.('--n', String(Math.max(1, tiles.length)));
    const drawn = snap.hand.drawn;
    let drawIndex = -1;
    if (drawn != null && snap.phase === 'discard' && snap.turn === player.seat) {
      drawIndex = tiles.lastIndexOf(drawn);
    }

    // only one copy of the coach's pick is raised: the drawn one if it matches
    const hintIndex = this.hintTile == null ? -1
      : this.hintTile === drawn && drawIndex >= 0 ? drawIndex : tiles.lastIndexOf(this.hintTile);

    const makeTile = (t, isDrawn, index) => {
      const canPlay = canDiscard && playable.has(t);
      const node = tileEl(t, {
        className: `${canPlay ? 'tile-playable' : 'tile-static'}${isDrawn ? ' tile-justdrawn' : ''}`,
        label: settings.tileLabels,
      });
      if (canPlay) {
        node.addEventListener('click', () => {
          this.onAction({ type: 'discard', tile: t }, { tile: t });
        });
        node.tabIndex = 0;
        node.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.onAction({ type: 'discard', tile: t }, { tile: t }); }
        });
      }
      if (index === hintIndex) node.classList.add('tile-hint');
      if (this.dangerTiles.has(t)) node.classList.add('tile-danger');
      if (this.safeTiles.has(t)) node.classList.add('tile-safe');
      return node;
    };

    let prevSuit = null;
    tiles.forEach((t, i) => {
      if (i === drawIndex) return; // drawn tile rendered last, separated
      if (settings.autoSort !== false) {
        const suit = isSuited(t) ? suitOf(t) : 3;
        if (prevSuit !== null && suit !== prevSuit) handWrap.append(el('div', { class: 'gap' }));
        prevSuit = suit;
      }
      handWrap.append(makeTile(t, false, i));
    });
    if (drawIndex >= 0) {
      const drawnTile = tiles[drawIndex];
      const node = makeTile(drawnTile, true, drawIndex);
      node.classList.add('drawn');
      handWrap.append(node);
    }

    seatEl.append(
      el('div', { class: 'my-row' }, this.profileEl(snap, player), shown),
      this.actionBar(snap, actions),
      handWrap,
    );
  }

  actionBar(snap, actions) {
    const bar = el('div', { class: 'action-bar' });
    const add = (label, action, className = '', tiles = []) => {
      const btn = el('button', {
        class: `action-btn ${className}`,
        onclick: () => this.onAction(action),
      });
      if (tiles.length) {
        const row = el('span', { class: 'action-tiles' });
        for (const t of tiles) {
          const face = tileEl(t, { className: 'tile-static' });
          row.append(el('span', { class: face.className, html: face.innerHTML }));
        }
        btn.append(row);
      }
      btn.append(el('span', { text: label }));
      bar.append(btn);
      return btn;
    };

    const byType = (t) => actions.filter((a) => a.type === t);
    const claimed = snap.pending?.tile;
    const copies = (t, n) => (t == null ? [] : new Array(n).fill(t));

    for (const a of byType('tsumo')) add('Win 自摸', a, 'win');
    for (const a of byType('ron')) add('Win 胡', a, 'win', copies(claimed, 1));
    for (const a of byType('kong')) add('Kong 槓', a, 'primary', copies(a.tile ?? claimed, 4));
    for (const a of byType('pong')) add('Pong 碰', a, 'primary', copies(a.tile ?? claimed, 3));
    for (const a of byType('chow')) {
      const lo = a.tile;
      add('Chow 吃', a, 'primary', [lo, lo + 1, lo + 2]);
    }
    for (const a of byType('kan')) {
      add(a.concealed ? 'Concealed Kong 暗槓' : 'Add Kong 加槓', a, 'primary', copies(a.tile, 1));
    }
    for (const a of byType('riichi')) add('Riichi 立直', a, 'primary');
    if (byType('pass').length) add('Pass', byType('pass')[0], 'pass');

    for (const a of byType('missingSuit')) {
      const names = ['Characters 萬', 'Bamboo 條', 'Dots 筒'];
      add(`Give up ${names[a.suit] ?? a.suit}`, a, 'primary', [a.suit * 9 + 4]);
    }
    return bar;
  }

  /* ------------------------------------------------------------------ */

  renderConsole(snap) {
    const roundWind = WIND_NAMES[(snap.roundWind - 27 + 4) % 4] ?? 'East';
    const head = el('div', { class: 'round-info' },
      el('span', { text: `${roundWind} round` }),
      el('span', {}, el('b', { class: 'wall-count', text: String(snap.liveWall) }), ' tiles left'));
    if (snap.doraIndicators?.length) {
      const dora = el('div', { class: 'dora-row' }, el('span', { text: 'Dora' }));
      for (const ind of snap.doraIndicators) dora.append(tileEl(ind, { className: 'tile-static' }));
      head.append(dora);
    } else {
      const thrown = snap.pending?.from ?? snap.lastDiscard?.from;
      head.append(el('span', {
        class: 'last-discard',
        text: thrown == null ? '' : `Last: ${snap.players[thrown]?.name ?? '?'}`,
      }));
    }

    const discards = discardPile(snap);
    const last = snap.pending ?? snap.lastDiscard;
    const pile = el('div', { class: `pile ${pileLayout(discards.length)}` });
    discards.forEach((d, i) => {
      const t = tileEl(d.tile, { className: 'tile-static' });
      const owner = snap.players[d.from];
      t.append(el('span', { class: `owner wind-${WINDS[((owner?.wind ?? 27) - 27 + 4) % 4]}` }));
      t.title = `${spokenName(d.tile)}, discarded by ${owner?.name ?? '?'}`;
      if (i === discards.length - 1 && last?.from === d.from && last.tile === d.tile) t.classList.add('pile-latest');
      pile.append(t);
    });

    return el('div', { class: 'center' }, el('div', { class: 'console' }, head, pile));
  }
}

export { tileListFromCounts };
