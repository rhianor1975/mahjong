/**
 * Wild tiles (財神 / 百搭) and the rulesets built on them, plus the two new
 * non-wild variants (Shanghai / Chinese New Style and European).
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { Game, PHASES } from '../engine/game.js';
import { getRuleset, listRulesets } from '../engine/rulesets/index.js';
import { chooseAction } from '../engine/ai.js';
import { makeRng } from '../engine/rng.js';
import { parseHand, toCounts, codeOf } from '../engine/tiles.js';
import {
  decomposeWithJokers, isStandardWinWithJokers, isSevenPairsWithJokers,
} from '../engine/hand.js';
import { WILD_FAMILY } from '../engine/rulesets/wildfamily.js';
import classical from '../engine/rulesets/classical.js';
import european from '../engine/rulesets/european.js';
import shanghai from '../engine/rulesets/shanghai.js';

const PLAYERS = (n = 4) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isAI: true }));

/** A scoring context shaped exactly like `Game.evaluateWin` builds one. */
function mkCtx(ruleset, notation, opts = {}) {
  return {
    concealed: toCounts(parseHand(notation)),
    melds: opts.melds ?? [],
    jokers: opts.jokers ?? 0,
    winTile: opts.winTile ?? null,
    isTsumo: opts.isTsumo ?? false,
    isRobKong: false,
    isLastTile: false,
    isFirstTurn: false,
    seat: 0,
    seatWind: 27,
    roundWind: 27,
    dealer: false,
    riichi: false,
    doubleRiichi: false,
    ippatsu: false,
    doraIndicators: [],
    kanCount: 0,
    setAside: opts.setAside ?? [],
    winForms: ruleset.rules.winForms,
    setsTotal: ruleset.setsTotal ?? 4,
    ruleset,
    state: { rules: {} },
  };
}

/* ------------------------------------------------------------------ *
 * The engine capability
 * ------------------------------------------------------------------ */

