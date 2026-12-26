/**
 * Ultimate Mahjong — Taiwanese 16-tile.
 *
 * 144 tiles (108 suited + 28 honors + 8 flowers/seasons), 4 players, all melds
 * allowed, and **16-tile hands**: every player holds 16 tiles and a winning hand
 * is 17 tiles — five sets plus a pair. The engine builds the hand shape from
 * `setsTotal`, which this ruleset sets at 5 (see `setsTotal: 5` below and the
 * `normalize()` helper, because `evaluateWin()` does not put `setsTotal` into
 * the ctx object it builds).
 *
 * Scoring is in **tai** (台), the Taiwanese unit. Flowers and seasons score
 * 1 tai each and are replaced from the wall. A win needs at least 1 tai
 * (`rules.minFan: 1`): a bare hand with nothing at all scores 0 and may not be
 * declared.
 *
 *   points = total tai
 *
 * The table used (a common Taiwanese 16-tile table):
 *
 *   24 tai  天和 Heavenly Hand
 *   16 tai  地和 Earthly Hand · 大四喜 Big Four Winds · 字一色 All Honors
 *    8 tai  大三元 Big Three Dragons · 清一色 Full Flush · 小四喜 Small Four Winds
 *           五暗刻 Five Concealed Pungs
 *    5 tai  四暗刻 Four Concealed Pungs
 *    4 tai  混一色 Half Flush · 碰碰胡 All Pungs · 七對 Seven Pairs
 *           小三元 Small Three Dragons · 混老頭 All Terminals and Honors
 *    3 tai  一色三同順 Pure Triple Chow · 門清自摸 Concealed Self-Draw
 *    2 tai  平胡 All Chows · 三暗刻 Three Concealed Pungs · 全求人 Melded Hand
 *           三色同順 Mixed Triple Chow · 海底摸月/河底撈魚 Last Tile
 *    1 tai  門清 Concealed · 自摸 Self-Draw · 花牌 Flower (each) · 三元牌 Dragon
 *           圈風刻 Prevalent Wind · 門風刻 Seat Wind · 獨聽 Single Wait
 *           一般高 Pure Double Chow · 槓上開花 Kong Replacement · 搶槓 Robbing the Kong
 */

import { defineRuleset } from './base.js';
import {
  TILE_TYPES, isSuited, isWind, isDragon, suitOf, rankOf, isValueHonor,
} from '../tiles.js';
import {
  decompositions, setsOf, handTiles, isClosedHand, isFullFlush, isHalfFlush,
  isAllPungs, isAllHonors, isAllTerminalsAndHonors, concealedTriplets,
  dragonPongCount, windPongCount, duplicateChows, hasPong,
} from './common.js';

/** 16-tile hands are five sets plus a pair. */
const SETS_TOTAL = 5;
/** A win must be worth at least one tai. */
const MIN_TAI = 1;

/** Taiwanese tai table: key → [display name, tai]. */
const T = {
  heavenly: ['Heavenly Hand (天和)', 24],
  earthly: ['Earthly Hand (地和)', 16],
  bigFourWinds: ['Big Four Winds (大四喜)', 16],
  allHonors: ['All Honors (字一色)', 16],
  bigThreeDragons: ['Big Three Dragons (大三元)', 8],
  fullFlush: ['Full Flush (清一色)', 8],
  smallFourWinds: ['Small Four Winds (小四喜)', 8],
  fiveConcealed: ['Five Concealed Pungs (五暗刻)', 8],
  fourConcealed: ['Four Concealed Pungs (四暗刻)', 5],
  halfFlush: ['Half Flush (混一色)', 4],
  allPungs: ['All Pungs (碰碰胡)', 4],
  sevenPairs: ['Seven Pairs (七對)', 4],
  smallThreeDragons: ['Small Three Dragons (小三元)', 4],
  allTerminalsHonors: ['All Terminals and Honors (混老頭)', 4],
  pureTripleChow: ['Pure Triple Chow (一色三同順)', 3],
  concealedSelfDraw: ['Concealed Self-Draw (門清自摸)', 3],
  allChows: ['All Chows (平胡)', 2],
  threeConcealed: ['Three Concealed Pungs (三暗刻)', 2],
  meldedHand: ['Melded Hand (全求人)', 2],
  mixedTripleChow: ['Mixed Triple Chow (三色同順)', 2],
  lastTile: ['Last Tile (海底摸月)', 2],
  concealedHand: ['Concealed Hand (門清)', 1],
  selfDraw: ['Self-Draw (自摸)', 1],
  dragonPung: ['Dragon Pung (三元牌)', 1],
  prevalentWind: ['Prevalent Wind (圈風刻)', 1],
  seatWind: ['Seat Wind (門風刻)', 1],
  singleWait: ['Single Wait (獨聽)', 1],
  pureDoubleChow: ['Pure Double Chow (一般高)', 1],
  kongReplacement: ['Kong Replacement (槓上開花)', 1],
  robbingKong: ['Robbing the Kong (搶槓)', 1],
  flowers: ['Flower Tiles (花牌)', 1],
};

