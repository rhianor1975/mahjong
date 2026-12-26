/**
 * Ultimate Mahjong — Shanghai / Chinese New Style (新章).
 *
 * A modern Chinese four-player game on the 144-tile set, scoring with a compact
 * set of roughly twenty preset fan patterns rather than the classical or MCR
 * tables. Fast to learn, quicker to score, and popular in Shanghai and Taiwan.
 */

import { defineRuleset } from './base.js';
import { isTerminal, isTerminalOrHonor, isSuited, isHonor } from '../tiles.js';
import {
  decompositions, setsOf, handTiles, isClosedHand, isFullFlush, isHalfFlush,
  isAllSimples, duplicateChows, hasPureStraight,
} from './common.js';

const MIN_FAN = 1;
const LIMIT = 12;

function scoreDecomposition(ctx, d) {
  const breakdown = [];
  const add = (name, value) => { if (value) breakdown.push({ name, value }); };

  const tiles = handTiles(ctx);
  const sets = setsOf(ctx, d);
  const pungs = sets.filter((s) => s.kind === 'pon');
  const chows = sets.filter((s) => s.kind === 'chow');

  // ---- composition ----------------------------------------------------
  if (pungs.length === sets.length && sets.length > 0) add('All Pungs (碰碰胡)', 3);

  if (isFullFlush(tiles)) add('Full Flush (清一色)', 6);
  else if (isHalfFlush(tiles)) add('Half Flush (混一色)', 3);

  if (isAllSimples(tiles)) add('All Simples (断幺)', 1);

  // a voided suit and a honour-free hand are the classic Shanghai pair
  const suitsUsed = new Set(tiles.filter((t) => isSuited(t)).map((t) => Math.floor(t / 9)));
  if (suitsUsed.size === 2) add('One Voided Suit (缺一门)', 1);
  if (!tiles.some((t) => isHonor(t))) add('No Honours (无字)', 1);

  // ---- chow patterns ---------------------------------------------------
  const pairs = duplicateChows(sets);
  for (const [a, b] of pairs) {
    // the same chow in two different suits is 喜相逢
    const sameSuit = Math.floor(a.tile / 9) === Math.floor(b.tile / 9);
    add(sameSuit ? 'Pure Double Chow (一色二同顺)' : 'Mixed Double Chow (喜相逢)', 1);
  }

  for (let suit = 0; suit < 3; suit++) {
    const base = suit * 9;
    const has = (lo) => chows.some((c) => c.tile === lo);
    if (has(base) && has(base + 3)) add('Short Straight (连六)', 1);
    if (has(base) && has(base + 6)) add('Two Terminal Chows (老少副)', 1);
    if (hasPureStraight(sets, suit)) add('Pure Straight (一色三步高)', 4);
  }

  // mixed triple chow: same run in all three suits
  for (let r = 0; r <= 6; r++) {
    if ([0, 1, 2].every((suit) => chows.some((c) => c.tile === suit * 9 + r))) {
      add('Mixed Triple Chow (三色同顺)', 4);
      break;
    }
  }

  // ---- pungs -----------------------------------------------------------
  for (const p of pungs) {
    if (isTerminal(p.tile)) add('Terminal Pung (幺九刻)', 1);
    if (p.tile === ctx.seatWind) add('Seat Wind Pung (门风刻)', 1);
    if (p.tile === ctx.roundWind && ctx.roundWind !== ctx.seatWind) add('Round Wind Pung (圈风刻)', 1);
    if (p.tile >= 31 && p.tile <= 33) add('Dragon Pung (箭刻)', 1);
  }
  const dragons = [31, 32, 33].filter((t) => pungs.some((p) => p.tile === t)).length;
  if (dragons === 3) add('Big Three Dragons (大三元)', 8);
  else if (dragons === 2) add('Two Dragon Pungs (双箭刻)', 3);

  const winds = [27, 28, 29, 30].filter((t) => pungs.some((p) => p.tile === t)).length;
  if (winds === 4) { add('Big Four Winds (大四喜)', LIMIT); }
  else if (winds === 3) add('Three Wind Pungs (三风刻)', 5);

  // identical pungs in different suits
  for (let r = 0; r < 9; r++) {
    const count = [0, 1, 2].filter((suit) => pungs.some((p) => p.tile === suit * 9 + r)).length;
    if (count === 3) { add('Triple Pung (三色同刻)', 5); break; }
    if (count === 2) { add('Double Pung (双同刻)', 2); break; }
  }

  // ---- kongs -----------------------------------------------------------
  const kongs = sets.filter((s) => s.isKong);
  for (const k of kongs) add(k.concealed ? 'Concealed Kong (暗杠)' : 'Melded Kong (明杠)', k.concealed ? 2 : 1);

  // ---- terminal honours ------------------------------------------------
  if (tiles.length && tiles.every((t) => isTerminalOrHonor(t))) {
    add('All Terminals and Honours (混老头)', 6);
  } else if (sets.length && sets.every((s) => {
    if (s.kind === 'pon') return isTerminalOrHonor(s.tile);
    return isTerminal(s.tile) || isTerminal(s.tile + 2);
  })) {
    add('Outside Hand (全带幺)', 2);
  }

  // ---- situational ------------------------------------------------------
  if (ctx.isTsumo) add('Self-draw (自摸)', 1);
  if (isClosedHand(ctx) && !ctx.isTsumo) add('Concealed Hand (门前清)', 1);
  if (ctx.isRobKong) add('Robbing the Kong (抢杠)', 1);
  if (ctx.isTsumo && ctx.state?.rules?.kongReplacementWin) add('Kong Replacement (杠上开花)', 2);
  if (ctx.isLastTile) add(ctx.isTsumo ? 'Last Tile Draw (海底捞月)' : 'Last Tile Claim (河底捞鱼)', 2);
  if (ctx.isFirstTurn) {
    if (ctx.dealer && ctx.isTsumo) add('Heavenly Hand (天胡)', LIMIT);
    else if (!ctx.dealer && !ctx.isTsumo) add('Earthly Hand (地胡)', 8);
  }
  const flowers = (ctx.setAside ?? []).length;
  if (flowers) add(`Flower Tiles (花牌) ×${flowers}`, flowers);

  return { fan: breakdown.reduce((n, b) => n + b.value, 0), breakdown };
}

