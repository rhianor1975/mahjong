/**
 * Ultimate Mahjong — Korean Mahjong (한국 마작).
 *
 * Three players on a 108-tile set, following the regional tile comparison in
 * the Wikipedia "Mahjong tiles" article: circles 9 kinds, characters 9 kinds,
 * bamboo restricted to 1 and 9 only, three winds (East, South, West), three
 * dragons, and four flowers — seasons are not used.
 *
 *   4 × (9 + 9 + 2 + 3 + 3) + 4 = 108 tiles
 *
 * Korean clubs score with their own local tables; the pattern table used here
 * is the Chinese New-Style one (see shanghai.js), which is the closest common
 * ancestor — the ruleset description says so.
 */

import { defineRuleset } from './base.js';
import shanghai from './shanghai.js';

export default defineRuleset({
  ...shanghai,

  id: 'korean',
  name: 'Korean (3-player)',
  family: 'asian',
  description:
    'Three-player Korean mahjong: 108 tiles — bamboo only 1 and 9, winds only East, South and West, four flowers and no seasons. Scored here with the Chinese New-Style table; Korean clubs add their own local variations.',
  tags: ['asian', '3-player', 'flowers'],

  seats: 3,
  handSize: 13,

  tileSet: {
    suits: [0, 1, 2],
    honors: true,
    flowers: 4,          // the four flowers; seasons are not used
    jokers: 0,
    copies: 4,
    // bamboo keeps only 1 and 9 (2s..8s = types 10..16), and North is dropped
    omit: [10, 11, 12, 13, 14, 15, 16, 30],
  },

  rules: {
    ...shanghai.rules,
    chowFromLeftOnly: true,
    flowers: true,
    flowerReplacement: true,
    minFan: 1,
  },

  scoring: shanghai.scoring,
});
