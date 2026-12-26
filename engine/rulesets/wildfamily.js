/**
 * Ultimate Mahjong — the wild-tile family.
 *
 * Regional Chinese city variants plus the Thai and Filipino styles, all built
 * from the shared `makeWildChinese()` factory. They differ in how many wild
 * tiles (财神 / 百搭) are dealt, whether honours are used, and the minimum fan.
 *
 * House rules vary enormously from city to city; each ruleset says plainly that
 * its table is the common simplified one. The one figure that comes from a
 * documented source is Tianjin's seven wilds.
 */

import { makeWildChinese } from './wildchinese.js';

export const wuhan = makeWildChinese({
  id: 'wuhan',
  name: 'Wuhan (simplified)',
  description:
    'Chinese regional rules with two wild tiles (财神) and flowers. Simplified house-rules table — local play varies.',
  jokers: 2,
  flowers: 8,
  minFan: 1,
  tags: ['wild', 'chinese', 'regional'],
});

export const changsha = makeWildChinese({
  id: 'changsha',
  name: 'Changsha (simplified)',
  description:
    'Hunan-style rules with four wild tiles (财神), flowers, and a one-fan minimum. Simplified table.',
  jokers: 4,
  flowers: 8,
  minFan: 1,
  tags: ['wild', 'chinese', 'regional'],
});

export const tianjin = makeWildChinese({
  id: 'tianjin',
  name: 'Tianjin (seven wilds)',
  description:
    'Tianjin style, which traditionally deals seven wild tiles — the most generous wild game here. Simplified table.',
  jokers: 7,
  flowers: 8,
  minFan: 1,
  tags: ['wild', 'chinese', 'regional'],
});

export const thai = makeWildChinese({
  id: 'thai',
  name: 'Thai (eight wilds)',
  description:
    'Thai Mahjong: eight wild tiles and eight flowers (152 tiles here — the published 168 also counts eight animal tiles this engine folds into the flower set). Simplified table.',
  jokers: 8,
  flowers: 8,
  minFan: 1,
  tags: ['wild', 'asian'],
});

export const filipino = makeWildChinese({
  id: 'filipino',
  name: 'Filipino (no honours)',
  description:
    'Filipino Mahjong played without honours: 108 suited tiles, flowers, and two wild tiles. Simplified table.',
  jokers: 2,
  flowers: 8,
  honors: false,
  minFan: 1,
  tags: ['wild', 'asian'],
});

/** Registration order for the menu. */
export const WILD_FAMILY = [wuhan, changsha, tianjin, thai, filipino];

export default WILD_FAMILY;
