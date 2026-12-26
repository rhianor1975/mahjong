/**
 * Tests for the two new regional rulesets:
 *   engine/rulesets/sichuan.js     — Sichuan Blood Battle (四川血戰到底)
 *   engine/rulesets/vietnamese.js  — Vietnamese Mahjong (Mạt Chược)
 *
 * Score tests drive synthetic hands through `ruleset.scoring.evaluate(ctx)`
 * using `makeCtx`, which mirrors `Game.evaluateWin` in engine/game.js. Two
 * further tests run whole games through the real engine.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { toCounts, parseHand, TILE_TYPES, suitOf, codeOf } from '../engine/tiles.js';
import { makeMeld } from '../engine/melds.js';
import { Game } from '../engine/game.js';
import { makeRng } from '../engine/rng.js';
import sichuan from '../engine/rulesets/sichuan.js';
import vietnamese from '../engine/rulesets/vietnamese.js';

const C = (s) => toCounts(parseHand(s));

/**
 * Build an `evaluate(ctx)` input, mirroring `Game.evaluateWin` (engine/game.js).
 *
 * @param {object} o
 * @param {string} [o.hand]        notation for the concealed tiles, INCLUDING the win tile
 * @param {Array}  [o.melds]       declared melds
 * @param {number} [o.winTile]     tile type that completed the hand
 * @param {boolean} [o.isTsumo]    self-drawn
 * @param {Array}  [o.setAside]    flowers/seasons set aside
 * @param {object} [o.missingSuit] map of seat → void suit (Sichuan)
 * @param {string} [o.stateShape]  'state' (per contract) or 'game' (what the engine really passes)
 */
function makeCtx(o = {}) {
  const {
    hand = '',
    melds = [],
    winTile = null,
    isTsumo = false,
    isRobKong = false,
    isLastTile = false,
    isFirstTurn = false,
    seat = 0,
    seatWind = 27,
    roundWind = 27,
    dealer = false,
    setAside = [],
    missingSuit = null,
    kongReplacementWin = false,
    ruleset = null,
    stateShape = 'state',
  } = o;

  // The variant scratch space the engine keeps at `state.rules`.
  const scratch = {};
  if (missingSuit != null) scratch.missingSuit = missingSuit;
  if (kongReplacementWin) scratch.kongReplacementWin = true;

  const state = {
    phase: 'discard',
    turn: seat,
    wall: [],
    hands: [],
    rules: scratch,
  };

  return {
    concealed: C(hand),
    melds,
    jokers: 0,
    winTile,
    isTsumo,
    isRobKong,
    isLastTile,
    isFirstTurn,
    seat,
    seatWind,
    roundWind,
    dealer,
    riichi: false,
    doubleRiichi: false,
    ippatsu: false,
    doraIndicators: [],
    kanCount: 0,
    setAside,
    winForms: ruleset?.rules?.winForms ?? null,
    setsTotal: 4,
    ruleset,
    // the contract says ctx.state is the state object; the engine passes the Game
    state: stateShape === 'game'
      ? { rules: ruleset?.rules ?? {}, state }
      : state,
  };
}

const scoreSichuan = (o) => sichuan.scoring.evaluate(makeCtx({ ruleset: sichuan, ...o }));
const scoreVietnamese = (o) => vietnamese.scoring.evaluate(makeCtx({ ruleset: vietnamese, ...o }));

/** Names present in a breakdown, for readable assertions. */
const names = (r) => r.breakdown.map((b) => b.name);
const has = (r, fragment) => names(r).some((n) => n.includes(fragment));

/* ================================================================== *
 * Sichuan — ruleset shape
 * ================================================================== */

