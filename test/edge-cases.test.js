/**
 * Engine edge cases: claim priority, kongs, exhaustive draws and turn order.
 * These are the mechanics that only misbehave in specific positions.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { Game, PHASES } from '../engine/game.js';
import { getRuleset } from '../engine/rulesets/index.js';
import { parseHand, toCounts, codeOf } from '../engine/tiles.js';

const PLAYERS = () => [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }];

function fresh(rulesetId = 'hongkong', seed = 1) {
  const ruleset = getRuleset(rulesetId);
  const game = new Game({ ruleset, seed, players: PLAYERS().slice(0, ruleset.seats) });
  game.start();
  return game;
}

/** Put the table into a clean discard phase with the given hands. */
function pose(game, hands, { turn = 0 } = {}) {
  const st = game.state;
  hands.forEach((notation, seat) => {
    if (notation == null) return;
    st.hands[seat].concealed = toCounts(parseHand(notation));
    st.hands[seat].melds = [];
    st.hands[seat].bonus = [];
  });
  st.turn = turn;
  st.phase = PHASES.DISCARD;
  st.lastDiscard = null;
  st.pending = null;
  for (const river of st.discards) river.length = 0;
  return st;
}

/* ------------------------------------------------------------------ *
 * Claim priority
 * ------------------------------------------------------------------ */

test('a win beats a pong on the same discard', () => {
  const game = fresh('hongkong', 3);
  const st = pose(game, [
    '5p 1s 2s 3s 4s 5s 6s 7s 8s 9s 2m 3m 4m E',
    '5p 5p 1m 1m 2m 2m 3m 3m 7s 7s 8s 8s 9s',       // can pong the 5p
    '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p',       // wins on the 5p (full flush + straight)
    '1s 1s 2s 2s 3s 3s 4s 4s 5s 5s 6s 6s 7s 7s',
  ]);

  game.act(0, { type: 'discard', tile: 22 }); // 5p
  assert.equal(st.phase, PHASES.CLAIMS, 'a claim window opened');

  // seat 1 pongs, seat 2 wins — the win must take the tile
  game.act(1, { type: 'pong', tile: 22 });
  if (st.phase === PHASES.CLAIMS) {
    assert.ok(game.actionsFor(2).some((a) => a.type === 'ron'), 'seat 2 can ron');
    game.act(2, { type: 'ron', tile: 22 });
  }
  // whatever resolved, seat 2 must be the winner if the ron was available
  assert.equal(st.result?.type, 'win', 'the hand ended in a win');
  assert.equal(st.result.winners.includes(2), true, `winner was ${st.result.winners}`);
  assert.equal(st.hands[1].melds.length, 0, 'the pong did not happen');
});

test('a pong beats a chow on the same discard', () => {
  const game = fresh('hongkong', 5);
  const st = pose(game, [
    '5p 1s 2s 3s 4s 5s 6s 7s 8s 9s 2m 3m 4m E',
    '3p 4p 1m 1m 2m 2m 7s 7s 8s 8s 9s 9s E',        // could chow 5p (left neighbour)
    '5p 5p 1m 2m 3m 7m 8m 9m 1s 2s 3s 4s 6s',       // could pong 5p
    '1s 1s 2s 2s 3s 3s 4s 4s 5s 5s 6s 6s 7s 7s',
  ]);

  game.act(0, { type: 'discard', tile: 22 });
  const seat1 = game.actionsFor(1);
  const seat2 = game.actionsFor(2);
  assert.ok(seat1.some((a) => a.type === 'chow'), 'seat 1 can chow');
  assert.ok(seat2.some((a) => a.type === 'pong'), 'seat 2 can pong');

  // both answer: seat 1 chows, seat 2 pongs — the pong has priority
  game.act(1, seat1.find((a) => a.type === 'chow'));
  game.act(2, seat2.find((a) => a.type === 'pong'));
  while (st.phase === PHASES.CLAIMS) {
    const seat = game.currentSeats()[0];
    if (seat == null) break;
    game.act(seat, { type: 'pass' });
  }
  assert.equal(st.hands[2].melds.length, 1, 'the pong took the tile');
  assert.equal(st.hands[2].melds[0].kind, 'pong');
  assert.equal(st.hands[1].melds.length, 0, 'the chow did not');
  assert.equal(st.turn, 2, 'the ponger plays next');
});

