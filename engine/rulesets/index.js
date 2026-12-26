/**
 * Ultimate Mahjong — ruleset registry.
 * Every variant module is a plain object; add an import here to register it.
 */

import hongkong from './hongkong.js';
import riichi from './riichi.js';
import sanma from './sanma.js';
import sichuan from './sichuan.js';
import american from './american.js';
import mcr from './mcr.js';
import taiwanese from './taiwanese.js';
import singapore from './singapore.js';
import classical from './classical.js';
import vietnamese from './vietnamese.js';
import shanghai from './shanghai.js';
import european from './european.js';
import { WILD_FAMILY } from './wildfamily.js';
import zungjung from './zungjung.js';
import korean from './korean.js';
import beijing from './beijing.js';
import { malaysian, malaysian3 } from './malaysian.js';

const REGISTRY = new Map();

export function registerRuleset(ruleset) {
  REGISTRY.set(ruleset.id, ruleset);
  return ruleset;
}

/** All registered rulesets, in display order. */
export function listRulesets() {
  return [...REGISTRY.values()];
}

export function getRuleset(id) {
  const r = REGISTRY.get(id);
  if (!r) throw new Error(`Unknown ruleset: ${id}`);
  return r;
}

export function hasRuleset(id) {
  return REGISTRY.has(id);
}

// --- registration -----------------------------------------------------
// Order matters: it is the order shown in the menu.
registerRuleset(hongkong);
registerRuleset(riichi);
registerRuleset(sanma);
registerRuleset(sichuan);
registerRuleset(american);
registerRuleset(mcr);
registerRuleset(taiwanese);
registerRuleset(singapore);
registerRuleset(classical);
registerRuleset(vietnamese);

// --- regional family --------------------------------------------------
registerRuleset(shanghai);
registerRuleset(european);
for (const variant of WILD_FAMILY) registerRuleset(variant);
registerRuleset(beijing);
registerRuleset(zungjung);
registerRuleset(korean);
registerRuleset(malaysian);
registerRuleset(malaysian3);

export default REGISTRY;
