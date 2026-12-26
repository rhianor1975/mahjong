/**
 * Ultimate Mahjong — Chinese Classical (Old Chinese / 古典麻將).
 *
 * The older Chinese scoring game that the 1998 MCR rule book later standardised:
 * 144 tiles (108 suited + 28 honors + 8 flowers/seasons), 13-tile hands, all
 * melds allowed, **8-fan minimum**, flowers 1 fan each. Unlike MCR it has no
 * consolation "chicken hand" — a hand that scores nothing simply cannot be
 * declared — and it keeps the classic limit hands 天和 (heavenly), 地和
 * (earthly) and 人和 (hand of man). 平和 (All Chows) still requires a two-sided
 * wait here, the older reading that riichi later inherited.
 *
 *   points = total fan
 *
 * Implemented patterns (50+): 天和 88 · 地和 64 · 人和 32 · 大四喜 88 ·
 * 大三元 88 · 十三幺 88 · 九蓮寶燈 88 · 四杠 88 · 綠一色 88 · 連七對 88 ·
 * 清幺九 64 · 小四喜 64 · 小三元 64 · 字一色 64 · 四暗刻 64 · 一色双龍會 64 ·
 * 一色四同順 48 · 一色四節高 48 · 一色四步高 32 · 三杠 32 · 混幺九 32 ·
 * 七對 24 · 全雙刻 24 · 清一色 24 · 一色三同順 24 · 一色三節高 24 · 全大/全中/全小 24 ·
 * 一氣通貫 16 · 三色雙龍會 16 · 一色三步高 16 · 全帶五 16 · 三同刻 16 · 三暗刻 16 ·
 * 大于五/小于五 12 · 三風刻 12 · 花龍 8 · 推不倒 8 · 三色三同順 8 · 三色三節高 8 ·
 * 海底撈月 8 · 河底撈魚 8 · 杠上開花 8 · 搶杠和 8 · 碰碰和 6 · 混一色 6 ·
 * 三色三步高 6 · 五門齊 6 · 全求人 6 · 双箭刻 6 · 全帶么 4 · 不求人 4 ·
 * 双明杠 4 · 双暗杠 6 · 和絕張 4 · 箭刻 2 · 圈風刻 2 · 門風刻 2 · 門前清 2 ·
 * 平和 2 · 四歸一 2 · 双同刻 2 · 双暗刻 2 · 暗杠 2 · 斷么 2 · 一般高 1 ·
 * 喜相逢 1 · 連六 1 · 老少副 1 · 么九刻 1 · 明杠 1 · 缺一門 1 · 無字 1 ·
 * 邊張 1 · 坎張 1 · 單釣將 1 · 自摸 1 · 花牌 1.
 */

import { defineRuleset } from './base.js';
import {
  TILE_TYPES, isSuited, isHonor, isTerminal, isTerminalOrHonor, isWind, isDragon,
  suitOf, rankOf, isValueHonor,
} from '../tiles.js';
import {
  decompositions, setsOf, handTiles, isClosedHand, isFullFlush, isHalfFlush,
  isAllPungs, isAllHonors, isAllTerminals, isAllTerminalsAndHonors, isAllSimples,
  concealedTriplets, dragonPongCount, windPongCount, hasPureStraight, isNineGates,
  hasPong,
} from './common.js';

/** The classical minimum: a hand must be worth at least 8 fan. */
const MIN_FAN = 8;
/** Practical ceiling of the classical table used here. */
const CLASSICAL_MAX = 332;

/* ------------------------------------------------------------------ *
 * Fan table — key → [display name, fan value]
 * ------------------------------------------------------------------ */