test('sichuan: ruleset metadata, tile set and rules flags', () => {
  assert.equal(sichuan.id, 'sichuan');
  assert.equal(sichuan.family, 'chinese');
  assert.equal(sichuan.handSize, 13);
  assert.equal(sichuan.seats, 4);
  assert.deepEqual(sichuan.tileSet.suits, [0, 1, 2]);
  assert.equal(sichuan.tileSet.honors, false);
  assert.equal(sichuan.tileSet.flowers, 0);
  assert.equal(sichuan.tileSet.jokers, 0);
  assert.equal(sichuan.tileSet.copies, 4);
  // 3 suits × 9 ranks × 4 copies = 108 tiles
  assert.equal(3 * 9 * sichuan.tileSet.copies, 108);

  const r = sichuan.rules;
  assert.equal(r.chow, false, 'a discard can never be chowed');
  assert.equal(r.pong, true);
  assert.equal(r.kong, true);
  assert.equal(r.concealedKong, true);
  assert.equal(r.addedKong, true);
  assert.equal(r.robKong, true);
  assert.equal(r.missingSuit, true);
  assert.equal(r.bloodBattle, true);
  assert.equal(r.mustHu, true);
  assert.equal(r.minFan, 0);
  assert.equal(r.yakuRequired, false);
  assert.equal(r.multipleRon, true);
  assert.deepEqual(r.winForms, ['standard', 'sevenPairs']);
});

/* ================================================================== *
 * Sichuan — scoring
 * ================================================================== */

test('sichuan: a plain 平胡 hand scores the base stake (0 fan → 1 point)', () => {
  // 123m 456m 123p 456p + 9p 9p — no pattern at all.
  const res = scoreSichuan({ hand: '1m 2m 3m 4m 5m 6m 1p 2p 3p 4p 5p 6p 9p 9p', winTile: 26 });
  assert.equal(res.valid, true);
  assert.equal(res.fan, 0);
  assert.equal(res.points, 1);
  assert.deepEqual(res.breakdown, [{ name: 'Basic Win (平胡)', value: 0 }]);
  assert.equal(res.handName, 'Basic Win');
});

test('sichuan: 七對 (seven pairs) is 2 fan → 4 points', () => {
  const res = scoreSichuan({ hand: '1m 1m 2m 2m 3s 3s 4s 4s 5p 5p 6p 6p 9m 9m', winTile: 8 });
  assert.equal(res.valid, true);
  assert.equal(res.fan, 2);
  assert.equal(res.points, 4);
  assert.ok(has(res, 'Seven Pairs (七對)'), `breakdown: ${names(res)}`);
  assert.equal(has(res, 'Dragon'), false, 'no quad, so not 龍七對');
  assert.equal(res.handName, 'Seven Pairs');
});

test('sichuan: 龍七對 (seven pairs containing a quad) is 3 fan → 8 points', () => {
  // 5555m counts as two pairs, plus five ordinary pairs.
  const res = scoreSichuan({ hand: '5m 5m 5m 5m 2m 2m 1s 1s 3s 3s 7p 7p 9p 9p', winTile: 4 });
  assert.equal(res.valid, true);
  assert.equal(res.fan, 3);
  assert.equal(res.points, 8);
  assert.ok(has(res, 'Dragon Seven Pairs (龍七對)'), `breakdown: ${names(res)}`);
  assert.equal(res.handName, 'Dragon Seven Pairs');
});

test('sichuan: 清龍七對 (dragon seven pairs + full flush) stacks to 5 fan → 32 points', () => {
  const res = scoreSichuan({
    hand: '1m 1m 1m 1m 3m 3m 5m 5m 6m 6m 8m 8m 9m 9m',
    winTile: 8,
  });
  assert.equal(res.valid, true);
  assert.equal(res.fan, 5); // 龍七對 3 + 清龍七對 2
  assert.equal(res.points, 32);
  assert.ok(has(res, 'Dragon Seven Pairs (龍七對)'));
  assert.ok(has(res, 'Clear Dragon Seven Pairs (清龍七對)'));
});

test('sichuan: 清一色 (full flush) is 2 fan → 4 points', () => {
  const res = scoreSichuan({ hand: '1m 2m 3m 4m 5m 6m 7m 8m 9m 3m 4m 5m 2m 2m', winTile: 4 });
  assert.equal(res.valid, true);
  assert.equal(res.fan, 2);
  assert.equal(res.points, 4);
  assert.ok(has(res, 'Full Flush (清一色)'), `breakdown: ${names(res)}`);
});

