/**
 * Rules tests for every ruleset in the registry.
 *
 * Three layers:
 *   1. A configuration matrix — each variant's declared rules, tile set and
 *      seat count, so a drifting or mistyped ruleset is caught immediately.
 *   2. Unknown-flag detection — a misspelled rule flag (e.g. `chows: true`
 *      instead of `chow: true`) would otherwise be silently ignored by the
 *      engine and quietly change how a variant plays.
 *   3. Scoring-result shape — every scorer must return a well-formed result for
 *      both a real win and a non-hand.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { Game, PHASES } from '../engine/game.js';
import { listRulesets, getRuleset } from '../engine/rulesets/index.js';
import { DEFAULT_RULES } from '../engine/rulesets/base.js';
import { chooseAction, cardFit } from '../engine/ai.js';
import { makeRng } from '../engine/rng.js';
import { parseHand, toCounts } from '../engine/tiles.js';

const PLAYERS = (n = 4) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isAI: true }));
const poolOf = (ruleset) => new Game({ ruleset, seed: 1, players: [] }).buildTilePool().length;

/** The documented configuration of every variant. */
const MATRIX = {
  hongkong: { seats: 4, hand: 13, tiles: 144, minFan: 3, flowers: 8, jokers: 0, flags: { chow: true, robKong: true } },
  riichi: { seats: 4, hand: 13, tiles: 136, minFan: 0, flowers: 0, jokers: 0, flags: { riichi: true, furiten: true, yakuRequired: true, deadWall: 14, kuikaeForbidden: true } },
  sanma: { seats: 3, hand: 13, tiles: 108, minFan: 0, flowers: 0, jokers: 0, flags: { riichi: true, deadWall: 14, yakuRequired: true }, omit: [1, 2, 3, 4, 5, 6, 7] },
  sichuan: { seats: 4, hand: 13, tiles: 108, minFan: 0, flowers: 0, jokers: 0, flags: { bloodBattle: true, missingSuit: true, multipleRon: true, mustHu: true }, noHonors: true },
  american: { seats: 4, hand: 13, tiles: 152, minFan: 0, flowers: 8, jokers: 8, flags: { jokers: true, flowers: true } },
  mcr: { seats: 4, hand: 13, tiles: 144, minFan: 8, flowers: 8, jokers: 0, flags: { chow: true } },
  taiwanese: { seats: 4, hand: 16, tiles: 144, minFan: 1, flowers: 8, jokers: 0, setsTotal: 5 },
  singapore: { seats: 4, hand: 13, tiles: 156, minFan: 3, flowers: 8, jokers: 4, extras: ['animals', 'faces'] },
  classical: { seats: 4, hand: 13, tiles: 144, minFan: 8, flowers: 8, jokers: 0 },
  vietnamese: { seats: 4, hand: 13, tiles: 160, minFan: 1, flowers: 8, jokers: 8, extras: ['emperors', 'empresses'] },
  shanghai: { seats: 4, hand: 13, tiles: 144, minFan: 1, flowers: 8, jokers: 0 },
  european: { seats: 4, hand: 13, tiles: 144, minFan: 1, flowers: 8, jokers: 0 },
  wuhan: { seats: 4, hand: 13, tiles: 146, minFan: 1, flowers: 8, jokers: 2, flags: { jokers: true } },
  changsha: { seats: 4, hand: 13, tiles: 148, minFan: 1, flowers: 8, jokers: 4, flags: { jokers: true } },
  tianjin: { seats: 4, hand: 13, tiles: 151, minFan: 1, flowers: 8, jokers: 7, flags: { jokers: true } },
  thai: { seats: 4, hand: 13, tiles: 152, minFan: 1, flowers: 8, jokers: 8, flags: { jokers: true } },
  filipino: { seats: 4, hand: 13, tiles: 118, minFan: 1, flowers: 8, jokers: 2, flags: { jokers: true }, noHonors: true },
  beijing: { seats: 4, hand: 13, tiles: 136, minFan: 1, flowers: 0, jokers: 0 },
  zungjung: { seats: 4, hand: 13, tiles: 136, minFan: 0, flowers: 0, jokers: 0 },
  korean: { seats: 3, hand: 13, tiles: 108, minFan: 1, flowers: 4, jokers: 0, omit: [10, 11, 12, 13, 14, 15, 16, 30] },
  malaysian: { seats: 4, hand: 13, tiles: 164, minFan: 3, flowers: 8, jokers: 4, extras: ['arts', 'professions', 'animals', 'faces'] },
  malaysian3: { seats: 3, hand: 13, tiles: 84, minFan: 3, flowers: 8, jokers: 4, extras: ['animals', 'faces'] },
};

