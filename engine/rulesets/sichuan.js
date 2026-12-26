/**
 * Ultimate Mahjong — Sichuan Blood Battle (四川血戰到底).
 *
 * 108 tiles (three suits, no honors, no flowers), 13-tile hands, four players.
 * Every player voids one suit before play (缺一門 / "missing suit"): the tiles
 * of that suit are shed and no valid win may contain one. There is no minimum
 * fan — any legal hand may be declared. After a win the winner leaves the table
 * and the remaining players fight on (血戰到底 / "blood battle") until only one
 * player is left or the wall runs dry. Several players may win off the same
 * discard (一炮多響), so the discarder pays each winner.
 *
 * ── Scoring convention ───────────────────────────────────────────────────
 * Sichuan mahjong is scored with a 底分 (base stake) that is doubled once per
 * 番 (fan). This implementation fixes:
 *
 *     points = BASE × 2^fan          with BASE = 1
 *     fan    = sum of the fan values of every pattern found in the hand
 *
 * so 平胡 (a plain win with no pattern at all) is 0 fan → 1 point, 對對胡
 * (1 fan) → 2 points, 清一色 (2 fan) → 4 points, 龍七對 (3 fan) → 8 points, …
 * A self-draw, robbing a kong, a kong-replacement win, the last tile and each
 * 根 (a set of four identical tiles) all add fan, i.e. double the score.
 * The table is capped at 封頂 MAX_FAN = 8 fan (256 points).
 *
 * 天胡 / 地胡 are rare situational bonuses valued at +4 / +3 fan here.
 */

import { defineRuleset } from './base.js';
import { TILE_TYPES, isTerminal, rankOf, suitOf } from '../tiles.js';
import {
  decompositions, setsOf, handTiles, isFullFlush, isAllPungs,
} from './common.js';

/** Fan values of the Sichuan table. */
const FAN = {
  ALL_PUNGS: 1, // 對對胡 — every set is a triplet/kong
  FULL_FLUSH: 2, // 清一色 — one suit only
  SEVEN_PAIRS: 2, // 七對 — seven pairs
  DRAGON_SEVEN_PAIRS: 3, // 龍七對 — seven pairs containing a set of four
  CLEAR_DRAGON_SEVEN_PAIRS: 2, // 清龍七對 — flush bonus on top of 龍七對
  ALL_PUNGS_258: 3, // 將對 — all pungs of 2 / 5 / 8
  TERMINAL_IN_EVERY_SET: 1, // 帶幺九 — every set holds a terminal
  ALL_SETS_WITH_TERMINALS: 2, // 全帶幺 — every set *and* the pair holds a terminal
  SINGLE_WAIT_MELDED: 1, // 金鉤釣 — every set melded, win on the single pair tile
  ROOT: 1, // 根 — each set of four identical tiles
  SELF_DRAW: 1, // 自摸
  ROB_KONG: 1, // 搶槓胡
  KONG_REPLACEMENT: 1, // 槓上開花
  LAST_TILE: 1, // 海底撈月
  HEAVENLY: 4, // 天胡 — dealer wins on the dealt hand
  EARTHLY: 3, // 地胡 — non-dealer wins on the first go-around
};

/** 封頂: the hand is capped at this many fan (256 points). */
const MAX_FAN = 8;

const BASE = 1;

/** Ranks that make a 將對 (2 / 5 / 8). */
const MIDDLE_RANKS = new Set([2, 5, 8]);

/* ------------------------------------------------------------------ *
 * Context helpers
 * ------------------------------------------------------------------ */

/**
 * The winner's void suit (缺一門), or null when no map is available.
 *
 * The contract says `ctx.state` is the game *state* and that the void suits
 * live in `ctx.state.rules.missingSuit`; the engine's `evaluateWin`, however,
 * passes the `Game` instance as `ctx.state`, so the real map is one level
 * deeper at `ctx.state.state.rules.missingSuit`. Both shapes are accepted, and
 * a bare `rules.missingSuit === true` (the flag, not a map) is ignored.
 */
function voidSuitOf(ctx) {
  const maps = [
    ctx.state?.rules?.missingSuit, // contract path: ctx.state === state
    ctx.state?.state?.rules?.missingSuit, // engine path: ctx.state === game
    ctx.missingSuit, // explicit override, handy for tests
  ];
  for (const map of maps) {
    if (!map || typeof map !== 'object') continue;
    const suit = map[ctx.seat];
    if (suit === 0 || suit === 1 || suit === 2) return suit;
  }
  return null;
}

/** True when the win came on the replacement tile of a kong (槓上開花). */
function kongReplacementWin(ctx) {
  return !!(ctx.state?.rules?.kongReplacementWin || ctx.state?.state?.rules?.kongReplacementWin);
}

