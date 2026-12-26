/**
 * Ultimate Mahjong — shared hand analysis used by the variant scorers.
 *
 * `analyzeWin(ctx)` normalises a winning hand into every legal decomposition so
 * each ruleset can pick the highest-scoring interpretation.
 */

import {
  TILE_TYPES, isSuited, isHonor, isTerminal, isWind, isDragon, isTerminalOrHonor,
  suitOf, rankOf, isValueHonor, WIND_EAST, codeOf,
} from '../tiles.js';
import {
  decomposeStandard, isSevenPairs, isThirteenOrphans, isStandardWin,
  decomposeWithJokers, isSevenPairsWithJokers, waitShape, ORPHANS,
} from '../hand.js';
import { meldTiles, meldSize } from '../melds.js';

/** Full multiset of tiles in the hand (concealed + every meld tile). */
export function handTiles(ctx) {
  const tiles = [];
  for (let t = 0; t < TILE_TYPES; t++) {
    for (let i = 0; i < ctx.concealed[t]; i++) tiles.push(t);
  }
  for (const m of ctx.melds) tiles.push(...meldTiles(m));
  return tiles;
}

/** How many physical tiles the hand holds (kongs count four). */
export function handTileCount(ctx) {
  return ctx.concealed.reduce((a, b) => a + b, 0) + ctx.jokers
    + ctx.melds.reduce((n, m) => n + meldSize(m), 0);
}

/** True when no meld was claimed open (concealed kongs are still closed). */
export function isClosedHand(ctx) {
  return ctx.melds.every((m) => m.concealed);
}

/** All sets of the hand, declared melds first, as { kind, tile, concealed, meld }. */
export function setsOf(ctx, decomposition) {
  const out = [];
  for (const m of ctx.melds) {
    // Normalise to the vocabulary hand decompositions use: a declared pong or
    // kong is a 'pon' set, so every triplet helper in this module sees it.
    out.push({
      kind: m.kind === 'chow' ? 'chow' : 'pon',
      tile: m.tile,
      concealed: !!m.concealed,
      isKong: m.kind === 'kong',
      added: !!m.added,
      meld: m,
    });
  }
  if (decomposition) {
    for (const s of decomposition.sets) {
      out.push({ kind: s.kind, tile: s.tile, concealed: true, isKong: false });
    }
  }
  return out;
}

/**
 * Every decomposition of the winning hand.
 * @returns {Array<{form:string, pair:number|null, sets:Array, wait:string}>}
 */
export function decompositions(ctx) {
  const out = [];
  const meldCount = ctx.melds.length;
  const setsNeeded = (ctx.setsTotal ?? 4) - meldCount;
  const jokers = ctx.jokers ?? 0;

  if (jokers > 0) {
    // Wild tiles complete the hand: reuse the wild-aware decomposition and
    // flatten it into the same shape the scorers already consume. An all-wild
    // set has no tile, so it is reported as a triplet of `null`.
    for (const d of decomposeWithJokers(ctx.concealed, setsNeeded, jokers)) {
      const sets = d.sets.map((s) => (s.kind === 'joker'
        ? { kind: 'pon', tile: null, wilds: 3 }
        : { kind: s.kind, tile: s.tile, wilds: s.wilds ?? 0 }));
      out.push({ form: 'standard', pair: d.pair, sets, wait: 'other', wildsUsed: d.jokersUsed });
    }
    if (meldCount === 0 && isSevenPairsWithJokers(ctx.concealed, jokers)) {
      out.push({ form: 'sevenPairs', pair: null, sets: [], wait: 'tanki' });
    }
    return out;
  }

  const stdOk = isStandardWin(ctx.concealed, setsNeeded);
  if (stdOk) {
    const all = decomposeStandard(ctx.concealed, setsNeeded);
    for (const d of all) {
      const wait = ctx.winTile != null
        ? waitShape(ctx.concealed, ctx.winTile, d)
        : 'other';
      out.push({ form: 'standard', pair: d.pair, sets: d.sets, wait });
    }
  }
  if (meldCount === 0 && isSevenPairs(ctx.concealed)) {
    out.push({ form: 'sevenPairs', pair: null, sets: [], wait: 'tanki' });
  }
  if (meldCount === 0 && isThirteenOrphans(ctx.concealed)) {
    out.push({ form: 'thirteenOrphans', pair: null, sets: [], wait: 'kokushi' });
  }
  return out;
}

/** Run `fn` against the winning shape(s) and keep the best score object. */
export function bestOf(ctx, fn) {
  let best = null;
  const decomps = decompositions(ctx);
  if (!decomps.length) return null;
  for (const d of decomps) {
    const score = fn(d);
    if (!score) continue;
    if (!best || score.points > best.points || (score.points === best.points && (score.fan ?? 0) > (best.fan ?? 0))) {
      best = { ...score, decomposition: d };
    }
  }
  return best;
}

/* ------------------------------------------------------------------ *
 * Suit / composition predicates
 * ------------------------------------------------------------------ */

export function suitCounts(tiles) {
  const c = [0, 0, 0, 0]; // characters, bamboo, dots, honors
  for (const t of tiles) {
    if (isSuited(t)) c[suitOf(t)]++;
    else c[3]++;
  }
  return c;
}

export function isFullFlush(tiles) {
  const c = suitCounts(tiles);
  const suits = c.slice(0, 3).filter((n) => n > 0).length;
  return suits === 1 && c[3] === 0;
}