test('two seats claiming the same pong goes to the one nearest the discarder', () => {
  const game = fresh('hongkong', 7);
  const st = pose(game, [
    '5p 1s 2s 3s 4s 5s 6s 7s 8s 9s 2m 3m 4m E',
    '5p 5p 1m 1m 2m 2m 7s 7s 8s 8s 9s 9s E',
    '5p 5p 1m 2m 3m 7m 8m 9m 1s 2s 3s 4s 6s',
    '1s 1s 2s 2s 3s 3s 4s 4s 5s 5s 6s 6s 7s 7s',
  ]);

  game.act(0, { type: 'discard', tile: 22 });
  game.act(1, { type: 'pong', tile: 22 });
  game.act(2, { type: 'pong', tile: 22 });
  while (st.phase === PHASES.CLAIMS) {
    const seat = game.currentSeats()[0];
    if (seat == null) break;
    game.act(seat, { type: 'pass' });
  }
  assert.equal(st.turn, 1, 'seat 1 sits closer to the discarder and takes it');
  assert.equal(st.hands[1].melds.length, 1);
  assert.equal(st.hands[2].melds.length, 0);
});

test('a chow is only available to the player on the discarder\'s left', () => {
  const game = fresh('hongkong', 9);
  pose(game, [
    '5p 1s 2s 3s 4s 5s 6s 7s 8s 9s 2m 3m 4m E',
    '1m 1m 2m 2m 3m 3m 4m 4m 5m 5m 6m 6m 7m 7m',    // nothing useful
    '3p 4p 1m 2m 3m 4m 5m 6m 7m 8m 9m E E S',        // could chow in a 2-player game
    '1s 1s 2s 2s 3s 3s 4s 4s 5s 5s 6s 6s 7s 7s',
  ]);

  game.act(0, { type: 'discard', tile: 22 });
  if (game.state.phase !== PHASES.CLAIMS) return;
  assert.equal(
    game.actionsFor(2).some((a) => a.type === 'chow'), false,
    'seat 2 is not the discarder\'s left neighbour',
  );
});

test('when nobody claims, the next seat draws and the turn moves counter-clockwise', () => {
  const game = fresh('hongkong', 11);
  const st = pose(game, [
    '5p 1s 2s 3s 4s 5s 6s 7s 8s 9s 2m 3m 4m E',
    '1m 1m 2m 2m 3m 3m 4m 4m 5m 5m 6m 6m 7m 7m',
    '1p 1p 2p 2p 3p 3p 4p 4p 5p 5p 6p 6p 7p 7p',
    '1s 2s 3s 4s 5s 6s 7s 8s 9s 2m 2m 3m 3m 4m',
  ]);

  const wallBefore = st.wall.length;
  game.act(0, { type: 'discard', tile: 22 });
  while (st.phase === PHASES.CLAIMS) {
    const seat = game.currentSeats()[0];
    if (seat == null) break;
    game.act(seat, { type: 'pass' });
  }
  assert.equal(st.turn, 1, 'seat 1 plays next');
  assert.equal(st.phase, PHASES.DISCARD);
  assert.equal(st.wall.length, wallBefore - 1, 'exactly one tile was drawn');
});

/* ------------------------------------------------------------------ *
 * Kongs
 * ------------------------------------------------------------------ */

test('a concealed kong takes a replacement tile and counts as one set', () => {
  const game = fresh('riichi', 3);
  const st = pose(game, [
    '5p 5p 5p 5p 1m 2m 3m 4m 5m 6m 7m 8m 9m 9s',
    null, null, null,
  ]);
  const wallBefore = st.wall.length;
  const deadBefore = st.deadWall.length;

  game.act(0, { type: 'kan', tile: 22, concealed: true });
  assert.equal(st.hands[0].melds.length, 1, 'the kong is a meld');
  assert.equal(st.hands[0].melds[0].kind, 'kong');
  assert.equal(st.hands[0].melds[0].concealed, true);
  assert.equal(st.hands[0].concealed[22], 0, 'the four tiles left the hand');

  const drawn = (wallBefore - st.wall.length) + (deadBefore - st.deadWall.length);
  assert.equal(drawn, 1, 'exactly one replacement tile was drawn');
  assert.equal(st.phase, PHASES.DISCARD, 'the kong player discards next');
  assert.equal(st.turn, 0);
  // 13 rest tiles: 10 in hand plus a kong of four
  const concealed = st.hands[0].concealed.reduce((a, b) => a + b, 0);
  assert.equal(concealed, 11, 'ten tiles plus the drawn replacement');
});