test('sichuan: 對對胡 (all pungs) is 1 fan → 2 points', () => {
  const res = scoreSichuan({ hand: '2m 2m 2m 5m 5m 5m 8m 8m 8m 1p 1p 1p 9s 9s', winTile: 17 });
  assert.equal(res.valid, true);
  assert.equal(res.fan, 1);
  assert.equal(res.points, 2);
  assert.ok(has(res, 'All Pungs (對對胡)'), `breakdown: ${names(res)}`);
});

test('sichuan: 將對 (all pungs of 2/5/8) is 3 fan and supersedes 對對胡', () => {
  const res = scoreSichuan({ hand: '2m 2m 2m 5m 5m 5m 8m 8m 8m 2p 2p 2p 5p 5p', winTile: 22 });
  assert.equal(res.valid, true);
  assert.equal(res.fan, 3);
  assert.equal(res.points, 8);
  assert.ok(has(res, 'All Pungs of 2/5/8 (將對)'), `breakdown: ${names(res)}`);
  assert.equal(has(res, '對對胡'), false, '將對 replaces 對對胡, it does not stack');
});

test('sichuan: 帶幺九 / 全帶幺 — terminals in every set', () => {
  // 123m 789m 111p 999s + 2m 2m: every set holds a terminal, the pair does not.
  const plain = scoreSichuan({ hand: '1m 2m 3m 2m 2m 7m 8m 9m 1p 1p 1p 9s 9s 9s', winTile: 1 });
  assert.equal(plain.valid, true);
  assert.ok(has(plain, 'Terminal in Every Set (帶幺九)'), `breakdown: ${names(plain)}`);
  assert.equal(plain.fan, 1);

  // 123m 789m 111p 999s + 99m: the pair is a terminal too → 全帶幺.
  const full = scoreSichuan({ hand: '1m 2m 3m 7m 8m 9m 1p 1p 1p 9s 9s 9s 9m 9m', winTile: 8 });
  assert.equal(full.valid, true);
  assert.ok(has(full, 'Terminals in Every Set and Pair (全帶幺)'), `breakdown: ${names(full)}`);
  assert.equal(full.fan, 2);
  assert.equal(full.points, 4);
});

test('sichuan: 根 counts one fan per set of four identical tiles', () => {
  // All pungs with a kong: 對對胡 1 + 根 1 = 2 fan → 4 points.
  const melds = [makeMeld('kong', 0, { concealed: true })];
  const res = scoreSichuan({
    hand: '5m 5m 5m 8m 8m 8m 3p 3p 3p 6s 6s',
    melds,
    winTile: 14,
  });
  assert.equal(res.valid, true);
  assert.ok(has(res, 'Roots'), `breakdown: ${names(res)}`);
  assert.equal(res.fan, 2); // 對對胡 1 + 根 1
  assert.equal(res.points, 4);
});

test('sichuan: 金鉤釣 (every set melded, win on the single pair tile)', () => {
  const melds = [
    makeMeld('pong', 9, { from: 1 }), // 1s
    makeMeld('pong', 13, { from: 2 }), // 5s
    makeMeld('pong', 17, { from: 3 }), // 9s
    makeMeld('chow', 18, { from: 1 }), // 1p 2p 3p
  ];
  const res = scoreSichuan({ hand: '5p 5p', melds, winTile: 22 });
  assert.equal(res.valid, true);
  assert.ok(has(res, 'Single Tile Wait on a Melded Hand (金鉤釣)'), `breakdown: ${names(res)}`);
  assert.equal(res.fan, 1);
  assert.equal(res.points, 2);
});

