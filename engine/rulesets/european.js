/**
 * Ultimate Mahjong — European (British) Mahjong.
 *
 * The classical Chinese game as it is played in European social clubs: the same
 * pattern table and the same tile set, but with the punishing 8-fan minimum
 * relaxed to 1 fan, flowers scoring instead of being decoration, and a
 * friendlier pace. The classical scorer does the work; this wrapper only
 * softens the threshold.
 */

import { defineRuleset } from './base.js';
import classical from './classical.js';

/** A hand the classical table would reject purely on its fan minimum. */
function rejectedOnlyOnMinimum(result) {
  if (!result || result.valid) return false;
  if (typeof result.fan !== 'number' || result.fan < 1) return false;
  return /needs\s+\d+\s+fan/i.test(result.reason ?? '');
}

export default defineRuleset({
  ...classical,

  id: 'european',
  name: 'European (British)',
  family: 'chinese',
  description:
    'Chinese classical scoring relaxed for social clubs: the same patterns, but any completed hand with at least one fan wins (instead of eight), and flowers score.',
  tags: ['chinese', 'classical', 'relaxed', 'flowers'],

  rules: {
    ...classical.rules,
    minFan: 1,
  },

  scoring: {
    ...classical.scoring,
    evaluate(ctx) {
      const result = classical.scoring.evaluate(ctx);
      if (result?.valid) return result;

      // The classical table is the same; only the minimum is relaxed here.
      if (rejectedOnlyOnMinimum(result)) {
        return {
          ...result,
          valid: true,
          reason: null,
          handName: result.handName ?? 'Win',
        };
      }
      return result;
    },
  },
});
