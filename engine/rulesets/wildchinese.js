/**
 * Ultimate Mahjong — Chinese-family rulesets with wild tiles (財神 / 百搭).
 *
 * Many regional Chinese variants, and the Thai and Filipino styles, add wild
 * tiles that stand in for any tile. This module is the shared scoring engine
 * for that family: it completes the hand with the wilds (`decomposeWithJokers`),
 * then scores the completed shape with a compact fan table.
 *
 * The city variants built from this factory differ mainly in how many wilds
 * they deal (Tianjin traditionally uses seven) and in their minimum fan. Local
 * house rules vary a great deal — the table here is the common simplified one
 * and the ruleset descriptions say so.
 */

import { defineRuleset } from './base.js';
import { isTerminal, isTerminalOrHonor } from '../tiles.js';
import { decomposeWithJokers, isSevenPairsWithJokers } from '../hand.js';
import { meldTiles } from '../melds.js';
import {
  handTiles, isFullFlush, isHalfFlush, isAllSimples, decompositions,
} from './common.js';

/* ------------------------------------------------------------------ *
 * Hand completion with wilds
 * ------------------------------------------------------------------ */

/**
 * Every concrete completion of a hand that holds wilds.
 * @returns {Array<{sets: Array, pair: number|null, tiles: number[], wildsUsed: number}>}
 */
