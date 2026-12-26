/**
 * Ultimate Mahjong — Vietnamese Mahjong (Mạt Chược).
 *
 * 144 tiles (108 suited + 28 honors + 8 flowers/seasons), 13-tile hands, four
 * players. Chows, pongs and kongs are all allowed; flower and season tiles are
 * set aside and replaced from the wall and score 1 fan each. The table is a
 * fan-based (Chinese-style) table: a hand must be worth at least 1 fan to be
 * declared, and `points` equals the fan total.
 *
 * ── Scoring convention ───────────────────────────────────────────────────
 *     fan    = sum of the fan values of every pattern found in the hand
 *     points = fan
 * 十三么 (Thirteen Orphans) and 大四喜 (Big Four Winds) are 大牌: they cap the
 * hand at LIMIT = 13 fan.
 *
 * Pattern table (26 entries, values in fan):
 *   1  平胡 All Chows                 3  碰碰胡 All Pungs
 *   3  混一色 Half Flush              7  清一色 Full Flush
 *   4  七對 Seven Pairs               13 十三么 Thirteen Orphans
 *   8  大三元 Big Three Dragons        4  小三元 Small Three Dragons
 *   13 大四喜 Big Four Winds           7  小四喜 Small Four Winds
 *   10 字一色 All Honors               8  清老頭 All Terminals
 *   4  混老頭 All Terminals & Honors   1  斷么九 All Simples
 *   2  三暗刻 Three Concealed Triplets 8  四暗刻 Four Concealed Triplets
 *   2  三色同順 Three-Suit Chows       2  一色三同順 Pure Triple Chow
 *   3  一氣通貫 Pure Straight          2  全求人 Melded Hand
 *   1  自摸 Self-draw                  2  海底撈月 Last Tile Draw
 *   2  河底撈魚 Last Tile Claim         2  槓上開花 Kong Replacement Win
 *   2  搶槓 Robbing the Kong           1  花牌 Flower Tiles (each)
 */

import { defineRuleset } from './base.js';
import { isDragon, isWind, isValueHonor } from '../tiles.js';
import {
  decompositions, setsOf, handTiles, isFullFlush, isHalfFlush, isAllPungs,
  isAllHonors, isAllTerminals, isAllTerminalsAndHonors, isAllSimples,
  concealedTriplets, dragonPongCount, windPongCount, hasPureStraight,
} from './common.js';

/** 大牌 cap: 十三么 / 大四喜 end the hand at this many fan. */
const LIMIT = 13;

/** Fan values of the Vietnamese table. */
const FAN = {
  ALL_CHOWS: 1, // 平胡
  ALL_PUNGS: 3, // 碰碰胡
  HALF_FLUSH: 3, // 混一色
  FULL_FLUSH: 7, // 清一色
  SEVEN_PAIRS: 4, // 七對
  THIRTEEN_ORPHANS: LIMIT, // 十三么
  BIG_THREE_DRAGONS: 8, // 大三元
  SMALL_THREE_DRAGONS: 4, // 小三元
  BIG_FOUR_WINDS: LIMIT, // 大四喜
  SMALL_FOUR_WINDS: 7, // 小四喜
  ALL_HONORS: 10, // 字一色
  ALL_TERMINALS: 8, // 清老頭
  ALL_TERMINALS_AND_HONORS: 4, // 混老頭
  ALL_SIMPLES: 1, // 斷么九
  THREE_CONCEALED_TRIPLETS: 2, // 三暗刻
  FOUR_CONCEALED_TRIPLETS: 8, // 四暗刻
  THREE_SUIT_CHOWS: 2, // 三色同順
  PURE_TRIPLE_CHOW: 2, // 一色三同順
  PURE_STRAIGHT: 3, // 一氣通貫
  MELDED_HAND: 2, // 全求人
  SELF_DRAW: 1, // 自摸
  LAST_TILE_DRAW: 2, // 海底撈月
  LAST_TILE_CLAIM: 2, // 河底撈魚
  KONG_REPLACEMENT: 2, // 槓上開花
  ROB_KONG: 2, // 搶槓
  FLOWER: 1, // 花牌 (each)
};

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

/** True when the win came on the replacement tile of a kong (槓上開花). */
function kongReplacementWin(ctx) {
  return !!(ctx.state?.rules?.kongReplacementWin || ctx.state?.state?.rules?.kongReplacementWin);
}

