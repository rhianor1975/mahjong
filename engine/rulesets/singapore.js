/**
 * Ultimate Mahjong — Singaporean / Malaysian.
 *
 * 144 tiles (108 suited + 28 honors + 8 flowers/seasons), 13-tile hands, all
 * melds allowed. Flowers and seasons are set aside and replaced from the wall;
 * they score 1 fan each (and a flowerless hand scores 1 fan for 無花, a
 * Singaporean/Malaysian speciality). A hand needs **3 fan** to be declared and
 * the payout is capped at 5 fan (`rules.minFan: 3`, the "五番上限" ceiling used
 * by the common Singaporean 3-fan game).
 *
 *   points = fan, capped at 5   ·   fan = uncapped total
 *
 * The table used here — one widely published Singaporean/Malaysian "fan" table:
 *
 *   1 fan   自摸 Self-Draw · 无花 No Flowers · 花牌 Flower (each)
 *           三元牌 Dragon Pung (each) · 一般高 Pure Double Chow
 *           抢杠 Robbing the Kong · 杠上开花 Kong Replacement · 海底捞月 Last Tile
 *   2 fan   三色同順 Mixed Triple Chow · 一气通贯 Pure Straight · 全带么 Outside Hand
 *   3 fan   碰碰胡 All Pungs · 混一色 Half Flush · 小三元 Small Three Dragons
 *           小四喜 Small Four Winds · 一色三同順 Pure Triple Chow · 混老头 All Terminals and Honors
 *   4 fan   平胡 All Chows
 *   5 fan   清一色 Full Flush · 大三元 Big Three Dragons · 大四喜 Big Four Winds
 *           字一色 All Honors · 十三幺 Thirteen Orphans · 七對 Seven Pairs
 *           全么九 All Terminals · 一色四同順 Quadruple Chow · 九蓮寶燈 Nine Gates
 */

import { defineRuleset } from './base.js';
import {
  isTerminalOrHonor, isWind, isDragon, suitOf, rankOf, isValueHonor,
} from '../tiles.js';
import {
  decompositions, setsOf, handTiles, isFullFlush, isHalfFlush, isAllPungs,
  isAllHonors, isAllTerminals, isAllTerminalsAndHonors, dragonPongCount,
  windPongCount, hasPureStraight, isNineGates, hasPong,
} from './common.js';

/** A hand must be worth at least this many fan to be declared. */
const MIN_FAN = 3;
/** Singaporean payouts are capped at five fan. */
const FAN_CAP = 5;

/** Fan table: key → [display name, fan]. */
const P = {
  selfDraw: ['Self-Draw (自摸)', 1],
  noFlowers: ['No Flowers (无花)', 1],
  flowers: ['Flower Tiles (花牌)', 1],
  dragonPung: ['Dragon Pung (三元牌)', 1],
  pureDoubleChow: ['Pure Double Chow (一般高)', 1],
  robbingKong: ['Robbing the Kong (抢杠)', 1],
  kongReplacement: ['Kong Replacement (杠上开花)', 1],
  lastTile: ['Last Tile (海底捞月)', 1],

  mixedTripleChow: ['Mixed Triple Chow (三色同順)', 2],
  pureStraight: ['Pure Straight (一气通贯)', 2],
  outsideHand: ['Outside Hand (全带么)', 2],

  allPungs: ['All Pungs (碰碰胡)', 3],
  halfFlush: ['Half Flush (混一色)', 3],
  smallThreeDragons: ['Small Three Dragons (小三元)', 3],
  smallFourWinds: ['Small Four Winds (小四喜)', 3],
  pureTripleChow: ['Pure Triple Chow (一色三同順)', 3],
  allTerminalsHonors: ['All Terminals and Honors (混老头)', 3],

  allChows: ['All Chows (平胡)', 4],

  fullFlush: ['Full Flush (清一色)', 5],
  bigThreeDragons: ['Big Three Dragons (大三元)', 5],
  bigFourWinds: ['Big Four Winds (大四喜)', 5],
  allHonors: ['All Honors (字一色)', 5],
  thirteenOrphans: ['Thirteen Orphans (十三幺)', 5],
  sevenPairs: ['Seven Pairs (七對)', 5],
  allTerminals: ['All Terminals (全么九)', 5],
  quadrupleChow: ['Quadruple Chow (一色四同順)', 5],
  nineGates: ['Nine Gates (九蓮寶燈)', 5],
};

