/**
 * Ultimate Mahjong — Zung Jung (中庸麻雀).
 *
 * Alan Kwan's unified scoring system: 136 tiles, no flowers, and **no minimum**
 * — any complete hand may be declared, with a patternless hand scoring 1 point
 * as a "Chicken Hand". Pattern values below are taken from the Zung Jung
 * Movement's published rulebook (zungjungmovement.org): 5 points for All
 * Sequences up to 480 for Nine Gates and Four Quads.
 *
 * Two irregular hands are recognised, as the rules specify: Thirteen Orphans
 * and Seven Pairs.
 */

import { defineRuleset } from './base.js';
import { isTerminal, isTerminalOrHonor, isSuited, isHonor } from '../tiles.js';
import {
  decompositions, setsOf, handTiles, isClosedHand, isFullFlush, isHalfFlush,
  isAllSimples, isNineGates, hasPureStraight,
} from './common.js';

/* Pattern values from the ZJM rulebook, Section 2.4. */
const PTS = {
  allSequences: 5,
  concealedHand: 5,
  allSimples: 5,
  halfFlush: 40,
  fullFlush: 80,
  nineGates: 480,
  valueHonor: 10,
  smallThreeDragons: 40,
  bigThreeDragons: 130,
  smallThreeWinds: 30,
  bigThreeWinds: 120,
  smallFourWinds: 320,
  bigFourWinds: 400,
  allHonors: 320,
  allTriplets: 30,
  twoConcealedTriplets: 5,
  threeConcealedTriplets: 30,
  fourConcealedTriplets: 125,
  oneQuad: 5,
  twoQuads: 20,
  threeQuads: 120,
  fourQuads: 480,
  twoIdenticalSequences: 10,
  pairOfTwoIdenticalSequences: 60,
  threeIdenticalSequences: 120,
  fourIdenticalSequences: 480,
  threeSimilarSequences: 35,
  smallThreeSimilarTriplets: 30,
  threeSimilarTriplets: 120,
  nineTileStraight: 40,
  threeConsecutiveTriplets: 100,
  fourConsecutiveTriplets: 200,
  halfOutsideHand: 40,
  fullOutsideHand: 50,
  allTerminalsAndHonors: 100,
  allTerminals: 400,
  finalDraw: 10,
  finalDiscard: 10,
  winOnKong: 10,
  robbingAKong: 10,
  blessingOfHeaven: 155,
  blessingOfEarth: 155,
  thirteenOrphans: 160,
  sevenPairs: 30,
  chickenHand: 1,
};

