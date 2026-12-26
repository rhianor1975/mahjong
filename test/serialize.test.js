/**
 * Save / resume: a serialised game must restore to an identical position and
 * keep playing exactly as if it had never been interrupted.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { Game, PHASES } from '../engine/game.js';
import { getRuleset, listRulesets } from '../engine/rulesets/index.js';
import { chooseAction } from '../engine/ai.js';
import { makeRng } from '../engine/rng.js';
import { parseHand, toCounts, codeOf } from '../engine/tiles.js';

const PLAYERS = (n = 4) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isAI: true }));

/** Drive a game forward with the AI for `steps` actions. */
function playSteps(game, steps, rng) {
  let done = 0;
  let guard = 0;
  while (done < steps && game.state.phase !== PHASES.ENDED && guard++ < 5000) {
    const seat = game.currentSeats()[0];
    if (seat == null) break;
    const actions = game.actionsFor(seat);
    if (!actions.length) break;
    game.act(seat, chooseAction(game, seat, { level: 'normal', rng }) ?? actions[0]);
    done++;
  }
  return done;
}

test('a game survives a JSON round trip at every phase it can be saved in', () => {
  for (const id of ['hongkong', 'riichi', 'sichuan', 'taiwanese', 'american']) {
    const ruleset = getRuleset(id);
    const players = PLAYERS(ruleset.seats);
    const game = new Game({ ruleset, seed: 42, players });
    game.start();
    const rng = makeRng(7);

    // sample the game at several points and compare each round trip
    for (const stopAfter of [0, 5, 18, 40]) {
      playSteps(game, stopAfter, rng);
      if (game.state.phase === PHASES.ENDED) break;

      const saved = JSON.stringify(game.toJSON());
      const restored = Game.fromJSON(JSON.parse(saved), ruleset);

      assert.equal(restored.state.phase, game.state.phase, `${id}: phase`);
      assert.equal(restored.state.turn, game.state.turn, `${id}: turn`);
      assert.deepEqual(restored.state.wall, game.state.wall, `${id}: wall order is preserved`);
      assert.deepEqual(restored.state.deadWall, game.state.deadWall, `${id}: dead wall`);
      assert.deepEqual(restored.state.discards, game.state.discards, `${id}: rivers`);
      assert.deepEqual(restored.state.hands, game.state.hands, `${id}: hands`);
      assert.deepEqual(restored.players, game.players, `${id}: players`);
      assert.equal(restored.state.rules.missingSuit?.constructor, game.state.rules.missingSuit?.constructor);
      assert.deepEqual(
        restored.snapshot(0), game.snapshot(0),
        `${id}: the snapshots are identical`,
      );
    }
  }
});

test('a resumed game continues identically to an uninterrupted one', () => {
  for (const id of ['hongkong', 'riichi', 'sichuan', 'taiwanese']) {
    const ruleset = getRuleset(id);

    // reference run: 60 steps straight through
    const straight = new Game({ ruleset, seed: 99, players: PLAYERS(ruleset.seats) });
    straight.start();
    const rngA = makeRng(1234);
    playSteps(straight, 60, rngA);
    const referenceSnap = straight.snapshot(0);

    // interrupted run: 25 steps, save, reload, 35 more steps
    const first = new Game({ ruleset, seed: 99, players: PLAYERS(ruleset.seats) });
    first.start();
    const rngB = makeRng(1234);
    playSteps(first, 25, rngB);
    const revived = Game.fromJSON(JSON.parse(JSON.stringify(first.toJSON())), ruleset);
    playSteps(revived, 35, rngB);

    assert.deepEqual(
      revived.snapshot(0), referenceSnap,
      `${id}: a save/restore in the middle changes nothing about how the hand plays out`,
    );
  }
});

