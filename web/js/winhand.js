/** The winner's finished hand, laid out set by set for the end-of-hand report. */

import { winningGroups } from '../../engine/hand.js';
import { meldTiles } from '../../engine/melds.js';
import { JOKER_FIRST, isJoker } from '../../engine/tiles.js';
import { tileEl, spokenName } from './tileart.js';
import { el } from './ui.js';

/** @param {object} entry one win from the result: { hand, result, isTsumo } */
export function winningHandEl(entry) {
  const { hand } = entry;
  const concealed = winningGroups(hand.concealed, {
    jokers: hand.jokers,
    setsNeeded: hand.setsTotal - hand.melds.length,
    preferred: entry.result?.decomposition,
  }).map((g) => g.map((t) => t ?? JOKER_FIRST));
  const groups = [...hand.melds.map(meldTiles), ...concealed];

  // mark the tile that finished the hand; it is always in the concealed part
  const same = (t) => t === hand.tile || (isJoker(t) && isJoker(hand.tile ?? -1));
  let marked = hand.tile == null;
  const row = el('div', { class: 'win-row' });
  groups.forEach((tiles, i) => {
    row.append(el('div', { class: 'win-group' }, ...tiles.map((t) => {
      const wins = !marked && i >= hand.melds.length && same(t);
      if (wins) marked = true;
      return tileEl(t, { className: `tile-static${wins ? ' win-tile' : ''}` });
    })));
  });

  const wrap = el('div', { class: 'win-hand' }, row);
  wrap.style.setProperty?.('--n', String(groups.flat().length));
  wrap.style.setProperty?.('--groups', String(groups.length));
  if (hand.bonus.length) {
    wrap.append(el('div', { class: 'win-row win-bonus' },
      el('span', { class: 'win-note', text: 'Flowers' }),
      el('div', { class: 'win-group' }, ...hand.bonus.map((t) => tileEl(t, { className: 'tile-static' })))));
  }
  if (hand.tile != null) {
    wrap.append(el('div', { class: 'win-note', text: `Winning tile: ${isJoker(hand.tile) ? 'Joker' : spokenName(hand.tile)}` }));
  }
  return wrap;
}