const P = {
  /* ---- limit hands ---- */
  heavenly: ['Heavenly Hand (天和)', 88],
  earthly: ['Earthly Hand (地和)', 64],
  handOfMan: ['Hand of Man (人和)', 32],
  bigFourWinds: ['Big Four Winds (大四喜)', 88],
  bigThreeDragons: ['Big Three Dragons (大三元)', 88],
  allGreen: ['All Green (綠一色)', 88],
  thirteenOrphans: ['Thirteen Orphans (十三幺)', 88],
  nineGates: ['Nine Gates (九蓮寶燈)', 88],
  fourKongs: ['Four Kongs (四杠)', 88],
  sevenShiftedPairs: ['Seven Shifted Pairs (連七對)', 88],

  /* ---- 64 fan ---- */
  allTerminals: ['All Terminals (清幺九)', 64],
  littleFourWinds: ['Little Four Winds (小四喜)', 64],
  littleThreeDragons: ['Little Three Dragons (小三元)', 64],
  allHonors: ['All Honors (字一色)', 64],
  fourConcealedPungs: ['Four Concealed Pungs (四暗刻)', 64],
  pureTerminalChows: ['Pure Terminal Chows (一色双龍會)', 64],

  /* ---- 48 fan ---- */
  quadrupleChow: ['Quadruple Chow (一色四同順)', 48],
  fourPureShiftedPungs: ['Four Pure Shifted Pungs (一色四節高)', 48],

  /* ---- 32 fan ---- */
  fourPureShiftedChows: ['Four Pure Shifted Chows (一色四步高)', 32],
  threeKongs: ['Three Kongs (三杠)', 32],
  allTerminalsHonors: ['All Terminals and Honors (混幺九)', 32],

  /* ---- 24 fan ---- */
  sevenPairs: ['Seven Pairs (七對)', 24],
  allEvenPungs: ['All Even Pungs (全雙刻)', 24],
  fullFlush: ['Full Flush (清一色)', 24],
  pureTripleChow: ['Pure Triple Chow (一色三同順)', 24],
  pureShiftedPungs: ['Pure Shifted Pungs (一色三節高)', 24],
  upperTiles: ['Upper Tiles (全大)', 24],
  middleTiles: ['Middle Tiles (全中)', 24],
  lowerTiles: ['Lower Tiles (全小)', 24],

  /* ---- 16 fan ---- */
  pureStraight: ['Pure Straight (一氣通貫)', 16],
  threeSuitedTerminalChows: ['Three-Suited Terminal Chows (三色雙龍會)', 16],
  pureShiftedChows: ['Pure Shifted Chows (一色三步高)', 16],
  allFives: ['All Fives (全帶五)', 16],
  triplePung: ['Triple Pung (三同刻)', 16],
  threeConcealedPungs: ['Three Concealed Pungs (三暗刻)', 16],

  /* ---- 12 fan ---- */
  upperFour: ['Upper Four (大于五)', 12],
  lowerFour: ['Lower Four (小于五)', 12],
  bigThreeWinds: ['Big Three Winds (三風刻)', 12],

  /* ---- 8 fan ---- */
  mixedStraight: ['Mixed Straight (花龍)', 8],
  reversible: ['Reversible Tiles (推不倒)', 8],
  mixedTripleChow: ['Mixed Triple Chow (三色三同順)', 8],
  mixedShiftedPungs: ['Mixed Shifted Pungs (三色三節高)', 8],
  lastTileDraw: ['Last Tile Draw (海底撈月)', 8],
  lastTileClaim: ['Last Tile Claim (河底撈魚)', 8],
  outWithReplacement: ['Kong Replacement (杠上開花)', 8],
  robbingKong: ['Robbing the Kong (搶杠和)', 8],

  /* ---- 6 fan ---- */
  allPungs: ['All Pungs (碰碰和)', 6],
  halfFlush: ['Half Flush (混一色)', 6],
  mixedShiftedChows: ['Mixed Shifted Chows (三色三步高)', 6],
  allTypes: ['All Types (五門齊)', 6],
  meldedHand: ['Melded Hand (全求人)', 6],
  twoDragonPungs: ['Two Dragon Pungs (双箭刻)', 6],
  twoConcealedKongs: ['Two Concealed Kongs (双暗杠)', 6],

  /* ---- 4 fan ---- */
  outsideHand: ['Outside Hand (全帶么)', 4],
  fullyConcealedHand: ['Fully Concealed Hand (不求人)', 4],
  twoMeldedKongs: ['Two Melded Kongs (双明杠)', 4],
  lastTileOfKind: ['Last Tile of its Kind (和絕張)', 4],

  /* ---- 2 fan ---- */
  dragonPung: ['Dragon Pung (箭刻)', 2],
  prevalentWind: ['Prevalent Wind (圈風刻)', 2],
  seatWindPung: ['Seat Wind (門風刻)', 2],
  concealedHand: ['Concealed Hand (門前清)', 2],
  allChows: ['All Chows (平和)', 2],
  tileHog: ['Tile Hog (四歸一)', 2],
  doublePung: ['Double Pung (双同刻)', 2],
  twoConcealedPungs: ['Two Concealed Pungs (双暗刻)', 2],
  concealedKong: ['Concealed Kong (暗杠)', 2],
  allSimples: ['All Simples (斷么)', 2],

  /* ---- 1 fan ---- */
  pureDoubleChow: ['Pure Double Chow (一般高)', 1],
  mixedDoubleChow: ['Mixed Double Chow (喜相逢)', 1],
  shortStraight: ['Short Straight (連六)', 1],
  twoTerminalChows: ['Two Terminal Chows (老少副)', 1],
  pungTerminalHonor: ['Pung of Terminals or Honors (么九刻)', 1],
  meldedKong: ['Melded Kong (明杠)', 1],
  oneVoidedSuit: ['One Voided Suit (缺一門)', 1],
  noHonors: ['No Honors (無字)', 1],
  edgeWait: ['Edge Wait (邊張)', 1],
  closedWait: ['Closed Wait (坎張)', 1],
  singleWait: ['Single Wait (單釣將)', 1],
  selfDrawn: ['Self-Drawn (自摸)', 1],
};