test('sichuan: situational doubles — 自摸, 槓上開花, 搶槓胡, 海底撈月', () => {
  const base = { hand: '1m 2m 3m 4m 5m 6m 1p 2p 3p 4p 5p 6p 9p 9p', winTile: 26 };

  const tsumo = scoreSichuan({ ...base, isTsumo: true });
  assert.equal(tsumo.fan, 1);
  assert.equal(tsumo.points, 2);
  assert.ok(has(tsumo, 'Self-draw (自摸)'));

  const kongWin = scoreSichuan({ ...base, isTsumo: true, kongReplacementWin: true });
  assert.equal(kongWin.fan, 2);
  assert.equal(kongWin.points, 4);
  assert.ok(has(kongWin, 'Kong Replacement Win (槓上開花)'));

  const robbed = scoreSichuan({ ...base, isRobKong: true, isLastTile: true });
  assert.equal(robbed.fan, 2); // 搶槓胡 1 + 海底撈月 1
  assert.equal(robbed.points, 4);
  assert.ok(has(robbed, 'Robbing the Kong (搶槓胡)'));
  assert.ok(has(robbed, 'Last Tile (海底撈月)'));

  const heavenly = scoreSichuan({ ...base, isTsumo: true, isFirstTurn: true, dealer: true });
  assert.equal(heavenly.fan, 1 + 4); // 自摸 + 天胡
  assert.ok(has(heavenly, 'Heavenly Hand (天胡)'));

  const earthly = scoreSichuan({ ...base, isFirstTurn: true, dealer: false });
  assert.equal(earthly.fan, 3); // 地胡
  assert.ok(has(earthly, 'Earthly Hand (地胡)'));
});

/* ================================================================== *
 * Sichuan — the missing-suit rule (缺一門)
 * ================================================================== */

test('sichuan: a hand still holding the void suit is rejected, without the map it is legal', () => {
  // This hand is a legal win: 111m 333s 555p 789p + 2m 2m.
  const hand = '1m 1m 1m 3s 3s 3s 5p 5p 5p 7p 8p 9p 2m 2m';
  const winTile = 1; // 2m

  // No missing-suit map at all (e.g. a bare ctx): the void-suit check is skipped.
  const unguarded = scoreSichuan({ hand, winTile });
  assert.equal(unguarded.valid, true);
  assert.equal(unguarded.points, 1);

  const noneDeclared = scoreSichuan({ hand, winTile, missingSuit: {} });
  assert.equal(noneDeclared.valid, true);

  // Seat 0 voided bamboo (suit 1) yet still holds three 3s → invalid.
  const violation = scoreSichuan({ hand, winTile, missingSuit: { 0: 1 } });
  assert.equal(violation.valid, false);
  assert.equal(violation.points, 0);
  assert.match(violation.reason, /void suit/);

  // The same hand is fine when the void suit is the suit it does not use? — it
  // uses characters and dots, so voiding bamboo is the only legal choice and
  // any tile of the void suit is fatal. Voiding characters is fatal as well.
  const chars = scoreSichuan({ hand, winTile, missingSuit: { 0: 0 } });
  assert.equal(chars.valid, false);

  // A different seat's void suit does not affect seat 0.
  const otherSeat = scoreSichuan({ hand, winTile, seat: 3, missingSuit: { 0: 1, 1: 2, 2: 0, 3: 1 } });
  assert.equal(otherSeat.valid, false);
  const cleanSeat = scoreSichuan({
    hand: '1p 2p 3p 4p 5p 6p 7p 8p 9p 1p 2p 3p 5p 5p',
    winTile: 22,
    seat: 3,
    missingSuit: { 0: 0, 1: 1, 2: 0, 3: 0 }, // seat 3 voided characters
  });
  assert.equal(cleanSeat.valid, true);
  assert.ok(has(cleanSeat, 'Full Flush (清一色)'));

  // The engine passes the Game as ctx.state, so the map sits one level deeper.
  const gameShape = scoreSichuan({
    hand,
    winTile,
    missingSuit: { 0: 1 },
    stateShape: 'game',
  });
  assert.equal(gameShape.valid, false, 'void suit detected through the Game-shaped ctx');
  assert.match(gameShape.reason, /void suit/);
});

/* ================================================================== *
 * Vietnamese
 * ================================================================== */

