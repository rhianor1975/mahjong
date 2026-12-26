/** A claimed tile is not a drawn tile: no self-draw win right after a pong or chow. */

import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../engine/game.js';
import { getRuleset } from '../engine/rulesets/index.js';
import { parseHand, toCounts } from '../engine/tiles.js';

const types = (game, seat) => game.actionsFor(seat).map((a) => a.type);

/** Seat 1 holds `hand` and claims the 9m seat 0 throws. */
function claimNine(hand, claim) {
  const ruleset = getRuleset('sichuan'); // no minimum, so any finished shape wins
  const game = new Game({ ruleset, seed: 3, players: ['A', 'B', 'C', 'D'].map((name) => ({ name })) });
  game.start();
  const st = game.state;
  st.phase = 'discard';
  st.turn = 0;
  st.rules.missingSuit = { 0: 2, 1: 2, 2: 2, 3: 2 };
  const nine = parseHand('9m')[0];
  st.hands[0].concealed = toCounts(parseHand('9m 1s 1s 1s 2s 2s 2s 3s 3s 3s 4s 4s 5s 5s'));
  st.hands[1].concealed = toCounts(parseHand(hand));
  for (const s of [2, 3]) st.hands[s].concealed = toCounts(parseHand('1m 1m 2m 2m 4m 4m 6m 6m 1s 4s 6s 6s 8s'));
  game.act(0, { type: 'discard', tile: nine });
  game.act(1, { type: claim, tile: nine });
  for (const s of game.currentSeats()) if (game.state.phase === 'claims') game.act(s, { type: 'pass' });
  assert.equal(game.state.turn, 1);
  return game;
}

test('after a pong the finished hand must discard, not call self-draw', () => {
  const game = claimNine('9m 9m 1m 2m 3m 4m 5m 6m 7s 8s 9s 5s 5s', 'pong');
  assert.equal(game.evaluateWin(1, null, { isTsumo: true }).valid, true, 'the shape is complete');
  assert.ok(!types(game, 1).includes('tsumo'));
  assert.ok(types(game, 1).includes('discard'));
  assert.throws(() => game.act(1, { type: 'tsumo' }), /no tile drawn/);
});

test('after a claimed kong the replacement tile can still win', () => {
  const game = claimNine('9m 9m 9m 1m 2m 3m 4m 5m 6m 7s 8s 5s 5s', 'kong');
  const st = game.state;
  // swap the replacement tile that was drawn for the one the hand waits for
  st.hands[1].concealed = toCounts(parseHand('1m 2m 3m 4m 5m 6m 7s 8s 9s 5s 5s'));
  assert.ok(types(game, 1).includes('tsumo'));
});

test('Sichuan and three-player riichi never offer a chow, but still count drawn runs', () => {
  for (const id of ['sichuan', 'sanma']) {
    const ruleset = getRuleset(id);
    const game = new Game({ ruleset, seed: 2, players: Array.from({ length: ruleset.seats }, (_, i) => ({ name: `P${i}` })) });
    game.start();
    const st = game.state;
    st.phase = 'discard';
    st.turn = 0;
    if (id === 'sichuan') st.rules.missingSuit = { 0: 0, 1: 0, 2: 0, 3: 0 };
    st.hands[0].concealed = toCounts(parseHand('3p 1s 1s 2s 2s 3s 3s 5s 5s 6s 6s 8s 8s 9s'));
    for (let s = 1; s < ruleset.seats; s++) st.hands[s].concealed = toCounts(parseHand('1p 2p 4p 5p 7p 7p 8p 9p 1s 4s 4s 7s 9s'));
    game.act(0, { type: 'discard', tile: parseHand('3p')[0] });
    for (let s = 0; s < ruleset.seats; s++) assert.ok(!types(game, s).includes('chow'), id);
    st.phase = 'discard';
    st.turn = 1;
    st.pending = null;
    st.hands[1].concealed = toCounts(parseHand('1p 2p 3p 4p 5p 6p 7p 8p 9p 2s 3s 4s 6s 6s'));
    st.rules.lastDrawn = parseHand('6s')[0];
    assert.equal(game.evaluateWin(1, null, { isTsumo: true }).valid, true, `${id}: runs from the wall win`);
  }
});
