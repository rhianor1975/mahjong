/**
 * Ultimate Mahjong — American (NMJL style) Mahjong.
 *
 * 152 tiles (108 suited + 28 honors + 8 flowers/seasons + 8 jokers), 13-tile
 * hands, 4 players. There is no yaku requirement and no minimum score: the
 * whole game is played against a published **hand card**. A player may declare
 * a win only when the 14 tiles they hold (jokers counted as wild cards) exactly
 * fill one of the hand patterns printed on the card.
 *
 * ---------------------------------------------------------------------------
 * HOW THE MATCHER WORKS
 * ---------------------------------------------------------------------------
 * A card pattern is stored as a list of *demands*. A demand is the multiset of
 * the 14 tile types the pattern asks for, e.g. "NEWS" is
 *
 *     E E E  S S S  W W W  N N N  + a pair of any number tile
 *
 * Every tile type the hand physically holds (concealed tiles plus the tiles
 * locked in declared melds) must be *covered* by the demand, and the demand's
 * total must equal `concealed + jokers + 3 × melds`. Jokers are the difference:
 *
 *     natural tiles  ⊆  demand          →   the remaining demand slots are
 *     demand total   =  natural + J         filled by the J jokers.
 *
 * That single check is the whole "wild card" rule, and it is exact: because the
 * totals match, `natural ⊆ demand` implies exactly J empty slots. A hand can
 * therefore never over-fill a pattern (extra tiles of a type the pattern does
 * not want are rejected outright) and never under-fill it either.
 *
 * Because the engine models a hand as `14 − 3 × melds` concealed tiles, every
 * declared meld is counted as a **three-tile set** on the card (a kong gives
 * three tiles of its type; the fourth, replacement-draw tile is bookkeeping and
 * is what the engine already excludes from `ctx.concealed`). The consequence is
 * honest: a pattern that asks for a *quad* must be filled with four natural
 * tiles in hand — if you expose the kong you are down to three "card" tiles of
 * that type and the quad hand no longer completes.
 *
 * Jokers in this engine are tile types 42..49, which are disjoint from the 34
 * normal types, so a joker can never be mistaken for a tile it "already is".
 * A hand made up entirely of jokers is rejected (NMJL forbids it) — every valid
 * hand must contain at least one natural tile.
 *
 * The scorer deliberately does NOT call `decompositions()`. Most card hands
 * (`222 333 444 555 66`, quads, quints, `EEE SSS WWW NNN PP`) are not
 * 4-sets-plus-a-pair in the classical sense, so the classical analyser returns
 * `[]` for them. The card is the only authority.
 */

import { defineRuleset } from './base.js';
import { TILE_TYPES, isSuited, isWind, isDragon, codeOf } from '../tiles.js';

/* ------------------------------------------------------------------ *
 * Card constants
 * ------------------------------------------------------------------ */

/** Points deducted for every joker used in a winning hand (NMJL rule). */
export const JOKER_PENALTY = 10;

/** Tiles a card hand always accounts for (4 sets + 1 pair). */
export const CARD_HAND_SIZE = 14;

/** The three difficulty tiers used to tag every card entry. */
export const DIFFICULTIES = ['easy', 'medium', 'hard'];

/** Suits, ranks, winds, dragons and the full honour band. */
const SUITS = [0, 1, 2];
const WINDS = [27, 28, 29, 30];
const DRAGONS = [31, 32, 33];
const HONORS = [...WINDS, ...DRAGONS];
const ODD_RANKS = [1, 3, 5, 7, 9];
const EVEN_RANKS = [2, 4, 6, 8];

/* ------------------------------------------------------------------ *
 * Tiny tile DSL — a group is just the list of tiles it occupies
 * ------------------------------------------------------------------ */

/** Tile type of `rank` (1..9) in `suit` (0 characters, 1 bamboo, 2 dots). */
function tileOf(suit, rank) {
  return suit * 9 + (rank - 1);
}

