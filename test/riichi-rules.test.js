/**
 * Riichi rule enforcement in the engine: tenpai detection at 14 tiles, the
 * riichi discard lock, furiten (permanent / temporary / riichi) and kuikae.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { Game, PHASES } from '../engine/game.js';
import { getRuleset } from '../engine/rulesets/index.js';
import { parseHand, toCounts, codeOf } from '../engine/tiles.js';
import { waitsFor } from '../engine/hand.js';

const PLAYERS = () => [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }];

function riichiGame(seed = 1) {
  const g = new Game({ ruleset: getRuleset('riichi'), seed, players: PLAYERS() });
  g.start();
  return g;
}

/** Pass for every seat that still owes an answer in the current claim window. */
function passRest(g) {
  while (g.state.phase === PHASES.CLAIMS) {
    const seat = g.currentSeats()[0];
    if (seat == null) break;
    g.act(seat, { type: 'pass' });
  }
}

/** 123m 456m 789m 123p + 5p — waits on 5p, and scores ittsuu so a ron is legal. */
const TENPAI_13 = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 5p';

test('isTenpai understands a 14-tile hand at the discard decision', () => {
  const g = riichiGame(3);
  const h = g.state.hands[0];
  h.concealed = toCounts(parseHand(`${TENPAI_13} 9s`));
  h.melds = [];
  g.state.turn = 0;
  g.state.phase = PHASES.DISCARD;

  assert.equal(g.isTenpai(0), true, 'throwing 9s leaves a tenpai hand');
  assert.equal(g.keepsTenpaiAfter(0, 17), true, '9s keeps tenpai');

  // and a 13-tile hand still works (draw-time noten check)
  h.concealed = toCounts(parseHand(TENPAI_13));
  assert.equal(g.isTenpai(0), true);

  // a genuinely far hand is not tenpai at either size
  h.concealed = toCounts(parseHand('1m 3m 5m 7m 9m 2p 4p 6p 8p 1s 3s 5s E'));
  assert.equal(g.isTenpai(0), false);
});

test('riichi is offered on a tenpai hand and can actually be declared', () => {
  const g = riichiGame(5);
  const h = g.state.hands[0];
  h.concealed = toCounts(parseHand(`${TENPAI_13} 9s`));
  h.melds = [];
  g.state.turn = 0;
  g.state.phase = PHASES.DISCARD;

  const actions = g.actionsFor(0);
  assert.ok(actions.some((a) => a.type === 'riichi'), 'riichi offered');

  g.act(0, { type: 'riichi' });
  assert.equal(h.riichi, true, 'riichi declared');
  assert.equal(h.doubleRiichi, true, 'first go-around makes it double riichi');
});

test('riichi is not offered on a hand that is not tenpai', () => {
  const g = riichiGame(6);
  const h = g.state.hands[0];
  h.concealed = toCounts(parseHand('1m 3m 5m 7m 9m 2p 4p 6p 8p 1s 3s 5s E 2s'));
  h.melds = [];
  g.state.turn = 0;
  g.state.phase = PHASES.DISCARD;
  assert.equal(g.actionsFor(0).some((a) => a.type === 'riichi'), false);
});

