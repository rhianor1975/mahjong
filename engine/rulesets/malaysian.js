/**
 * Ultimate Mahjong — Malaysian Mahjong.
 *
 * Wikipedia's regional tile comparison lists Malaysian as its own entry in both
 * four-player and three-player form, and the two sets are very different:
 *
 *   four players — 144 tiles plus the Four Arts and the Four Professions (152)
 *   three players — circles only, no bamboo or characters, with winds, dragons,
 *                   flowers, seasons, the Four Arts and the Four Professions (80)
 *
 * Both share the Singaporean fan table, so they are thin variants over
 * `singapore.js` with their own tile sets.
 */

import { defineRuleset } from './base.js';
import singapore from './singapore.js';

export const malaysian = defineRuleset({
  ...singapore,
  id: 'malaysian',
  name: 'Malaysian (4-player)',
  family: 'asian',
  description:
    'Malaysian four-player mahjong: 164 tiles — the 144-tile set plus the Four Arts, the Four Professions, four animals, two faces and four jokers. Shares the Singaporean fan table.',
  tags: ['asian', 'flowers'],
  seats: 4,
  handSize: 13,
  tileSet: {
    ...singapore.tileSet,
    extras: ['arts', 'professions', 'animals', 'faces'],
  },
  rules: { ...singapore.rules, jokers: true },
  scoring: singapore.scoring,
});

export const malaysian3 = defineRuleset({
  ...singapore,
  id: 'malaysian3',
  name: 'Malaysian (3-player)',
  family: 'asian',
  description:
    'Malaysian three-player mahjong: 84 tiles — circles only (no bamboo or characters) with winds, dragons, flowers, seasons, four animals, two faces and four jokers.',
  tags: ['asian', '3-player', 'flowers'],
  seats: 3,
  handSize: 13,
  tileSet: {
    suits: [2],            // circles only — no bamboo and no characters
    honors: true,
    flowers: 8,
    jokers: 4,
    copies: 4,
    extras: ['animals', 'faces'],
  },
  rules: { ...singapore.rules, jokers: true },
  scoring: singapore.scoring,
});

export default malaysian;
