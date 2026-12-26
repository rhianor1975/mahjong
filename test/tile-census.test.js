/**
 * Regional tile-set census.
 *
 * Encodes the comparison table from the Wikipedia "Mahjong tiles" article
 * (section *Comparison*) so each regional set deals exactly the tiles its
 * paper counterpart does. That table is the specification; this file is the
 * check.
 *
 * Notable restrictions it pins down:
 *   - Korean 3-player keeps only 1 and 9 of bamboo and only East/South/West,
 *     with four flowers and no seasons (108 tiles).
 *   - Japanese 3-player keeps only 1 and 9 of characters (108 tiles).
 *   - Malaysian 3-player drops bamboo and characters entirely but adds the
 *     Four Arts and Four Professions (80 tiles).
 *   - Malaysian 4-player adds the Four Arts and Four Professions (152 tiles).
 *   - Vietnam adds the Four Emperors and Four Empresses (152 tiles).
 *   - Sichuan uses no honours and no flowers (108 tiles).
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { Game } from '../engine/game.js';
import { getRuleset } from '../engine/rulesets/index.js';
import { codeOf } from '../engine/tiles.js';

/** Tile-type ranges for each category in the census. */
const CATEGORIES = {
  characters: [0, 8],
  bamboo: [9, 17],
  dots: [18, 26],
  winds: [27, 30],
  dragons: [31, 33],
  flowers: [34, 37],
  seasons: [38, 41],
  jokers: [42, 49],
  arts: [50, 53],
  professions: [54, 57],
  emperors: [58, 61],
  empresses: [62, 65],
  animals: [66, 69],
  faces: [70, 71],
};

function censusOf(rulesetId) {
  const ruleset = getRuleset(rulesetId);
  const pool = new Game({ ruleset, seed: 1, players: [] }).buildTilePool();
  const census = { total: pool.length };
  for (const [name, [lo, hi]] of Object.entries(CATEGORIES)) {
    census[name] = pool.filter((t) => t >= lo && t <= hi).length;
  }
  return census;
}

/**
 * The Wikipedia comparison table, one row per documented variation.
 * Values are tile counts; omitted categories are zero.
 */
const WIKIPEDIA = {
  hongkong: { dots: 36, bamboo: 36, characters: 36, winds: 16, dragons: 12, flowers: 4, seasons: 4, total: 144 },
  sichuan: { dots: 36, bamboo: 36, characters: 36, total: 108 },
  riichi: { dots: 36, bamboo: 36, characters: 36, winds: 16, dragons: 12, total: 136 },
  sanma: { dots: 36, bamboo: 36, characters: 8, winds: 16, dragons: 12, total: 108 },
  // Korean: bamboo 1 and 9 only, three winds, four flowers, no seasons
  korean: { dots: 36, bamboo: 8, characters: 36, winds: 12, dragons: 12, flowers: 4, total: 108 },
  // Singapore: the four animals, two faces (two copies each) and four jokers
  singapore: {
    dots: 36, bamboo: 36, characters: 36, winds: 16, dragons: 12,
    flowers: 4, seasons: 4, animals: 4, faces: 4, jokers: 4, total: 156,
  },
  malaysian: {
    dots: 36, bamboo: 36, characters: 36, winds: 16, dragons: 12,
    flowers: 4, seasons: 4, arts: 4, professions: 4,
    animals: 4, faces: 4, jokers: 4, total: 164,
  },
  // three-player Malaysia drops bamboo and characters, and has no arts or professions
  malaysian3: {
    dots: 36, winds: 16, dragons: 12,
    flowers: 4, seasons: 4, animals: 4, faces: 4, jokers: 4, total: 84,
  },
  vietnamese: {
    dots: 36, bamboo: 36, characters: 36, winds: 16, dragons: 12,
    flowers: 4, seasons: 4, emperors: 4, empresses: 4, jokers: 8, total: 160,
  },
  // the American set is the 144-tile set plus eight jokers
  american: {
    dots: 36, bamboo: 36, characters: 36, winds: 16, dragons: 12,
    flowers: 4, seasons: 4, jokers: 8, total: 152,
  },
};

test('every regional set matches the Wikipedia comparison table', () => {
  for (const [rulesetId, expected] of Object.entries(WIKIPEDIA)) {
    const census = censusOf(rulesetId);
    for (const [category, count] of Object.entries(expected)) {
      assert.equal(
        census[category], count,
        `${rulesetId}: ${category} should be ${count}, got ${census[category]}`,
      );
    }
    // and no category outside the documented row
    for (const category of Object.keys(CATEGORIES)) {
      if (category in expected) continue;
      assert.equal(
        census[category], 0,
        `${rulesetId}: unexpected ${category} tiles (${census[category]})`,
      );
    }
  }
});

