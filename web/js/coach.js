/**
 * Ultimate Mahjong — the coach panel and tile counter.
 *
 * Everything a learner needs to see why a move is good: current shanten, the
 * tiles that complete or improve the hand, the recommended discard with its
 * reasoning, danger warnings, and a live counter of tiles still unseen.
 */

import { TILE_TYPES, parseTile } from '../../engine/tiles.js';
import { hintFor, visibleCounts } from '../../engine/ai.js';
import { tileEl, spokenName } from './tileart.js';
import { el, clear } from './ui.js';

const SUIT_NAMES = ['Characters', 'Bamboo', 'Dots'];

/**
 * Build a plain-object hint payload from a live engine (local play).
 * The online server produces the same shape so the UI code is shared.
 */
export function hintPayload(game, seat) {
  const hand = game.state.hands[seat];
  const hint = hintFor(game, seat);
  const seen = visibleCounts(game, seat);
  const remaining = [];
  for (let t = 0; t < TILE_TYPES; t++) remaining.push(Math.max(0, 4 - seen[t]));

  // At the discard decision the hand holds 14 tiles, so the "waits" are the
  // waits of the 13-tile hand that remains after the recommended discard —
  // which is exactly what analyzeDiscards() already computed.
  const waits = hint.best?.waits ?? [];
  const shantenNow = hint.best?.shanten ?? 0;

  return {
    advice: hint.advice,
    why: hint.why,
    danger: hint.danger,
    shanten: shantenNow,
    waits,
    remaining,
    best: hint.best ? { tile: hint.best.tile, shanten: hint.best.shanten, ukeire: hint.best.ukeire } : null,
    candidates: hint.candidates.slice(0, 5).map((c) => ({
      tile: c.tile, shanten: c.shanten, ukeire: c.ukeire, score: c.score,
    })),
  };
}

/** "3 tiles from ready", in words a beginner can follow. */
function distance(shanten) {
  if (shanten < 0) return 'Complete hand';
  if (shanten === 0) return 'Tenpai: one tile from winning';
  return `${shanten} tile${shanten === 1 ? '' : 's'} away from ready`;
}

/**
 * The engine explains itself in tile codes. Pull the useful tiles back out of
 * "Improves on 5m×4, 8p×2 (…)" so the panel can show pictures instead. Works on
 * local and online hints alike, since both carry the same lines.
 */
function improvingTiles(why) {
  const line = (why ?? []).find((l) => l.startsWith('Improves on '));
  if (!line) return [];
  return [...line.matchAll(/(\w+)×(\d+)/g)]
    .map(([, code, left]) => ({ tile: parseTile(code), left: Number(left) }))
    .filter((x) => x.tile >= 0);
}

/** Lines already shown some other way in the panel. */
const SHOWN_ELSEWHERE = /^(Shanten|Waits on|Improves on|Discarding) /;

export class CoachPanel {
  constructor(root) {
    this.root = root;
    this.node = el('div', { class: 'coach hidden' });
    this.root.append(this.node);
    this.visible = false;
  }

  show(visible) {
    this.visible = visible;
    this.node.classList.toggle('hidden', !visible);
  }

  clear() { clear(this.node); }

  /** A short message for the moments when there is no discard to advise on. */
  note(title, text = '') {
    clear(this.node);
    this.node.append(el('h3', { text: 'Coach' }), el('div', { class: 'advice', text: title }));
    if (text) this.node.append(el('div', { class: 'why', text }));
  }

  /** A row of tiles, each with how many copies are still unseen. */
  tileRow(entries) {
    const row = el('div', { class: 'waits' });
    for (const { tile: t, left } of entries) {
      const tile = tileEl(t, { className: 'tile-static' });
      tile.title = `${spokenName(t)}: ${left ?? '?'} left unseen`;
      row.append(el('div', { class: 'wait' }, tile, left == null ? null : el('span', { text: `×${left}` })));
    }
    return row;
  }

