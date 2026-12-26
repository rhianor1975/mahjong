/**
 * Ultimate Mahjong — variant ruleset tests.
 *
 * Covers the four regional rulesets added on top of Hong Kong:
 *   engine/rulesets/mcr.js        Chinese Official (1998)
 *   engine/rulesets/taiwanese.js  Taiwanese 16-tile
 *   engine/rulesets/singapore.js  Singaporean / Malaysian
 *   engine/rulesets/classical.js  Chinese Classical
 *
 * `makeCtx()` mirrors exactly what `Game.evaluateWin()` builds in
 * engine/game.js so the scorers are exercised through the same ctx shape the
 * engine produces.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import mcr from '../engine/rulesets/mcr.js';
import taiwanese from '../engine/rulesets/taiwanese.js';
import singapore from '../engine/rulesets/singapore.js';
import classical from '../engine/rulesets/classical.js';
import { Game } from '../engine/game.js';
import { parseHand, toCounts, WIND_EAST } from '../engine/tiles.js';
import { makeMeld } from '../engine/melds.js';

const RULESETS = { mcr, taiwanese, singapore, classical };

/* ------------------------------------------------------------------ *
 * Shared helpers
 * ------------------------------------------------------------------ */

/**
 * Build a ctx exactly like Game.evaluateWin() does:
 *   concealed  toCounts(parseHand(hand)) — including the winning tile
 *   melds      declared melds
 *   jokers     joker count (always 0 for these variants)
 *   winTile / isTsumo / isRobKong / isLastTile / isFirstTurn
 *   seat / seatWind / roundWind / dealer
 *   setAside   the winner's flower tiles
 *   winForms / setsTotal / ruleset / state
 */
function makeCtx(ruleset, opts = {}) {
  const {
    hand = '',
    counts = null,
    melds = [],
    winTile = null,
    isTsumo = false,
    isRobKong = false,
    isLastTile = false,
    isFirstTurn = false,
    seat = 0,
    seatWind = WIND_EAST,
    roundWind = WIND_EAST,
    dealer = false,
    setAside = [],
    setsTotal = undefined,
    state = {},
  } = opts;

  return {
    concealed: counts ?? toCounts(parseHand(hand)),
    melds,
    jokers: 0,
    winTile,
    isTsumo,
    isRobKong,
    isLastTile,
    isFirstTurn,
    seat,
    seatWind,
    roundWind,
    dealer,
    riichi: false,
    doubleRiichi: false,
    ippatsu: false,
    doraIndicators: [],
    kanCount: 0,
    ruleset,
    state: { rules: {}, wall: [], hands: [], discards: [], ...state },
    winForms: ruleset.rules.winForms,
    setAside,
    // `evaluateWin()` passes `this.ruleset.setsTotal ?? 4`: a 16-tile ruleset
    // carries `setsTotal: 5`, everything else is the usual 4 sets + pair.
    setsTotal: setsTotal ?? ruleset.setsTotal ?? 4,
  };
}

/** Score a synthetic hand through a ruleset's `scoring.evaluate`. */
function score(ruleset, opts) {
  return ruleset.scoring.evaluate(makeCtx(ruleset, opts));
}

/** Names of the scored patterns, English part only. */
function patternNames(result) {
  return result.breakdown.map((b) => b.name.split(' (')[0]);
}

/** Total tiles the engine builds for a ruleset's tile set. */
function poolSize(ruleset) {
  const game = new Game({
    ruleset,
    seed: 1,
    players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }],
  });
  return game.buildTilePool().length;
}

/* ------------------------------------------------------------------ *
 * Shared expectations
 * ------------------------------------------------------------------ */

test('the four variants build the tile pools their regional sets describe', () => {
  // mcr, taiwanese and classical are the plain 144-tile set. Singapore follows
  // the regional census in the Wikipedia "Mahjong tiles" article: 144 classic
  // tiles plus four animals, two faces (two copies each) and four jokers = 156.
  const EXPECTED = { mcr: 144, taiwanese: 144, classical: 144, singapore: 156 };
  for (const [id, ruleset] of Object.entries(RULESETS)) {
    assert.equal(poolSize(ruleset), EXPECTED[id], `${id} tile count`);
    assert.equal(ruleset.tileSet.flowers, 8, `${id} carries 8 flowers/seasons`);
  }
  // and Singapore's extra tiles are really there
  const singapore = RULESETS.singapore;
  assert.equal(singapore.tileSet.jokers, 4, 'four joker tiles');
  assert.deepEqual(singapore.tileSet.extras, ['animals', 'faces'], 'animals and faces');
});