test('vietnamese: ruleset metadata, tile set and rules flags', () => {
  assert.equal(vietnamese.id, 'vietnamese');
  assert.equal(vietnamese.family, 'asian');
  assert.equal(vietnamese.handSize, 13);
  assert.equal(vietnamese.seats, 4);
  assert.equal(vietnamese.tileSet.flowers, 8);
  // 108 suited + 28 honors + 8 flowers/seasons = 144
  assert.equal(3 * 9 * 4 + 7 * 4 + 8, 144);
  assert.equal(
    vietnamese.tileSet.suits.length * 9 * vietnamese.tileSet.copies
      + (vietnamese.tileSet.honors ? 28 : 0) + vietnamese.tileSet.flowers,
    144,
  );
  const r = vietnamese.rules;
  assert.equal(r.chow && r.pong && r.kong, true);
  assert.equal(r.minFan, 1);
  assert.equal(r.flowers, true);
  assert.equal(r.flowerReplacement, true);
  assert.ok(r.winForms.includes('thirteenOrphans'));
});

test('vietnamese: 平胡 (all chows) is 1 fan, and points equal fan', () => {
  const res = scoreVietnamese({ hand: '1m 2m 3m 4m 5m 6m 1p 2p 3p 4p 5p 6p 9p 9p', winTile: 26 });
  assert.equal(res.valid, true);
  assert.equal(res.fan, 1);
  assert.equal(res.points, 1);
  assert.ok(has(res, 'All Chows (平胡)'), `breakdown: ${names(res)}`);
});

test('vietnamese: 自摸 (1) and 花牌 (1 each) add to the fan total', () => {
  const res = scoreVietnamese({
    hand: '1m 2m 3m 4m 5m 6m 1p 2p 3p 4p 5p 6p 9p 9p',
    winTile: 26,
    isTsumo: true,
    setAside: [34, 38], // one flower, one season
  });
  assert.equal(res.valid, true);
  assert.equal(res.fan, 4); // 平胡 1 + 自摸 1 + 2 flowers
  assert.equal(res.points, 4);
  assert.ok(has(res, 'Self-draw (自摸)'));
  assert.ok(has(res, 'Flower Tiles (花牌)'));
});

test('vietnamese: 碰碰胡 + 混一色 + 三暗刻 stack', () => {
  // 111m 555m 999m EEE + 3m 3m, won by ron on East — so East is not concealed.
  const res = scoreVietnamese({
    hand: '1m 1m 1m 5m 5m 5m 9m 9m 9m E E E 3m 3m',
    winTile: 27,
  });
  assert.equal(res.valid, true);
  assert.ok(has(res, 'All Pungs (碰碰胡)'), `breakdown: ${names(res)}`);
  assert.ok(has(res, 'Half Flush (混一色)'), `breakdown: ${names(res)}`);
  assert.ok(has(res, 'Three Concealed Triplets (三暗刻)'), `breakdown: ${names(res)}`);
  assert.equal(res.fan, 3 + 3 + 2);
  assert.equal(res.points, 8);
});

test('vietnamese: 七對 (seven pairs) is 4 fan', () => {
  const res = scoreVietnamese({ hand: '1m 1m 2m 2m 3p 3p 4p 4p 5s 5s 6s 6s 7m 7m', winTile: 6 });
  assert.equal(res.valid, true);
  assert.equal(res.fan, 4);
  assert.equal(res.points, 4);
  assert.ok(has(res, 'Seven Pairs (七對)'), `breakdown: ${names(res)}`);
});

test('vietnamese: 十三么 (thirteen orphans) is a 13-fan limit hand', () => {
  const res = scoreVietnamese({ hand: '1m 9m 1s 9s 1p 9p E S W N P F C C', winTile: 33 });
  assert.equal(res.valid, true);
  assert.equal(res.fan, 13);
  assert.equal(res.points, 13);
  assert.equal(res.limit, true);
  assert.ok(has(res, 'Thirteen Orphans (十三么)'), `breakdown: ${names(res)}`);
});

test('vietnamese: 大三元 (big three dragons) is 8 fan, 小三元 is 4', () => {
  const big = scoreVietnamese({ hand: 'P P P F F F C C C 1m 2m 3m 5s 5s', winTile: 33 });
  assert.equal(big.valid, true);
  assert.equal(big.fan, 8);
  assert.equal(big.points, 8);
  assert.ok(has(big, 'Big Three Dragons (大三元)'), `breakdown: ${names(big)}`);

  const small = scoreVietnamese({ hand: 'P P P F F F 1m 2m 3m 4s 5s 6s C C', winTile: 25 });
  assert.equal(small.valid, true);
  assert.ok(has(small, 'Small Three Dragons (小三元)'), `breakdown: ${names(small)}`);
  // 小三元 4 + 平胡? no (three pongs) — 混一色 3 (two suits + honors → no)
  assert.equal(small.fan, 4);
});

