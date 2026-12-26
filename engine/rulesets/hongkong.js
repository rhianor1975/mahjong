/**
 * Ultimate Mahjong — Hong Kong (Cantonese) Old Style.
 *
 * 144 tiles (108 suited + 28 honors + 8 flowers/seasons), 13-tile hands,
 * pong/chow/kong all allowed, 3-fan minimum, flower tiles score 1 fan each and
 * are replaced from the wall. A hand must be worth at least 3 fan to declare.
 */

import { defineRuleset } from './base.js';
import {
  isSuited, isHonor, isTerminal, isTerminalOrHonor, isWind, isDragon,
  suitOf, rankOf, isValueHonor,
} from '../tiles.js';
import {
  decompositions, setsOf, handTiles, isClosedHand, isFullFlush, isHalfFlush,
  isAllPungs, isAllHonors, isAllTerminals, isAllTerminalsAndHonors, isAllSimples,
  tripletCount, concealedTriplets, dragonPongCount, windPongCount, duplicateChows,
  hasPureStraight, isNineGates, isSevenPairsHand, isThirteenOrphansHand, countDora,
} from './common.js';

const LIMIT = 13;

/** Score one decomposition. Returns { total, breakdown } and flags. */
function scoreDecomposition(ctx, d) {
  const breakdown = [];
  const add = (name, value) => { if (value) breakdown.push({ name, value }); };
  const { isTsumo, isLastTile, isFirstTurn, melds } = ctx;
  const closed = isClosedHand(ctx);
  const tiles = handTiles(ctx);
  const sets = setsOf(ctx, d);
  let limit = false;

  // ---- special shapes ------------------------------------------------
  if (d.form === 'thirteenOrphans') {
    add('Thirteen Orphans (十三么)', LIMIT);
    return finish(breakdown, { limit: true, handName: 'Thirteen Orphans' });
  }
  if (d.form === 'sevenPairs') {
    add('Seven Pairs (七對)', 4);
    if (isAllTerminalsAndHonors(tiles)) add('All Terminals and Honors (混老頭)', 4);
    else if (isAllTerminals(tiles)) add('All Terminals (清老頭)', 6);
    if (isFullFlush(tiles)) { add('Full Flush (清一色)', 7); }
    else if (isHalfFlush(tiles)) add('Half Flush (混一色)', 3);
    if (isAllSimples(tiles)) add('All Simples (斷么九)', 1);
  } else {
    // ---- flush family -------------------------------------------------
    if (isFullFlush(tiles)) add('Full Flush (清一色)', 7);
    else if (isHalfFlush(tiles)) add('Half Flush (混一色)', 3);

    if (isAllHonors(tiles)) { add('All Honors (字一色)', 10); limit = true; }
    else if (isAllTerminals(tiles)) add('All Terminals (清老頭)', 6);
    else if (isAllTerminalsAndHonors(tiles)) add('All Terminals and Honors (混老頭)', 4);

    if (isAllSimples(tiles)) add('All Simples (斷么九)', 1);

    // ---- pong family --------------------------------------------------
    if (isAllPungs(sets)) add('All Pungs (對對胡)', 3);

    const dragons = dragonPongCount(sets);
    if (dragons === 3) add('Big Three Dragons (大三元)', 8);
    else if (dragons === 2 && d.pair != null && isDragon(d.pair)) add('Small Three Dragons (小三元)', 4);

    const winds = windPongCount(sets);
    if (winds === 4) { add('Big Four Winds (大四喜)', LIMIT); limit = true; }
    else if (winds === 3 && d.pair != null && isWind(d.pair)) add('Small Four Winds (小四喜)', 6);

    const concealedThree = concealedTriplets(sets, ctx) >= 4 ? 4 : concealedTriplets(sets, ctx);
    if (concealedThree === 4) add('Four Concealed Triplets (四暗刻)', 8);
    else if (concealedThree === 3) add('Three Concealed Triplets (三暗刻)', 4);

    const kongs = melds.filter((m) => m.kind === 'kong').length;
    if (kongs === 4) { add('Four Kongs (四槓子)', LIMIT); limit = true; }
    else if (kongs === 3) add('Three Kongs (三槓子)', 4);

    // ---- chow family --------------------------------------------------
    const chowCount = sets.filter((s) => s.kind === 'chow').length;
    if (chowCount === 4) {
      // 平胡: four chows, non-value pair, two-sided wait
      const pairIsValue = d.pair != null && isValueHonor(d.pair, ctx.seatWind, ctx.roundWind);
      if (!pairIsValue && d.wait === 'ryanmen') add('All Chows (平胡)', 1);
    }
    if (duplicateChows(sets).length >= 2) add('Two Identical Chows (二盃口)', 3);
    else if (duplicateChows(sets).length === 1) add('One Identical Chows (一盃口)', 1);

    for (const suit of [0, 1, 2]) {
      if (hasPureStraight(sets, suit)) { add('Pure Straight (一氣通貫)', 3); break; }
    }
  }

  // ---- nine gates -------------------------------------------------------
  if (isNineGates(ctx)) { add('Nine Gates (九蓮寶燈)', LIMIT); limit = true; }

  // ---- honour pongs (1 fan each, not the dragon/wind compound hands) ----
  for (const t of [31, 32, 33]) {
    if (sets.some((s) => s.kind === 'pon' && s.tile === t)) add(`Dragon Pong (三元牌) ${['White', 'Green', 'Red'][t - 31]}`, 1);
  }
  if (sets.some((s) => s.kind === 'pon' && s.tile === ctx.seatWind)) {
    add('Seat Wind Pong (門風牌)', 1);
  }
  if (ctx.roundWind !== ctx.seatWind && sets.some((s) => s.kind === 'pon' && s.tile === ctx.roundWind)) {
    add('Round Wind Pong (圈風牌)', 1);
  }

  // ---- situational ------------------------------------------------------
  if (isTsumo) add('Self-draw (自摸)', 1);
  if (closed && !isTsumo) add('Concealed Hand (門前清)', 1);
  if (isFirstTurn) {
    if (ctx.dealer && isTsumo) { add('Heavenly Hand (天胡)', LIMIT); limit = true; }
    else if (!ctx.dealer && !isTsumo) { add('Earthly Hand (地胡)', LIMIT); limit = true; }
  }
  if (isLastTile) add(isTsumo ? 'Last Tile Draw (海底撈月)' : 'Last Tile Claim (河底撈魚)', 1);
  if (ctx.isRobKong) add('Robbing the Kong (搶槓)', 1);
  if (ctx.state?.rules?.kongReplacementWin && isTsumo) add('Kong Replacement (槓上開花)', 1);

  // ---- flowers ----------------------------------------------------------
  const flowers = (ctx.setAside ?? []).length;
  if (flowers) {
    add(`Flower Tiles (花牌) ×${flowers}`, flowers);
  }

  return finish(breakdown, { limit, handName: null });
}