function scoreDecomposition(ctx, d) {
  const breakdown = [];
  const add = (name, value) => { if (value) breakdown.push({ name, value }); };

  const tiles = handTiles(ctx);
  const sets = setsOf(ctx, d);
  const pungs = sets.filter((s) => s.kind === 'pon');
  const chows = sets.filter((s) => s.kind === 'chow');

  // ---- sequences and triplets -----------------------------------------
  if (chows.length === sets.length && sets.length) add('All Sequences', PTS.allSequences);
  if (pungs.length === sets.length && sets.length) add('All Triplets', PTS.allTriplets);

  // concealed triplets (a ron-completed triplet is not concealed)
  const concealedTriplets = pungs.filter((p) => {
    if (p.meld) return p.meld.concealed;
    return !(p.tile === ctx.winTile && !ctx.isTsumo);
  }).length;
  if (concealedTriplets === 4) add('Four Concealed Triplets', PTS.fourConcealedTriplets);
  else if (concealedTriplets === 3) add('Three Concealed Triplets', PTS.threeConcealedTriplets);
  else if (concealedTriplets === 2) add('Two Concealed Triplets', PTS.twoConcealedTriplets);

  // ---- suits ------------------------------------------------------------
  if (isFullFlush(tiles)) add('Full Flush (One Suit)', PTS.fullFlush);
  else if (isHalfFlush(tiles)) add('Half Flush', PTS.halfFlush);

  if (isAllHonors(tiles)) add('All Honors', PTS.allHonors);
  if (isAllSimples(tiles)) add('All Simples', PTS.allSimples);
  if (isNineGates(ctx)) add('Nine Gates', PTS.nineGates);

  // ---- honours ----------------------------------------------------------
  const dragonPungs = [31, 32, 33].filter((t) => pungs.some((p) => p.tile === t)).length;
  if (dragonPungs === 3) add('Big Three Dragons', PTS.bigThreeDragons);
  else if (dragonPungs === 2 && d.pair != null && d.pair >= 31 && d.pair <= 33) {
    add('Small Three Dragons', PTS.smallThreeDragons);
  }

  const windPungs = [27, 28, 29, 30].filter((t) => pungs.some((p) => p.tile === t)).length;
  if (windPungs === 4) add('Big Four Winds', PTS.bigFourWinds);
  else if (windPungs === 3 && d.pair != null && d.pair >= 27 && d.pair <= 30) {
    add('Small Four Winds', PTS.smallFourWinds);
  } else if (windPungs === 3) add('Big Three Winds', PTS.bigThreeWinds);
  else if (windPungs === 2 && d.pair != null && d.pair >= 27 && d.pair <= 30) {
    add('Small Three Winds', PTS.smallThreeWinds);
  }

  for (const p of pungs) {
    const isValue = p.tile >= 31 || p.tile === ctx.seatWind || p.tile === ctx.roundWind;
    if (isValue) add('Value Honor', PTS.valueHonor);
  }

  // ---- quads -------------------------------------------------------------
  const quads = sets.filter((s) => s.isKong).length;
  if (quads === 4) add('Four Quads', PTS.fourQuads);
  else if (quads === 3) add('Three Quads', PTS.threeQuads);
  else if (quads === 2) add('Two Quads', PTS.twoQuads);
  else if (quads === 1) add('One Quad', PTS.oneQuads ?? PTS.oneQuad);

  // ---- identical and similar runs ----------------------------------------
  const chowCounts = new Map();
  for (const c of chows) chowCounts.set(c.tile, (chowCounts.get(c.tile) ?? 0) + 1);
  for (const [lo, n] of chowCounts) {
    if (n === 4) add('Four Identical Sequences', PTS.fourIdenticalSequences);
    else if (n === 3) add('Three Identical Sequences', PTS.threeIdenticalSequences);
    else if (n === 2) add('Two Identical Sequences', PTS.twoIdenticalSequences);
  }

  // three similar sequences: the same run in all three suits
  for (let r = 0; r <= 6; r++) {
    let suits = 0;
    for (const suit of [0, 1, 2]) {
      if (chows.some((c) => c.tile === suit * 9 + r)) suits++;
    }
    if (suits === 3) { add('Three Similar Sequences', PTS.threeSimilarSequences); break; }
  }

  // three similar triplets: the same rank in all three suits
  for (let r = 0; r < 9; r++) {
    let suits = 0;
    for (const suit of [0, 1, 2]) {
      if (pungs.some((p) => p.tile === suit * 9 + r)) suits++;
    }
    if (suits === 3) { add('Three Similar Triplets', PTS.threeSimilarTriplets); break; }
    if (suits === 2 && d.pair != null && isSuited(d.pair) && d.pair % 9 === r) {
      add('Small Three Similar Triplets', PTS.smallThreeSimilarTriplets);
      break;
    }
  }

  // three or four consecutive triplets
  for (let r = 0; r <= 5; r++) {
    let run = 0;
    for (let k = 0; k < 9; k++) {
      const hit = [0, 1, 2].some((suit) => pungs.some((p) => p.tile === suit * 9 + r + k));
      run = hit ? run + 1 : 0;
      if (run === 4) { add('Four Consecutive Triplets', PTS.fourConsecutiveTriplets); r = 9; break; }
      if (run === 3 && r + k < 8) { add('Three Consecutive Triplets', PTS.threeConsecutiveTriplets); break; }
    }
  }

  // nine-tile straight
  for (const suit of [0, 1, 2]) {
    if (hasPureStraight(sets, suit)) { add('Nine-Tile Straight', PTS.nineTileStraight); break; }
  }

  // ---- outside hands ------------------------------------------------------
  if (tiles.length && tiles.every((t) => isTerminalOrHonor(t))) {
    add(tiles.every((t) => isTerminal(t)) ? 'All Terminals' : 'All Terminals and Honors',
      tiles.every((t) => isTerminal(t)) ? PTS.allTerminals : PTS.allTerminalsAndHonors);
  } else if (sets.length) {
    const pairOutside = d.pair == null || isTerminalOrHonor(d.pair);
    const setsOutside = sets.every((s) => {
      if (s.kind === 'pon') return isTerminalOrHonor(s.tile);
      return isTerminal(s.tile) || isTerminal(s.tile + 2);
    });
    if (setsOutside && pairOutside) {
      const allTerminalSets = sets.every((s) => s.kind === 'pon' ? isTerminal(s.tile) : true);
      add(allTerminalSets ? 'Full Outside Hand' : 'Half Outside Hand',
        allTerminalSets ? PTS.fullOutsideHand : PTS.halfOutsideHand);
    }
  }

  // ---- situational ---------------------------------------------------------
  if (isClosedHand(ctx) && !ctx.isTsumo) add('Concealed Hand', PTS.concealedHand);
  if (ctx.isLastTile) add(ctx.isTsumo ? 'Final Draw' : 'Final Discard', PTS.finalDraw);
  if (ctx.isRobKong) add('Robbing a Kong', PTS.robbingAKong);
  if (ctx.isTsumo && ctx.state?.rules?.kongReplacementWin) add('Win on Kong', PTS.winOnKong);
  if (ctx.isFirstTurn) {
    if (ctx.dealer && ctx.isTsumo) add('Blessing of Heaven', PTS.blessingOfHeaven);
    else if (!ctx.dealer && !ctx.isTsumo) add('Blessing of Earth', PTS.blessingOfEarth);
  }

  const points = breakdown.reduce((n, b) => n + b.value, 0);
  return { points, breakdown };
}