test('vietnamese: chow patterns — 三色同順 and 一色三同順', () => {
  // 123m 123s 123p + 456m + 9m 9m: the same run in all three suits.
  const threeSuit = scoreVietnamese({ hand: '1m 2m 3m 1s 2s 3s 1p 2p 3p 4m 5m 6m 9m 9m', winTile: 8 });
  assert.equal(threeSuit.valid, true);
  assert.ok(has(threeSuit, 'Three-Suit Identical Chows (三色同順)'), `breakdown: ${names(threeSuit)}`);

  // 123m 123m 123m + 456p + 9s 9s: three identical chows in one suit.
  const triple = scoreVietnamese({
    hand: '1m 2m 3m 1m 2m 3m 1m 2m 3m 4p 5p 6p 9s 9s',
    winTile: 17,
  });
  assert.equal(triple.valid, true);
  assert.ok(has(triple, 'Pure Triple Chow (一色三同順)'), `breakdown: ${names(triple)}`);
});

test('vietnamese: a hand with no pattern fails the 1-fan minimum', () => {
  // 111m 999m 111p 999s + E E is 碰碰胡 3 → valid.
  const valid = scoreVietnamese({ hand: '1m 1m 1m 9m 9m 9m 1p 1p 1p 9s 9s 9s E E', winTile: 27 });
  assert.equal(valid.valid, true);
  assert.ok(valid.fan >= 1);

  // 123m 456m 123p 456p + E E (a value wind pair, won on East by ron): no
  // pattern at all — not 平胡 (value pair), no flush (two suits), no straight
  // (no 789m), no identical chows, not all simples.
  const zero = scoreVietnamese({ hand: '1m 2m 3m 4m 5m 6m 1p 2p 3p 4p 5p 6p E E', winTile: 27 });
  assert.equal(zero.fan, 0, `breakdown: ${JSON.stringify(zero.breakdown)}`);
  assert.equal(zero.valid, false);
  assert.match(zero.reason, /needs 1 fan/);

  // A hand that is not a winning shape at all.
  const bad = scoreVietnamese({ hand: '1m 3m 5m 7m 9m 1p 3p 5p 7p 9p 1s 3s 5s 7s', winTile: 4 });
  assert.equal(bad.valid, false);
  assert.match(bad.reason, /no valid hand shape/);
});

/* ================================================================== *
 * Engine level — a real Sichuan game through engine/game.js
 * ================================================================== */

const PLAYERS = [
  { name: 'Dealer', isAI: true },
  { name: 'Right', isAI: true },
  { name: 'Across', isAI: true },
  { name: 'Left', isAI: true },
];

/** Pick the missingSuit action for the suit the seat holds the fewest tiles of. */
function pickMissingSuit(game, seat, actions) {
  const counts = game.concealedOf(seat);
  let best = actions[0];
  let bestCount = Infinity;
  for (const a of actions) {
    let n = 0;
    for (let t = 0; t < TILE_TYPES; t++) {
      if (suitOf(t) === a.suit) n += counts[t];
    }
    if (n < bestCount) { bestCount = n; best = a; }
  }
  return best;
}

