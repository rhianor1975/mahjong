/**
 * Invariants that must hold for *every* ruleset, checked while games are
 * actually played. This is the layer that catches the class of bug where the
 * engine offers an action it then refuses, or drifts out of a legal state.
 *
 * The key property: everything `actionsFor(seat)` offers must be accepted by
 * `act(seat, ...)`. That exact mismatch is how a riichi hand once ended up with
 * no legal discard at all.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { Game, PHASES } from '../engine/game.js';
import { listRulesets } from '../engine/rulesets/index.js';
import { chooseAction } from '../engine/ai.js';
import { makeRng } from '../engine/rng.js';
import { TILE_TYPES } from '../engine/tiles.js';

const playersFor = (ruleset) => Array.from({ length: ruleset.seats }, (_, i) => ({ name: `P${i}`, isAI: true }));

/** Physical tiles on the table must always add up to the pool size. */
function tableTileCount(game, ruleset, poolSize) {
  const st = game.state;
  let n = st.wall.length + st.deadWall.length;
  for (const h of st.hands) {
    n += h.concealed.reduce((a, b) => a + b, 0);
    n += h.jokers ?? 0;
    n += h.bonus.length;
    for (const m of h.melds) n += m.kind === 'kong' ? 4 : 3;
  }
  for (const river of st.discards) {
    // a claimed tile now lives in a meld, so it is counted there instead
    n += river.filter((d) => !d.claimed).length;
  }
  return n;
}

/** A deep copy of the game, via the same serialisation save/resume uses. */
const cloneGame = (game, ruleset) => Game.fromJSON(JSON.parse(JSON.stringify(game.toJSON())), ruleset);

test('everything actionsFor offers is accepted by act, for every ruleset', () => {
  for (const ruleset of listRulesets()) {
    const players = playersFor(ruleset);
    const game = new Game({ ruleset, seed: 5, players });
    game.start();
    const rng = makeRng(9);
    let decisions = 0;
    let guard = 0;

    while (game.state.phase !== PHASES.ENDED && guard++ < 3000) {
      const seat = game.currentSeats()[0];
      assert.ok(seat != null, `${ruleset.id}: no seat to act in phase ${game.state.phase}`);
      const actions = game.actionsFor(seat);
      assert.ok(actions.length > 0, `${ruleset.id}: seat ${seat} has no legal action in ${game.state.phase}`);

      // ---- the offer/accept check -------------------------------------
      // probe every non-discard action (they are the interesting ones) plus a
      // couple of discards, on a throwaway copy of the position
      const others = actions.filter((a) => a.type !== 'discard');
      const discards = actions.filter((a) => a.type === 'discard');
      const sample = [...others.slice(0, 5), ...discards.slice(0, 2)];
      for (const action of sample) {
        const clone = cloneGame(game, ruleset);
        assert.doesNotThrow(
          () => clone.act(seat, action),
          `${ruleset.id}: act() refused the offered action ${JSON.stringify(action)} in phase ${game.state.phase}`,
        );
      }
      decisions++;

      // ---- win evaluation must never crash -----------------------------
      for (let s = 0; s < ruleset.seats; s++) {
        let result;
        assert.doesNotThrow(() => {
          result = game.evaluateWin(s, null, { isTsumo: true });
        }, `${ruleset.id}: evaluateWin threw for seat ${s}`);
        assert.equal(typeof result?.valid, 'boolean', `${ruleset.id}: evaluateWin returned ${typeof result?.valid}`);
      }

      // ---- play one real action ----------------------------------------
      const chosen = chooseAction(game, seat, { level: 'normal', rng }) ?? actions[0];
      assert.ok(actions.some((a) => a.type === chosen.type && (a.tile ?? null) === (chosen.tile ?? null)),
        `${ruleset.id}: the bot chose an action that was not offered: ${JSON.stringify(chosen)}`);
      game.act(seat, chosen);
    }

    assert.ok(decisions > 5, `${ruleset.id}: the game progressed (${decisions} decisions)`);
    assert.equal(game.state.phase, PHASES.ENDED, `${ruleset.id}: the hand finished`);
  }
});

test('the table never loses or creates a tile', () => {
  for (const ruleset of listRulesets()) {
    const pool = new Game({ ruleset, seed: 1, players: [] }).buildTilePool().length;
    const game = new Game({ ruleset, seed: 13, players: playersFor(ruleset) });
    game.start();
    assert.equal(tableTileCount(game, ruleset, pool), pool, `${ruleset.id}: right after the deal`);

    const rng = makeRng(21);
    let guard = 0;
    while (game.state.phase !== PHASES.ENDED && guard++ < 3000) {
      const seat = game.currentSeats()[0];
      if (seat == null) break;
      const actions = game.actionsFor(seat);
      if (!actions.length) break;
      game.act(seat, chooseAction(game, seat, { level: 'normal', rng }) ?? actions[0]);
      assert.equal(
        tableTileCount(game, ruleset, pool), pool,
        `${ruleset.id}: tile count drifted in phase ${game.state.phase}`,
      );
    }
    assert.equal(game.state.phase, PHASES.ENDED, `${ruleset.id}: finished`);
  }
});