test('every registered ruleset matches its documented configuration', () => {
  const ids = listRulesets().map((r) => r.id);

  // nothing registered that the matrix does not describe
  for (const id of ids) {
    assert.ok(id in MATRIX, `${id} is registered but has no row in the rules matrix`);
  }
  // and nothing described that is not registered
  for (const id of Object.keys(MATRIX)) {
    assert.ok(ids.includes(id), `${id} is documented in the matrix but not registered`);
  }

  for (const [id, spec] of Object.entries(MATRIX)) {
    const rs = getRuleset(id);
    assert.equal(rs.seats, spec.seats, `${id}: seats`);
    assert.equal(rs.handSize, spec.hand, `${id}: hand size`);
    assert.equal(poolOf(rs), spec.tiles, `${id}: tile count`);
    assert.equal(rs.rules.minFan, spec.minFan, `${id}: minimum fan`);
    assert.equal(rs.tileSet.flowers ?? 0, spec.flowers, `${id}: flower count`);
    assert.equal(rs.tileSet.jokers ?? 0, spec.jokers, `${id}: wild count`);

    for (const [flag, value] of Object.entries(spec.flags ?? {})) {
      assert.equal(rs.rules[flag], value, `${id}: rule flag ${flag}`);
    }
    if (spec.setsTotal) assert.equal(rs.setsTotal, spec.setsTotal, `${id}: setsTotal`);
    if (spec.omit) assert.deepEqual(rs.tileSet.omit ?? [], spec.omit, `${id}: omitted tile types`);
    if (spec.noHonors) assert.equal(rs.tileSet.honors, false, `${id}: plays without honours`);
    if (spec.extras) assert.deepEqual(rs.tileSet.extras ?? [], spec.extras, `${id}: regional bonus quartets`);

    // the pool must agree with the flags above
    const pool = new Game({ ruleset: rs, seed: 1, players: [] }).buildTilePool();
    if (spec.noHonors) assert.equal(pool.filter((t) => t >= 27 && t <= 33).length, 0, `${id}: no honour tiles`);
    assert.equal(pool.filter((t) => t >= 42 && t <= 49).length, spec.jokers, `${id}: wild tiles dealt`);
  }
});

test('no ruleset sets a rule flag the engine does not know', () => {
  const known = new Set(Object.keys(DEFAULT_RULES));
  for (const rs of listRulesets()) {
    for (const key of Object.keys(rs.rules)) {
      assert.ok(known.has(key), `${rs.id} sets unknown rule flag "${key}" — a typo here would be silently ignored`);
    }
  }
});

test('every ruleset declares a scoring shape the engine can consume', () => {
  for (const rs of listRulesets()) {
    assert.equal(typeof rs.scoring.evaluate, 'function', `${rs.id}: evaluate`);
    assert.equal(typeof rs.scoring.settle, 'function', `${rs.id}: settle`);
    if (rs.scoring.settleDraw) assert.equal(typeof rs.scoring.settleDraw, 'function', `${rs.id}: settleDraw`);
    // an American-style card must be exposed for the UI panel
    if (rs.handCard) {
      assert.ok(Array.isArray(rs.handCard) && rs.handCard.length > 0, `${rs.id}: handCard is a list`);
      for (const p of rs.handCard) {
        assert.ok(p.name && typeof p.points === 'number', `${rs.id}: card entry is well formed`);
        assert.ok(Array.isArray(p.demands) && p.demands.length > 0, `${rs.id}: ${p.name} has demands`);
      }
    }
  }
});

test('every scorer rejects a hand that is not a win, with a reason', () => {
  // 123m 456p 789s 123p 2m — one tile short of a hand, and no wilds anywhere
  const junk = '1m 2m 3m 4p 5p 6p 7s 8s 9s 1p 2p 3p 2m';
  const counts = toCounts(parseHand(junk));

  for (const rs of listRulesets()) {
    const ctx = {
      concealed: counts, melds: [], jokers: 0, winTile: 1,
      isTsumo: false, isRobKong: false, isLastTile: false, isFirstTurn: false,
      seat: 0, seatWind: 27, roundWind: 27, dealer: false,
      riichi: false, doubleRiichi: false, ippatsu: false,
      doraIndicators: [], kanCount: 0, setAside: [],
      winForms: rs.rules.winForms, setsTotal: rs.setsTotal ?? 4, ruleset: rs, state: { rules: {} },
    };
    const result = rs.scoring.evaluate(ctx);
    assert.equal(result.valid, false, `${rs.id} accepted a hand that is not a win`);
    assert.equal(typeof result.points, 'number', `${rs.id}: points is still a number`);
    assert.ok(Array.isArray(result.breakdown), `${rs.id}: breakdown is still an array`);
    assert.ok(result.reason, `${rs.id} should explain why it was rejected`);
  }
});