test('ruleset metadata and minimums', () => {
  assert.equal(mcr.id, 'mcr');
  assert.equal(mcr.rules.minFan, 8);
  assert.equal(mcr.handSize, 13);

  assert.equal(taiwanese.id, 'taiwanese');
  assert.equal(taiwanese.rules.minFan, 1);
  assert.equal(taiwanese.handSize, 16);
  assert.equal(taiwanese.setsTotal, 5);

  assert.equal(singapore.id, 'singapore');
  assert.equal(singapore.rules.minFan, 3);
  assert.equal(singapore.handSize, 13);

  assert.equal(classical.id, 'classical');
  assert.equal(classical.rules.minFan, 8);
  assert.equal(classical.handSize, 13);
});

test('every breakdown entry is { name: English (CJK), value }', () => {
  const result = score(mcr, { hand: '1m 2m 3m 4m 5m 6m 7m 8m 9m 1m 2m 3m 5m 5m', winTile: 4 });
  assert.ok(result.breakdown.length > 0);
  for (const entry of result.breakdown) {
    assert.equal(typeof entry.name, 'string');
    assert.match(entry.name, /^[\w\s\-×]+\(.+\)/u, `bad label: ${entry.name}`);
    assert.equal(typeof entry.value, 'number');
    assert.ok(entry.value > 0);
  }
});

/* ================================================================== *
 * MCR — Chinese Official (1998), 8-fan minimum
 * ================================================================== */

test('MCR: a Full Flush chow hand clears the 8-fan minimum', () => {
  const result = score(mcr, {
    hand: '1m 2m 3m 4m 5m 6m 7m 8m 9m 1m 2m 3m 5m 5m',
    winTile: 4, // 5m, completing the pair
  });
  assert.equal(result.valid, true);
  assert.ok(result.points >= 24, `expected at least 24 fan, got ${result.points}`);
  assert.ok(result.points >= mcr.rules.minFan);
  assert.ok(patternNames(result).includes('Full Flush'));
  assert.ok(patternNames(result).includes('Pure Straight'));
  // Full Flush cancels the No Honors / One Voided Suit 1-fan patterns.
  assert.ok(!patternNames(result).includes('No Honors'));
  assert.ok(!patternNames(result).includes('One Voided Suit'));
});

test('MCR: a hand below 8 fan may not be declared', () => {
  // 123m 123m WWW 456p 99s — only 4 fan: 一般高 1, 么九刻 1, 門前清 2.
  const result = score(mcr, {
    hand: '1m 2m 3m 1m 2m 3m W W W 4p 5p 6p 9s 9s',
    winTile: 26, // 9s single wait
  });
  assert.equal(result.valid, false);
  assert.ok(result.points < 8);
  assert.match(result.reason, /8 fan/);
  assert.ok(result.points > 0, 'the hand still scores, it is just not enough');
});

test('MCR: Big Three Dragons is an 88-fan limit hand', () => {
  const result = score(mcr, {
    hand: 'P P P F F F C C C 1m 2m 3m 5m 5m',
    winTile: 2, // 3m, edge wait on 123m
  });
  assert.equal(result.valid, true);
  assert.ok(result.points >= 88, `expected >= 88 fan, got ${result.points}`);
  assert.ok(patternNames(result).includes('Big Three Dragons'));
  // 88-fan Big Three Dragons absorbs the individual dragon pungs.
  assert.ok(!patternNames(result).includes('Dragon Pung'));
  assert.ok(!patternNames(result).includes('Two Dragon Pungs'));
});

test('MCR: Seven Shifted Pairs (連七對) beats the seven-pairs reading', () => {
  const result = score(mcr, {
    hand: '1m 1m 2m 2m 3m 3m 4m 4m 5m 5m 6m 6m 7m 7m',
    winTile: 6,
  });
  assert.equal(result.valid, true);
  assert.equal(result.points, 88);
  assert.ok(patternNames(result).includes('Seven Shifted Pairs'));
  assert.ok(!patternNames(result).includes('Seven Pairs'), '連七對 cancels 七對');
});