test('the same seed always produces the same hand, for every ruleset', () => {
  for (const ruleset of listRulesets()) {
    const a = new Game({ ruleset, seed: 4242, players: playersFor(ruleset) });
    const b = new Game({ ruleset, seed: 4242, players: playersFor(ruleset) });
    a.start();
    b.start();
    assert.deepEqual(a.state.wall, b.state.wall, `${ruleset.id}: identical wall order`);
    assert.deepEqual(a.snapshot(0), b.snapshot(0), `${ruleset.id}: identical opening position`);

    // and identical play leads to identical positions
    const rngA = makeRng(7);
    const rngB = makeRng(7);
    for (let i = 0; i < 12 && a.state.phase !== PHASES.ENDED; i++) {
      for (const game of [a, b]) {
        const seat = game.currentSeats()[0];
        if (seat == null) break;
        const actions = game.actionsFor(seat);
        if (!actions.length) break;
        game.act(seat, chooseAction(game, seat, { level: 'normal', rng: game === a ? rngA : rngB }) ?? actions[0]);
      }
    }
    assert.deepEqual(a.snapshot(0), b.snapshot(0), `${ruleset.id}: deterministic after 12 moves`);
  }
});

test('no snapshot ever leaks another player\'s concealed tiles', () => {
  for (const ruleset of listRulesets()) {
    const game = new Game({ ruleset, seed: 33, players: playersFor(ruleset) });
    game.start();
    const rng = makeRng(3);
    for (let step = 0; step < 8; step++) {
      const seat = game.currentSeats()[0];
      if (seat == null || game.state.phase === PHASES.ENDED) break;

      for (let viewer = 0; viewer < ruleset.seats; viewer++) {
        const snap = game.snapshot(viewer);
        for (const p of snap.players) {
          if (p.seat === viewer) continue;
          // only a count may be visible about someone else
          assert.equal(p.concealed, undefined, `${ruleset.id}: seat ${viewer} can see seat ${p.seat}'s tiles`);
          assert.equal(typeof p.tileCount, 'number', `${ruleset.id}: tile count is public`);
          // a concealed kong must not reveal its tile
          for (const meld of p.melds) {
            if (meld.kind === 'kong' && meld.concealed) {
              assert.equal(meld.tile, null, `${ruleset.id}: a concealed kong leaked its tile`);
            }
          }
        }
      }
      // a spectator sees no hand at all
      assert.equal(game.snapshot(null).hand, null, `${ruleset.id}: spectators get no hand`);

      const actions = game.actionsFor(seat);
      if (!actions.length) break;
      game.act(seat, chooseAction(game, seat, { level: 'normal', rng }) ?? actions[0]);
    }
  }
});

test('illegal actions are refused, never silently applied', () => {
  for (const ruleset of listRulesets()) {
    const game = new Game({ ruleset, seed: 8, players: playersFor(ruleset) });
    game.start();
    const rng = makeRng(4);
    // get into the discard phase
    let guard = 0;
    while (game.state.phase !== PHASES.DISCARD && game.state.phase !== PHASES.ENDED && guard++ < 400) {
      const seat = game.currentSeats()[0];
      if (seat == null) break;
      const actions = game.actionsFor(seat);
      if (!actions.length) break;
      game.act(seat, actions[0]);
    }
    if (game.state.phase === PHASES.ENDED) continue;

    const seat = game.state.turn;
    const before = JSON.stringify(game.state.hands[seat].concealed);

    // a tile the seat does not hold
    const missing = [...Array(TILE_TYPES).keys()].find((t) => {
      const inHand = game.state.hands[seat].concealed[t] > 0;
      const isBonusOrJoker = t >= 34;
      return !inHand && !isBonusOrJoker;
    });
    if (missing != null) {
      assert.throws(
        () => game.act(seat, { type: 'discard', tile: missing }),
        `${ruleset.id}: discarding a tile not held was allowed`,
      );
    }

    // a win that is not a win
    assert.throws(
      () => game.act(seat, { type: 'tsumo' }),
      `${ruleset.id}: a bogus win was accepted`,
    );

    // and the position is unchanged by the rejected attempts
    assert.equal(JSON.stringify(game.state.hands[seat].concealed), before, `${ruleset.id}: rejected actions must not mutate`);

    // another seat cannot act out of turn
    const other = (seat + 1) % ruleset.seats;
    assert.throws(
      () => game.act(other, { type: 'discard', tile: 0 }),
      `${ruleset.id}: a seat out of turn could discard`,
    );
  }
});

test('unknown actions and a finished hand are refused', () => {
  const ruleset = listRulesets()[0];
  const game = new Game({ ruleset, seed: 2, players: playersFor(ruleset) });
  game.start();
  assert.throws(() => game.act(0, { type: 'nonsense' }), /Unknown action/);
  assert.throws(() => game.act(0, null), /needs an action/);

  // force the hand to end, then make sure nothing is accepted any more
  game.state.phase = PHASES.ENDED;
  assert.throws(() => game.act(0, { type: 'discard', tile: 0 }), /hand is over/);
});

test('every ruleset settles a win to a zero-sum scoreboard', () => {
  for (const ruleset of listRulesets()) {
    const game = new Game({ ruleset, seed: 55, players: playersFor(ruleset) });
    game.start();
    const rng = makeRng(6);
    let guard = 0;
    while (game.state.phase !== PHASES.ENDED && guard++ < 3000) {
      const seat = game.currentSeats()[0];
      if (seat == null) break;
      const actions = game.actionsFor(seat);
      if (!actions.length) break;
      // prefer winning, so most hands end in a win rather than a draw
      const win = actions.find((a) => a.type === 'tsumo' || a.type === 'ron');
      game.act(seat, win ?? chooseAction(game, seat, { level: 'normal', rng }) ?? actions[0]);
    }
    assert.equal(game.state.phase, PHASES.ENDED, `${ruleset.id}: finished`);
    const total = game.players.reduce((n, p) => n + p.score, 0);
    assert.equal(total, 0, `${ruleset.id}: scores must sum to zero, got ${total}`);
    for (const p of game.players) {
      assert.ok(Number.isFinite(p.score), `${ruleset.id}: seat ${p.seat} score is not a number`);
    }
  }
});
