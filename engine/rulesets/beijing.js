/**
 * Ultimate Mahjong — Beijing (simplified).
 *
 * A northern Chinese city style: 136 tiles, no flowers, and the relaxed
 * "push-over" habit of accepting a plain completed hand. Beijing clubs play
 * many local variations; the scoring here is the common simplified Chinese
 * new-style table, and the ruleset says as much.
 */

import { defineRuleset } from './base.js';
import shanghai from './shanghai.js';

export default defineRuleset({
  ...shanghai,

  id: 'beijing',
  name: 'Beijing (simplified)',
  family: 'chinese',
  description:
    'Northern Chinese city style: 136 tiles, no flowers, any completed hand scores. Simplified table — Beijing clubs play many local variations.',
  tags: ['chinese', 'regional'],

  seats: 4,
  handSize: 13,

  tileSet: { suits: [0, 1, 2], honors: true, flowers: 0, jokers: 0, copies: 4 },

  rules: {
    ...shanghai.rules,
    flowers: false,
    flowerReplacement: false,
    minFan: 1,
  },

  scoring: shanghai.scoring,
});