/** Most chows of one identical run (3+ of a kind is 一色三同順). */
function maxIdenticalChows(sets) {
  const seen = new Map();
  let best = 0;
  for (const s of sets) {
    if (s.kind !== 'chow') continue;
    const n = (seen.get(s.tile) || 0) + 1;
    seen.set(s.tile, n);
    if (n > best) best = n;
  }
  return best;
}

/** 三色同順: the same run in all three suits (e.g. 123m 123s 123p). */
function hasThreeSuitChows(sets) {
  for (const s of sets) {
    if (s.kind !== 'chow') continue;
    const rank = s.tile % 9; // 0..6, the run's starting rank
    let suits = 0;
    for (let suit = 0; suit < 3; suit++) {
      const low = suit * 9 + rank;
      if (sets.some((o) => o.kind === 'chow' && o.tile === low)) suits++;
    }
    if (suits === 3) return true;
  }
  return false;
}

/** Highest-value pattern name, without the CJK suffix. */
function topPattern(breakdown) {
  const top = breakdown.slice().sort((a, b) => b.value - a.value)[0];
  return top ? top.name.split(' (')[0] : 'Win';
}

/** Fold the breakdown into a total, applying the 大牌 cap. */
function finish(breakdown, limit, handName) {
  let total = breakdown.reduce((n, b) => n + b.value, 0);
  if (limit && total > LIMIT) total = LIMIT;
  return { fan: total, breakdown, limit, handName };
}

/* ------------------------------------------------------------------ *
 * Scoring one interpretation
 * ------------------------------------------------------------------ */

function scoreDecomposition(ctx, d) {
  const breakdown = [];
  const add = (name, value) => { if (value > 0) breakdown.push({ name, value }); };

  const tiles = handTiles(ctx);
  const sets = setsOf(ctx, d);
  const { isTsumo, isLastTile, melds } = ctx;
  let limit = false;

  // ---- 十三么 is scored on its own ------------------------------------
  if (d.form === 'thirteenOrphans') {
    add('Thirteen Orphans (十三么)', FAN.THIRTEEN_ORPHANS);
    return finish(breakdown, true, 'Thirteen Orphans');
  }

  if (d.form === 'sevenPairs') {
    add('Seven Pairs (七對)', FAN.SEVEN_PAIRS);
    if (isAllTerminalsAndHonors(tiles)) add('All Terminals and Honors (混老頭)', FAN.ALL_TERMINALS_AND_HONORS);
    else if (isAllTerminals(tiles)) add('All Terminals (清老頭)', FAN.ALL_TERMINALS);
    if (isFullFlush(tiles)) add('Full Flush (清一色)', FAN.FULL_FLUSH);
    else if (isHalfFlush(tiles)) add('Half Flush (混一色)', FAN.HALF_FLUSH);
    if (isAllSimples(tiles)) add('All Simples (斷么九)', FAN.ALL_SIMPLES);
  } else {
    // ---- flush family -------------------------------------------------
    if (isFullFlush(tiles)) add('Full Flush (清一色)', FAN.FULL_FLUSH);
    else if (isHalfFlush(tiles)) add('Half Flush (混一色)', FAN.HALF_FLUSH);

    if (isAllHonors(tiles)) add('All Honors (字一色)', FAN.ALL_HONORS);
    else if (isAllTerminals(tiles)) add('All Terminals (清老頭)', FAN.ALL_TERMINALS);
    else if (isAllTerminalsAndHonors(tiles)) add('All Terminals and Honors (混老頭)', FAN.ALL_TERMINALS_AND_HONORS);
    else if (isAllSimples(tiles)) add('All Simples (斷么九)', FAN.ALL_SIMPLES);

    // ---- pong family --------------------------------------------------
    if (isAllPungs(sets)) add('All Pungs (碰碰胡)', FAN.ALL_PUNGS);

    const dragons = dragonPongCount(sets);
    if (dragons === 3) add('Big Three Dragons (大三元)', FAN.BIG_THREE_DRAGONS);
    else if (dragons === 2 && d.pair != null && isDragon(d.pair)) {
      add('Small Three Dragons (小三元)', FAN.SMALL_THREE_DRAGONS);
    }

    const winds = windPongCount(sets);
    if (winds === 4) { add('Big Four Winds (大四喜)', FAN.BIG_FOUR_WINDS); limit = true; }
    else if (winds === 3 && d.pair != null && isWind(d.pair)) {
      add('Small Four Winds (小四喜)', FAN.SMALL_FOUR_WINDS);
    }

    const concealed = concealedTriplets(sets, ctx);
    if (concealed >= 4) add('Four Concealed Triplets (四暗刻)', FAN.FOUR_CONCEALED_TRIPLETS);
    else if (concealed === 3) add('Three Concealed Triplets (三暗刻)', FAN.THREE_CONCEALED_TRIPLETS);

    // ---- chow family --------------------------------------------------
    const chows = sets.filter((s) => s.kind === 'chow');
    if (chows.length === 4 && chows.length === sets.length
      && d.pair != null && !isValueHonor(d.pair, ctx.seatWind, ctx.roundWind)) {
      add('All Chows (平胡)', FAN.ALL_CHOWS);
    }
    if (maxIdenticalChows(sets) >= 3) add('Pure Triple Chow (一色三同順)', FAN.PURE_TRIPLE_CHOW);
    if (hasThreeSuitChows(sets)) add('Three-Suit Identical Chows (三色同順)', FAN.THREE_SUIT_CHOWS);
    for (const suit of [0, 1, 2]) {
      if (hasPureStraight(sets, suit)) { add('Pure Straight (一氣通貫)', FAN.PURE_STRAIGHT); break; }
    }

    // 全求人: every set was claimed from an opponent and the win is a discard
    if (melds.length === 4 && melds.every((m) => !m.concealed) && !isTsumo) {
      add('Melded Hand (全求人)', FAN.MELDED_HAND);
    }
  }

  // ---- situational ----------------------------------------------------
  if (isTsumo) add('Self-draw (自摸)', FAN.SELF_DRAW);
  if (ctx.isRobKong) add('Robbing the Kong (搶槓)', FAN.ROB_KONG);
  if (kongReplacementWin(ctx)) add('Kong Replacement Win (槓上開花)', FAN.KONG_REPLACEMENT);
  if (isLastTile) {
    add(isTsumo ? 'Last Tile Draw (海底撈月)' : 'Last Tile Claim (河底撈魚)',
      isTsumo ? FAN.LAST_TILE_DRAW : FAN.LAST_TILE_CLAIM);
  }

  // ---- flowers: 1 fan each --------------------------------------------
  const flowers = (ctx.setAside ?? []).length;
  if (flowers) add(`Flower Tiles (花牌) ×${flowers}`, flowers * FAN.FLOWER);

  const done = finish(breakdown, limit, null);
  return { ...done, handName: done.handName ?? topPattern(breakdown) };
}