/** Seven pairs and thirteen orphans, scored on their own terms. */
function scoreSpecial(ctx, form) {
  const breakdown = [];
  const add = (name, value) => { if (value) breakdown.push({ name, value }); };
  const tiles = handTiles(ctx);

  if (form === 'thirteenOrphans') {
    add('Thirteen Orphans (十三幺)', LIMIT);
    return { fan: LIMIT, breakdown, limit: true, handName: 'Thirteen Orphans' };
  }

  add('Seven Pairs (七对)', 4);
  for (let t = 0; t < 34; t++) {
    if (ctx.concealed[t] === 4) add('Dragon Seven Pairs (龙七对)', 4);
  }
  if (isFullFlush(tiles)) add('Full Flush (清一色)', 6);
  else if (isHalfFlush(tiles)) add('Half Flush (混一色)', 3);
  if (isAllSimples(tiles)) add('All Simples (断幺)', 1);
  if (ctx.isTsumo) add('Self-draw (自摸)', 1);
  const flowers = (ctx.setAside ?? []).length;
  if (flowers) add(`Flower Tiles (花牌) ×${flowers}`, flowers);

  return { fan: breakdown.reduce((n, b) => n + b.value, 0), breakdown, limit: false, handName: 'Seven Pairs' };
}

export default defineRuleset({
  id: 'shanghai',
  name: 'Shanghai (Chinese New Style)',
  family: 'chinese',
  description:
    'Modern Chinese four-player game on 144 tiles: about twenty preset fan patterns, a one-fan minimum, flowers score. The quick-to-learn cousin of the classical rules.',
  tags: ['chinese', 'flowers', 'accessible'],

  tileSet: { suits: [0, 1, 2], honors: true, flowers: 8, jokers: 0, copies: 4 },
  handSize: 13,
  seats: 4,

  rules: {
    chow: true,
    pong: true,
    kong: true,
    concealedKong: true,
    addedKong: true,
    robKong: true,
    chowFromLeftOnly: true,
    flowers: true,
    flowerReplacement: true,
    minFan: MIN_FAN,
    winForms: ['standard', 'sevenPairs', 'thirteenOrphans'],
    multipleRon: false,
  },

  scoring: {
    evaluate(ctx) {
      const decomps = decompositions(ctx);
      const candidates = [];

      for (const d of decomps) {
        if (d.form === 'sevenPairs' || d.form === 'thirteenOrphans') {
          candidates.push(scoreSpecial(ctx, d.form));
        } else {
          const s = scoreDecomposition(ctx, d);
          candidates.push({ ...s, limit: s.fan >= LIMIT, handName: s.fan >= LIMIT ? 'Limit Hand' : 'Win' });
        }
      }

      if (!candidates.length) {
        return { valid: false, points: 0, breakdown: [], reason: 'no valid hand shape' };
      }

      let best = candidates[0];
      for (const c of candidates) if (c.fan > best.fan) best = c;

      // a completed hand always scores at least one fan
      const fan = Math.max(best.fan, 1);
      const breakdown = best.breakdown.length
        ? best.breakdown
        : [{ name: 'Basic Win (平胡)', value: 1 }];

      return {
        valid: fan >= MIN_FAN,
        fan,
        points: fan,
        breakdown,
        handName: best.handName,
        limit: best.limit,
        reason: null,
      };
    },
  },
});