test('MCR: knitted hands are matched outside the standard shape', () => {
  // 七星不靠: all seven honors plus seven knitted tiles (147m / 258s / 3p).
  const greater = score(mcr, {
    hand: 'E S W N P F C 1m 4m 7m 2s 5s 8s 3p',
    winTile: 26,
  });
  assert.equal(greater.valid, true);
  assert.equal(greater.points, 24);
  assert.ok(patternNames(greater).includes('Greater Honors and Knitted Tiles'));

  // 全不靠: fourteen distinct knitted tiles without all seven honors.
  const lesser = score(mcr, {
    hand: '1m 4m 7m 2s 5s 8s 1p 4p E S W N P F',
    winTile: 27,
  });
  assert.equal(lesser.valid, true);
  assert.equal(lesser.points, 12);
  assert.ok(patternNames(lesser).includes('Lesser Honors and Knitted Tiles'));

  // 組合龍: nine knitted tiles plus a set and the pair.
  const knitted = score(mcr, {
    hand: '1m 4m 7m 2s 5s 8s 3p 6p 9p E E E 5m 5m',
    winTile: 27,
  });
  assert.equal(knitted.valid, true);
  assert.ok(patternNames(knitted).includes('Knitted Straight'));
});

test('MCR: flowers are 1 fan each, a chicken hand is worth 8', () => {
  // A worthless open hand: no pattern at all → 無番和 (Chicken Hand) 8 fan.
  const chicken = score(mcr, {
    hand: '2s 3s 4s 6s 7s 8s E E',
    melds: [
      makeMeld('chow', 0, { from: 1 }), // 123m, claimed
      makeMeld('pong', 22, { from: 2 }), // 555p, claimed
    ],
    winTile: 16, // 8s, two-sided wait on 67s
  });
  assert.equal(chicken.valid, true);
  assert.equal(chicken.points, 8);
  assert.deepEqual(patternNames(chicken), ['Chicken Hand']);

  // The same shape with flowers is no longer a chicken hand: flowers score 1 each.
  const flowered = score(mcr, {
    hand: '2s 3s 4s 6s 7s 8s E E',
    melds: [makeMeld('chow', 0, { from: 1 }), makeMeld('pong', 22, { from: 2 })],
    winTile: 16,
    setAside: [34, 35, 36, 37],
  });
  assert.equal(flowered.points, 4);
  assert.ok(!patternNames(flowered).includes('Chicken Hand'));
  assert.equal(flowered.valid, false, 'four flower tiles alone are not 8 fan');
});

/* ================================================================== *
 * Taiwanese — 16-tile, five sets + pair, 1-tai minimum
 * ================================================================== */

test('Taiwanese: a 16-tile hand of five sets plus a pair wins', () => {
  // 17 tiles: 123m 456m 789m 123p 456s + 5p5p.
  const result = score(taiwanese, {
    hand: '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 4s 5s 6s 5p 5p',
    winTile: 22, // 5p, single wait on the pair
    isTsumo: true,
  });
  assert.equal(result.valid, true);
  assert.ok(result.points >= 1);
  assert.ok(patternNames(result).includes('All Chows'));
  assert.ok(patternNames(result).includes('Concealed Self-Draw'));
  // five chunks of three plus a pair = 17 tiles
  const total = result.breakdown.reduce((n, b) => n + b.value, 0);
  assert.equal(result.points, total);
});

test('Taiwanese: setsTotal 5 is honoured and a 14-tile hand is not a win', () => {
  // What would be a complete hand in a 13-tile game is nothing in this one.
  const short = score(taiwanese, {
    hand: '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p E E',
    winTile: 27,
  });
  assert.equal(short.valid, false);
  assert.match(short.reason, /no legal hand shape/);

  // The scorer is robust even if a ctx arrives with the 13-tile default:
  // evaluate() normalises a shallow copy to five sets before analysing.
  const forcedFour = score(taiwanese, {
    hand: '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 4s 5s 6s 5p 5p',
    winTile: 22,
    setsTotal: 4,
  });
  assert.equal(forcedFour.valid, true, 'setsTotal is normalised to 5 for 16-tile hands');
});