/* ------------------------------------------------------------------ *
 * Ruleset
 * ------------------------------------------------------------------ */

export default defineRuleset({
  id: 'vietnamese',
  name: 'Vietnamese (Mạt Chược)',
  family: 'asian',
  description: '144 tiles with flowers and seasons, 13-tile hands, all melds allowed, fan-based scoring with a 1-fan minimum.',
  tags: ['flowers', 'fan-table', 'asian'],

  tileSet: { suits: [0, 1, 2], honors: true, flowers: 8,
    // the Vietnamese set also carries the Four Emperors and Four Empresses
    extras: ['emperors', 'empresses'], jokers: 8, copies: 4 },
  handSize: 13,
  seats: 4,

  rules: {
    jokers: true,
    chow: true,
    pong: true,
    kong: true,
    concealedKong: true,
    addedKong: true,
    robKong: true,
    chowFromLeftOnly: true,
    minFan: 1,
    yakuRequired: false,
    winForms: ['standard', 'sevenPairs', 'thirteenOrphans'],
    multipleRon: false,
    flowers: true,
    flowerReplacement: true,
  },

  scoring: {
    /** `points` is the fan total; a hand needs at least 1 fan to be declared. */
    evaluate(ctx) {
      const decomps = decompositions(ctx);
      if (!decomps.length) {
        return { valid: false, points: 0, fan: 0, breakdown: [], reason: 'no valid hand shape' };
      }

      let best = null;
      for (const d of decomps) {
        const score = scoreDecomposition(ctx, d);
        if (!best || score.fan > best.fan) best = score;
      }

      const minFan = ctx.ruleset?.rules?.minFan ?? 1;
      const valid = best.fan >= minFan;
      return {
        valid,
        points: best.fan,
        fan: best.fan,
        breakdown: best.breakdown,
        handName: best.handName,
        limit: best.limit,
        reason: valid ? null : `needs ${minFan} fan (has ${best.fan})`,
      };
    },
  },
});
