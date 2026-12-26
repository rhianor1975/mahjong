/**
 * Regression tests: one per bug that was found and fixed during development.
 *
 * Each of these failed at some point. They stay here so the same mistake cannot
 * come back unnoticed — the comment on each test says what went wrong.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { Game, PHASES } from '../engine/game.js';
import { getRuleset } from '../engine/rulesets/index.js';
import { chooseAction } from '../engine/ai.js';
import { analyzeDiscards, hintFor } from '../engine/ai.js';
import { makeRng } from '../engine/rng.js';
import { parseHand, toCounts, codeOf, TILE_TYPES } from '../engine/tiles.js';
import { waitsFor, shanten, standardShanten } from '../engine/hand.js';
import { setsOf, decompositions } from '../engine/rulesets/common.js';

const PLAYERS = (n = 4) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isAI: true }));

function fresh(rulesetId, seed = 1) {
  const ruleset = getRuleset(rulesetId);
  const game = new Game({ ruleset, seed, players: PLAYERS(ruleset.seats) });
  game.start();
  return game;
}

/** Empty any open claim window by passing for everyone. */
function passRest(game) {
  while (game.state.phase === PHASES.CLAIMS) {
    const seat = game.currentSeats()[0];
    if (seat == null) break;
    game.act(seat, { type: 'pass' });
  }
}

/** A poised riichi hand: 123m 456m 789m 123p + 5p, waiting on 5p. */
const TENPAI_13 = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 5p';

/* ------------------------------------------------------------------ *
 * Riichi
 * ------------------------------------------------------------------ */

test('regression: riichi could never be declared because isTenpai only understood 13-tile hands', () => {
  const game = fresh('riichi', 3);
  const h = game.state.hands[0];
  h.concealed = toCounts(parseHand(`${TENPAI_13} 9s`)); // 14 tiles at the discard decision
  h.melds = [];
  game.state.turn = 0;
  game.state.phase = PHASES.DISCARD;

  assert.equal(game.isTenpai(0), true, 'a 14-tile hand can be tenpai');
  assert.ok(game.actionsFor(0).some((a) => a.type === 'riichi'), 'riichi is offered');
  assert.doesNotThrow(() => game.act(0, { type: 'riichi' }), 'and can be declared');
  assert.equal(h.riichi, true);
});