export default defineRuleset({
  id: 'zungjung',
  name: 'Zung Jung (中庸)',
  family: 'chinese',
  description:
    'Alan Kwan\'s unified scoring system: 136 tiles, no flowers, and no minimum — a patternless hand scores 1 point as a Chicken Hand. Pattern values follow the published ZJM rulebook.',
  tags: ['chinese', 'modern', 'unified'],

  tileSet: { suits: [0, 1, 2], honors: true, flowers: 0, jokers: 0, copies: 4 },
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
    flowers: false,
    minFan: 0,          // ZJM has no minimum requirement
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
        let scored;
        if (d.form === 'thirteenOrphans') {
          scored = {
            points: PTS.thirteenOrphans,
            breakdown: [{ name: 'Thirteen Orphans', value: PTS.thirteenOrphans }],
            handName: 'Thirteen Orphans',
          };
        } else if (d.form === 'sevenPairs') {
          const breakdown = [{ name: 'Seven Pairs', value: PTS.sevenPairs }];
          const tiles = handTiles(ctx);
          if (isFullFlush(tiles)) breakdown.push({ name: 'Full Flush (One Suit)', value: PTS.fullFlush });
          else if (isHalfFlush(tiles)) breakdown.push({ name: 'Half Flush', value: PTS.halfFlush });
          if (isAllSimples(tiles)) breakdown.push({ name: 'All Simples', value: PTS.allSimples });
          if (isAllHonors(tiles)) breakdown.push({ name: 'All Honors', value: PTS.allHonors });
          scored = {
            points: breakdown.reduce((n, b) => n + b.value, 0),
            breakdown,
            handName: 'Seven Pairs',
          };
        } else {
          const s = scoreDecomposition(ctx, d);
          scored = { ...s, handName: s.points ? 'Win' : 'Chicken Hand' };
        }
        if (!best || scored.points > best.points) best = scored;
      }

      // a patternless hand is a Chicken Hand: one point
      if (!best.points) {
        best = { points: PTS.chickenHand, breakdown: [{ name: 'Chicken Hand', value: PTS.chickenHand }], handName: 'Chicken Hand' };
      }

      return {
        valid: true,
        fan: best.points,
        points: best.points,
        breakdown: best.breakdown,
        handName: best.handName,
        limit: false,
        reason: null,
      };
    },
  },
});

function isAllHonors(tiles) {
  return tiles.length > 0 && tiles.every((t) => isHonor(t));
}