test('engine: sichuan start() enters the missing-suit phase and offers one action per suit', () => {
  const game = new Game({ ruleset: sichuan, seed: 11, players: PLAYERS });
  game.start();

  assert.equal(game.state.phase, 'missingSuit');
  assert.deepEqual(game.currentSeats(), [game.dealerSeat]);

  const actions = game.actionsFor(game.dealerSeat);
  assert.equal(actions.length, 3, `actions: ${JSON.stringify(actions)}`);
  assert.ok(actions.every((a) => a.type === 'missingSuit'));
  assert.deepEqual(actions.map((a) => a.suit).sort(), [0, 1, 2]);

  // No other phase actions leak in during missingSuit.
  assert.equal(actions.some((a) => a.type === 'discard'), false);

  // Drive all four seats through their missingSuit declaration.
  const declared = [];
  for (let i = 0; i < 4; i++) {
    const seat = game.currentSeats()[0];
    assert.notEqual(seat, undefined, `seat for declaration ${i}`);
    const options = game.actionsFor(seat).filter((a) => a.type === 'missingSuit');
    assert.equal(options.length, 3, `seat ${seat} should have 3 suit choices`);
    const action = pickMissingSuit(game, seat, options);
    game.act(seat, action);
    declared.push({ seat, suit: action.suit });
  }

  assert.equal(new Set(declared.map((d) => d.seat)).size, 4, 'all four seats declared');
  assert.equal(game.state.phase, 'discard');
  assert.equal(game.state.turn, game.dealerSeat, 'the dealer acts first after the declarations');
  assert.deepEqual(game.currentSeats(), [game.dealerSeat]);
  assert.deepEqual(game.state.rules.missingSuit, Object.fromEntries(declared.map((d) => [d.seat, d.suit])));

  // Declaring a void suit keeps the hand at full size: the tiles are NOT shed
  // at declaration time, the player is forced to discard them on their turn.
  for (const { seat } of declared) {
    const expected = seat === game.dealerSeat ? 14 : 13;
    assert.equal(
      game.concealedOf(seat).reduce((a, b) => a + b, 0), expected,
      `seat ${seat} should still hold ${expected} tiles after declaring`,
    );
  }

  // The dealer's legal actions are plain discards plus whatever the rules allow.
  const dealerActions = game.actionsFor(game.dealerSeat);
  assert.ok(dealerActions.length > 0);
  assert.ok(dealerActions.some((a) => a.type === 'discard'));

  // If the dealer holds any tile of their void suit, only those may be thrown.
  const dealerVoid = declared.find((d) => d.seat === game.dealerSeat).suit;
  const dealerCounts = game.concealedOf(game.dealerSeat);
  const hasVoid = [];
  for (let t = 0; t < TILE_TYPES; t++) {
    if (suitOf(t) === dealerVoid && dealerCounts[t] > 0) hasVoid.push(t);
  }
  if (hasVoid.length) {
    const offered = dealerActions.filter((a) => a.type === 'discard').map((a) => a.tile);
    assert.ok(offered.length > 0);
    assert.ok(
      offered.every((t) => suitOf(t) === dealerVoid),
      `only void-suit tiles may be discarded first, got ${offered.map(codeOf).join(' ')}`,
    );
  }
});

test('engine: a full Sichuan game driven by random legal actions ends cleanly', () => {
  const game = new Game({ ruleset: sichuan, seed: 20240613, players: PLAYERS });
  game.start();

  const rng = makeRng(987654321);
  let iterations = 0;
  let stalled = null;

  while (iterations < 3000 && game.state.phase !== 'ended') {
    const seat = game.currentSeats()[0];
    const actions = seat == null ? [] : game.actionsFor(seat);
    if (!actions.length) {
      stalled = { phase: game.state.phase, seat, wall: game.state.wall.length };
      break;
    }
    const action = actions[rng.int(actions.length)];
    game.act(seat, action);
    iterations++;
  }

  assert.equal(stalled, null, `engine stalled: ${JSON.stringify(stalled)}`);
  assert.ok(iterations < 3000, `loop did not settle within 3000 actions (phase ${game.state.phase})`);
  assert.ok(
    ['ended', 'missingSuit', 'draw', 'discard', 'claims', 'idle'].includes(game.state.phase),
    `unexpected phase ${game.state.phase}`,
  );
  assert.equal(game.state.phase, 'ended', 'a 108-tile game runs out of wall and ends');

  const result = game.state.result;
  assert.ok(result, 'the hand produced a result');
  assert.ok(['win', 'draw'].includes(result.type), `result type ${result.type}`);

  if (result.type === 'draw') {
    // Sichuan ends in a draw when the wall runs dry or one player is left.
    assert.ok(['wallEmpty', 'onlyOneLeft'].includes(result.reason), `draw reason ${result.reason}`);
  } else {
    // Blood battle: every winner has left the table.
    assert.ok(result.winners.length >= 1);
    for (const w of result.winners) {
      assert.equal(game.players[w].out, true, `winner ${w} should have left the table`);
    }
  }

  // The log is a bounded, sane trace of the hand.
  assert.ok(Array.isArray(game.state.log));
  assert.ok(game.state.log.length > 0);
});