test('Taiwanese: a hand with no tai at all is rejected', () => {
  // Open 123m, honour pair, won on a two-sided wait: nothing scores.
  const result = score(taiwanese, {
    hand: '4m 5m 6m 7p 8p 9p 2s 3s 4s 4s 5s 6s W W',
    melds: [makeMeld('chow', 0, { from: 1 })],
    winTile: 14, // 6s, two-sided wait on 45s
  });
  assert.equal(result.valid, false);
  assert.equal(result.points, 0);
  assert.match(result.reason, /1 tai/);
});

test('Taiwanese: Full Flush with flowers is an expensive hand', () => {
  const result = score(taiwanese, {
    hand: '1m 2m 3m 4m 5m 6m 7m 8m 9m 1m 1m 1m 5m 5m 5m 9m 9m',
    winTile: 8, // 9m, single wait on the pair
    setAside: [34, 35],
  });
  assert.equal(result.valid, true);
  assert.ok(patternNames(result).includes('Full Flush'));
  assert.ok(result.points >= 10, `expected 8 tai + bonuses, got ${result.points}`);
});

test('Taiwanese: 七對 (seven pairs plus a triplet) replaces the five-set shape', () => {
  const result = score(taiwanese, {
    hand: '1m 1m 3m 3m 5m 5m 7m 7m 9m 9m 2p 2p 4p 4p 8s 8s 8s',
    winTile: 16, // 8s, completing the triplet
  });
  assert.equal(result.valid, true);
  assert.ok(patternNames(result).includes('Seven Pairs'));
  assert.ok(result.points >= 4);
});

test('Taiwanese: five concealed pungs and dragon pungs score', () => {
  const result = score(taiwanese, {
    hand: '1m 1m 1m 5p 5p 5p 9s 9s 9s E E E C C C 3m 3m',
    winTile: 2, // 3m, single wait on the pair
  });
  assert.equal(result.valid, true);
  assert.ok(patternNames(result).includes('Five Concealed Pungs'));
  assert.ok(patternNames(result).includes('Dragon Pung'), 'red dragon pung is 1 tai');
  assert.ok(result.points >= 8);
});

/* ================================================================== *
 * Singaporean / Malaysian — 3-fan minimum, 5-fan ceiling
 * ================================================================== */

test('Singapore: All Pungs plus 無花 clears the 3-fan minimum', () => {
  const result = score(singapore, {
    hand: '1m 1m 1m 5p 5p 5p 9s 9s 9s 2m 2m 2m 5s 5s',
    winTile: 13, // 5s, the pair
  });
  assert.equal(result.valid, true);
  assert.ok(result.points >= 3);
  assert.equal(result.points, 4);
  assert.equal(result.limit, false);
  assert.ok(patternNames(result).includes('All Pungs'));
  assert.ok(patternNames(result).includes('No Flowers'));
});

test('Singapore: a hand under 3 fan is rejected', () => {
  const result = score(singapore, {
    hand: '1m 2m 3m 4m 5m 6m 7s 8s 9s 1p 2p 3p E E',
    winTile: 27,
  });
  assert.equal(result.valid, false);
  assert.equal(result.points, 1); // only 無花
  assert.match(result.reason, /3 fan/);
});

test('Singapore: flower tiles score 1 fan each and replace 無花', () => {
  const bare = score(singapore, {
    hand: '1m 2m 3m 4m 5m 6m 7p 8p 9p P P P 5s 5s',
    winTile: 27,
  });
  const flowered = score(singapore, {
    hand: '1m 2m 3m 4m 5m 6m 7p 8p 9p P P P 5s 5s',
    winTile: 27,
    setAside: [34, 35],
  });
  assert.equal(bare.valid, false, 'dragon pung + 無花 = 2 fan, below the minimum');
  assert.ok(!patternNames(bare).includes('Flower Tiles'));
  assert.equal(flowered.valid, true, 'two flowers lift the same hand to 3 fan');
  assert.equal(flowered.points, 3);
  assert.ok(patternNames(flowered).includes('Flower Tiles'));
  assert.ok(!patternNames(flowered).includes('No Flowers'));
});