test('a wild tile completes the shapes a natural tile would', () => {
  // 13 natural tiles one short of 4 sets + pair
  const near = toCounts(parseHand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p'));
  assert.equal(isStandardWinWithJokers(near, 4, 0), false, '13 tiles is not a win');
  assert.equal(isStandardWinWithJokers(near, 4, 1), true, 'one wild pairs the 5p');

  // a wild can stand in the middle of a run
  const gap = toCounts(parseHand('1m 2m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p 5p'));
  assert.equal(isStandardWinWithJokers(gap, 4, 1), true, 'the wild fills the 3m gap');

  // two wilds can make a whole set
  const twoWilds = toCounts(parseHand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 5p'));
  assert.equal(isStandardWinWithJokers(twoWilds, 4, 2), true, '5p + 2 wilds is a triplet');

  // a wild cannot rescue a genuinely scattered hand
  const scattered = toCounts(parseHand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 5p 9s'));
  assert.equal(isStandardWinWithJokers(scattered, 4, 1), false);

  // total tile count still has to be legal
  assert.equal(isStandardWinWithJokers(near, 4, 2), false, '15 tiles is not a hand');
});

test('decomposeWithJokers records which sets used a wild', () => {
  const counts = toCounts(parseHand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 5p'));
  const decomps = decomposeWithJokers(counts, 4, 2);
  assert.ok(decomps.length > 0, 'at least one completion');
  for (const d of decomps) {
    assert.equal(d.jokersUsed, 2, 'exactly the wilds held were spent');
    assert.equal(d.sets.length + 0, 4, 'four sets were formed');
    const wildSets = d.sets.filter((s) => (s.wilds ?? 0) > 0);
    assert.equal(wildSets.length > 0, true, 'the completion used a wild somewhere');
  }
  // every completion reproduces the natural tiles it was given
  const naturalUsed = (d) => {
    let n = 0;
    for (const s of d.sets) if (s.kind !== 'joker') n += 3 - (s.wilds ?? 0);
    return n;
  };
  assert.equal(naturalUsed(decomps[0]) + (decomps[0].pairWilds ? 1 : 2), 12);
});

test('seven pairs can be completed with wilds', () => {
  const sixPairsOneSingle = toCounts(parseHand('1m 1m 2m 2m 3p 3p 4p 4p 5s 5s E E C'));
  assert.equal(isSevenPairsWithJokers(sixPairsOneSingle, 1), true, 'one wild pairs the 中');
  assert.equal(isSevenPairsWithJokers(sixPairsOneSingle, 0), false, 'without it there is a lone tile');
  // a triplet can never sit in seven pairs
  const triplet = toCounts(parseHand('1m 1m 1m 2m 2m 3p 3p 4p 4p 5s 5s E E'));
  assert.equal(isSevenPairsWithJokers(triplet, 1), false);
});

/* ------------------------------------------------------------------ *
 * The family
 * ------------------------------------------------------------------ */

test('the wild family is registered, sized and deals the right tile count', () => {
  const ids = listRulesets().map((r) => r.id);
  for (const variant of WILD_FAMILY) {
    assert.ok(ids.includes(variant.id), `${variant.id} is registered`);
    assert.equal(variant.rules.jokers, true, `${variant.id} declares wild play`);
  }

  const expected = {
    wuhan: 108 + 28 + 8 + 2,      // suits + honours + flowers + 2 wilds
    changsha: 108 + 28 + 8 + 4,
    tianjin: 108 + 28 + 8 + 7,    // the documented seven wilds
    thai: 108 + 28 + 8 + 8,      // eight wilds, the documented Thai count
    filipino: 108 + 0 + 8 + 2,    // no honours
  };
  for (const [id, count] of Object.entries(expected)) {
    const ruleset = getRuleset(id);
    const game = new Game({ ruleset, seed: 1, players: PLAYERS(4) });
    assert.equal(game.buildTilePool().length, count, `${id} tile count`);
  }

  // Filipino play has no honours at all
  const filipino = new Game({ ruleset: getRuleset('filipino'), seed: 2, players: PLAYERS(4) });
  const pool = filipino.buildTilePool();
  assert.equal(pool.filter((t) => t >= 27 && t <= 33).length, 0, 'no wind or dragon tiles');
});

test('a wild ruleset scores a hand completed by its wilds', () => {
  const wuhan = getRuleset('wuhan');

  // 9 suited tiles + 1p 1p + 5p, completed by two wilds
  const withWilds = mkCtx(wuhan, '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 5p', { jokers: 2, isTsumo: true });
  const scored = wuhan.scoring.evaluate(withWilds);
  assert.equal(scored.valid, true, JSON.stringify(scored));
  assert.ok(scored.fan >= 1);
  assert.ok(scored.breakdown.some((b) => /Wild Tiles/.test(b.name)), 'the wilds are itemised');

  // the same tiles without the wilds are not a hand
  const noWilds = mkCtx(wuhan, '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 5p', { jokers: 0 });
  const rejected = wuhan.scoring.evaluate(noWilds);
  assert.equal(rejected.valid, false, '12 tiles cannot win');

  // seven pairs completed by a wild is recognised
  const pairs = mkCtx(wuhan, '1m 1m 2m 2m 3p 3p 4p 4p 5s 5s E E C', { jokers: 1, isTsumo: true });
  const scoredPairs = wuhan.scoring.evaluate(pairs);
  assert.equal(scoredPairs.valid, true, JSON.stringify(scoredPairs));
  assert.equal(scoredPairs.handName, 'Seven Pairs');
});

test('every new ruleset plays complete, zero-sum hands', () => {
  const ids = ['shanghai', 'european', ...WILD_FAMILY.map((v) => v.id)];
  for (const id of ids) {
    const ruleset = getRuleset(id);
    let finished = 0;
    let wins = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const game = new Game({ ruleset, seed: seed * 41, players: PLAYERS(ruleset.seats) });
      game.start();
      const rng = makeRng(seed * 7);
      let guard = 0;
      while (game.state.phase !== PHASES.ENDED && guard++ < 4000) {
        const seat = game.currentSeats()[0];
        assert.ok(seat != null, `${id} seed ${seed} stalled in ${game.state.phase}`);
        const actions = game.actionsFor(seat);
        assert.ok(actions.length > 0, `${id} seed ${seed} has no legal action`);
        game.act(seat, chooseAction(game, seat, { level: 'normal', rng }) ?? actions[0]);
      }
      assert.equal(game.state.phase, PHASES.ENDED, `${id} seed ${seed} finished`);
      assert.equal(game.players.reduce((n, p) => n + p.score, 0), 0, `${id} seed ${seed} zero-sum`);
      finished++;
      if (game.state.result.type === 'win') wins++;
    }
    assert.equal(finished, 6);
    assert.ok(wins > 0, `${id} produced at least one win`);
  }
});

/* ------------------------------------------------------------------ *
 * Shanghai and European
 * ------------------------------------------------------------------ */

test('Shanghai scores a flush with a pure straight', () => {
  const ctx = mkCtx(shanghai, '1m 2m 3m 4m 5m 6m 7m 8m 9m 1m 2m 3m 9m 9m', { isTsumo: true });
  const scored = shanghai.scoring.evaluate(ctx);
  assert.equal(scored.valid, true, JSON.stringify(scored));
  const names = scored.breakdown.map((b) => b.name).join(' | ');
  assert.match(names, /Full Flush/, names);
  assert.match(names, /Pure Straight/, names);
  assert.ok(scored.fan >= 6, `flush + straight should be worth at least 6 fan, got ${scored.fan}`);
});

test('Shanghai scores a plain hand and rejects a non-hand', () => {
  // 123m 456p 789s 234p + EE: four runs and an honour pair, worth just the base
  const plain = shanghai.scoring.evaluate(mkCtx(shanghai, '1m 2m 3m 4p 5p 6p 7s 8s 9s 2p 3p 4p E E'));
  assert.equal(plain.valid, true, 'any completed hand wins with a one-fan minimum');
  assert.ok(plain.fan >= 1, `fan ${plain.fan}`);

  const junk = shanghai.scoring.evaluate(mkCtx(shanghai, '1m 3m 5m 7m 9m 2p 4p 6p 8p 1s 3s 5s E S'));
  assert.equal(junk.valid, false, 'a scattered hand is not a win');
});

test('European keeps the classical table but relaxes the minimum', () => {
  assert.equal(european.rules.minFan, 1, 'one fan is enough');
  assert.equal(classical.rules.minFan, 8, 'classical still demands eight');

  // a small hand the classical rules refuse for scoring only 4 fan
  const notation = '1m 1m 1m 4p 5p 6p 7s 8s 9s 2p 3p 4p 5m 5m';
  const classicalResult = classical.scoring.evaluate(mkCtx(classical, notation));
  const europeanResult = european.scoring.evaluate(mkCtx(european, notation));

  assert.equal(classicalResult.valid, false, 'classical rejects it on the minimum');
  assert.equal(europeanResult.valid, true, 'European accepts it');
  assert.equal(europeanResult.fan, classicalResult.fan, 'the same table scored it, only the threshold moved');
  assert.ok(europeanResult.fan >= 1 && europeanResult.fan < 8);

  // a genuine classical hand passes both, unchanged
  const big = '1m 2m 3m 1m 2m 3m 4m 5m 6m 7m 8m 9m 9m 9m';
  const c1 = classical.scoring.evaluate(mkCtx(classical, big));
  const e1 = european.scoring.evaluate(mkCtx(european, big));
  assert.equal(c1.valid, true);
  assert.equal(e1.valid, true);
  assert.equal(e1.fan, c1.fan, 'big hands score identically');
});