export function completionsWithWilds(ctx) {
  const meldCount = ctx.melds.length;
  const setsNeeded = (ctx.setsTotal ?? 4) - meldCount;
  const jokers = ctx.jokers ?? 0;
  const concealed = ctx.concealed;

  if (jokers === 0) {
    // no wilds: fall back to the ordinary analysis through the same shape
    return [];
  }

  const out = [];
  for (const d of decomposeWithJokers(concealed, setsNeeded, jokers)) {
    const tiles = [];
    for (const s of d.sets) {
      if (s.kind === 'pon') tiles.push(s.tile, s.tile, s.tile);
      else if (s.kind === 'chow') tiles.push(s.tile, s.tile + 1, s.tile + 2);
      else if (s.kind === 'joker') continue; // an all-wild set contributes no natural tile
    }
    if (d.pair != null) tiles.push(d.pair, d.pair);
    // plus the declared melds
    for (const m of ctx.melds) tiles.push(...meldTiles(m));
    out.push({
      sets: d.sets,
      pair: d.pair,
      pairWilds: d.pairWilds,
      tiles,
      wildsUsed: d.jokersUsed,
      form: 'standard',
    });
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * Shared fan table
 * ------------------------------------------------------------------ */

const LIMIT = 13;

function scoreCompletion(ctx, completion) {
  const breakdown = [];
  const add = (name, value) => { if (value) breakdown.push({ name, value }); };

  const concealedTiles = completion.tiles;
  const sets = [
    ...ctx.melds.map((m) => ({
      kind: m.kind === 'chow' ? 'chow' : 'pon',
      tile: m.tile,
      concealed: !!m.concealed,
      meld: m,
    })),
    ...completion.sets.filter((s) => s.kind !== 'joker').map((s) => ({
      kind: s.kind, tile: s.tile, concealed: true, wilds: s.wilds ?? 0,
    })),
  ];

  const wildSets = completion.sets.filter((s) => s.kind === 'joker' || (s.wilds ?? 0) >= 2).length;

  // ---- shape ----------------------------------------------------------
  const pungs = sets.filter((s) => s.kind === 'pon').length;
  const chows = sets.filter((s) => s.kind === 'chow').length;
  if (pungs === sets.length && sets.length > 0) add('All Pungs (对对胡)', 2);

  // ---- suits ----------------------------------------------------------
  const flush = isFullFlush(concealedTiles);
  const half = !flush && isHalfFlush(concealedTiles);
  if (flush) add('Full Flush (清一色)', 4);
  else if (half) add('Half Flush (混一色)', 2);

  if (isAllSimples(concealedTiles)) add('All Simples (断幺九)', 1);

  // ---- honours --------------------------------------------------------
  const dragons = [31, 32, 33].filter((t) => sets.some((s) => s.kind === 'pon' && s.tile === t)).length;
  if (dragons === 3) add('Big Three Dragons (大三元)', 6);
  else if (dragons === 2) add('Two Dragon Pungs (双箭刻)', 2);

  const winds = [27, 28, 29, 30].filter((t) => sets.some((s) => s.kind === 'pon' && s.tile === t)).length;
  if (winds === 4) add('Big Four Winds (大四喜)', LIMIT);
  else if (winds === 3) add('Three Wind Pungs (三风刻)', 4);

  for (const t of sets.filter((s) => s.kind === 'pon')) {
    if (t.tile === ctx.seatWind) add('Seat Wind Pung (门风牌)', 1);
    if (t.tile === ctx.roundWind && ctx.roundWind !== ctx.seatWind) add('Round Wind Pung (圈风牌)', 1);
  }

  // ---- terminal honours ------------------------------------------------
  if (concealedTiles.length && concealedTiles.every((t) => isTerminalOrHonor(t))) {
    const allTerminal = concealedTiles.every((t) => isTerminal(t));
    add(allTerminal ? 'All Terminals (清幺九)' : 'All Terminals and Honors (混老头)', allTerminal ? 6 : 4);
  }

  // ---- quads / roots ----------------------------------------------------
  const quads = sets.filter((s) => s.meld?.kind === 'kong').length;
  if (quads) add(`Kong Root (根) ×${quads}`, quads);

  // ---- wilds ------------------------------------------------------------
  if (completion.wildsUsed) add(`Wild Tiles (财神) ×${completion.wildsUsed}`, completion.wildsUsed);
  if (wildSets >= 2) add('Wild Set (百搭成组)', 1);

  // ---- situational -------------------------------------------------------
  if (ctx.isTsumo) add('Self-draw (自摸)', 1);
  if (ctx.isRobKong) add('Robbing the Kong (抢杠胡)', 1);
  if (ctx.isTsumo && ctx.state?.rules?.kongReplacementWin) add('Kong Replacement (杠上开花)', 1);
  if (ctx.isLastTile) add(ctx.isTsumo ? 'Last Tile Draw (海底捞月)' : 'Last Tile Claim (河底捞鱼)', 1);
  if (ctx.isFirstTurn) {
    if (ctx.dealer && ctx.isTsumo) add('Heavenly Hand (天胡)', LIMIT);
    else if (!ctx.dealer && !ctx.isTsumo) add('Heavenly Hand (地胡)', 8);
  }
  if ((ctx.setAside ?? []).length) add(`Flower Tiles (花牌) ×${ctx.setAside.length}`, ctx.setAside.length);

  const fan = breakdown.reduce((n, b) => n + b.value, 0);
  return { fan, breakdown };
}

/** Seven pairs (possibly with wilds) scoring pass. */
function scoreSevenPairs(ctx) {
  const breakdown = [];
  const add = (name, value) => { if (value) breakdown.push({ name, value }); };
  const tiles = handTiles(ctx);

  add('Seven Pairs (七对)', 2);
  // a quad (four of a kind) inside seven pairs is the "dragon" seven pairs
  const quadKinds = [];
  for (let t = 0; t < 34; t++) if (ctx.concealed[t] === 4) quadKinds.push(t);
  if (quadKinds.length) add(`Dragon Seven Pairs (龙七对) ×${quadKinds.length}`, 4 * quadKinds.length);

  if (isFullFlush(tiles)) add('Full Flush (清一色)', 4);
  else if (isHalfFlush(tiles)) add('Half Flush (混一色)', 2);
  if (isAllSimples(tiles)) add('All Simples (断幺九)', 1);
  if (ctx.jokers) add(`Wild Tiles (财神) ×${ctx.jokers}`, ctx.jokers);
  if (ctx.isTsumo) add('Self-draw (自摸)', 1);
  if ((ctx.setAside ?? []).length) add(`Flower Tiles (花牌) ×${ctx.setAside.length}`, ctx.setAside.length);

  const fan = breakdown.reduce((n, b) => n + b.value, 0);
  return { fan, breakdown };
}

/* ------------------------------------------------------------------ *
 * The factory
 * ------------------------------------------------------------------ */

/**
 * @param {object} spec
 * @param {string} spec.id
 * @param {string} spec.name
 * @param {string} spec.description
 * @param {number} spec.jokers      number of wild tiles dealt
 * @param {number} [spec.flowers]   number of flower tiles
 * @param {boolean} [spec.honors]   false to play without honours (Filipino)
 * @param {number} [spec.minFan]
 * @param {string[]} [spec.tags]
 */
export function makeWildChinese(spec) {
  const {
    id, name, description, jokers,
    flowers = 8,
    honors = true,
    minFan = 1,
    tags = ['wild', 'chinese'],
  } = spec;

  return defineRuleset({
    id,
    name,
    family: 'chinese',
    description,
    tags,
    tileSet: {
      suits: [0, 1, 2],
      honors,
      flowers,
      jokers,
      copies: 4,
    },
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
      flowers: flowers > 0,
      flowerReplacement: flowers > 0,
      minFan,
      winForms: ['standard', 'sevenPairs'],
      multipleRon: false,
    },

    scoring: {
      evaluate(ctx) {
        const setsNeeded = (ctx.setsTotal ?? 4) - ctx.melds.length;
        const naturalTotal = ctx.concealed.reduce((a, b) => a + b, 0) + ctx.jokers;
        const wantTotal = setsNeeded * 3 + 2;
        if (naturalTotal !== wantTotal) {
          return { valid: false, points: 0, breakdown: [], reason: 'wrong number of tiles' };
        }

        const candidates = [];

        // --- seven pairs (only with a closed hand) ---------------------------
        if (ctx.melds.length === 0) {
          const seven = ctx.jokers > 0
            ? isSevenPairsWithJokers(ctx.concealed, ctx.jokers)
            : (() => {
              let pairs = 0;
              for (let t = 0; t < 34; t++) {
                const n = ctx.concealed[t];
                if (n === 0) continue;
                if (n === 2) pairs++;
                else return false;
              }
              return pairs === 7;
            })();
          if (seven) {
            const s = scoreSevenPairs(ctx);
            candidates.push({ ...s, handName: 'Seven Pairs', limit: false });
          }
        }

        // --- standard four sets and a pair -----------------------------------
        if (ctx.jokers > 0) {
          for (const completion of completionsWithWilds(ctx)) {
            const s = scoreCompletion(ctx, completion);
            candidates.push({
              ...s,
              handName: completion.sets.some((x) => x.kind === 'pon') ? 'Pung Hand' : 'Sequence Hand',
              limit: s.fan >= LIMIT,
            });
          }
        } else {
          // no wilds: use the ordinary decomposition path
          for (const d of decompositions(ctx)) {
            const tiles = handTiles(ctx);
            const sets = [
              ...ctx.melds.map((m) => ({
                kind: m.kind === 'chow' ? 'chow' : 'pon',
                tile: m.tile,
                concealed: !!m.concealed,
                meld: m,
              })),
              ...d.sets.map((s) => ({ kind: s.kind, tile: s.tile, concealed: true })),
            ];
            const completion = {
              sets: d.sets, pair: d.pair, pairWilds: 0, tiles, wildsUsed: 0, form: 'standard',
            };
            const s = scoreCompletion(ctx, { ...completion, sets: sets.slice(ctx.melds.length) });
            candidates.push({
              ...s,
              handName: 'Win',
              limit: s.fan >= LIMIT,
            });
          }
        }

        if (!candidates.length) {
          return { valid: false, points: 0, breakdown: [], reason: 'no valid hand shape' };
        }

        let best = candidates[0];
        for (const c of candidates) if (c.fan > best.fan) best = c;

        // every legal hand scores at least the minimum: a plain win is 1 fan
        const fan = Math.max(best.fan, 1);
        const breakdown = best.breakdown.length
          ? best.breakdown
          : [{ name: 'Basic Win (平胡)', value: 1 }];

        return {
          valid: fan >= minFan,
          fan,
          points: fan,
          breakdown,
          handName: best.handName,
          limit: best.limit,
          reason: fan < minFan ? `needs ${minFan} fan` : null,
        };
      },
    },
  });
}

export default makeWildChinese;