/** Non-combination rules (不重複原則): `a` cancels every key listed for it. */
const EXCLUDES = {
  heavenly: ['earthly', 'handOfMan', 'fullyConcealedHand', 'concealedHand', 'selfDrawn'],
  earthly: ['handOfMan', 'fullyConcealedHand', 'concealedHand', 'selfDrawn'],
  handOfMan: ['selfDrawn'],
  bigFourWinds: ['bigThreeWinds', 'allPungs', 'prevalentWind', 'seatWindPung', 'pungTerminalHonor'],
  bigThreeDragons: ['twoDragonPungs', 'dragonPung'],
  allGreen: ['halfFlush'],
  thirteenOrphans: ['allTypes', 'concealedHand', 'singleWait', 'noHonors'],
  nineGates: ['fullFlush', 'concealedHand', 'noHonors', 'pungTerminalHonor'],
  fourKongs: ['threeKongs', 'twoMeldedKongs', 'twoConcealedKongs', 'meldedKong', 'concealedKong'],
  sevenShiftedPairs: ['sevenPairs', 'fullFlush', 'concealedHand', 'singleWait', 'noHonors'],

  allTerminals: ['allPungs', 'outsideHand', 'pungTerminalHonor', 'doublePung', 'noHonors', 'allTypes'],
  littleFourWinds: ['bigThreeWinds', 'pungTerminalHonor'],
  littleThreeDragons: ['twoDragonPungs', 'dragonPung'],
  allHonors: ['allPungs', 'outsideHand', 'pungTerminalHonor', 'doublePung', 'allTypes'],
  fourConcealedPungs: ['allPungs', 'concealedHand', 'twoConcealedPungs', 'threeConcealedPungs'],
  pureTerminalChows: ['fullFlush', 'allChows', 'pureDoubleChow', 'twoTerminalChows', 'noHonors', 'oneVoidedSuit'],

  quadrupleChow: ['pureTripleChow', 'pureDoubleChow', 'tileHog'],
  fourPureShiftedPungs: ['pureShiftedPungs', 'allPungs'],

  fourPureShiftedChows: ['pureShiftedChows'],
  threeKongs: ['twoMeldedKongs', 'twoConcealedKongs', 'meldedKong', 'concealedKong'],
  allTerminalsHonors: ['allPungs', 'outsideHand', 'pungTerminalHonor', 'doublePung', 'allTypes'],

  sevenPairs: ['concealedHand', 'singleWait'],
  allEvenPungs: ['allPungs', 'allSimples', 'noHonors'],
  pureTripleChow: ['pureDoubleChow'],
  pureShiftedPungs: ['allPungs'],
  upperTiles: ['noHonors', 'upperFour'],
  middleTiles: ['noHonors'],
  lowerTiles: ['noHonors', 'lowerFour'],

  pureStraight: ['shortStraight', 'twoTerminalChows'],
  threeSuitedTerminalChows: ['twoTerminalChows'],
  allFives: ['noHonors'],
  triplePung: ['doublePung'],
  threeConcealedPungs: ['twoConcealedPungs'],

  upperFour: ['noHonors'],
  lowerFour: ['noHonors'],
  bigThreeWinds: ['pungTerminalHonor'],

  fullFlush: ['noHonors', 'oneVoidedSuit'],
  allChows: ['noHonors'],
  allSimples: ['noHonors'],
  oneVoidedSuit: ['noHonors'],
  twoConcealedKongs: ['concealedKong'],
  fullyConcealedHand: ['concealedHand', 'selfDrawn'],
  meldedHand: ['concealedHand'],
};