  /**
   * @param {object} payload hint payload (see hintPayload)
   * @param {{onTileClick?: Function, tileLabels?: boolean, showShanten?: boolean}} opts
   */
  render(payload, opts = {}) {
    if (!payload) {
      this.note('No advice right now');
      return;
    }
    clear(this.node);
    this.node.append(el('h3', { text: 'Coach' }));

    // ---- advice -------------------------------------------------------
    const plain = payload.best && payload.advice.startsWith('Discard ');
    this.node.append(el('div', {
      class: 'advice',
      text: plain ? `Discard ${spokenName(payload.best.tile)}` : payload.advice,
    }));

    if (payload.danger?.length) {
      this.node.append(el('div', { class: 'danger-note', text: `Careful: ${payload.danger.join(', ')} declared riichi` }));
    }

    // A hand card (American) is the only way to win there, so the ordinary
    // distance, waits and rankings would be wrong: show the card reading alone.
    const cardGame = (payload.why ?? []).some((l) => l.startsWith('Aiming at '));

    // ---- how close the hand is ----------------------------------------
    const sh = payload.shanten;
    if (!cardGame && opts.showShanten !== false && sh != null) {
      this.node.append(el('div', { class: `shanten-badge${sh === 0 ? ' tenpai' : ''}`, text: distance(sh) }));
    }

    const extra = (payload.why ?? []).filter((l) => !SHOWN_ELSEWHERE.test(l));
    for (const line of extra) this.node.append(el('div', { class: 'why', text: line }));
    if (cardGame) return;

    // ---- winning or helpful tiles, as pictures ------------------------
    if (payload.waits?.length) {
      this.node.append(
        el('div', { class: 'label', text: 'You would win on' }),
        this.tileRow(payload.waits.map((tile) => ({ tile, left: payload.remaining?.[tile] }))),
      );
    } else {
      const helpful = improvingTiles(payload.why);
      if (helpful.length) {
        this.node.append(el('div', { class: 'label', text: 'Tiles that help you' }), this.tileRow(helpful));
      }
    }

    // ---- ranked candidates -------------------------------------------
    if (payload.candidates?.length) {
      const ranked = el('div', { class: 'ranked' });
      ranked.append(el('div', { class: 'label', text: 'Your best discards' }));
      // the pick can differ from the top score when a safer tile is better
      const pick = payload.best?.tile;
      const list = [...payload.candidates].sort((a, b) => (b.tile === pick) - (a.tile === pick)).slice(0, 4);
      for (const c of list) {
        const row = el('div', { class: `row${c.tile === pick ? ' best' : ''}` });
        const tile = tileEl(c.tile, { className: 'tile-static', label: opts.tileLabels });
        if (opts.onTileClick) {
          tile.style.cursor = 'pointer';
          tile.title = `Discard ${spokenName(c.tile)}`;
          tile.addEventListener('click', () => opts.onTileClick(c.tile));
        }
        const slower = c.shanten - (payload.best?.shanten ?? c.shanten);
        const verb = c.shanten === 0 ? 'Wins on' : 'Helped by';
        row.append(tile, el('span', {
          text: c.ukeire === 0 && slower <= 0 ? 'No useful tiles left' : slower > 0 ? `${slower} step${slower === 1 ? '' : 's'} slower` : `${verb} ${c.ukeire} tile${c.ukeire === 1 ? '' : 's'}`,
        }));
        ranked.append(row);
      }
      this.node.append(ranked);
    }
  }
}

/** Remaining-tile counter overlay. */
export class TileCounter {
  constructor(root) {
    this.node = el('div', { class: 'tile-counter hidden' });
    this.root = root;
    root.append(this.node);
  }

  show(visible) {
    this.node.classList.toggle('hidden', !visible);
  }

  /** @param {number[]} remaining array of 34 remaining counts */
  render(remaining) {
    clear(this.node);
    for (let suit = 0; suit < 3; suit++) {
      for (let r = 0; r < 9; r++) {
        const t = suit * 9 + r;
        const cell = el('div', { class: 'cell' });
        cell.append(tileEl(t, { className: 'tile-static' }));
        const left = remaining?.[t] ?? 0;
        cell.append(el('span', { class: `count${left === 0 ? ' none' : ''}`, text: String(left) }));
        this.node.append(cell);
      }
    }
    const honorStart = el('div', { class: 'group-gap', style: { gridColumn: 'span 9', height: '0' } });
    this.node.append(honorStart);
    for (let t = 27; t < 34; t++) {
      const cell = el('div', { class: 'cell' });
      cell.append(tileEl(t, { className: 'tile-static' }));
      const left = remaining?.[t] ?? 0;
      cell.append(el('span', { class: `count${left === 0 ? ' none' : ''}`, text: String(left) }));
      this.node.append(cell);
    }
  }
}

/** Compact move log. */
export class MoveLog {
  constructor(root) {
    this.node = el('div', { class: 'move-log hidden' });
    this.root = root;
    root.append(this.node);
  }

  show(visible) { this.node.classList.toggle('hidden', !visible); }

  render(entries) {
    clear(this.node);
    for (const line of entries.slice(-30)) this.node.append(el('div', { class: 'entry', text: line }));
    this.node.scrollTop = this.node.scrollHeight;
  }
}

/** Turn the engine event log into readable lines. */
export function describeLogEntry(entry, players) {
  const who = (s) => players?.[s]?.name ?? `P${s + 1}`;
  // "You draw", "Aiko draws"
  const does = (s, verb) => `${who(s)} ${who(s) === 'You' ? verb : `${verb}s`}`;
  switch (entry.type) {
    case 'draw': return `${does(entry.seat, 'draw')} a tile`;
    case 'discard': return `${does(entry.seat, 'discard')} ${spokenName(entry.tile)}`;
    case 'claim': return `${does(entry.seat, entry.kind)} ${spokenName(entry.tile)} from ${who(entry.from) === 'You' ? 'you' : who(entry.from)}`;
    case 'kan': return `${does(entry.seat, 'declare')} ${entry.concealed ? 'a concealed kong' : 'a kong'} of ${spokenName(entry.tile)}`;
    case 'riichi': return `${does(entry.seat, 'declare')} riichi`;
    case 'missingSuit': return `${does(entry.seat, 'void')} ${SUIT_NAMES[entry.suit] ?? entry.suit}`;
    case 'win': return `${entry.results?.map((r) => who(r.winner)).join(' & ')} ${entry.results?.length === 1 && who(entry.results[0].winner) !== 'You' ? 'wins' : 'win'}!`;
    default: return null;
  }
}