test('a kong claimed from a discard forms an open meld and draws a replacement', () => {
  const game = fresh('hongkong', 13);
  const st = pose(game, [
    '5p 1s 2s 3s 4s 5s 6s 7s 8s 9s 2m 3m 4m E',
    '5p 5p 5p 1m 2m 3m 4m 6m 7m 8m 9m 1s 1s',      // 13 tiles before claiming
    '1p 1p 2p 2p 3p 3p 4p 4p 6p 6p 7p 7p 8p 8p',
    '1s 2s 3s 4s 5s 6s 7s 8s 9s 2m 2m 3m 3m 4m',
  ]);

  game.act(0, { type: 'discard', tile: 22 });
  const kong = game.actionsFor(1).find((a) => a.type === 'kong');
  assert.ok(kong, 'seat 1 may kong the discard');
  game.act(1, kong);
  while (st.phase === PHASES.CLAIMS) {
    const seat = game.currentSeats()[0];
    if (seat == null) break;
    game.act(seat, { type: 'pass' });
  }

  assert.equal(st.hands[1].melds.length, 1);
  assert.equal(st.hands[1].melds[0].kind, 'kong');
  assert.equal(st.hands[1].melds[0].concealed, false, 'a claimed kong is open');
  assert.equal(st.hands[1].melds[0].from, 0, 'it records where it came from');
  assert.equal(st.turn, 1, 'the kong player is to act');
  // three tiles left the hand for the kong, one replacement arrived
  const concealed = st.hands[1].concealed.reduce((a, b) => a + b, 0);
  assert.equal(concealed, 11, 'ten tiles plus the replacement');
});

/* ------------------------------------------------------------------ *
 * Exhaustive draw
 * ------------------------------------------------------------------ */

test('an exhausted wall ends the hand as a draw and records who was waiting', () => {
  const game = fresh('riichi', 17);
  const st = pose(game, [
    '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p 9s',   // tenpai after discarding 9s
    '1m 3m 5m 7m 9m 2p 4p 6p 8p 1s 3s 5s E S',      // nowhere near
    '1s 2s 3s 4s 5s 6s 7s 8s 9s 2m 2m 3m 3m 4m',
    '1p 2p 3p 4p 5p 6p 7p 8p 9p 2s 2s 3s 3s 4s',
  ]);
  st.wall.length = 0; // the wall is empty

  game.act(0, { type: 'discard', tile: 17 }); // 9s — leaves seat 0 tenpai
  while (st.phase === PHASES.CLAIMS) {
    const seat = game.currentSeats()[0];
    if (seat == null) break;
    game.act(seat, { type: 'pass' });
  }

  assert.equal(st.phase, PHASES.ENDED, 'no wall means no more draws');
  assert.equal(st.result.type, 'draw');
  assert.equal(st.result.reason, 'wallEmpty');
  assert.equal(st.result.tenpai[0], true, 'the seat that stayed tenpai is recorded');
  assert.equal(game.players.reduce((n, p) => n + p.score, 0), 0, 'any noten payments balance');
});

/* ------------------------------------------------------------------ *
 * Turn order
 * ------------------------------------------------------------------ */

test('turn order runs counter-clockwise through the seats', () => {
  const game = fresh('hongkong', 19);
  assert.deepEqual(game.activeSeats(), [0, 1, 2, 3]);
  assert.equal(game.nextSeat(0), 1);
  assert.equal(game.nextSeat(1), 2);
  assert.equal(game.nextSeat(2), 3);
  assert.equal(game.nextSeat(3), 0, 'play wraps back to the dealer');
  assert.equal(game.leftOf(0), 1, 'the seat to a player\'s left is the next one to play');

  // and a three-player game skips nobody
  const sanma = getRuleset('sanma');
  const three = new Game({ ruleset: sanma, seed: 1, players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] });
  three.start();
  assert.equal(three.nextSeat(2), 0, 'three seats wrap correctly');
});

test('winds are assigned relative to the dealer', () => {
  const game = fresh('hongkong', 21);
  const windOrder = game.players.map((p) => p.wind);
  assert.equal(windOrder[game.dealerSeat], 27, 'the dealer is East');
  assert.equal(game.players[(game.dealerSeat + 1) % 4].wind, 28, 'then South');
  assert.equal(game.players[(game.dealerSeat + 2) % 4].wind, 29, 'then West');
  assert.equal(game.players[(game.dealerSeat + 3) % 4].wind, 30, 'then North');
});

test('the round wind is reported and used by the scorer', () => {
  const ruleset = getRuleset('hongkong');
  const game = new Game({ ruleset, seed: 1, players: PLAYERS(), roundWind: 2 });
  game.start();
  assert.equal(game.roundWind, 29, 'round wind index 2 is West');
  assert.equal(game.snapshot(0).roundWind, 29, 'and the snapshot carries it');
});

test('no kong is offered when there is no replacement tile left', () => {
  const game = new Game({ ruleset: getRuleset('hongkong'), seed: 1, players: ['A', 'B', 'C', 'D'].map((name) => ({ name })) });
  game.start();
  const st = game.state;
  st.phase = 'discard';
  st.turn = 0;
  const hand = st.hands[0];
  hand.concealed.fill(0);
  hand.concealed[0] = 4;
  for (const t of [3, 5, 7, 9, 11, 13, 15, 18, 20, 22]) hand.concealed[t] = 1;
  assert.ok(game.actionsFor(0).some((a) => a.type === 'kan'));
  st.wall = [];
  st.deadWall = st.deadWall.slice(0, 5);
  assert.ok(!game.actionsFor(0).some((a) => a.type === 'kan'));
});