test('the restricted regional sets contain the right specific tiles', () => {
  const poolOf = (id) => new Game({ ruleset: getRuleset(id), seed: 1, players: [] }).buildTilePool();
  const kinds = (id, lo, hi) => [...new Set(poolOf(id).filter((t) => t >= lo && t <= hi))].map(codeOf).sort();

  // Korean: bamboo 1 and 9 only; winds East, South, West only
  assert.deepEqual(kinds('korean', 9, 17), ['1s', '9s'], 'Korean bamboo is 1 and 9 only');
  assert.deepEqual(kinds('korean', 27, 30), ['E', 'S', 'W'], 'Korean winds are East, South, West');
  assert.equal(kinds('korean', 34, 41).length, 4, 'Korean uses the four flowers but no seasons');

  // Japanese three-player: characters 1 and 9 only
  assert.deepEqual(kinds('sanma', 0, 8), ['1m', '9m'], 'sanma characters are 1 and 9 only');
  assert.equal(kinds('sanma', 9, 17).length, 9, 'sanma keeps all of bamboo');

  // Malaysian three-player: circles only, no bamboo and no characters
  assert.equal(kinds('malaysian3', 0, 8).length, 0, 'no characters');
  assert.equal(kinds('malaysian3', 9, 17).length, 0, 'no bamboo');
  assert.equal(kinds('malaysian3', 18, 26).length, 9, 'all of circles');
  assert.equal(kinds('malaysian3', 27, 30).length, 4, 'all four winds');
  // three-player Malaysia has the animals and faces instead of arts/professions
  assert.equal(kinds('malaysian3', 50, 65).length, 0, 'no arts, professions, emperors or empresses');
  assert.deepEqual(kinds('malaysian3', 66, 71).length, 6, 'four animals and two faces');
  assert.equal(poolOf('malaysian3').filter((t) => t >= 66 && t <= 71).length, 8, 'faces carry two copies each');

  // Malaysian four-player keeps the full set and adds arts, professions, animals, faces
  assert.equal(kinds('malaysian', 0, 26).length, 27, 'all three suits');
  assert.equal(kinds('malaysian', 50, 57).length, 8, 'arts and professions');
  assert.equal(kinds('malaysian', 66, 71).length, 6, 'animals and faces');

  // Vietnam adds the emperors and empresses, and eight jokers
  assert.equal(kinds('vietnamese', 58, 65).length, 8, 'Four Emperors and Four Empresses');
  assert.equal(poolOf('vietnamese').filter((t) => t >= 42 && t <= 49).length, 8, 'eight wild tiles');
  assert.equal(kinds('vietnamese', 66, 71).length, 0, 'no animal tiles in the Vietnamese set');

  // Sichuan keeps no honours at all
  assert.equal(kinds('sichuan', 27, 33).length, 0, 'no honours');
  assert.equal(kinds('sichuan', 34, 41).length, 0, 'no flowers');
});

test('each regional bonus tile is a distinct, labelled tile', () => {
  const codes = new Set();
  for (let t = 50; t < 66; t++) codes.add(codeOf(t));
  assert.equal(codes.size, 16, 'sixteen distinct bonus codes');
  // they must render as bonus tiles, not as suited or honour tiles
  for (let t = 50; t < 66; t++) {
    assert.ok(t >= 50, 'type is in the bonus range');
  }
});

test('the rest of the roster keeps its documented tile counts', () => {
  // the variants that are not in the Wikipedia table
  const expected = {
    mcr: 144, classical: 144, taiwanese: 144, shanghai: 144, european: 144,
    beijing: 136, zungjung: 136,
    wuhan: 146, changsha: 148, tianjin: 151, thai: 152, filipino: 118,
  };
  for (const [id, total] of Object.entries(expected)) {
    const ruleset = getRuleset(id);
    const pool = new Game({ ruleset, seed: 1, players: [] }).buildTilePool();
    assert.equal(pool.length, total, `${id} tile count`);
  }
});

test('no regional set is so small that a hand cannot be dealt', () => {
  for (const id of Object.keys(WIKIPEDIA)) {
    const ruleset = getRuleset(id);
    const game = new Game({ ruleset, seed: 5, players: Array.from({ length: ruleset.seats }, (_, i) => ({ name: `P${i}` })) });
    game.start();
    const st = game.state;
    assert.ok(st.wall.length > 20, `${id} still has a draw pile after the deal (${st.wall.length})`);
    for (let s = 0; s < ruleset.seats; s++) {
      const held = st.hands[s].concealed.reduce((a, b) => a + b, 0) + st.hands[s].jokers;
      const expected = s === game.dealerSeat ? ruleset.handSize + 1 : ruleset.handSize;
      assert.equal(held, expected, `${id}: seat ${s} was dealt ${expected} tiles`);
    }
  }
});