test('engine: two Sichuan seats ron one discard (multipleRon) and both winners leave', () => {
  const game = new Game({ ruleset: sichuan, seed: 3, players: PLAYERS });
  game.start();

  // Walk through the four missing-suit declarations, then rig the table.
  for (let i = 0; i < 4; i++) {
    const seat = game.currentSeats()[0];
    const options = game.actionsFor(seat).filter((a) => a.type === 'missingSuit');
    game.act(seat, pickMissingSuit(game, seat, options));
  }
  assert.equal(game.state.phase, 'discard');

  const setHand = (seat, notation) => {
    const hand = game.state.hands[seat];
    hand.concealed = new Array(TILE_TYPES).fill(0);
    for (const tile of parseHand(notation)) hand.concealed[tile]++;
    hand.melds = [];
  };

  // Every seat voids bamboo (suit 1); none of the rigged hands holds a bamboo tile.
  game.state.rules.missingSuit = { 0: 1, 1: 1, 2: 1, 3: 1 };
  // Seats 1 and 2 both wait on the 5p pair: 123m 456m 789m 123p + 5p.
  setHand(1, '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 5p');
  setHand(2, '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 5p');
  // The dealer holds a lone 5p to discard and cannot win on it.
  setHand(game.dealerSeat, '2p 3p 4p 6p 7p 8p 2p 3p 4p 6p 7p 8p 5p 9p');
  // Seat 3 keeps a harmless hand: no 5p at all.
  setHand(3, '1m 1m 1m 9m 9m 9m 1p 1p 1p 9p 9p 9p 2m');

  const p5 = parseHand('5p')[0];
  game.state.wall.push(p5); // keep a tile for the blood-battle continuation
  game.state.phase = 'discard';
  game.state.turn = game.dealerSeat;
  // Leave the first go-around so the win scores as a plain 平胡 (a first-turn
  // win by a non-dealer would add 地胡 instead).
  game.state.isFirstGoAround = false;

  game.act(game.dealerSeat, { type: 'discard', tile: p5 });

  // Both waiting seats are offered the win, and mustHu leaves no "pass".
  assert.equal(game.state.phase, 'claims');
  assert.deepEqual(game.state.pending.seats.slice().sort(), [1, 2]);
  for (const s of [1, 2]) {
    const options = game.actionsFor(s);
    assert.equal(options.length, 1, `mustHu should leave only the win: ${JSON.stringify(options)}`);
    assert.equal(options[0].type, 'ron');
    game.act(s, options[0]);
  }

  const result = game.state.result;
  assert.equal(result.type, 'win');
  assert.deepEqual(result.winners.slice().sort(), [1, 2], 'both seats won on one discard');
  assert.equal(game.players[1].out, true, 'a blood-battle winner leaves the table');
  assert.equal(game.players[2].out, true);

  // 123m 456m 789m 123p + 5p 5p is a plain 平胡: 0 fan → 1 point per winner,
  // paid by the discarder.
  for (const entry of result.results) {
    assert.equal(entry.result.points, 1);
    assert.equal(entry.result.fan, 0);
    assert.equal(entry.payments.length, 1);
    assert.equal(entry.payments[0].from, game.dealerSeat);
    assert.equal(entry.payments[0].amount, 1);
  }
  assert.equal(game.players[game.dealerSeat].score, -2, 'the discarder paid both winners');

  // Blood battle continues with the two survivors: seat 0 discards, so the
  // next active seat after the last winner (2) draws — that is seat 3.
  assert.equal(game.state.phase, 'discard');
  assert.deepEqual(game.activeSeats().sort(), [0, 3]);
  assert.deepEqual(game.currentSeats(), [3]);
});
