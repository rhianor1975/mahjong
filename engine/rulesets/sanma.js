/**
 * Ultimate Mahjong — Riichi Sanma (3-player Japanese mahjong).
 *
 * A thin variant over the full Riichi ruleset: the same yaku, fu and payments,
 * but only three seats and 108 tiles — the 2m through 8m are removed from the
 * wall. Scoring is reused wholesale, which is exactly the point of the pluggable
 * ruleset contract.
 *
 * Differences from 4-player riichi, and how they are handled here:
 *   - No 2m..8m  → `tileSet.omit` drops them (types 1..7).
 *   - Two opponents instead of three → a self-draw collects from both, with no
 *     compensation for the missing fourth seat (ツモ損, the most common sanma
 *     convention).
 *   - No chow claims (チーなし); runs come from your own draws only.
 *   - North tiles are kept as normal honours rather than being extracted as
 *     抜きドラ (nuki-dora); the engine has no extraction mechanic, and keeping
 *     North as a normal wind is the "no nuki" house rule.
 */

import { defineRuleset } from './base.js';
import riichi from './riichi.js';

export default defineRuleset({
  ...riichi,
  id: 'sanma',
  name: 'Riichi Sanma (3-player)',
  family: 'japanese',
  description:
    'Three-player riichi: 108 tiles (no 2–8 of characters), no chows, the same yaku, fu and limit hands, no compensation for the empty fourth seat.',
  tags: ['japanese', '3-player', 'fast'],

  seats: 3,
  handSize: 13,

  tileSet: {
    ...riichi.tileSet,
    // 2m..8m removed: types 1..7 (2萬 through 8萬)
    omit: [1, 2, 3, 4, 5, 6, 7],
  },

  rules: {
    ...riichi.rules,
    chow: false,
    // sanma is played open more often than 4-player riichi, but the yaku
    // requirement still stands
    yakuRequired: true,
    multipleRon: false,
    deadWall: 14,
  },

  scoring: riichi.scoring,
});