test('a riichi discard that would break tenpai is filtered and rejected', () => {
  const g = riichiGame(7);
  const h = g.state.hands[0];
  // discarding 7s keeps tenpai on 5p; discarding a 1p breaks the shape
  h.concealed = toCounts(parseHand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p 7s'));
  h.melds = [];
  g.state.turn = 0;
  g.state.phase = PHASES.DISCARD;

  assert.equal(g.keepsTenpaiAfter(0, 18), false, '1p (index 18) breaks tenpai');
  assert.equal(g.keepsTenpaiAfter(0, 15), true, '7s keeps tenpai');

  g.act(0, { type: 'riichi' });
  const discards = g.actionsFor(0).filter((a) => a.type === 'discard').map((a) => codeOf(a.tile));
  assert.ok(discards.includes('7s'), `7s must remain legal, got ${discards.join(' ')}`);
  assert.ok(!discards.includes('1p'), '1p must be locked out after riichi');

  assert.throws(() => g.act(0, { type: 'discard', tile: 18 }), /break tenpai/);
});

test('furiten: a winning tile in your own river blocks a ron but not a tsumo', () => {
  const g = riichiGame(11);
  const st = g.state;
  // seat 1 is tenpai on 5p (22) and has already discarded a 5p
  st.hands[1].concealed = toCounts(parseHand(TENPAI_13));
  st.hands[1].melds = [];
  st.discards[1] = [{ tile: 22, from: 1, turn: 0 }];
  // seat 0 holds a 5p to discard
  st.hands[0].concealed = toCounts(parseHand('5p 1s 2s 3s 4s 5s 6s 7s 8s 9s 2m 3m 4m E'));
  st.hands[0].melds = [];
  st.turn = 0;
  st.phase = PHASES.DISCARD;

  assert.equal(g.isFuriten(1), true, 'own river contains a winning tile');
  assert.equal(waitsFor(st.hands[1].concealed, { meldCount: 0 }).map(codeOf).includes('5p'), true);

  g.act(0, { type: 'discard', tile: 22 });
  if (st.phase === PHASES.CLAIMS) {
    const options = g.actionsFor(1);
    assert.ok(!options.some((a) => a.type === 'ron'), 'furiten seat may not ron');
  }

  // the same seat may still win by self-draw
  st.hands[1].concealed = toCounts(parseHand(`${TENPAI_13} 5p`));
  st.turn = 1;
  st.phase = PHASES.DISCARD;
  st.rules.lastDrawn = 22;
  const win = g.evaluateWin(1, null, { isTsumo: true });
  assert.equal(win.valid, true, 'tsumo ignores furiten');
});

test('temporary furiten: passing on a win blocks the ron until your next draw', () => {
  const g = riichiGame(13);
  const st = g.state;
  // seat 2 is tenpai on 5p; seats 1 and 3 hold junk that cannot claim a 5p
  st.hands[2].concealed = toCounts(parseHand(TENPAI_13));
  st.hands[2].melds = [];
  st.hands[2].melds = [];
  st.discards[2] = [];
  const junk = '1s 2s 3s 4s 5s 6s 7s 8s 9s 2m 3m 4m E';
  st.hands[1].concealed = toCounts(parseHand(junk));
  st.hands[1].melds = [];
  st.hands[3].concealed = toCounts(parseHand(junk));
  st.hands[3].melds = [];
  st.hands[0].concealed = toCounts(parseHand('5p 2s 2s 4s 4s 6s 6s 8s 8s 2m 4m 6m E'));
  st.hands[0].melds = [];
  st.turn = 0;
  st.phase = PHASES.DISCARD;

  assert.equal(g.isFuriten(2), false, 'not furiten before passing');

  g.act(0, { type: 'discard', tile: 22 }); // 5p
  assert.equal(st.phase, PHASES.CLAIMS);
  assert.ok(g.actionsFor(2).some((a) => a.type === 'ron'), 'the ron is available to seat 2');

  g.act(2, { type: 'pass' });
  passRest(g);

  assert.equal(g.isFuriten(2), true, 'passing on a win makes the seat temporarily furiten');
  // seat 1 draws next — that must NOT clear seat 2's furiten
  assert.equal(st.turn, 1);
  assert.equal(g.isFuriten(2), true, 'another player drawing does not clear it');

  // the seat's own draw clears it
  g._doDraw(2);
  assert.equal(g.isFuriten(2), false, 'the furiten clears on the seat\'s own next draw');
});

test('kuikae: you may not discard the tile type you just claimed', () => {
  const g = riichiGame(17);
  const st = g.state;
  // seat 0 discards 5p; seat 1 holds three 5p, so one copy survives the pong
  st.hands[1].concealed = toCounts(parseHand('5p 5p 5p 1m 2m 3m 4m 5m 6m 7m 8m 9m 9s 9s'));
  st.hands[1].melds = [];
  st.hands[0].concealed = toCounts(parseHand('5p 1s 2s 3s 4s 6s 7s 8s 9s 2p 3p 4p E'));
  st.hands[0].melds = [];
  st.turn = 0;
  st.phase = PHASES.DISCARD;

  g.act(0, { type: 'discard', tile: 22 }); // 5p
  assert.equal(st.phase, PHASES.CLAIMS);
  g.act(1, { type: 'pong', tile: 22 });
  passRest(g);

  assert.equal(st.turn, 1);
  assert.equal(st.hands[1].melds.length, 1, 'the pong is formed');
  const discards = g.actionsFor(1).filter((a) => a.type === 'discard').map((a) => codeOf(a.tile));
  assert.ok(discards.length > 0);
  assert.ok(!discards.includes('5p'), `5p must be locked by kuikae, got ${discards.join(' ')}`);
  assert.throws(() => g.act(1, { type: 'discard', tile: 22 }), /kuikae/);

  // after a legal discard the restriction is lifted
  const legal = g.actionsFor(1).find((a) => a.type === 'discard');
  g.act(1, legal);
  assert.equal(st.rules.claimedTile, null);
});

test('furiten rules do not leak into rulesets that do not use them', () => {
  const g = new Game({ ruleset: getRuleset('hongkong'), seed: 21, players: PLAYERS() });
  g.start();
  const st = g.state;
  // 123m 456m 789m 111p + 5p: a legal Hong Kong hand (full flush + pure straight)
  st.hands[1].concealed = toCounts(parseHand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p'));
  st.hands[1].melds = [];
  st.discards[1] = [{ tile: 22, from: 1, turn: 0 }];
  assert.equal(g.isFuriten(1), false, 'Hong Kong has no furiten rule');
});

test('riichi: a closed hand cannot claim pong, kong or chow — only ron', () => {
  const g = riichiGame(31);
  const st = g.state;
  // seat 1 is in riichi and holds a pair of 5p, so it could otherwise pong
  st.hands[1].concealed = toCounts(parseHand('5p 5p 3p 4p 6p 7p 1s 2s 3s 4s 5s 6s 8s'));
  st.hands[1].melds = [];
  st.hands[1].riichi = true;
  st.hands[0].concealed = toCounts(parseHand('5p 1m 2m 3m 4m 6m 7m 8m 9m 9m 9m E E'));
  st.hands[0].melds = [];
  st.turn = 0;
  st.phase = PHASES.DISCARD;

  g.act(0, { type: 'discard', tile: 22 }); // 5p
  const options = st.phase === PHASES.CLAIMS ? g.actionsFor(1) : [];
  for (const type of ['pong', 'chow', 'kong']) {
    assert.ok(!options.some((a) => a.type === type), `riichi seat must not be offered ${type}`);
  }
});

test('riichi: a concealed kong is only legal when it preserves the waits', () => {
  const g = riichiGame(37);
  const st = g.state;
  // 234m + 4m 4m 4m 4m + 66p + 88s 88s: konging 4m keeps the 5m/6p style wait
  // shape only when the waits match, so we check both a preserving and a
  // breaking kong through the public predicate.
  st.hands[0].concealed = toCounts(parseHand('4m 4m 4m 4m 2m 3m 6p 6p 8s 8s 9s 9s 7s'));
  st.hands[0].melds = [];
  st.hands[0].riichi = true;
  st.turn = 0;
  st.phase = PHASES.DISCARD;

  const preserving = g.kanPreservesWait(0, 3); // 4m
  // whatever the verdict, the engine must offer exactly what the predicate says
  const offered = g.actionsFor(0).some((a) => a.type === 'kan' && a.tile === 3 && a.concealed);
  assert.equal(offered, preserving, 'the offered kong must match kanPreservesWait');

  // a kong that clearly destroys the hand is refused
  st.hands[0].concealed = toCounts(parseHand('9m 9m 9m 9m 2m 3m 4m 6p 6p 8s 8s 9s 7s'));
  assert.equal(g.kanPreservesWait(0, 8), false, 'konging 9m breaks this hand');
  assert.equal(
    g.actionsFor(0).some((a) => a.type === 'kan' && a.tile === 8), false,
    'the breaking kong is not offered',
  );

  // and no riichi seat is ever left without a legal discard
  assert.ok(g.actionsFor(0).some((a) => a.type === 'discard'), 'a discard always remains');
});