/** Patterns cancelled by a bigger pattern in the same hand. */
const EXCLUDES = {
  bigFourWinds: ['smallFourWinds'],
  bigThreeDragons: ['smallThreeDragons', 'dragonPung'],
  smallThreeDragons: ['dragonPung'],
  fullFlush: ['outsideHand'],
  allHonors: ['allPungs', 'allTerminalsHonors'],
  thirteenOrphans: ['outsideHand'],
  sevenPairs: ['allChows'],
  nineGates: ['fullFlush'],
  quadrupleChow: ['pureTripleChow', 'pureDoubleChow'],
  pureTripleChow: ['pureDoubleChow'],
};

function newSheet() {
  const items = [];
  const used = new Set();
  return {
    once(key) {
      if (used.has(key)) return;
      used.add(key);
      items.push({ key, name: P[key][0], value: P[key][1] });
    },
    items,
  };
}

function applyExclusions(items) {
  const present = new Set(items.map((i) => i.key));
  const dropped = new Set();
  for (const it of items) {
    for (const k of EXCLUDES[it.key] ?? []) if (present.has(k)) dropped.add(k);
  }
  return items.filter((i) => !dropped.has(i.key));
}

/* ------------------------------------------------------------------ *
 * Shape helpers
 * ------------------------------------------------------------------ */