/* ------------------------------------------------------------------ *
 * Shape helpers
 * ------------------------------------------------------------------ */

/** Number of tile types the hand holds four copies of (根, kongs included). */
function countRoots(tiles) {
  const counts = new Map();
  for (const t of tiles) counts.set(t, (counts.get(t) || 0) + 1);
  let roots = 0;
  for (const n of counts.values()) if (n >= 4) roots++;
  return roots;
}

/**
 * Sichuan seven pairs: fourteen tiles in seven pairs, where four identical
 * tiles count as two pairs (that upgrade is 龍七對). The engine's own
 * `isSevenPairs` rejects quads (four of a kind breaks it), so this ruleset
 * detects the shape itself.
 *
 * @returns {{roots:number}|null} roots = number of four-of-a-kind pairs
 */
function sevenPairsShape(ctx) {
  if (ctx.melds.length || ctx.jokers) return null;
  let total = 0;
  let pairs = 0;
  let roots = 0;
  for (let t = 0; t < TILE_TYPES; t++) {
    const n = ctx.concealed[t];
    if (!n) continue;
    if (n % 2 !== 0) return null; // a lone tile breaks seven pairs
    total += n;
    pairs += n / 2;
    if (n >= 4) roots++;
  }
  if (total !== 14 || pairs !== 7) return null;
  return { roots };
}

/** 帶幺九: a set contains a terminal (123 / 789 chow, 1 / 9 triplet). */
function setHasTerminal(set) {
  if (set.kind === 'pon') return isTerminal(set.tile);
  const rank = rankOf(set.tile); // low tile of the chow
  return rank === 1 || rank === 7;
}

/** 將對: every set and the pair are triplets of 2, 5 or 8. */
function isAllPungs258(sets, pair) {
  if (pair == null || !MIDDLE_RANKS.has(rankOf(pair))) return false;
  return sets.every((s) => s.kind === 'pon' && MIDDLE_RANKS.has(rankOf(s.tile)));
}

/** Highest-value pattern name, without the CJK suffix. */
function topPattern(breakdown) {
  const top = breakdown.slice().sort((a, b) => b.value - a.value)[0];
  return top ? top.name.split(' (')[0] : 'Win';
}

/* ------------------------------------------------------------------ *
 * Scoring one interpretation
 * ------------------------------------------------------------------ */

/**
 * Score one decomposition.
 * @returns {{fan:number, points:number, breakdown:Array, capped:boolean, handName:string}}
 */
function scoreDecomposition(ctx, d) {
  const breakdown = [];
  const add = (name, value) => { if (value > 0) breakdown.push({ name, value }); };

  const tiles = handTiles(ctx);
  const sets = setsOf(ctx, d);
  const flush = isFullFlush(tiles);
  const roots = countRoots(tiles);

  // ---- the shape of the hand -----------------------------------------
  if (d.form === 'sevenPairs') {
    if (roots > 0) {
      // 龍七對 already accounts for the first set of four; extra quads are 根
      add('Dragon Seven Pairs (龍七對)', FAN.DRAGON_SEVEN_PAIRS);
      if (roots > 1) add(`Roots ×${roots - 1} (根)`, (roots - 1) * FAN.ROOT);
      if (flush) add('Clear Dragon Seven Pairs (清龍七對)', FAN.CLEAR_DRAGON_SEVEN_PAIRS);
    } else {
      add('Seven Pairs (七對)', FAN.SEVEN_PAIRS);
      if (flush) add('Full Flush (清一色)', FAN.FULL_FLUSH);
    }
  } else {
    if (flush) add('Full Flush (清一色)', FAN.FULL_FLUSH);

    if (isAllPungs(sets)) {
      // 將對 supersedes 對對胡 rather than stacking with it
      if (isAllPungs258(sets, d.pair)) add('All Pungs of 2/5/8 (將對)', FAN.ALL_PUNGS_258);
      else add('All Pungs (對對胡)', FAN.ALL_PUNGS);
    }

    if (sets.length && sets.every(setHasTerminal)) {
      if (d.pair != null && isTerminal(d.pair)) {
        add('Terminals in Every Set and Pair (全帶幺)', FAN.ALL_SETS_WITH_TERMINALS);
      } else {
        add('Terminal in Every Set (帶幺九)', FAN.TERMINAL_IN_EVERY_SET);
      }
    }

    // 金鉤釣: all four sets are melded, the win completes the pair on one tile
    if (ctx.melds.length === 4 && d.pair != null && d.pair === ctx.winTile) {
      add('Single Tile Wait on a Melded Hand (金鉤釣)', FAN.SINGLE_WAIT_MELDED);
    }

    if (roots > 0) add(`Roots ×${roots} (根)`, roots * FAN.ROOT);
  }

  // A hand with no pattern at all is a plain 平胡 worth the bare base stake.
  if (breakdown.length === 0) breakdown.push({ name: 'Basic Win (平胡)', value: 0 });

  // ---- situational ----------------------------------------------------
  if (ctx.isTsumo) add('Self-draw (自摸)', FAN.SELF_DRAW);
  if (ctx.isRobKong) add('Robbing the Kong (搶槓胡)', FAN.ROB_KONG);
  if (kongReplacementWin(ctx)) add('Kong Replacement Win (槓上開花)', FAN.KONG_REPLACEMENT);
  if (ctx.isLastTile) add('Last Tile (海底撈月)', FAN.LAST_TILE);
  if (ctx.isFirstTurn) {
    if (ctx.dealer && ctx.isTsumo) add('Heavenly Hand (天胡)', FAN.HEAVENLY);
    else if (!ctx.dealer && !ctx.isTsumo) add('Earthly Hand (地胡)', FAN.EARTHLY);
  }

  const raw = breakdown.reduce((n, b) => n + b.value, 0);
  const fan = Math.min(raw, MAX_FAN);
  return {
    fan,
    points: BASE * (2 ** fan),
    breakdown,
    capped: raw > MAX_FAN,
    handName: topPattern(breakdown),
  };
}