const PERMS = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
const SUITS = [0, 1, 2];

/* ------------------------------------------------------------------ *
 * Scoring sheet
 * ------------------------------------------------------------------ */

function newSheet() {
  const items = [];
  const used = new Set();
  return {
    once(key) {
      if (used.has(key)) return;
      used.add(key);
      items.push({ key, name: P[key][0], value: P[key][1] });
    },
    each(key) {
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

/** "suit:rank" → number of chows starting at that rank. */
function chowMap(sets) {
  const m = new Map();
  for (const s of sets) {
    if (s.kind !== 'chow') continue;
    const k = `${suitOf(s.tile)}:${rankOf(s.tile)}`;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

/** "suit:rank" → number of pungs/kongs at that rank. */
function pungMap(sets) {
  const m = new Map();
  for (const s of sets) {
    if (s.kind !== 'pon') continue;
    const k = isSuited(s.tile) ? `${suitOf(s.tile)}:${rankOf(s.tile)}` : `h:${s.tile}`;
    m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

const chowsAt = (m, suit, rank) => m.get(`${suit}:${rank}`) ?? 0;
const pungsAt = (m, suit, rank) => m.get(`${suit}:${rank}`) ?? 0;

const pureTripleChow = (cm) => [...cm.values()].some((n) => n >= 3);
const quadrupleChow = (cm) => [...cm.values()].some((n) => n >= 4);
const pureDoubleChow = (cm) => [...cm.values()].some((n) => n >= 2);

function mixedTripleChow(cm) {
  for (let r = 1; r <= 7; r++) {
    if (SUITS.every((s) => chowsAt(cm, s, r) > 0)) return true;
  }
  return false;
}

function mixedDoubleChow(cm) {
  for (let r = 1; r <= 7; r++) {
    if (SUITS.filter((s) => chowsAt(cm, s, r) > 0).length >= 2) return true;
  }
  return false;
}

/** 一色三步高: three chows in one suit stepping by 1 or 2. */
function pureShiftedChows(cm) {
  for (const s of SUITS) {
    for (let r = 1; r <= 5; r++) {
      if (chowsAt(cm, s, r) && chowsAt(cm, s, r + 1) && chowsAt(cm, s, r + 2)) return true;
    }
    for (let r = 1; r <= 3; r++) {
      if (chowsAt(cm, s, r) && chowsAt(cm, s, r + 2) && chowsAt(cm, s, r + 4)) return true;
    }
  }
  return false;
}

/** 一色四步高: four chows in one suit stepping by 1 or 2. */
function fourPureShiftedChows(cm) {
  for (const s of SUITS) {
    for (let r = 1; r <= 4; r++) {
      if (chowsAt(cm, s, r) && chowsAt(cm, s, r + 1)
        && chowsAt(cm, s, r + 2) && chowsAt(cm, s, r + 3)) return true;
    }
    if (chowsAt(cm, s, 1) && chowsAt(cm, s, 3) && chowsAt(cm, s, 5) && chowsAt(cm, s, 7)) return true;
  }
  return false;
}

/** 三色三步高: stepping chows across the three suits. */
function mixedShiftedChows(cm) {
  for (let r = 1; r <= 5; r++) {
    for (const [a, b, c] of PERMS) {
      if (chowsAt(cm, a, r) && chowsAt(cm, b, r + 1) && chowsAt(cm, c, r + 2)) return true;
    }
  }
  return false;
}

/** 花龍: 123 / 456 / 789 in three different suits. */
function mixedStraight(cm) {
  for (const [a, b, c] of PERMS) {
    if (chowsAt(cm, a, 1) && chowsAt(cm, b, 4) && chowsAt(cm, c, 7)) return true;
  }
  return false;
}

/** 連六: two chows of one suit making six consecutive ranks. */
function shortStraight(cm) {
  for (const s of SUITS) {
    for (let r = 1; r <= 4; r++) {
      if (chowsAt(cm, s, r) && chowsAt(cm, s, r + 3)) return true;
    }
  }
  return false;
}

/** 老少副: 123 and 789 of the same suit. */
function twoTerminalChows(cm) {
  return SUITS.some((s) => chowsAt(cm, s, 1) && chowsAt(cm, s, 7));
}

/** 一色三節高: three pungs of consecutive ranks in one suit. */
function pureShiftedPungs(pm) {
  for (const s of SUITS) {
    for (let r = 1; r <= 7; r++) {
      if (pungsAt(pm, s, r) && pungsAt(pm, s, r + 1) && pungsAt(pm, s, r + 2)) return true;
    }
  }
  return false;
}

/** 一色四節高: four pungs of consecutive ranks in one suit. */
function fourPureShiftedPungs(pm) {
  for (const s of SUITS) {
    for (let r = 1; r <= 6; r++) {
      if (pungsAt(pm, s, r) && pungsAt(pm, s, r + 1)
        && pungsAt(pm, s, r + 2) && pungsAt(pm, s, r + 3)) return true;
    }
  }
  return false;
}

/** 三色三節高: stepping pungs across the three suits. */
function mixedShiftedPungs(pm) {
  for (let r = 1; r <= 7; r++) {
    for (const [a, b, c] of PERMS) {
      if (pungsAt(pm, a, r) && pungsAt(pm, b, r + 1) && pungsAt(pm, c, r + 2)) return true;
    }
  }
  return false;
}

/** 三同刻: the same rank as a pung in all three suits. */
function triplePung(pm) {
  for (let r = 1; r <= 9; r++) {
    if (SUITS.every((s) => pungsAt(pm, s, r))) return true;
  }
  return false;
}

/** 双同刻: the same rank as a pung in two suits. */
function doublePung(pm) {
  for (let r = 1; r <= 9; r++) {
    if (SUITS.filter((s) => pungsAt(pm, s, r)).length >= 2) return true;
  }
  return false;
}

/** 一色双龍會: two 123 + two 789 chows and a pair of fives in one suit. */
function isPureTerminalChows(cm, pairTile, sets) {
  if (sets.length !== 4) return false;
  if (!isSuited(pairTile) || rankOf(pairTile) !== 5) return false;
  const s = suitOf(pairTile);
  return chowsAt(cm, s, 1) >= 2 && chowsAt(cm, s, 7) >= 2;
}

/** 三色雙龍會: 123 + 789 in two suits, pair of fives in the third. */
function isThreeSuitedTerminalChows(cm, pairTile, sets) {
  if (sets.length !== 4) return false;
  if (!isSuited(pairTile) || rankOf(pairTile) !== 5) return false;
  const third = suitOf(pairTile);
  const withDragon = SUITS.filter((s) => chowsAt(cm, s, 1) >= 1 && chowsAt(cm, s, 7) >= 1);
  return withDragon.length === 2 && withDragon.every((s) => s !== third);
}

/** 全帶五 / 全帶么 helpers. */
function setHasRank(set, rank) {
  if (set.kind === 'pon') return isSuited(set.tile) && rankOf(set.tile) === rank;
  return rankOf(set.tile) <= rank && rank <= rankOf(set.tile) + 2;
}

function setHasTerminalOrHonor(set) {
  if (set.kind === 'pon') return isTerminalOrHonor(set.tile);
  return rankOf(set.tile) === 1 || rankOf(set.tile) === 7;
}

/** Ranks of every tile, or null when the hand holds an honor. */
function pureRanks(tiles) {
  if (tiles.some((t) => !isSuited(t))) return null;
  return tiles.map(rankOf);
}

function allTypes(tiles) {
  const suits = SUITS.filter((s) => tiles.some((t) => isSuited(t) && suitOf(t) === s));
  if (suits.length < 3) return false;
  return tiles.some(isWind) && tiles.some(isDragon);
}

/** 全雙刻: every set is a pung of an even rank and the pair is even too. */
function isAllEvenPungs(sets, pairTile) {
  if (!sets.every((s) => s.kind === 'pon' && isSuited(s.tile) && rankOf(s.tile) % 2 === 0)) return false;
  return isSuited(pairTile) && rankOf(pairTile) % 2 === 0;
}

/** 連七對: seven pairs of consecutive tiles in one suit. */
function isSevenShiftedPairs(ctx) {
  if (ctx.melds.length) return false;
  let suit = -1;
  let lowest = 99;
  let highest = -1;
  let kinds = 0;
  for (let t = 0; t < TILE_TYPES; t++) {
    if (!ctx.concealed[t]) continue;
    if (ctx.concealed[t] !== 2 || !isSuited(t)) return false;
    const s = suitOf(t);
    if (suit >= 0 && s !== suit) return false;
    suit = s;
    lowest = Math.min(lowest, rankOf(t));
    highest = Math.max(highest, rankOf(t));
    kinds++;
  }
  return kinds === 7 && highest - lowest === 6;
}

/** 綠一色: only 2s 3s 4s 6s 8s and the green dragon. */
const GREEN_TILES = new Set([10, 11, 12, 14, 16, 32]);
const isAllGreen = (tiles) => tiles.every((t) => GREEN_TILES.has(t));

/** 推不倒: tiles that read the same upside-down. */
const REVERSIBLE_TILES = new Set([
  18, 19, 20, 21, 22, 25, 26, // 1p 2p 3p 4p 5p 8p 9p
  10, 12, 13, 14, 16, 17, // 2s 4s 5s 6s 8s 9s
  31, // white dragon
]);
const isReversible = (tiles) => tiles.every((t) => REVERSIBLE_TILES.has(t));

/** 四歸一: four copies of a tile held as a pung + extra, not as a kong. */
function hasTileHog(ctx, tiles) {
  const kongTiles = new Set(ctx.melds.filter((m) => m.kind === 'kong').map((m) => m.tile));
  const counts = new Map();
  for (const t of tiles) counts.set(t, (counts.get(t) ?? 0) + 1);
  for (const [t, n] of counts) {
    if (n === 4 && !kongTiles.has(t)) return true;
  }
  return false;
}

/** 和絕張: every copy of the winning tile is accounted for in the discards. */
function isLastTileOfKind(ctx) {
  const t = ctx.winTile;
  const st = ctx.state;
  if (t == null || t < 0) return false;
  const piles = st?.discards ?? [];
  if (!piles.some((p) => (p?.length ?? 0) > 0)) return false;
  let visible = ctx.concealed[t] ?? 0;
  for (const m of ctx.melds) if (m.tile === t) visible += m.kind === 'kong' ? 4 : 3;
  for (const pile of piles) {
    for (const d of pile) {
      if ((d?.tile ?? d) === t && !d?.claimed) visible++;
    }
  }
  for (const h of st?.hands ?? []) {
    for (const m of h.melds ?? []) if (m.tile === t) visible += m.kind === 'kong' ? 4 : 3;
  }
  return visible >= 4;
}

/* ------------------------------------------------------------------ *
 * Main scorer
 * ------------------------------------------------------------------ */

function scoreShape(ctx, shape) {
  const { pair, wait, form } = shape;
  const sets = setsOf(ctx, shape);
  const sheet = newSheet();
  const tiles = handTiles(ctx);
  const closed = isClosedHand(ctx);
  const { isTsumo, isLastTile } = ctx;

  const pairTile = pair ?? -1;
  const cm = chowMap(sets);
  const pm = pungMap(sets);
  const chowCount = sets.filter((s) => s.kind === 'chow').length;
  const noHonors = tiles.every((t) => !isHonor(t));
  const voids = SUITS.filter((s) => !tiles.some((t) => isSuited(t) && suitOf(t) === s)).length;

  /* ---- 天和 / 地和 / 人和: wins in the very first go-around ---- */
  if (ctx.isFirstTurn) {
    if (ctx.dealer && isTsumo) sheet.once('heavenly');
    else if (!ctx.dealer && !isTsumo) sheet.once('earthly');
    else if (!ctx.dealer && isTsumo) sheet.once('handOfMan');
  }

  /* ---- special shapes ---- */
  if (form === 'thirteenOrphans') {
    sheet.once('thirteenOrphans');
  } else if (form === 'sevenPairs') {
    sheet.once('sevenPairs');
    if (isSevenShiftedPairs(ctx)) sheet.once('sevenShiftedPairs');
    if (isFullFlush(tiles)) sheet.once('fullFlush');
    else if (isHalfFlush(tiles)) sheet.once('halfFlush');
    if (isAllGreen(tiles)) sheet.once('allGreen');
    if (isAllTerminals(tiles)) sheet.once('allTerminals');
    else if (isAllHonors(tiles)) sheet.once('allHonors');
    else if (isAllTerminalsAndHonors(tiles)) sheet.once('allTerminalsHonors');
    if (isAllSimples(tiles)) sheet.once('allSimples');
    if (isReversible(tiles)) sheet.once('reversible');
    if (allTypes(tiles)) sheet.once('allTypes');
    if (noHonors) sheet.once('noHonors');
    if (voids === 1) sheet.once('oneVoidedSuit');
  } else {
    /* ---- composition ---- */
    if (isAllGreen(tiles)) sheet.once('allGreen');
    if (isFullFlush(tiles)) sheet.once('fullFlush');
    else if (isHalfFlush(tiles)) sheet.once('halfFlush');
    if (isAllTerminals(tiles)) sheet.once('allTerminals');
    else if (isAllHonors(tiles)) sheet.once('allHonors');
    else if (isAllTerminalsAndHonors(tiles)) sheet.once('allTerminalsHonors');
    if (isAllSimples(tiles)) sheet.once('allSimples');
    if (isReversible(tiles)) sheet.once('reversible');
    if (isAllEvenPungs(sets, pairTile)) sheet.once('allEvenPungs');
    if (isNineGates(ctx)) sheet.once('nineGates');

    const ranks = pureRanks(tiles);
    if (ranks) {
      if (ranks.every((r) => r >= 7)) sheet.once('upperTiles');
      else if (ranks.every((r) => r >= 4 && r <= 6)) sheet.once('middleTiles');
      else if (ranks.every((r) => r <= 3)) sheet.once('lowerTiles');
      else if (ranks.every((r) => r >= 6)) sheet.once('upperFour');
      else if (ranks.every((r) => r <= 4)) sheet.once('lowerFour');
    }

    /* ---- winds and dragons ---- */
    const dragons = dragonPongCount(sets);
    if (dragons === 3) sheet.once('bigThreeDragons');
    else if (dragons === 2 && isDragon(pairTile)) sheet.once('littleThreeDragons');
    else if (dragons === 2) sheet.once('twoDragonPungs');
    else if (dragons === 1) sheet.once('dragonPung');

    const winds = windPongCount(sets);
    if (winds === 4) sheet.once('bigFourWinds');
    else if (winds === 3 && isWind(pairTile)) sheet.once('littleFourWinds');
    else if (winds === 3) sheet.once('bigThreeWinds');
    else if (winds >= 1) {
      if (hasPong(sets, ctx.seatWind)) sheet.once('seatWindPung');
      if (hasPong(sets, ctx.roundWind)) sheet.once('prevalentWind');
    }

    /* ---- pungs ---- */
    if (isAllPungs(sets)) sheet.once('allPungs');
    const cTrip = concealedTriplets(sets, ctx);
    if (cTrip >= 4) sheet.once('fourConcealedPungs');
    else if (cTrip === 3) sheet.once('threeConcealedPungs');
    else if (cTrip === 2) sheet.once('twoConcealedPungs');

    if (fourPureShiftedPungs(pm)) sheet.once('fourPureShiftedPungs');
    else if (pureShiftedPungs(pm)) sheet.once('pureShiftedPungs');
    if (mixedShiftedPungs(pm)) sheet.once('mixedShiftedPungs');
    if (triplePung(pm)) sheet.once('triplePung');
    else if (doublePung(pm)) sheet.once('doublePung');

    /* ---- chows ---- */
    if (quadrupleChow(cm)) sheet.once('quadrupleChow');
    else if (pureTripleChow(cm)) sheet.once('pureTripleChow');
    if (fourPureShiftedChows(cm)) sheet.once('fourPureShiftedChows');
    else if (pureShiftedChows(cm)) sheet.once('pureShiftedChows');
    if (mixedTripleChow(cm)) sheet.once('mixedTripleChow');
    if (mixedShiftedChows(cm)) sheet.once('mixedShiftedChows');
    if (SUITS.some((s) => hasPureStraight(sets, s))) sheet.once('pureStraight');
    if (mixedStraight(cm)) sheet.once('mixedStraight');
    if (isPureTerminalChows(cm, pairTile, sets)) sheet.once('pureTerminalChows');
    if (isThreeSuitedTerminalChows(cm, pairTile, sets)) sheet.once('threeSuitedTerminalChows');
    if (pureDoubleChow(cm)) sheet.once('pureDoubleChow');
    if (mixedDoubleChow(cm)) sheet.once('mixedDoubleChow');
    if (shortStraight(cm)) sheet.once('shortStraight');
    if (twoTerminalChows(cm)) sheet.once('twoTerminalChows');

    /* ---- 平和: four chows, numbered non-value pair, two-sided wait ---- */
    if (chowCount === 4 && noHonors && isSuited(pairTile) && wait === 'ryanmen') {
      sheet.once('allChows');
    }

    /* ---- hand-wide predicates ---- */
    if (sets.every((s) => setHasRank(s, 5)) && isSuited(pairTile) && rankOf(pairTile) === 5) {
      sheet.once('allFives');
    }
    if (sets.every(setHasTerminalOrHonor) && isTerminalOrHonor(pairTile)) sheet.once('outsideHand');
    if (allTypes(tiles)) sheet.once('allTypes');
    if (noHonors) sheet.once('noHonors');
    if (voids === 1) sheet.once('oneVoidedSuit');

    /* ---- wait shape ---- */
    if (wait === 'penchan') sheet.once('edgeWait');
    else if (wait === 'kanchan') sheet.once('closedWait');
    else if (wait === 'tanki') sheet.once('singleWait');

    if (hasTileHog(ctx, tiles)) sheet.once('tileHog');

    /* ---- 么九刻: terminal pungs and non-value wind pungs ---- */
    for (const s of sets) {
      if (s.kind !== 'pon') continue;
      if (isTerminal(s.tile)) sheet.each('pungTerminalHonor');
      else if (isWind(s.tile) && !isValueHonor(s.tile, ctx.seatWind, ctx.roundWind)) {
        sheet.each('pungTerminalHonor');
      }
    }
  }

  /* ---- kongs ---- */
  const kongs = ctx.melds.filter((m) => m.kind === 'kong');
  const meldedKongs = kongs.filter((m) => !m.concealed).length;
  const concealedKongs = kongs.filter((m) => m.concealed).length;
  if (kongs.length === 4) sheet.once('fourKongs');
  else if (kongs.length === 3) sheet.once('threeKongs');
  if (meldedKongs >= 2) sheet.once('twoMeldedKongs');
  else if (meldedKongs === 1) sheet.once('meldedKong');
  if (concealedKongs >= 2) sheet.once('twoConcealedKongs');
  else if (concealedKongs === 1) sheet.once('concealedKong');

  /* ---- situational ---- */
  if (isTsumo) sheet.once('selfDrawn');
  if (isLastTile) sheet.once(isTsumo ? 'lastTileDraw' : 'lastTileClaim');
  if (ctx.isRobKong) sheet.once('robbingKong');
  if (ctx.state?.rules?.kongReplacementWin && isTsumo) sheet.once('outWithReplacement');
  if (closed) sheet.once(isTsumo ? 'fullyConcealedHand' : 'concealedHand');
  else if (ctx.melds.length === 4 && !isTsumo) sheet.once('meldedHand');
  if (isLastTileOfKind(ctx)) sheet.once('lastTileOfKind');

  /* ---- flowers ---- */
  const breakdown = applyExclusions(sheet.items);
  const flowers = (ctx.setAside ?? []).length;
  if (flowers) {
    breakdown.push({ key: 'flowers', name: `Flower Tiles (花牌) ×${flowers}`, value: flowers });
  }

  let total = breakdown.reduce((n, b) => n + b.value, 0);
  let limit = false;
  if (total > CLASSICAL_MAX) { total = CLASSICAL_MAX; limit = true; }

  const top = breakdown.slice().sort((a, b) => b.value - a.value)[0];
  return { total, breakdown, limit, handName: top ? top.name.split(' (')[0] : 'Win' };
}

export default defineRuleset({
  id: 'classical',
  name: 'Chinese Classical',
  family: 'chinese',
  description: 'Old Chinese (classical) scoring: 144 tiles with flowers, 13-tile hands, all melds allowed, 8-fan minimum, no chicken hand, with the classical limit hands 天和/地和/人和.',
  tags: ['classic', 'old-style', 'flowers', 'fan'],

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
      for (const shape of decomps) {
        const scored = scoreShape(ctx, shape);
        if (!best || scored.total > best.total) best = scored;
      }

      const fan = best.total;
      const valid = fan >= MIN_FAN;
      return {
        valid,
        fan,
        points: fan,
        breakdown: best.breakdown,
        handName: best.handName,
        limit: best.limit,
        reason: valid ? null : `needs ${MIN_FAN} fan (has ${fan})`,
      };
    },
  },
});