export function isHalfFlush(tiles) {
  const c = suitCounts(tiles);
  const suits = c.slice(0, 3).filter((n) => n > 0).length;
  return suits === 1 && c[3] > 0;
}

export function isAllHonors(tiles) {
  return tiles.every((t) => isHonor(t));
}

export function isAllTerminals(tiles) {
  return tiles.every((t) => isTerminal(t));
}

export function isAllTerminalsAndHonors(tiles) {
  return tiles.every((t) => isTerminalOrHonor(t));
}

export function isAllSimples(tiles) {
  return tiles.every((t) => isSuited(t) && !isTerminal(t));
}

export function pongsOf(sets, tile) {
  return sets.filter((s) => s.kind === 'pon' && s.tile === tile);
}

export function hasPong(sets, tile) {
  return pongsOf(sets, tile).length > 0;
}

/** Count of sets that are triplets/kongs (chow-free). */
export function tripletCount(sets) {
  return sets.filter((s) => s.kind === 'pon').length;
}

/** Concealed triplets: declared concealed kongs + triplets not completed by a ron. */
export function concealedTriplets(sets, ctx) {
  let n = 0;
  for (const s of sets) {
    if (s.kind !== 'pon') continue;
    if (s.meld) {
      if (s.meld.concealed) n++;
      continue;
    }
    // concealed triplet completed by ron does not count as concealed
    if (s.tile === ctx.winTile && !ctx.isTsumo) continue;
    n++;
  }
  return n;
}

export function isAllPungs(sets) {
  return sets.every((s) => s.kind === 'pon');
}

export function dragonPongCount(sets) {
  let n = 0;
  for (const t of [31, 32, 33]) if (hasPong(sets, t)) n++;
  return n;
}

export function windPongCount(sets) {
  let n = 0;
  for (const t of [27, 28, 29, 30]) if (hasPong(sets, t)) n++;
  return n;
}

/** Ranks present in a chow, e.g. [3,4,5]. */
export function chowRanks(tile) {
  return [rankOf(tile), rankOf(tile) + 1, rankOf(tile) + 2];
}

/** Two identical chows in the same suit (一盃口 / iipeikou). */
export function duplicateChows(sets) {
  const seen = new Map();
  const pairs = [];
  for (const s of sets) {
    if (s.kind !== 'chow') continue;
    const k = `${s.tile}`;
    if (seen.has(k)) pairs.push([seen.get(k), s]);
    else seen.set(k, s);
  }
  return pairs;
}

/** Terminals & honors present in the hand. */
export function terminalHonorCount(tiles) {
  return tiles.filter((t) => isTerminalOrHonor(t)).length;
}

export function countTile(tiles, tile) {
  return tiles.filter((t) => t === tile).length;
}

/** Sequence of all nine tiles of one suit (for pure straight / ittsuu). */
export function hasPureStraight(sets, suit) {
  const need = [1, 4, 7].map((r) => suit * 9 + (r - 1));
  return need.every((lo) => sets.some((s) => s.kind === 'chow' && s.tile === lo));
}

/** Nine gates: 1112345678999 + any tile of the same suit, closed. */
export function isNineGates(ctx) {
  if (ctx.melds.length || ctx.jokers) return false;
  if (!isFullFlush(handTiles(ctx))) return false;
  const counts = ctx.concealed;
  let suit = -1;
  for (let t = 0; t < TILE_TYPES; t++) if (counts[t]) { suit = suitOf(t); break; }
  if (suit < 0) return false;
  const base = suit * 9;
  const need = [3, 1, 1, 1, 1, 1, 1, 1, 3];
  for (let r = 0; r < 9; r++) {
    if (counts[base + r] < need[r]) return false;
  }
  return true;
}

export function isSevenPairsHand(ctx) {
  return ctx.melds.length === 0 && isSevenPairs(ctx.concealed);
}

export function isThirteenOrphansHand(ctx) {
  return ctx.melds.length === 0 && isThirteenOrphans(ctx.concealed);
}

/** All tiles are the same tile type (four kongs of one tile is impossible, so this is rare). */
export function isAllSameTile(tiles) {
  return new Set(tiles).size === 1;
}

/**
 * Dora: convert an indicator tile into the tile it "indicates".
 * Suits advance 1→2→…→9→1, winds E→S→W→N→E, dragons white→green→red→white.
 */
export function doraFromIndicator(indicator) {
  if (indicator == null || indicator < 0) return -1;
  if (isSuited(indicator)) {
    const suit = suitOf(indicator);
    const rank = rankOf(indicator); // 1..9
    const next = rank === 9 ? 1 : rank + 1;
    return suit * 9 + (next - 1);
  }
  if (isWind(indicator)) return 27 + ((indicator - 27 + 1) % 4);
  if (isDragon(indicator)) return 31 + ((indicator - 31 + 1) % 3);
  return -1;
}

/** Count dora among a tile multiset for a list of indicators. */
export function countDora(tiles, indicators) {
  let n = 0;
  for (const ind of indicators) {
    const d = doraFromIndicator(ind);
    if (d < 0) continue;
    n += countTile(tiles, d);
  }
  return n;
}

export function terminalHonorsList() {
  return ORPHANS.slice();
}

export { codeOf, isValueHonor, WIND_EAST, TILE_TYPES, isSuited, isHonor, isTerminal, isWind, isDragon, suitOf, rankOf };