/* ------------------------------------------------------------------ *
 * Ruleset
 * ------------------------------------------------------------------ */

export default defineRuleset({
  id: 'sichuan',
  name: 'Sichuan Blood Battle (血戰到底)',
  family: 'chinese',
  description: '108 tiles, no honors. Everyone voids one suit before play and nobody may chow; winners leave and the rest fight on until one player stands.',
  tags: ['fast', 'blood-battle', 'missing-suit', 'no-honors'],

  tileSet: { suits: [0, 1, 2], honors: false, flowers: 0, jokers: 0, copies: 4 },
  handSize: 13,
  seats: 4,

  rules: {
    // runs may only be built from your own draws, never claimed (不能吃牌)
    chow: false,
    pong: true,
    kong: true,
    concealedKong: true,
    addedKong: true,
    robKong: true,
    missingSuit: true,
    bloodBattle: true,
    mustHu: true,
    minFan: 0,
    // no honors exist, so thirteen orphans is impossible here
    winForms: ['standard', 'sevenPairs'],
    yakuRequired: false,
    // several players may win on the same discard (一炮多響)
    multipleRon: true,
    flowers: false,
    flowerReplacement: false,
    forcedClaims: false,
    kuikaeForbidden: false,
  },

  scoring: {
    /**
     * Fan multiplier scoring: `points = 1 × 2^fan`, capped at 封頂 8 fan.
     * Settlement uses the engine default — the discarder pays on a discard win
     * (every discarder-side winner on a 一炮多響) and every remaining player
     * pays the winner on a self-draw.
     */
    evaluate(ctx) {
      // 1. 缺一門 — the hand may not hold a single tile of the void suit.
      const voidSuit = voidSuitOf(ctx);
      if (voidSuit != null) {
        const offending = handTiles(ctx).filter((t) => suitOf(t) === voidSuit);
        if (offending.length) {
          return {
            valid: false,
            points: 0,
            fan: 0,
            breakdown: [],
            handName: 'Void Suit',
            reason: `hand still holds ${offending.length} tile(s) of the void suit (缺一門)`,
          };
        }
      }

      // 2. Every legal interpretation of the hand.
      const allowed = ctx.winForms ?? ['standard', 'sevenPairs'];
      const candidates = [];
      const sevenPairs = sevenPairsShape(ctx);
      if (sevenPairs && allowed.includes('sevenPairs')) {
        candidates.push({ form: 'sevenPairs', pair: null, sets: [], wait: 'tanki' });
      }
      for (const d of decompositions(ctx)) {
        if (!allowed.includes(d.form)) continue;
        if (d.form === 'sevenPairs' && sevenPairs) continue; // scored above
        candidates.push(d);
      }
      if (!candidates.length) {
        return { valid: false, points: 0, fan: 0, breakdown: [], reason: 'no valid hand shape' };
      }

      // 3. Keep the most valuable interpretation.
      let best = null;
      for (const d of candidates) {
        const score = scoreDecomposition(ctx, d);
        if (!best || score.points > best.points || (score.points === best.points && score.fan > best.fan)) {
          best = score;
        }
      }

      const minFan = ctx.ruleset?.rules?.minFan ?? 0;
      const valid = best.fan >= minFan;
      return {
        valid,
        points: best.points,
        fan: best.fan,
        breakdown: best.breakdown,
        handName: best.handName,
        limit: best.capped,
        reason: valid ? null : `needs ${minFan} fan (has ${best.fan})`,
      };
    },
  },
});