const pair = (t) => [t, t];
const pung = (t) => [t, t, t];
const quad = (t) => [t, t, t, t];
const quint = (t) => [t, t, t, t, t];
const chow = (lo) => [lo, lo + 1, lo + 2];

/** Concatenate groups into one flat 14-tile requirement. */
const all = (...groups) => groups.flat();

/* ------------------------------------------------------------------ *
 * Demands
 * ------------------------------------------------------------------ */

/**
 * Turn a flat list of tile types into a demand.
 * @param {number[]} tiles
 * @returns {{ counts: number[], total: number, key: string }}
 */
function makeDemand(tiles) {
  const counts = new Array(TILE_TYPES).fill(0);
  for (const t of tiles) {
    if (!Number.isInteger(t) || t < 0 || t >= TILE_TYPES) {
      throw new Error(`american card: bad tile type ${t}`);
    }
    counts[t]++;
  }
  return { counts, total: tiles.length, key: counts.join(',') };
}

/** Build the de-duplicated demand list for a pattern. */
function buildDemands(tileLists) {
  const seen = new Set();
  const out = [];
  for (const tiles of tileLists) {
    const d = makeDemand(tiles);
    if (seen.has(d.key)) continue;
    seen.add(d.key);
    if (d.total !== CARD_HAND_SIZE) {
      throw new Error(`american card: pattern must total ${CARD_HAND_SIZE} tiles (got ${d.total})`);
    }
    out.push(d);
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Hand normalisation
 * ------------------------------------------------------------------ */

function sumCounts(counts) {
  let n = 0;
  for (let t = 0; t < TILE_TYPES; t++) n += counts[t] ?? 0;
  return n;
}

/**
 * Normalised 34-counts of the *natural* tiles a hand shows on the card:
 * the concealed tiles plus every declared meld counted as one three-tile set.
 * Jokers are NOT included (they are wild); see `jokerCount`.
 *
 * Never mutates the input.
 *
 * @param {object} ctx the evaluate() context
 * @returns {number[]} counts[34]
 */
export function naturalCounts(ctx) {
  const counts = new Array(TILE_TYPES).fill(0);
  const concealed = ctx?.concealed ?? [];
  for (let t = 0; t < TILE_TYPES; t++) counts[t] += concealed[t] ?? 0;

  for (const meld of ctx?.melds ?? []) {
    if (!meld || typeof meld.tile !== 'number') continue;
    if (meld.kind === 'chow') {
      // a chow is stored by its lowest tile
      for (const t of chow(meld.tile)) {
        if (t >= 0 && t < TILE_TYPES) counts[t]++;
      }
    } else if (meld.tile >= 0 && meld.tile < TILE_TYPES) {
      // pong and kong both occupy exactly one three-tile set on the card
      counts[meld.tile] += 3;
    }
  }
  return counts;
}

/** Number of jokers in the hand (wild tiles). */
export function jokerCount(ctx) {
  const n = ctx?.jokers ?? 0;
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/**
 * Accept either a real ctx or a bare counts array and return
 * `{ counts, jokers }` describing the hand on the card.
 */
function toHand(input, jokers = 0) {
  if (Array.isArray(input)) {
    const counts = new Array(TILE_TYPES).fill(0);
    for (let t = 0; t < TILE_TYPES; t++) counts[t] = input[t] ?? 0;
    return { counts, jokers: Math.max(0, Math.floor(jokers)) };
  }
  return { counts: naturalCounts(input), jokers: jokerCount(input) };
}

/* ------------------------------------------------------------------ *
 * Matching
 * ------------------------------------------------------------------ */

/**
 * Does `demand` cover the hand? The hand's natural tiles must be a
 * sub-multiset of the demand and the totals must agree, which leaves exactly
 * `jokers` slots for the wild tiles.
 */
function demandFits(demand, counts, total) {
  if (demand.total !== total) return false;
  for (let t = 0; t < TILE_TYPES; t++) {
    const have = counts[t];
    if (have && have > demand.counts[t]) return false;
  }
  return true;
}

/** True when the hand fills this pattern (jokers wild, all-joker hands refused). */
function patternFits(pattern, counts, jokers) {
  const natural = sumCounts(counts);
  if (natural === 0) return false; // all-joker hands are never a win
  const total = natural + jokers;
  for (const demand of pattern.demands) {
    if (demandFits(demand, counts, total)) return true;
  }
  return false;
}

/**
 * Build one card entry.
 * @param {object} spec { id, name, points, difficulty, description, build }
 *   `build()` returns an array of flat tile lists (one per legal demand).
 */
function definePattern(spec) {
  const demands = buildDemands(spec.build());

  const pattern = {
    id: spec.id,
    name: spec.name,
    points: spec.points,
    difficulty: spec.difficulty,
    description: spec.description,
    /** Printable form of one demand, e.g. "EEE SSS WWW NNN + 55". */
    demands,
    /**
     * Convenience matcher for the UI.
     * @param {object|number[]} input a ctx, or a counts[34] array
     * @param {number} [jokers] used only when `input` is a counts array
     * @returns {boolean}
     */
    match(input, jokers = 0) {
      const hand = toHand(input, jokers);
      return patternFits(pattern, hand.counts, hand.jokers);
    },
  };
  return pattern;
}

/* ------------------------------------------------------------------ *
 * THE CARD
 * ------------------------------------------------------------------ */

/**
 * The hand card. Every entry is one printed hand; a hand that fills several
 * entries scores the highest of them (exactly like reading a real NMJL card).
 */
export const CARD = [
  /* ------------------------------------------------------------------ *
   * EASY — the "simple hands" teaching subset
   * ------------------------------------------------------------------ */

  definePattern({
    id: 'news',
    name: 'NEWS',
    points: 20,
    difficulty: 'easy',
    description: 'A pung of each wind (East, South, West, North) plus a pair of any number tile.',
    build() {
      const out = [];
      const winds = all(...WINDS.map(pung)); // EEE SSS WWW NNN
      for (let t = 0; t < 27; t++) out.push([...winds, ...pair(t)]);
      return out;
    },
  }),

  definePattern({
    id: 'dragon-pungs',
    name: 'Dragon Pungs',
    points: 20,
    difficulty: 'easy',
    description: 'White, Green and Red dragons as pungs, one pung of any wind, and a pair of any number tile.',
    build() {
      const out = [];
      const dragons = all(...DRAGONS.map(pung)); // PPP FFF CCC
      for (const wind of WINDS) {
        for (let t = 0; t < 27; t++) out.push([...dragons, ...pung(wind), ...pair(t)]);
      }
      return out;
    },
  }),

  definePattern({
    id: 'simple-pungs',
    name: 'Simple Pungs',
    points: 25,
    difficulty: 'easy',
    description: 'Four consecutive number pungs using only 2–8, plus a pair of the next number, all in one suit.',
    build() {
      const out = [];
      for (const suit of SUITS) {
        for (let r = 2; r <= 4; r++) {
          out.push(all(
            pung(tileOf(suit, r)),
            pung(tileOf(suit, r + 1)),
            pung(tileOf(suit, r + 2)),
            pung(tileOf(suit, r + 3)),
            pair(tileOf(suit, r + 4)),
          ));
        }
      }
      return out;
    },
  }),

  /* ------------------------------------------------------------------ *
   * MEDIUM
   * ------------------------------------------------------------------ */

  definePattern({
    id: 'consecutive-pungs',
    name: 'Consecutive Pungs',
    points: 30,
    difficulty: 'medium',
    description: 'Pungs of 1, 2, 3 and 4 plus a pair of 5, all in one suit.',
    build() {
      const out = [];
      for (const suit of SUITS) {
        out.push(all(
          pung(tileOf(suit, 1)),
          pung(tileOf(suit, 2)),
          pung(tileOf(suit, 3)),
          pung(tileOf(suit, 4)),
          pair(tileOf(suit, 5)),
        ));
      }
      return out;
    },
  }),

  definePattern({
    id: 'like-numbers',
    name: 'Like Numbers',
    points: 30,
    difficulty: 'medium',
    description: 'The same number as a pung in all three suits, one pung of any wind, and a pair of any dragon.',
    build() {
      const out = [];
      // the same rank as a pung in characters, bamboo and dots
      for (let r = 1; r <= 9; r++) {
        const numbers = all(
          pung(tileOf(0, r)),
          pung(tileOf(1, r)),
          pung(tileOf(2, r)),
        );
        for (const wind of WINDS) {
          for (const dragon of DRAGONS) {
            out.push([...numbers, ...pung(wind), ...pair(dragon)]);
          }
        }
      }
      return out;
    },
  }),

  definePattern({
    id: 'odd-numbers',
    name: 'Odd Numbers',
    points: 30,
    difficulty: 'medium',
    description: 'Four of the odd numbers (1-3-5-7-9) as pungs and the fifth odd number as a pair, all in one suit.',
    build() {
      const out = [];
      for (const suit of SUITS) {
        for (let skip = 0; skip < ODD_RANKS.length; skip++) {
          const pairRank = ODD_RANKS[skip];
          const pungs = ODD_RANKS.filter((_, i) => i !== skip).map((r) => pung(tileOf(suit, r)));
          out.push(all(...pungs, pair(tileOf(suit, pairRank))));
        }
      }
      return out;
    },
  }),

  definePattern({
    id: 'even-numbers',
    name: 'Even Numbers',
    points: 30,
    difficulty: 'medium',
    description: 'Pungs of 2, 4, 6 and 8 plus a pair of any odd number, all in one suit.',
    build() {
      const out = [];
      for (const suit of SUITS) {
        for (const pairRank of ODD_RANKS) {
          out.push(all(
            ...EVEN_RANKS.map((r) => pung(tileOf(suit, r))),
            pair(tileOf(suit, pairRank)),
          ));
        }
      }
      return out;
    },
  }),

  definePattern({
    id: 'run-sequence',
    name: 'Run Sequence',
    points: 35,
    difficulty: 'medium',
    description: 'The three chows 123, 456 and 789 of one suit, a pung of any wind, and a pair of any dragon.',
    build() {
      const out = [];
      for (const suit of SUITS) {
        const runs = all(
          chow(tileOf(suit, 1)),
          chow(tileOf(suit, 4)),
          chow(tileOf(suit, 7)),
        );
        for (const wind of WINDS) {
          for (const dragon of DRAGONS) {
            out.push([...runs, ...pung(wind), ...pair(dragon)]);
          }
        }
      }
      return out;
    },
  }),

  /* ------------------------------------------------------------------ *
   * HARD
   * ------------------------------------------------------------------ */

  definePattern({
    id: 'twin-quads',
    name: 'Twin Quads',
    points: 40,
    difficulty: 'hard',
    description: 'Two consecutive quads plus two consecutive pungs, all in one suit. No pair.',
    build() {
      const out = [];
      for (const suit of SUITS) {
        for (let r = 1; r <= 6; r++) {
          out.push(all(
            quad(tileOf(suit, r)),
            quad(tileOf(suit, r + 1)),
            pung(tileOf(suit, r + 2)),
            pung(tileOf(suit, r + 3)),
          ));
        }
      }
      return out;
    },
  }),

  definePattern({
    id: 'all-honors',
    name: 'All Honors',
    points: 45,
    difficulty: 'hard',
    description: 'Four different honour pungs plus a pair of a fifth honour — nothing but winds and dragons.',
    build() {
      const out = [];
      for (let a = 0; a < HONORS.length; a++) {
        for (let b = a + 1; b < HONORS.length; b++) {
          for (let c = b + 1; c < HONORS.length; c++) {
            for (let d = c + 1; d < HONORS.length; d++) {
              const used = [a, b, c, d];
              const pungs = used.map((i) => pung(HONORS[i]));
              for (let p = 0; p < HONORS.length; p++) {
                if (used.includes(p)) continue;
                out.push(all(...pungs, pair(HONORS[p])));
              }
            }
          }
        }
      }
      return out;
    },
  }),

  definePattern({
    id: 'quad-cascade',
    name: 'Quad Cascade',
    points: 50,
    difficulty: 'hard',
    description: 'Three consecutive quads plus a pair of the next number, all in one suit.',
    build() {
      const out = [];
      for (const suit of SUITS) {
        for (let r = 1; r <= 6; r++) {
          out.push(all(
            quad(tileOf(suit, r)),
            quad(tileOf(suit, r + 1)),
            quad(tileOf(suit, r + 2)),
            pair(tileOf(suit, r + 3)),
          ));
        }
      }
      return out;
    },
  }),

  definePattern({
    id: 'joker-frenzy',
    name: 'Joker Frenzy',
    points: 100,
    difficulty: 'hard',
    description: 'Two quints (five of a kind) plus two pairs, all in one suit. Each quint needs a joker — the biggest hand on the card.',
    build() {
      const out = [];
      for (const suit of SUITS) {
        for (let r = 1; r <= 6; r++) {
          out.push(all(
            quint(tileOf(suit, r)),
            quint(tileOf(suit, r + 1)),
            pair(tileOf(suit, r + 2)),
            pair(tileOf(suit, r + 3)),
          ));
        }
      }
      return out;
    },
  }),
];

/** The three teaching hands offered by the "simple hands" mode. */
export const SIMPLE_HANDS = CARD.filter((p) => p.difficulty === 'easy');

/** Filter the card for the UI. @param {string} [difficulty] */
export function cardPatterns({ difficulty } = {}) {
  return difficulty ? CARD.filter((p) => p.difficulty === difficulty) : CARD.slice();
}

/* ------------------------------------------------------------------ *
 * Card matching API
 * ------------------------------------------------------------------ */

/**
 * Every card entry the hand fills, best first (points, then difficulty).
 * An all-joker hand matches nothing.
 *
 * @param {object|number[]} input a ctx, or a counts[34] array
 * @param {number} [jokers] only used when `input` is a counts array
 * @returns {object[]} card entries
 */
export function matchCard(input, jokers = 0) {
  const hand = toHand(input, jokers);
  if (sumCounts(hand.counts) === 0) return [];
  const hits = CARD.filter((p) => patternFits(p, hand.counts, hand.jokers));
  hits.sort((a, b) => b.points - a.points
    || DIFFICULTIES.indexOf(a.difficulty) - DIFFICULTIES.indexOf(b.difficulty)
    || a.id.localeCompare(b.id));
  return hits;
}

/** The single best card entry for a hand, or null. */
export function bestPatternFor(input, jokers = 0) {
  return matchCard(input, jokers)[0] ?? null;
}

/** Render one demand of a pattern as a compact string, e.g. "1m×3 2m×3 …". */
export function describeDemand(demand) {
  const groups = [];
  for (let t = 0; t < TILE_TYPES; t++) {
    if (demand.counts[t]) groups.push(`${codeOf(t)}×${demand.counts[t]}`);
  }
  return `${demand.total} tiles (${groups.join(' ')})`;
}

/* ------------------------------------------------------------------ *
 * Scoring
 * ------------------------------------------------------------------ */

/** Why a hand was refused — a plain-English explanation for the banner. */
function reject(reason) {
  return { valid: false, points: 0, fan: 0, breakdown: [], handName: null, reason };
}

/** Pretty name of a tile type for the reason strings. */
function tileName(t) {
  if (isWind(t)) return `${codeOf(t)} (wind)`;
  if (isDragon(t)) return `${codeOf(t)} (dragon)`;
  return codeOf(t);
}

export default defineRuleset({
  id: 'american',
  name: 'American (NMJL)',
  family: 'american',
  description:
    '152 tiles with 8 jokers and 8 flowers/seasons. Hands are played against a published card: '
    + 'you may win only with a hand printed on it, and every joker you use costs 10 points.',
  tags: ['card', 'jokers', 'flowers', 'points'],

  tileSet: { suits: [0, 1, 2], honors: true, flowers: 8, jokers: 8, copies: 4 },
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
    jokers: true,
    flowers: true,
    flowerReplacement: true,
    winForms: ['standard'],
    yakuRequired: false,
    minFan: 0,
  },

  /* --- exposed for the UI ------------------------------------------- */
  /** The hand card, in reading order, as `{ id, name, points, difficulty, description, match() }`. */
  handCard: CARD,
  /** The three easy teaching hands. */
  simpleHands: SIMPLE_HANDS,
  /** Plain-English rules for the card panel. */
  cardNotes:
    'American Mahjong is played against the hand card, not against a yaku list. '
    + 'You win with 14 tiles that exactly fill one printed hand. '
    + 'Jokers (8 in the set) are wild and may stand for any tile, but each joker used costs 10 points. '
    + 'A hand of nothing but jokers is never a win. '
    + 'Declared melds count as one three-tile set on the card, so a pattern that asks for a quad needs all four '
    + 'tiles still in your hand. Flowers and seasons are set aside and score nothing — they are simply replaced '
    + 'from the wall. When a hand fills more than one pattern, the highest-scoring one is used.',

  scoring: {
    /**
     * Score a prospective win against the card.
     * @param {object} ctx see docs/RULESET-CONTRACT.md
     */
    evaluate(ctx) {
      const counts = naturalCounts(ctx);
      const jokers = jokerCount(ctx);
      const natural = sumCounts(counts);
      const total = natural + jokers;

      // --- the hand must be a full 14-tile card hand -------------------
      if (total !== CARD_HAND_SIZE) {
        return reject(
          `a card hand is ${CARD_HAND_SIZE} tiles; this hand counts ${total} `
          + `(${natural} natural + ${jokers} joker, melds counted as 3 tiles each)`,
        );
      }

      // --- NMJL: a hand of all jokers is not a hand --------------------
      if (natural === 0) {
        return reject('a hand made entirely of jokers cannot be declared');
      }

      // --- does any printed hand fit? ---------------------------------
      const hits = matchCard(ctx);
      if (!hits.length) {
        return reject('does not match any hand on the card');
      }

      // Highest card value wins; ties break toward the easier hand.
      const pattern = hits[0];
      const penalty = JOKER_PENALTY * jokers;
      const points = Math.max(0, pattern.points - penalty);

      const breakdown = [{ name: pattern.name, value: pattern.points }];
      if (penalty > 0) {
        breakdown.push({
          name: `Joker penalty x${jokers} (-${JOKER_PENALTY} each)`,
          value: -penalty,
        });
      }
      breakdown.push({ name: 'Total', value: points });

      return {
        valid: true,
        points,
        fan: points,
        breakdown,
        handName: pattern.name,
        pattern: {
          id: pattern.id,
          name: pattern.name,
          points: pattern.points,
          difficulty: pattern.difficulty,
          description: pattern.description,
        },
        /** Points printed on the card, before the joker penalty. */
        cardValue: pattern.points,
        /** How many jokers the winning hand used. */
        jokersUsed: jokers,
        /** Points deducted for those jokers. */
        jokerPenalty: penalty,
        /** Every card entry this hand fills, best first (ids). */
        matches: hits.map((p) => p.id),
        limit: false,
        reason: null,
      };
    },
  },
});

/* Small helpers re-used by the tests / UI. */
export function handSummary(ctx) {
  const counts = naturalCounts(ctx);
  const jokers = jokerCount(ctx);
  const parts = [];
  for (let t = 0; t < TILE_TYPES; t++) {
    if (counts[t]) parts.push(`${tileName(t)}×${counts[t]}`);
  }
  if (jokers) parts.push(`JOKER×${jokers}`);
  return parts.join(' ');
}

export { TILE_TYPES, isSuited, isWind, isDragon, codeOf };