/** Non-combination rules (Taiwanese hands do not stack these twice). */
const EXCLUDES = {
  heavenly: ['earthly', 'concealedSelfDraw', 'concealedHand', 'selfDraw'],
  earthly: ['concealedSelfDraw', 'concealedHand', 'selfDraw'],
  bigFourWinds: ['smallFourWinds', 'prevalentWind', 'seatWind', 'allPungs'],
  allHonors: ['allPungs', 'allTerminalsHonors'],
  bigThreeDragons: ['smallThreeDragons', 'dragonPung'],
  smallThreeDragons: ['dragonPung'],
  smallFourWinds: ['prevalentWind', 'seatWind'],
  fiveConcealed: ['fourConcealed', 'threeConcealed', 'allPungs'],
  fourConcealed: ['threeConcealed', 'allPungs'],
  threeConcealed: ['allPungs'],
  allPungs: [],
  allTerminalsHonors: ['allPungs'],
  concealedSelfDraw: ['concealedHand', 'selfDraw'],
  pureTripleChow: ['pureDoubleChow'],
};

function newSheet() {
  const items = [];
  const used = new Set();
  return {
    once(key) {
      if (used.has(key)) return;
      used.add(key);
      items.push({ key, name: T[key][0], value: T[key][1] });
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

/** Number of chows of each rank, keyed "suit:rank". */
function chowMap(sets) {
  const m = new Map();
  for (const s of sets) {
    if (s.kind !== 'chow') continue;
    const k = `${suitOf(s.tile)}:${rankOf(s.tile)}`;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

function pureTripleChow(cm) {
  return [...cm.values()].some((n) => n >= 3);
}

function mixedTripleChow(cm) {
  for (let r = 1; r <= 7; r++) {
    if ([0, 1, 2].every((s) => (cm.get(`${s}:${r}`) ?? 0) > 0)) return true;
  }
  return false;
}

/**
 * 七對 in the 16-tile game: the winner holds 17 tiles, so the pair hand is
 * seven pairs plus one completed triplet (2 × 7 + 3 = 17). A pair hand with no
 * triplet is impossible in a 17-tile win, so this is the whole pair family.
 */
function pairHand(ctx) {
  if (ctx.melds.length || ctx.jokers) return null;
  const counts = ctx.concealed;
  let pairs = 0;
  let triplets = 0;
  let total = 0;
  let setTile = -1;
  for (let t = 0; t < TILE_TYPES; t++) {
    const n = counts[t];
    if (!n) continue;
    total += n;
    if (n === 2) pairs++;
    else if (n === 3) { triplets++; setTile = t; } else return null;
  }
  if (total !== SETS_TOTAL * 3 + 2 || pairs !== 7 || triplets !== 1) return null;
  return {
    form: 'sevenPairs',
    pair: null,
    sets: [{ kind: 'pon', tile: setTile, concealed: true }],
    wait: 'other',
  };
}

/**
 * The engine's `evaluateWin()` does not pass `setsTotal`, and `common.js` falls
 * back to 4 sets. Normalise a shallow copy so a 16-tile hand is analysed as
 * five sets + pair.
 */
function normalize(ctx) {
  if ((ctx.setsTotal ?? ctx.ruleset?.setsTotal) === SETS_TOTAL) return ctx;
  return { ...ctx, setsTotal: SETS_TOTAL };
}

/* ------------------------------------------------------------------ *
 * Scoring
 * ------------------------------------------------------------------ */

function scoreShape(ctx, shape) {
  const sheet = newSheet();
  const tiles = handTiles(ctx);
  const closed = isClosedHand(ctx);
  const { isTsumo } = ctx;

  if (shape.form === 'sevenPairs') {
    sheet.once('sevenPairs');
    if (isFullFlush(tiles)) sheet.once('fullFlush');
    else if (isHalfFlush(tiles)) sheet.once('halfFlush');
    if (isAllHonors(tiles)) sheet.once('allHonors');
    else if (isAllTerminalsAndHonors(tiles)) sheet.once('allTerminalsHonors');
    if (closed) {
      if (isTsumo) sheet.once('concealedSelfDraw');
      else sheet.once('concealedHand');
    } else if (isTsumo) sheet.once('selfDraw');
    return finish(ctx, applyExclusions(sheet.items));
  }

  const sets = setsOf(ctx, shape);
  const pair = shape.pair ?? -1;
  const cm = chowMap(sets);
  const chowCount = sets.filter((s) => s.kind === 'chow').length;

  /* ---- special hands ---- */
  // 天和 / 地和: dealer wins on the deal, or a non-dealer wins in the first
  // go-around before anyone has settled in.
  if (ctx.isFirstTurn) {
    if (ctx.dealer && isTsumo) sheet.once('heavenly');
    else if (!ctx.dealer) sheet.once('earthly');
  }

  /* ---- flush family ---- */
  if (isFullFlush(tiles)) sheet.once('fullFlush');
  else if (isHalfFlush(tiles)) sheet.once('halfFlush');

  /* ---- composition ---- */
  if (isAllHonors(tiles)) sheet.once('allHonors');
  else if (isAllTerminalsAndHonors(tiles)) sheet.once('allTerminalsHonors');

  /* ---- winds and dragons ---- */
  const dragons = dragonPongCount(sets);
  if (dragons === 3) sheet.once('bigThreeDragons');
  else if (dragons === 2 && isDragon(pair)) sheet.once('smallThreeDragons');
  else {
    for (const t of [31, 32, 33]) if (hasPong(sets, t)) sheet.once('dragonPung');
  }

  const winds = windPongCount(sets);
  if (winds === 4) sheet.once('bigFourWinds');
  else if (winds === 3 && isWind(pair)) sheet.once('smallFourWinds');
  else {
    if (hasPong(sets, ctx.seatWind)) sheet.once('seatWind');
    if (hasPong(sets, ctx.roundWind)) sheet.once('prevalentWind');
  }

  /* ---- pungs ---- */
  if (isAllPungs(sets)) sheet.once('allPungs');
  const cTrip = concealedTriplets(sets, ctx);
  if (cTrip >= 5) sheet.once('fiveConcealed');
  else if (cTrip === 4) sheet.once('fourConcealed');
  else if (cTrip === 3) sheet.once('threeConcealed');

  /* ---- chows ---- */
  if (pureTripleChow(cm)) sheet.once('pureTripleChow');
  if (mixedTripleChow(cm)) sheet.once('mixedTripleChow');
  if (duplicateChows(sets).length >= 1) sheet.once('pureDoubleChow');

  /* ---- all chows (平胡): five chows and a numbered, non-value pair ---- */
  if (chowCount === SETS_TOTAL && isSuited(pair) && !isValueHonor(pair, ctx.seatWind, ctx.roundWind)) {
    sheet.once('allChows');
  }

  /* ---- waits ---- */
  if (shape.wait === 'tanki' || shape.wait === 'kanchan' || shape.wait === 'penchan') {
    sheet.once('singleWait');
  }

  /* ---- situational ---- */
  if (closed) {
    if (isTsumo) sheet.once('concealedSelfDraw');
    else sheet.once('concealedHand');
  } else {
    if (isTsumo) sheet.once('selfDraw');
    else if (ctx.melds.length === SETS_TOTAL) sheet.once('meldedHand');
  }
  if (ctx.isLastTile) sheet.once('lastTile');
  if (ctx.isRobKong) sheet.once('robbingKong');
  if (ctx.state?.rules?.kongReplacementWin && isTsumo) sheet.once('kongReplacement');

  return finish(ctx, applyExclusions(sheet.items));
}

/** Add flowers, sum the tai and build the result object. */
function finish(ctx, items) {
  const breakdown = items.slice();
  const flowers = (ctx.setAside ?? []).length;
  if (flowers) {
    breakdown.push({ key: 'flowers', name: `Flower Tiles (花牌) ×${flowers}`, value: flowers * T.flowers[1] });
  }
  const total = breakdown.reduce((n, b) => n + b.value, 0);
  const top = breakdown.slice().sort((a, b) => b.value - a.value)[0];
  return {
    total,
    breakdown,
    limit: false,
    handName: top ? top.name.split(' (')[0] : 'Win',
  };
}

export default defineRuleset({
  id: 'taiwanese',
  name: 'Taiwanese 16-tile',
  family: 'chinese',
  description: '144 tiles with flowers, 4 players, and big 16-tile hands: five sets plus a pair (17 tiles) to win. Scoring is in tai with a 1-tai minimum.',
  tags: ['classic', 'flowers', '16-tile'],

  tileSet: { suits: [0, 1, 2], honors: true, flowers: 8, jokers: 0, copies: 4 },
  handSize: 16,
  /** 16-tile hands are five sets + pair — the engine reads this for the shape. */
  setsTotal: SETS_TOTAL,
  seats: 4,

  rules: {
    chow: true,
    pong: true,
    kong: true,
    concealedKong: true,
    addedKong: true,
    robKong: true,
    chowFromLeftOnly: true,
    minFan: MIN_TAI,
    flowers: true,
    flowerReplacement: true,
    /** 16-tile special hands only: standard five-sets-plus-pair or seven pairs. */
    winForms: ['standard', 'sevenPairs'],
    multipleRon: false,
  },

  scoring: {
    evaluate(ctx) {
      const view = normalize(ctx);
      const shapes = [...decompositions(view)];
      const pairs = pairHand(view);
      if (pairs) shapes.push(pairs);

      if (!shapes.length) {
        return { valid: false, points: 0, fan: 0, breakdown: [], reason: 'no legal hand shape' };
      }

      let best = null;
      for (const shape of shapes) {
        const scored = scoreShape(view, shape);
        if (!best || scored.total > best.total) best = scored;
      }

      const tai = best.total;
      const valid = tai >= MIN_TAI;
      return {
        valid,
        fan: tai,
        points: tai,
        breakdown: best.breakdown,
        handName: best.handName,
        limit: best.limit,
        reason: valid ? null : `needs ${MIN_TAI} tai (has ${tai})`,
      };
    },
  },
});