/** Number of chows per "suit:rank" (rank = lowest rank of the run). */
function chowMap(sets) {
  const m = new Map();
  for (const s of sets) {
    if (s.kind !== 'chow') continue;
    const k = `${suitOf(s.tile)}:${rankOf(s.tile)}`;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

const pureTripleChow = (cm) => [...cm.values()].some((n) => n >= 3);
const quadrupleChow = (cm) => [...cm.values()].some((n) => n >= 4);
const pureDoubleChow = (cm) => [...cm.values()].some((n) => n >= 2);

function mixedTripleChow(cm) {
  for (let r = 1; r <= 7; r++) {
    if ([0, 1, 2].every((s) => (cm.get(`${s}:${r}`) ?? 0) > 0)) return true;
  }
  return false;
}

/** 全带么: every set and the pair holds a terminal or an honor. */
function setHasTerminalOrHonor(set) {
  if (set.kind === 'pon') return isTerminalOrHonor(set.tile);
  return rankOf(set.tile) === 1 || rankOf(set.tile) === 7;
}

/* ------------------------------------------------------------------ *
 * Scoring
 * ------------------------------------------------------------------ */

/** Score one decomposition of the winning hand. */
function scoreDecomposition(ctx, d) {
  const sheet = newSheet();
  const tiles = handTiles(ctx);
  const sets = setsOf(ctx, d);
  const pair = d.pair ?? -1;
  const { isTsumo } = ctx;

  if (d.form === 'thirteenOrphans') {
    sheet.once('thirteenOrphans');
  } else if (d.form === 'sevenPairs') {
    sheet.once('sevenPairs');
    if (isFullFlush(tiles)) sheet.once('fullFlush');
    else if (isHalfFlush(tiles)) sheet.once('halfFlush');
    if (isAllHonors(tiles)) sheet.once('allHonors');
    else if (isAllTerminalsAndHonors(tiles)) sheet.once('allTerminalsHonors');
  } else {
    /* ---- flush family ---- */
    if (isFullFlush(tiles)) sheet.once('fullFlush');
    else if (isHalfFlush(tiles)) sheet.once('halfFlush');

    /* ---- composition ---- */
    if (isAllHonors(tiles)) sheet.once('allHonors');
    else if (isAllTerminals(tiles)) sheet.once('allTerminals');
    else if (isAllTerminalsAndHonors(tiles)) sheet.once('allTerminalsHonors');

    /* ---- pungs ---- */
    if (isAllPungs(sets)) sheet.once('allPungs');

    const dragons = dragonPongCount(sets);
    if (dragons === 3) sheet.once('bigThreeDragons');
    else if (dragons === 2 && isDragon(pair)) sheet.once('smallThreeDragons');
    else {
      for (const t of [31, 32, 33]) if (hasPong(sets, t)) sheet.once('dragonPung');
    }

    const winds = windPongCount(sets);
    if (winds === 4) sheet.once('bigFourWinds');
    else if (winds === 3 && isWind(pair)) sheet.once('smallFourWinds');

    /* ---- chows ---- */
    const cm = chowMap(sets);
    if (quadrupleChow(cm)) sheet.once('quadrupleChow');
    else if (pureTripleChow(cm)) sheet.once('pureTripleChow');
    if (mixedTripleChow(cm)) sheet.once('mixedTripleChow');
    if ([0, 1, 2].some((s) => hasPureStraight(sets, s))) sheet.once('pureStraight');
    if (pureDoubleChow(cm)) sheet.once('pureDoubleChow');

    /* ---- 平胡: four chows and a non-value pair ---- */
    const chowCount = sets.filter((s) => s.kind === 'chow').length;
    if (chowCount === 4 && pair >= 0 && !isValueHonor(pair, ctx.seatWind, ctx.roundWind)) {
      sheet.once('allChows');
    }

    /* ---- 全带么 ---- */
    if (sets.every(setHasTerminalOrHonor) && isTerminalOrHonor(pair)) sheet.once('outsideHand');

    /* ---- 九蓮寶燈 ---- */
    if (isNineGates(ctx)) sheet.once('nineGates');
  }

  /* ---- situational ---- */
  if (isTsumo) sheet.once('selfDraw');
  if (ctx.isLastTile) sheet.once('lastTile');
  if (ctx.isRobKong) sheet.once('robbingKong');
  if (ctx.state?.rules?.kongReplacementWin && isTsumo) sheet.once('kongReplacement');

  /* ---- flowers: 1 fan each, or 1 fan when there are none ---- */
  const flowers = (ctx.setAside ?? []).length;
  const items = applyExclusions(sheet.items);
  if (flowers) {
    items.push({ key: 'flowers', name: `Flower Tiles (花牌) ×${flowers}`, value: flowers * P.flowers[1] });
  } else {
    items.push({ key: 'noFlowers', name: P.noFlowers[0], value: P.noFlowers[1] });
  }

  const raw = items.reduce((n, b) => n + b.value, 0);
  const top = items.slice().sort((a, b) => b.value - a.value)[0];
  return {
    raw,
    total: Math.min(raw, FAN_CAP),
    limit: raw > FAN_CAP,
    breakdown: items,
    handName: top ? top.name.split(' (')[0] : 'Win',
  };
}

export default defineRuleset({
  id: 'singapore',
  name: 'Singaporean / Malaysian',
  family: 'chinese',
  description: '144 tiles with flowers, 13-tile hands, all melds allowed, 3-fan minimum and a 5-fan ceiling. Flowers replace and score; a flowerless hand scores 1 fan.',
  tags: ['classic', 'flowers', 'fan'],

  tileSet: { suits: [0, 1, 2], honors: true, flowers: 8, jokers: 0, copies: 4,
    // the Singapore set adds four animals, two faces (two copies each)
    // and four joker tiles
    jokers: 4,
    extras: ['animals', 'faces'],
  },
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
    minFan: MIN_FAN,
    flowers: true,
    flowerReplacement: true,
    winForms: ['standard', 'sevenPairs', 'thirteenOrphans'],
    multipleRon: false,
  },

  scoring: {
    evaluate(ctx) {
      const decomps = decompositions(ctx);
      if (!decomps.length) {
        return { valid: false, points: 0, fan: 0, breakdown: [], reason: 'no legal hand shape' };
      }

      let best = null;
      for (const d of decomps) {
        const scored = scoreDecomposition(ctx, d);
        if (!best || scored.raw > best.raw) best = scored;
      }

      const fan = best.raw;
      const valid = fan >= MIN_FAN;
      return {
        valid,
        fan,
        points: best.total,
        breakdown: best.breakdown,
        handName: best.handName,
        limit: best.limit,
        reason: valid ? null : `needs ${MIN_FAN} fan (has ${fan})`,
      };
    },
  },
});