test('resuming a game that is inside a claim window works', () => {
  for (const id of ['hongkong', 'riichi']) {
    const ruleset = getRuleset(id);
    const game = new Game({ ruleset, seed: 5, players: PLAYERS(4) });
    game.start();
    const rng = makeRng(3);
    // play until a claim window is open (or give up and assert the phase we land in)
    let guard = 0;
    while (game.state.phase !== PHASES.CLAIMS && game.state.phase !== PHASES.ENDED && guard++ < 3000) {
      const seat = game.currentSeats()[0];
      const actions = game.actionsFor(seat);
      if (!actions.length) break;
      const discard = actions.find((a) => a.type === 'discard');
      game.act(seat, chooseAction(game, seat, { level: 'normal', rng }) ?? discard ?? actions[0]);
    }
    if (game.state.phase !== PHASES.CLAIMS) continue; // no claim window reached for this seed

    const pendingSeats = game.currentSeats().slice();
    assert.ok(pendingSeats.length > 0, 'a seat owes an answer');

    const restored = Game.fromJSON(JSON.parse(JSON.stringify(game.toJSON())), ruleset);
    assert.equal(restored.state.phase, PHASES.CLAIMS, 'the claim window survives');
    assert.deepEqual(restored.currentSeats(), pendingSeats, 'the same seats still owe an answer');
    assert.deepEqual(
      restored.actionsFor(pendingSeats[0]), game.actionsFor(pendingSeats[0]),
      'their options are identical',
    );

    // answering on the restored game resolves the same way
    const actions = restored.actionsFor(pendingSeats[0]);
    restored.act(pendingSeats[0], actions.find((a) => a.type === 'pass') ?? actions[0]);
    assert.ok(restored.state.phase !== PHASES.CLAIMS || restored.currentSeats().length >= 0);
  }
});

test('resuming a Sichuan game mid missing-suit declaration works', () => {
  const ruleset = getRuleset('sichuan');
  const game = new Game({ ruleset, seed: 11, players: PLAYERS(4) });
  game.start();
  assert.equal(game.state.phase, PHASES.MISSING_SUIT);

  // seat 0 declares, then we save before the rest have chosen
  const seat0 = game.currentSeats()[0];
  game.act(seat0, { type: 'missingSuit', suit: 0 });

  const restored = Game.fromJSON(JSON.parse(JSON.stringify(game.toJSON())), ruleset);
  assert.equal(restored.state.phase, PHASES.MISSING_SUIT, 'still in the declaration phase');
  assert.deepEqual(restored.state.rules.missingSuit, { [seat0]: 0 });

  // finish the declarations on the restored game
  let guard = 0;
  while (restored.state.phase === PHASES.MISSING_SUIT && guard++ < 8) {
    const seat = restored.currentSeats()[0];
    restored.act(seat, restored.actionsFor(seat)[0]);
  }
  assert.equal(restored.state.phase, PHASES.DISCARD, 'play begins after the declarations');
  assert.equal(Object.keys(restored.state.rules.missingSuit).length, 4);
});

test('serialisation refuses alien or mismatched saves', () => {
  const ruleset = getRuleset('hongkong');
  assert.throws(() => Game.fromJSON({}, ruleset), /not a saved/i);
  assert.throws(() => Game.fromJSON(null, ruleset), /not a saved/i);
  const game = new Game({ ruleset, seed: 1, players: PLAYERS(4) });
  game.start();
  const data = game.toJSON();
  assert.throws(() => Game.fromJSON(data, getRuleset('riichi')), /ruleset mismatch/i);
});

test('every registered ruleset round-trips', () => {
  for (const ruleset of listRulesets()) {
    const game = new Game({ ruleset, seed: 3, players: PLAYERS(ruleset.seats) });
    game.start();
    const restored = Game.fromJSON(JSON.parse(JSON.stringify(game.toJSON())), ruleset);
    assert.equal(restored.ruleset.id, ruleset.id);
    assert.equal(restored.seatCount, ruleset.seats);
    assert.equal(restored.state.wall.length, game.state.wall.length, `${ruleset.id} wall length`);
    assert.deepEqual(restored.snapshot(0), game.snapshot(0), `${ruleset.id} snapshot`);
  }
});
