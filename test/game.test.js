import test from 'node:test';
import assert from 'node:assert/strict';

import { Game, PHASES } from '../engine/game.js';
import { makeRng } from '../engine/rng.js';
import { parseHand, toCounts, codeOf, TILE_TYPES, JOKER_FIRST } from '../engine/tiles.js';
import hongkong from '../engine/rulesets/hongkong.js';
import { analyzeDiscards, chooseAction, hintFor, visibleCounts } from '../engine/ai.js';

const players = () => [
  { name: 'A', isAI: true }, { name: 'B', isAI: true },
  { name: 'C', isAI: true }, { name: 'D', isAI: true },
];

function fresh(seed = 1, ruleset = hongkong) {
  const g = new Game({ ruleset, seed, players: players() });
  g.start();
  return g;
}

test('Hong Kong tile pool is 144 tiles', () => {
  const g = new Game({ ruleset: hongkong, seed: 1, players: players() });
  assert.equal(g.buildTilePool().length, 144);
});

test('dealing gives 13 tiles each, 14 to the dealer, with flowers replaced', () => {
  for (let seed = 1; seed <= 12; seed++) {
    const g = fresh(seed);
    const st = g.state;
    let total = 0;
    for (let s = 0; s < 4; s++) {
      const h = st.hands[s];
      const concealed = h.concealed.reduce((a, b) => a + b, 0);
      const expected = s === g.dealerSeat ? 14 : 13;
      assert.equal(concealed, expected, `seed ${seed} seat ${s}`);
      total += concealed + h.bonus.length;
    }
    assert.equal(total + st.wall.length + st.deadWall.length, 144, `seed ${seed} tile conservation`);
    // concealed hands hold only the 34 normal types; flowers live in hand.bonus
    for (let s = 0; s < 4; s++) {
      assert.equal(st.hands[s].concealed.length, TILE_TYPES);
      assert.ok(st.hands[s].bonus.every((t) => t >= 34 && t < 42));
    }
  }
});

test('a full Hong Kong hand plays to completion with the AI at the table', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const g = fresh(seed * 13);
    const rng = makeRng(seed);
    let guard = 0;
    while (g.state.phase !== PHASES.ENDED && guard++ < 3000) {
      const seat = g.currentSeats()[0];
      const action = chooseAction(g, seat, { level: 'normal', rng });
      assert.ok(action, `no action for seat ${seat} in phase ${g.state.phase}`);
      g.act(seat, action);
    }
    assert.equal(g.state.phase, PHASES.ENDED, `seed ${seed} did not finish`);
    assert.ok(['win', 'draw'].includes(g.state.result.type));
    // scores are zero-sum
    const total = g.players.reduce((n, p) => n + p.score, 0);
    assert.equal(total, 0, `seed ${seed} scores not zero-sum: ${total}`);
    // tile conservation including claimed discards
    const physical = g.state.wall.length + g.state.deadWall.length
      + g.state.hands.reduce((n, h) => n + h.concealed.reduce((a, b) => a + b, 0)
        + h.bonus.length + h.jokers
        + h.melds.reduce((k, m) => k + (m.kind === 'kong' ? 4 : 3), 0), 0)
      + g.state.discards.reduce((n, r) => n + r.filter((d) => !d.claimed).length, 0);
    assert.equal(physical, 144, `seed ${seed} physical tiles ${physical}`);
  }
});