test('regression: the riichi discard filter and the discard validator disagreed', () => {
  const game = fresh('riichi', 7);
  const h = game.state.hands[0];
  // discarding 7s keeps tenpai; discarding a 1p breaks it
  h.concealed = toCounts(parseHand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p 7s'));
  h.melds = [];
  game.state.turn = 0;
  game.state.phase = PHASES.DISCARD;
  game.act(0, { type: 'riichi' });

  const offered = game.actionsFor(0).filter((a) => a.type === 'discard');
  assert.ok(offered.length > 0);
  assert.ok(offered.every((a) => game.keepsTenpaiAfter(0, a.tile)), 'every offered discard keeps tenpai');
  // and the offered set is exactly what the validator accepts
  for (const a of offered) {
    const clone = Game.fromJSON(JSON.parse(JSON.stringify(game.toJSON())), game.ruleset);
    assert.doesNotThrow(() => clone.act(0, a), `act() refused offered discard ${codeOf(a.tile)}`);
  }
  assert.throws(() => game.act(0, { type: 'discard', tile: 18 }), /break tenpai/);
});

test('regression: a riichi seat could claim a meld, which broke the frozen hand', () => {
  const game = fresh('riichi', 31);
  const st = game.state;
  st.hands[1].concealed = toCounts(parseHand('5p 5p 3p 4p 6p 7p 1s 2s 3s 4s 5s 6s 8s'));
  st.hands[1].melds = [];
  st.hands[1].riichi = true;
  st.hands[0].concealed = toCounts(parseHand('5p 1m 2m 3m 4m 6m 7m 8m 9m 9m 9m E E'));
  st.hands[0].melds = [];
  st.turn = 0;
  st.phase = PHASES.DISCARD;

  game.act(0, { type: 'discard', tile: 22 }); // 5p
  const options = st.phase === PHASES.CLAIMS ? game.actionsFor(1) : [];
  for (const type of ['pong', 'chow', 'kong']) {
    assert.ok(!options.some((a) => a.type === type), `a riichi seat must not be offered ${type}`);
  }
});

test('regression: a riichi concealed kong was allowed to change the waits and stall the hand', () => {
  const game = fresh('riichi', 37);
  const st = game.state;
  // konging 9m here would leave a dead hand
  st.hands[0].concealed = toCounts(parseHand('9m 9m 9m 9m 2m 3m 4m 6p 6p 8s 8s 9s 7s'));
  st.hands[0].melds = [];
  st.hands[0].riichi = true;
  st.turn = 0;
  st.phase = PHASES.DISCARD;

  assert.equal(game.kanPreservesWait(0, 8), false, 'that kong changes the hand');
  assert.equal(game.actionsFor(0).some((a) => a.type === 'kan'), false, 'so it is not offered');
  assert.ok(game.actionsFor(0).some((a) => a.type === 'discard'), 'a discard always remains');
});

test('regression: a stalled riichi game must never happen (150-game fuzz, seed 56 used to deadlock)', () => {
  const ruleset = getRuleset('riichi');
  const game = new Game({ ruleset, seed: 56, players: PLAYERS(4) });
  game.start();
  const rng = makeRng(56 * 577);
  let guard = 0;
  while (game.state.phase !== PHASES.ENDED && guard++ < 4000) {
    const seat = game.currentSeats()[0];
    assert.ok(seat != null, `no seat to act at step ${guard} in ${game.state.phase}`);
    const actions = game.actionsFor(seat);
    assert.ok(actions.length > 0, `seat ${seat} had no legal action in ${game.state.phase}`);
    game.act(seat, chooseAction(game, seat, { level: 'normal', rng }) ?? actions[0]);
  }
  assert.equal(game.state.phase, PHASES.ENDED, 'the hand finished instead of deadlocking');
});

test('regression: furiten did not exist, so a seat could ron on its own discarded tile', () => {
  const game = fresh('riichi', 11);
  const st = game.state;
  st.hands[1].concealed = toCounts(parseHand(TENPAI_13));
  st.hands[1].melds = [];
  st.discards[1] = [{ tile: 22, from: 1, turn: 0 }]; // seat 1 threw a 5p earlier
  st.hands[0].concealed = toCounts(parseHand('5p 1s 2s 3s 4s 5s 6s 7s 8s 9s 2m 3m 4m E'));
  st.hands[0].melds = [];
  st.turn = 0;
  st.phase = PHASES.DISCARD;

  assert.equal(game.isFuriten(1), true);
  game.act(0, { type: 'discard', tile: 22 });
  if (st.phase === PHASES.CLAIMS) {
    assert.equal(game.actionsFor(1).some((a) => a.type === 'ron'), false, 'no ron for a furiten seat');
  }
});

test('regression: passing on a win did not create temporary furiten', () => {
  const game = fresh('riichi', 13);
  const st = game.state;
  const junk = '1s 2s 3s 4s 5s 6s 7s 8s 9s 2m 3m 4m E';
  st.hands[2].concealed = toCounts(parseHand(TENPAI_13));
  st.hands[2].melds = [];
  st.hands[1].concealed = toCounts(parseHand(junk));
  st.hands[1].melds = [];
  st.hands[3].concealed = toCounts(parseHand(junk));
  st.hands[3].melds = [];
  st.hands[0].concealed = toCounts(parseHand('5p 2s 2s 4s 4s 6s 6s 8s 8s 2m 4m 6m E'));
  st.hands[0].melds = [];
  st.turn = 0;
  st.phase = PHASES.DISCARD;

  game.act(0, { type: 'discard', tile: 22 });
  assert.ok(game.actionsFor(2).some((a) => a.type === 'ron'), 'the ron was on offer');
  game.act(2, { type: 'pass' });
  passRest(game);

  assert.equal(game.isFuriten(2), true, 'passing creates furiten');
  assert.equal(st.turn, 1, 'seat 1 drew next');
  assert.equal(game.isFuriten(2), true, 'another player drawing must not clear it');
  game._doDraw(2);
  assert.equal(game.isFuriten(2), false, 'its own draw clears it');
});

test('regression: kuikae was not enforced, so a seat could throw back the tile it claimed', () => {
  const game = fresh('riichi', 17);
  const st = game.state;
  st.hands[1].concealed = toCounts(parseHand('5p 5p 5p 1m 2m 3m 4m 5m 6m 7m 8m 9m 9s 9s'));
  st.hands[1].melds = [];
  st.hands[0].concealed = toCounts(parseHand('5p 1s 2s 3s 4s 6s 7s 8s 9s 2p 3p 4p E'));
  st.hands[0].melds = [];
  st.turn = 0;
  st.phase = PHASES.DISCARD;

  game.act(0, { type: 'discard', tile: 22 });
  game.act(1, { type: 'pong', tile: 22 });
  passRest(game);

  const discards = game.actionsFor(1).filter((a) => a.type === 'discard').map((a) => codeOf(a.tile));
  assert.ok(!discards.includes('5p'), `5p must be locked by kuikae, got ${discards.join(' ')}`);
  assert.throws(() => game.act(1, { type: 'discard', tile: 22 }), /kuikae/);
});

/* ------------------------------------------------------------------ *
 * Kongs and claims
 * ------------------------------------------------------------------ */

test('regression: an added kong drew two replacement tiles (and invented a tile)', () => {
  const game = fresh('hongkong', 5);
  const st = game.state;
  // seat 0 has an open pong of 5p plus a fourth 5p in hand
  st.hands[0].melds = [{ kind: 'pong', tile: 22, concealed: false, added: false, from: 3 }];
  st.hands[0].concealed = toCounts(parseHand('5p 1m 2m 3m 4m 5m 6m 7m 8m 9m 9s 9s 9s'));
  st.turn = 0;
  st.phase = PHASES.DISCARD;

  const poolBefore = st.wall.length + st.deadWall.length;
  game.act(0, { type: 'kan', tile: 22, added: true });
  passRest(game);

  const poolAfter = st.wall.length + st.deadWall.length;
  assert.equal(poolAfter, poolBefore - 1, 'exactly one tile was drawn for the kong');
  const concealed = st.hands[0].concealed.reduce((a, b) => a + b, 0);
  assert.equal(concealed, 14 - 1, 'the fourth 5p left the hand and one replacement arrived');
});

test('regression: robbing an added kong must put the meld back to a pong', () => {
  const game = fresh('hongkong', 23);
  const st = game.state;
  // seat 0 holds an open pong of 5p and a fourth copy
  st.hands[0].melds = [{ kind: 'pong', tile: 22, concealed: false, added: false, from: 3 }];
  st.hands[0].concealed = toCounts(parseHand('5p 1m 2m 3m 4m 5m 6m 7m 8m 9m 9s 9s 9s'));
  // seat 1 can win on 5p: 123m 456m 789m 111p + 5p pair, full flush + straight
  st.hands[1].concealed = toCounts(parseHand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p'));
  st.hands[1].melds = [];
  st.turn = 0;
  st.phase = PHASES.DISCARD;

  game.act(0, { type: 'kan', tile: 22, added: true });
  if (st.phase === PHASES.CLAIMS) {
    const ron = game.actionsFor(1).find((a) => a.type === 'ron');
    if (ron) {
      game.act(1, ron);
      passRest(game);
      const meld = st.hands[0].melds.find((m) => m.tile === 22);
      if (meld) {
        assert.equal(meld.kind, 'pong', 'a robbed kong reverts to a pong');
        assert.equal(meld.added, false);
      }
    }
  }
});

test('regression: currentSeats kept returning seats that had already answered', () => {
  const game = fresh('hongkong', 11);
  const st = game.state;
  st.hands[1].concealed = toCounts(parseHand('5p 5p 1m 2m 3m 4m 5m 6m 7m 8m 9m 1s 1s 1s'));
  st.hands[0].concealed = toCounts(parseHand('5p 2p 3p 4p 6p 7p 8p 9p 1p 2s 3s 4s E'));
  st.hands[2].concealed = toCounts(parseHand('5p 5p 1s 1s 1s 2s 3s 4s 6s 7s 8s 9s E'));
  st.turn = 0;
  st.phase = PHASES.DISCARD;

  game.act(0, { type: 'discard', tile: 22 });
  if (st.phase !== PHASES.CLAIMS) return;

  const first = game.currentSeats()[0];
  game.act(first, { type: 'pass' });
  if (st.phase === PHASES.CLAIMS) {
    const remaining = game.currentSeats();
    assert.ok(!remaining.includes(first), 'a seat that answered is no longer waited on');
  }
  passRest(game);
  assert.notEqual(st.phase, PHASES.CLAIMS);
});

/* ------------------------------------------------------------------ *
 * Scoring context and shared helpers
 * ------------------------------------------------------------------ */

test('regression: ctx.state was the Game, not the state, so state lookups silently failed', () => {
  const game = fresh('hongkong', 5);
  const st = game.state;
  // kong-replacement-win lives in state.rules; a scorer must be able to read it
  st.rules.kongReplacementWin = true;
  st.hands[0].concealed = toCounts(parseHand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p 5p'));
  st.turn = 0;
  st.phase = PHASES.DISCARD;
  st.rules.lastDrawn = 22;

  const result = game.evaluateWin(0, null, { isTsumo: true });
  assert.ok(result.valid, JSON.stringify(result));
  assert.ok(
    result.breakdown.some((b) => /Kong Replacement/.test(b.name)),
    `the scorer must see state.rules: ${JSON.stringify(result.breakdown.map((b) => b.name))}`,
  );
});

test('regression: open pongs were invisible to the shared triplet helpers', () => {
  const hk = getRuleset('hongkong');
  const ctx = {
    concealed: toCounts(parseHand('5p 5p 5p 9s 9s 9s E E')),
    melds: [
      { kind: 'pong', tile: 33, concealed: false, added: false, from: 1 },
      { kind: 'pong', tile: 0, concealed: false, added: false, from: 2 },
    ],
    jokers: 0, winTile: 27, isTsumo: false, isRobKong: false, isLastTile: false, isFirstTurn: false,
    seat: 0, seatWind: 27, roundWind: 27, dealer: false, riichi: false, doubleRiichi: false, ippatsu: false,
    doraIndicators: [], kanCount: 0, setAside: [], winForms: hk.rules.winForms, setsTotal: 4,
    ruleset: hk, state: { rules: {} },
  };

  const d = decompositions(ctx)[0];
  const sets = setsOf(ctx, d);
  assert.ok(sets.every((s) => s.kind !== 'pong'), 'declared pongs are normalised to pon');
  assert.equal(sets.filter((s) => s.kind === 'pon').length, 4, 'all four triplets are visible');

  const scored = hk.scoring.evaluate(ctx);
  assert.ok(scored.breakdown.some((b) => /All Pungs/.test(b.name)), '對對胡 is scored with open pongs');
  assert.ok(scored.breakdown.some((b) => /Dragon Pong/.test(b.name)), 'an open dragon pong scores');
});

/* ------------------------------------------------------------------ *
 * Sichuan
 * ------------------------------------------------------------------ */

test('regression: Sichuan voiding shed tiles and made winning impossible', () => {
  const game = fresh('sichuan', 11);
  const st = game.state;
  assert.equal(st.phase, PHASES.MISSING_SUIT, 'sichuan opens with the void-suit choice');

  // drive all four declarations
  while (st.phase === PHASES.MISSING_SUIT) {
    const seat = game.currentSeats()[0];
    game.act(seat, game.actionsFor(seat)[0]);
  }
  assert.equal(st.phase, PHASES.DISCARD);

  // hands keep their full size — nothing was shed at declaration time
  for (let s = 0; s < 4; s++) {
    const count = st.hands[s].concealed.reduce((a, b) => a + b, 0);
    const expected = s === game.dealerSeat ? 14 : 13;
    assert.equal(count, expected, `seat ${s} still holds ${expected} tiles`);
  }
  // and a seat holding void tiles is forced to throw one of them
  const dealer = game.dealerSeat;
  const voidSuit = st.rules.missingSuit[dealer];
  const counts = st.hands[dealer].concealed;
  const heldVoid = [];
  for (let t = 0; t < TILE_TYPES; t++) if (t < 27 && Math.floor(t / 9) === voidSuit && counts[t] > 0) heldVoid.push(t);
  if (heldVoid.length) {
    const offered = game.actionsFor(dealer).filter((a) => a.type === 'discard');
    assert.ok(offered.every((a) => Math.floor(a.tile / 9) === voidSuit), 'only void tiles may be discarded');
  }
});

test('regression: Sichuan must not produce a hand where nobody can win', () => {
  const ruleset = getRuleset('sichuan');
  let wins = 0;
  for (let seed = 1; seed <= 18; seed++) {
    const game = new Game({ ruleset, seed, players: PLAYERS(4) });
    game.start();
    const rng = makeRng(seed * 997);
    let guard = 0;
    while (game.state.phase !== PHASES.ENDED && guard++ < 4000) {
      const seat = game.currentSeats()[0];
      if (seat == null) break;
      const actions = game.actionsFor(seat);
      if (!actions.length) break;
      game.act(seat, chooseAction(game, seat, { level: 'normal', rng }) ?? actions[0]);
    }
    assert.equal(game.state.phase, PHASES.ENDED, `seed ${seed} finished`);
    if (game.state.result.type === 'win') wins++;
  }
  assert.ok(wins > 4, `Sichuan must be winnable; got ${wins} wins in 18 games`);
});

/* ------------------------------------------------------------------ *
 * AI and coaching
 * ------------------------------------------------------------------ */

test('regression: the discard heuristic scored the thrown tile instead of the kept ones', () => {
  const game = fresh('hongkong', 21);
  const st = game.state;
  // discarding 9p keeps tenpai on 5p; discarding 5p would keep 9p — the
  // terminal should be the tile that goes
  st.hands[0].concealed = toCounts(parseHand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p 9p'));
  st.hands[0].melds = [];
  st.turn = 0;
  st.phase = PHASES.DISCARD;

  const ranked = analyzeDiscards(game, 0);
  assert.equal(codeOf(ranked[0].tile), '9p', `expected 9p, got ${codeOf(ranked[0].tile)}`);
  assert.deepEqual(ranked[0].waits.map(codeOf), ['5p'], 'and the wait is the 5p');

  const hint = hintFor(game, 0);
  assert.match(hint.advice, /Discard 9p/);
});

test('regression: the coach reported no waits because it analysed a 14-tile hand', async () => {
  const { hintPayload } = await import('../web/js/coach.js');
  const game = fresh('hongkong', 21);
  const st = game.state;
  st.hands[0].concealed = toCounts(parseHand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p 9p'));
  st.hands[0].melds = [];
  st.turn = 0;
  st.phase = PHASES.DISCARD;

  const payload = hintPayload(game, 0);
  assert.equal(payload.shanten, 0, 'the hand is tenpai');
  assert.deepEqual(payload.waits.map(codeOf), ['5p'], 'the winning tile is shown');
  assert.equal(payload.remaining.length, 34, 'and the tile counter has data');
});

test('regression: the fast shanten search disagreed with the reference implementation', () => {
  // the reference DFS that the optimised per-suit search replaced
  function slow(countsIn, openMelds = 0) {
    let best = 8;
    const c = countsIn.slice();
    const memo = new Set();
    const dfs = (i, melds, partials, hasPair) => {
      if (i >= TILE_TYPES) {
        let m = melds + openMelds;
        let t = partials;
        if (m > 4) m = 4;
        if (m + t > 4) t = 4 - m;
        best = Math.min(best, 8 - 2 * m - t - (hasPair ? 1 : 0));
        return;
      }
      const key = `${i}|${melds}|${partials}|${hasPair ? 1 : 0}|${c.slice(i).join('')}`;
      if (memo.has(key)) return;
      memo.add(key);
      if (c[i] === 0) { dfs(i + 1, melds, partials, hasPair); return; }
      if (c[i] >= 3) { c[i] -= 3; dfs(i, melds + 1, partials, hasPair); c[i] += 3; }
      const suitedChow = i < 27 && (i % 9) <= 6;
      if (suitedChow && c[i + 1] > 0 && c[i + 2] > 0) {
        c[i]--; c[i + 1]--; c[i + 2]--; dfs(i, melds + 1, partials, hasPair);
        c[i]++; c[i + 1]++; c[i + 2]++;
      }
      if (c[i] >= 2) {
        if (!hasPair) { c[i] -= 2; dfs(i, melds, partials, true); c[i] += 2; }
        c[i] -= 2; dfs(i, melds, partials + 1, hasPair); c[i] += 2;
      }
      if (i < 27 && (i % 9) <= 7 && c[i + 1] > 0) {
        c[i]--; c[i + 1]--; dfs(i, melds, partials + 1, hasPair); c[i]++; c[i + 1]++;
      }
      if (suitedChow && c[i + 2] > 0) {
        c[i]--; c[i + 2]--; dfs(i, melds, partials + 1, hasPair); c[i]++; c[i + 2]++;
      }
      c[i]--; dfs(i, melds, partials, hasPair); c[i]++;
    };
    dfs(0, 0, 0, false);
    return best;
  }

  const rng = makeRng(20241225);
  let compared = 0;
  let trial = 0;
  while (compared < 400 && trial < 4000) {
    trial++;
    const counts = new Array(TILE_TYPES).fill(0);
    const size = 13 - (trial % 5);       // 9..13 tiles in hand
    let placed = 0;
    let guard = 0;
    while (placed < size && guard++ < 200) {
      const t = rng.int(34);
      if (counts[t] < 4) { counts[t]++; placed++; }
    }
    const open = trial % 3;               // 0, 1 or 2 declared melds
    if (open * 3 + placed > 14) continue;
    assert.equal(
      standardShanten(counts, open), slow(counts, open),
      `shanten mismatch for ${counts.join('')} with ${open} open melds`,
    );
    compared++;
  }
  assert.equal(compared, 400, 'compared 400 random hands against the reference search');
});

test('regression: shanten reported tenpai for a hand that is one tile from winning', () => {
  assert.equal(standardShanten(toCounts(parseHand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p 5p'))), -1, 'complete hand');
  assert.equal(standardShanten(toCounts(parseHand(TENPAI_13))), 0, 'tenpai');
  assert.equal(waitsFor(toCounts(parseHand(TENPAI_13))).map(codeOf).join(','), '5p', 'and the wait is 5p');
  assert.ok(shanten(toCounts(parseHand(TENPAI_13))) === 0);
});