test('every scorer produces a well-formed result for a real win', () => {
  const winsByRuleset = new Map();

  for (const rs of listRulesets()) {
    let checked = 0;
    for (let seed = 1; seed <= 4 && checked === 0; seed++) {
      const game = new Game({ ruleset: rs, seed: seed * 907, players: PLAYERS(rs.seats) });
      game.start();
      const rng = makeRng(seed * 31);
      let guard = 0;
      while (game.state.phase !== PHASES.ENDED && guard++ < 4000) {
        const seat = game.currentSeats()[0];
        if (seat == null) break;
        const actions = game.actionsFor(seat);
        if (!actions.length) break;
        const win = actions.find((a) => a.type === 'tsumo' || a.type === 'ron');
        game.act(seat, win ?? chooseAction(game, seat, { level: 'normal', rng }) ?? actions[0]);
      }
      const result = game.state.result;
      if (result?.type !== 'win') continue;

      const entry = result.results?.[0];
      assert.ok(entry, `${rs.id}: a win carries at least one result`);
      const r = entry.result;
      assert.equal(typeof r.valid, 'boolean', `${rs.id}: valid is boolean`);
      assert.equal(r.valid, true, `${rs.id}: a declared win must evaluate as valid`);
      assert.ok(Number.isFinite(r.points), `${rs.id}: points is a finite number`);
      assert.ok(r.points > 0, `${rs.id}: a win is worth something (got ${r.points})`);
      assert.ok(Array.isArray(r.breakdown), `${rs.id}: breakdown is an array`);
      for (const b of r.breakdown) {
        assert.equal(typeof b.name, 'string', `${rs.id}: breakdown entry name`);
        assert.ok(b.name.length > 0, `${rs.id}: breakdown entry is named`);
        assert.ok(Number.isFinite(b.value), `${rs.id}: breakdown entry value is numeric`);
      }
      assert.ok(typeof r.handName === 'string' && r.handName.length > 0, `${rs.id}: a win is named`);

      // settlements must move real, balanced money
      const payments = entry.payments ?? [];
      const net = new Map();
      for (const p of payments) {
        assert.ok(p.to != null, `${rs.id}: payment has a receiver`);
        assert.ok(Number.isFinite(p.amount), `${rs.id}: payment amount is numeric`);
        if (p.from != null) net.set(p.from, (net.get(p.from) ?? 0) - p.amount);
        net.set(p.to, (net.get(p.to) ?? 0) + p.amount);
      }
      const totalNet = [...net.values()].reduce((a, b) => a + b, 0);
      assert.equal(totalNet, 0, `${rs.id}: payments must balance, netted to ${totalNet}`);
      assert.equal(
        game.players.reduce((n, p) => n + p.score, 0), 0,
        `${rs.id}: the scoreboard stays zero-sum`,
      );

      checked++;
      winsByRuleset.set(rs.id, r);
    }
  }

  // across 22 variants at least most of them should show a win in 4 games
  assert.ok(winsByRuleset.size >= 15, `expected wins from many rulesets, saw ${winsByRuleset.size}`);
});

test('the American card is fully described for the UI', () => {
  const american = getRuleset('american');
  assert.ok(american.handCard.length >= 10, 'a card with at least ten patterns');
  const difficulties = new Set(american.handCard.map((p) => p.difficulty));
  for (const level of ['easy', 'medium', 'hard']) {
    assert.ok(difficulties.has(level), `the card has ${level} patterns`);
  }
  assert.ok((american.cardNotes ?? '').length > 20, 'the card ships with player notes');
  // every card entry can be matched against a hand without throwing
  for (const pattern of american.handCard) {
    assert.equal(typeof pattern.match, 'function', `${pattern.name} has a matcher`);
    const fit = cardFit(toCounts(parseHand('1m 1m 2m 2m 3p 3p 4p 4p 5s 5s E E C C')), 0, [pattern]);
    assert.ok(fit && Number.isFinite(fit.holes), `${pattern.name} produced a fit`);
  }
});
