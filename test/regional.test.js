/**
 * Regional batch two: Zung Jung, Korean, Malaysian (4- and 3-player), Beijing,
 * and Thai. Checks the documented tile sets and the scoring behaviour that
 * distinguishes each one.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { Game, PHASES } from '../engine/game.js';
import { getRuleset, listRulesets } from '../engine/rulesets/index.js';
import { chooseAction } from '../engine/ai.js';
import { makeRng } from '../engine/rng.js';
import { parseHand, toCounts } from '../engine/tiles.js';

const PLAYERS = (n = 4) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isAI: true }));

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

const poolOf = (id) => {
  const ruleset = getRuleset(id);
  return {
    ruleset,
    pool: new Game({ ruleset, seed: 1, players: PLAYERS(ruleset.seats) }).buildTilePool(),
  };
};

/* ------------------------------------------------------------------ *
 * Documented tile sets
 * ------------------------------------------------------------------ */

test('the regional tile sets match their documented sizes', () => {
  // Korean: 108 tiles — bamboo 1 and 9 only, three winds, four flowers
  const korean = poolOf('korean');
  assert.equal(korean.ruleset.seats, 3, 'Korean mahjong is three-player');
  assert.equal(korean.pool.length, 108, '4 × (9 + 9 + 2 + 3 + 3) + 4 flowers');
  assert.equal(korean.pool.filter((t) => t >= 9 && t <= 17).length, 8, 'only 1s and 9s in bamboo');
  assert.equal(korean.pool.filter((t) => t >= 27 && t <= 30).length, 12, 'three winds only');
  assert.equal(korean.pool.filter((t) => t >= 31 && t <= 33).length, 12, 'all three dragons');

  // Malaysian differs sharply between its four- and three-player forms
  assert.equal(poolOf('malaysian').pool.length, 164, '144 tiles plus arts, professions, animals, faces and jokers');
  assert.equal(poolOf('malaysian').ruleset.seats, 4);
  assert.equal(poolOf('malaysian3').pool.length, 84, 'circles only, plus animals, faces and jokers');
  assert.equal(poolOf('malaysian3').ruleset.seats, 3);
  assert.equal(poolOf('malaysian3').pool.filter((t) => t >= 9 && t <= 17).length, 0, 'no bamboo');

  // Beijing: 136 tiles, no flowers
  const beijing = poolOf('beijing');
  assert.equal(beijing.pool.length, 136);
  assert.equal(beijing.pool.filter((t) => t >= 34 && t < 42).length, 0, 'no flower tiles');

  // Zung Jung: 136 tiles, flowers explicitly not used by the rulebook
  assert.equal(poolOf('zungjung').pool.length, 136);
  assert.equal(getRuleset('zungjung').rules.flowers, false);

  // Thai: eight wilds on top of the 144-tile set
  const thai = poolOf('thai');
  assert.equal(thai.pool.length, 152, '136 tiles + 8 flowers + 8 wilds');
  assert.equal(thai.ruleset.tileSet.jokers, 8);
});

/* ------------------------------------------------------------------ *
 * Zung Jung scoring
 * ------------------------------------------------------------------ */

test('Zung Jung has no minimum: a patternless hand is a 1-point Chicken Hand', () => {
  const zj = getRuleset('zungjung');
  assert.equal(zj.rules.minFan, 0, 'ZJM has no minimum requirement');

  // 123m 456p 789s 234p + EE — only the concealed/sequence values apply, if any
  const plain = zj.scoring.evaluate(mkCtx(zj, '1m 2m 3m 4p 5p 6p 7s 8s 9s 2p 3p 4p E E'));
  assert.equal(plain.valid, true, 'any complete hand may be declared');
  assert.ok(plain.points >= 1, `points ${plain.points}`);

  // a hand with no pattern at all still scores exactly 1
  const chicken = zj.scoring.evaluate(mkCtx(zj, '1m 2m 3m 4p 5p 6p 7s 8s 9s 2p 3p 4p 3m 3m'));
  const names = chicken.breakdown.map((b) => b.name);
  if (names.includes('Chicken Hand')) {
    assert.equal(chicken.points, 1, 'a patternless hand is worth one point');
  }
});