test('declaring a win ends the hand and settles scores', () => {
  const g = fresh(7);
  const st = g.state;
  st.hands[0].concealed = toCounts(parseHand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p 5p'));
  st.hands[0].melds = [];
  st.hands[0].bonus = [];
  st.rules.lastDrawn = 22; // 5p
  st.turn = 0;
  st.phase = PHASES.DISCARD;

  const win = g.evaluateWin(0, null, { isTsumo: true });
  assert.equal(win.valid, true, JSON.stringify(win));
  assert.ok(win.fan >= 3, `expected at least 3 fan, got ${win.fan}`);

  g.act(0, { type: 'tsumo' });
  assert.equal(st.phase, PHASES.ENDED);
  assert.equal(st.result.type, 'win');
  assert.equal(st.result.winners[0], 0);
  assert.equal(g.players[0].score, win.points * 3, 'self-draw collects from three opponents');
  assert.equal(g.players.reduce((n, p) => n + p.score, 0), 0);
});

test('a hand below the 3-fan minimum cannot be declared', () => {
  const g = fresh(3);
  const st = g.state;
  // 123m 456p 789s 123p EE — only "concealed hand" (1 fan)
  st.hands[0].concealed = toCounts(parseHand('1m 2m 3m 4p 5p 6p 7s 8s 9s 1p 2p 3p E E'));
  st.hands[0].melds = [];
  st.hands[0].bonus = [];
  st.rules.lastDrawn = 27;
  const win = g.evaluateWin(0, null, { isTsumo: false });
  assert.equal(win.valid, false);
  assert.ok(/needs 3 fan/.test(win.reason ?? ''), win.reason);
});

test('AI analysis ranks legal discards and explains itself', () => {
  const g = fresh(21);
  const st = g.state;
  st.hands[0].concealed = toCounts(parseHand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p 9p'));
  st.turn = 0;
  st.phase = PHASES.DISCARD;

  const ranked = analyzeDiscards(g, 0);
  assert.ok(ranked.length > 0);
  assert.ok(ranked.every((c) => typeof c.shanten === 'number'));
  // sorted best-first
  for (let i = 1; i < ranked.length; i++) assert.ok(ranked[i - 1].score >= ranked[i].score);
  // throwing 9p leaves tenpai on 5p
  const nineP = ranked.find((c) => codeOf(c.tile) === '9p');
  assert.equal(nineP.shanten, 0);
  assert.deepEqual(nineP.waits.map(codeOf), ['5p']);

  const hint = hintFor(g, 0);
  assert.ok(hint.advice.includes('Discard'));
  assert.ok(hint.why.length >= 2);
  assert.ok(hint.why[0].includes('Shanten'));
});

test('visibleCounts accounts for our hand, rivers and melds', () => {
  const g = fresh(5);
  const st = g.state;
  st.hands[0].concealed = toCounts(parseHand('1m 2m 3m'));
  st.discards[1] = [{ tile: 0 }, { tile: 0 }];
  st.hands[2].melds = [{ kind: 'pong', tile: 0, concealed: false, from: 3 }];
  const seen = visibleCounts(g, 0);
  assert.equal(seen[0], 1 + 2 + 3); // one in hand, two discarded, three in a pong
});

test('state snapshots redact other players hidden information', () => {
  const g = fresh(9);
  const snap = g.snapshot(1);
  assert.equal(snap.viewer, 1);
  assert.ok(snap.hand.concealed.reduce((a, b) => a + b, 0) >= 13);
  const other = snap.players[0];
  assert.equal(other.concealed, undefined, 'other hands are not exposed');
  assert.ok(other.tileCount > 0);
  // a spectator view has no hand
  const spec = g.snapshot(null);
  assert.equal(spec.hand, null);
});

test('claims: ponging a discard removes the river tile and forms a meld', () => {
  const g = fresh(11);
  const st = g.state;
  // seat 0 discards a tile seat 1 can pong
  st.hands[1].concealed = toCounts(parseHand('5p 5p 1m 2m 3m 4m 5m 6m 7m 8m 9m 1s 1s 1s'));
  st.hands[0].concealed = toCounts(parseHand('5p 2p 3p 4p 6p 7p 8p 9p 1p 2s 3s 4s E'));
  st.turn = 0;
  st.phase = PHASES.DISCARD;

  g.act(0, { type: 'discard', tile: 22 }); // 5p
  assert.equal(st.phase, PHASES.CLAIMS);
  const options = g.actionsFor(1);
  assert.ok(options.some((a) => a.type === 'pong'), 'seat 1 may pong');
  assert.ok(options.some((a) => a.type === 'pass'));

  assert.ok(g.actionsFor(1).some((a) => a.type === 'pong'), 'seat 1 may pong');
  g.act(1, { type: 'pong', tile: 22 });
  // other seats with options must answer before the claim resolves
  for (const other of g.currentSeats()) g.act(other, { type: 'pass' });
  // seat 1 is now on turn with a pong meld
  assert.equal(st.phase, PHASES.DISCARD);
  assert.equal(st.turn, 1);
  assert.equal(st.hands[1].melds.length, 1);
  assert.equal(st.hands[1].melds[0].kind, 'pong');
  assert.equal(st.discards[0].at(-1).claimed, true);
});

test('a chow may only be claimed from the player on the left', () => {
  const g = fresh(15);
  const st = g.state;
  st.hands[1].concealed = toCounts(parseHand('1m 2m 3m 1s 1s 1s 2p 2p 2p 3p 3p 3p 4p 4p'));
  st.hands[0].concealed = toCounts(parseHand('3m 9m 2s 3s 4s 5s 6s 7s 8s 9s E E S'));
  st.turn = 0;
  st.phase = PHASES.DISCARD;
  g.act(0, { type: 'discard', tile: 2 }); // 3m
  assert.ok(g.actionsFor(1).some((a) => a.type === 'chow'));
});