function finish(breakdown, extra) {
  let total = breakdown.reduce((n, b) => n + b.value, 0);
  if (extra.limit) total = LIMIT;
  return { total, breakdown, ...extra };
}

export default defineRuleset({
  id: 'hongkong',
  name: 'Hong Kong (Cantonese)',
  family: 'chinese',
  description: '144 tiles with flowers, 13-tile hands, all melds allowed, 3 fan minimum. The classic fast, friendly ruleset.',
  tags: ['classic', 'flowers', 'fast'],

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
    minFan: 3,
    flowers: true,
    flowerReplacement: true,
    winForms: ['standard', 'sevenPairs', 'thirteenOrphans'],
    multipleRon: false,
  },

  scoring: {
    evaluate(ctx) {
      const decomps = decompositions(ctx);
      if (!decomps.length) {
        return { valid: false, points: 0, breakdown: [], reason: 'no valid hand shape' };
      }
      let best = null;
      for (const d of decomps) {
        const s = scoreDecomposition(ctx, d);
        if (!best || s.total > best.total) best = s;
      }
      const fan = best.total;
      const minimum = 3;
      return {
        valid: fan >= minimum,
        fan,
        points: fan,
        breakdown: best.breakdown,
        handName: best.handName ?? describeHand(best),
        reason: fan < minimum ? `needs ${minimum} fan (has ${fan})` : null,
      };
    },
  },
});

function describeHand(score) {
  const top = score.breakdown.slice().sort((a, b) => b.value - a.value)[0];
  return top ? top.name.split(' (')[0] : 'Win';
}