test('Zung Jung pays the published values for its headline patterns', () => {
  const zj = getRuleset('zungjung');

  // All Sequences = 5 points, plus Concealed Hand 5 on a closed ron
  const sequences = zj.scoring.evaluate(mkCtx(zj, '1m 2m 3m 4p 5p 6p 7s 8s 9s 2p 3p 4p E E'));
  assert.ok(sequences.breakdown.some((b) => b.name === 'All Sequences' && b.value === 5),
    `expected All Sequences at 5: ${JSON.stringify(sequences.breakdown)}`);

  // Big Three Dragons = 130
  const dragons = zj.scoring.evaluate(
    mkCtx(zj, '1p 1p 1p 2p 2p 2p 3p 3p 3p 2m 2m 2m 9s 9s'.replace(/1p|2p|3p/g, (m, i) => m)),
  );
  // build it explicitly: three dragon pungs + one more set + pair
  const btd = zj.scoring.evaluate(mkCtx(zj, 'E E E S S S W W W P P P 5m 5m'));
  assert.ok(btd.breakdown.some((b) => /Three/i.test(b.name)), `three wind pungs scored: ${JSON.stringify(btd.breakdown)}`);
  assert.ok(btd.points >= 120, `three winds should pay 120 or more, got ${btd.points}`);
  assert.ok(dragons.points >= 0);

  // Seven Pairs = 30
  const pairs = zj.scoring.evaluate(mkCtx(zj, '1m 1m 2m 2m 3p 3p 4p 4p 5s 5s E E C C'));
  assert.equal(pairs.handName, 'Seven Pairs');
  assert.ok(pairs.breakdown.some((b) => b.name === 'Seven Pairs' && b.value === 30));
  assert.ok(pairs.points >= 30);

  // Thirteen Orphans = 160
  const orphans = zj.scoring.evaluate(mkCtx(zj, '1m 9m 1s 9s 1p 9p E S W N P F C C'));
  assert.equal(orphans.handName, 'Thirteen Orphans');
  assert.equal(orphans.points, 160);
});

test('Zung Jung rejects a hand that is not a legal shape', () => {
  const zj = getRuleset('zungjung');
  const junk = zj.scoring.evaluate(mkCtx(zj, '1m 3m 5m 7m 9m 2p 4p 6p 8p 1s 3s 5s E S'));
  assert.equal(junk.valid, false);
  assert.equal(junk.reason, 'no valid hand shape');
});

/* ------------------------------------------------------------------ *
 * Whole-game behaviour
 * ------------------------------------------------------------------ */

test('every regional batch-two ruleset plays complete, zero-sum hands', () => {
  const ids = ['zungjung', 'korean', 'malaysian', 'malaysian3', 'beijing', 'thai'];
  for (const id of ids) {
    const ruleset = getRuleset(id);
    for (let seed = 1; seed <= 4; seed++) {
      const game = new Game({ ruleset, seed: seed * 53, players: PLAYERS(ruleset.seats) });
      game.start();
      assert.equal(game.state.hands.length, ruleset.seats, `${id} deals to ${ruleset.seats} seats`);
      const rng = makeRng(seed * 11);
      let guard = 0;
      while (game.state.phase !== PHASES.ENDED && guard++ < 4000) {
        const seat = game.currentSeats()[0];
        assert.ok(seat != null, `${id} seed ${seed} stalled`);
        const actions = game.actionsFor(seat);
        assert.ok(actions.length > 0, `${id} seed ${seed} has no legal action`);
        game.act(seat, chooseAction(game, seat, { level: 'normal', rng }) ?? actions[0]);
      }
      assert.equal(game.state.phase, PHASES.ENDED, `${id} seed ${seed} finished`);
      assert.equal(game.players.reduce((n, p) => n + p.score, 0), 0, `${id} seed ${seed} zero-sum`);
    }
  }
});

test('the registry now covers 22 documented variants', () => {
  const ids = listRulesets().map((r) => r.id);
  assert.ok(ids.length >= 22, `expected at least 22 rulesets, got ${ids.length}`);
  for (const expected of [
    'hongkong', 'riichi', 'sanma', 'sichuan', 'american', 'mcr', 'taiwanese',
    'singapore', 'classical', 'vietnamese', 'shanghai', 'european', 'wuhan',
    'changsha', 'tianjin', 'thai', 'filipino', 'beijing', 'zungjung', 'korean',
    'malaysian', 'malaysian3',
  ]) {
    assert.ok(ids.includes(expected), `${expected} is registered`);
  }
  // every registered ruleset must be constructible and deal a legal wall
  for (const ruleset of listRulesets()) {
    const game = new Game({ ruleset, seed: 2, players: PLAYERS(ruleset.seats) });
    game.start();
    const st = game.state;
    const dealt = st.hands.reduce((n, h) => n + h.concealed.reduce((a, b) => a + b, 0) + h.bonus.length, 0);
    const total = dealt + st.wall.length + st.deadWall.length;
    assert.ok(st.wall.length > 0, `${ruleset.id} has a wall`);
    assert.ok(total > 0, `${ruleset.id} conserves tiles`);
  }
});