test('Singapore: payouts are capped at five fan', () => {
  // 清一色 5 + 碰碰胡 3 + 無花 1 = 9 fan, paid as 5.
  const result = score(singapore, {
    hand: '1m 1m 1m 2m 2m 2m 3m 3m 3m 4m 4m 4m 5m 5m',
    winTile: 4,
  });
  assert.equal(result.valid, true);
  assert.equal(result.points, 5);
  assert.equal(result.limit, true);
  assert.ok(result.fan > 5, `raw fan should be uncapped, got ${result.fan}`);
  assert.ok(patternNames(result).includes('Full Flush'));
  assert.ok(patternNames(result).includes('All Pungs'));
});

/* ================================================================== *
 * Chinese Classical — 8-fan minimum, 天和/地和/人和
 * ================================================================== */

test('Classical: a Full Flush hand clears the 8-fan minimum', () => {
  const result = score(classical, {
    hand: '1m 2m 3m 4m 5m 6m 7m 8m 9m 1m 2m 3m 5m 5m',
    winTile: 4,
  });
  assert.equal(result.valid, true);
  assert.ok(result.points >= 24);
  assert.ok(patternNames(result).includes('Full Flush'));
  assert.ok(patternNames(result).includes('Pure Straight'));
});

test('Classical: a hand below 8 fan is rejected', () => {
  const result = score(classical, {
    hand: '1m 2m 3m 1m 2m 3m W W W 4p 5p 6p 9s 9s',
    winTile: 26,
  });
  assert.equal(result.valid, false);
  assert.ok(result.points < 8);
  assert.match(result.reason, /8 fan/);
});

test('Classical: 天和 and 九蓮寶燈 are limit hands', () => {
  const heavenly = score(classical, {
    hand: '1m 2m 3m 4m 5m 6m 7s 8s 9s 1p 2p 3p E E',
    winTile: 27,
    isFirstTurn: true,
    dealer: true,
    isTsumo: true,
  });
  assert.equal(heavenly.valid, true);
  assert.ok(heavenly.points >= 88);
  assert.ok(patternNames(heavenly).includes('Heavenly Hand'));

  const nineGates = score(classical, {
    hand: '1m 1m 1m 2m 3m 4m 5m 6m 7m 8m 9m 9m 9m 5m',
    winTile: 4,
  });
  assert.equal(nineGates.valid, true);
  assert.ok(nineGates.points >= 88);
  assert.ok(patternNames(nineGates).includes('Nine Gates'));
  // 九蓮寶燈 cancels 清一色 and 門前清
  assert.ok(!patternNames(nineGates).includes('Full Flush'));
  assert.ok(!patternNames(nineGates).includes('Concealed Hand'));
});

test('Classical: 平和 needs a two-sided wait, unlike MCR', () => {
  const base = '1m 2m 3m 4m 5m 6m 7m 8m 9m 2p 3p 4p 5s 5s';
  const twoSided = score(classical, { hand: base, winTile: 19 }); // 2p off 34p
  const closedWait = score(classical, { hand: base, winTile: 20 }); // 3p in the middle
  assert.ok(patternNames(twoSided).includes('All Chows'), 'two-sided wait scores 平和');
  assert.ok(!patternNames(closedWait).includes('All Chows'), 'closed wait does not');
  assert.ok(patternNames(closedWait).includes('Closed Wait'));

  // MCR scores 平和 regardless of the wait.
  const mcrClosed = score(mcr, { hand: base, winTile: 20 });
  assert.ok(patternNames(mcrClosed).includes('All Chows'));
});

test('Classical: double concealed kongs and no chicken hand', () => {
  const kongs = score(classical, {
    hand: '1m 2m 3m 4m 5m 6m 9m 9m',
    melds: [makeMeld('kong', 9, { concealed: true }), makeMeld('kong', 12, { concealed: true })],
    winTile: 20,
  });
  assert.equal(kongs.valid, true);
  assert.ok(patternNames(kongs).includes('Two Concealed Kongs'));

  // The classical game has no 無番和 consolation: an empty hand is simply illegal.
  const empty = score(classical, {
    hand: '2s 3s 4s 6s 7s 8s E E',
    melds: [makeMeld('chow', 0, { from: 1 }), makeMeld('pong', 22, { from: 2 })],
    winTile: 16,
  });
  assert.equal(empty.valid, false);
  assert.equal(empty.points, 0);
  assert.ok(!patternNames(empty).includes('Chicken Hand'));
});
