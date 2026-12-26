/** Ultimate Mahjong — persisted settings and theme handling. */

import { setTileArtMode } from './tileart.js';

const KEY = 'ultimate-mahjong.settings.v1';

export const DEFAULTS = {
  look: 2,              // bumped when the default look changes, see getSettings
  theme: 'emerald',
  sound: true,
  volume: 0.5,
  coach: true,          // hint panel
  showCard: true,       // hand-card panel for card rulesets
  tileCounter: false,   // remaining-tile overlay
  moveLog: false,
  tileLabels: false,    // show compact codes on tiles (learning aid)
  animations: true,
  aiLevel: 'normal',    // easy | normal | hard
  reactionTime: 'normal', // how long the table waits before the next play
  tileset: 'classic',   // classic | minimal | jade | dark | contrast
  tileScale: 'medium',  // small | medium | large
  shadows: 'soft',      // off | soft | deep
  tileArt: 'painted',   // painted | svg | unicode | commons
  cornerNumbers: true,  // small 1-9 / E S W N in the corner of painted tiles
  turnTimer: 0,         // seconds per decision, 0 = off
  hotseatPrivacy: true,
  autoSort: true,
  showShanten: true,
  tutorialDone: false,
  lastRuleset: 'hongkong',
  playerName: 'You',
};

let cache = null;
const listeners = new Set();

export function getSettings() {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    const saved = raw ? JSON.parse(raw) : {};
    // Every setting is saved at once, so an old save pins the old default look
    // even if the player never chose it. Move those to the new look, once.
    if (raw && !saved.look) {
      delete saved.theme;
      delete saved.tileArt;
      saved.look = DEFAULTS.look;
    }
    cache = { ...DEFAULTS, ...saved };
  } catch {
    cache = { ...DEFAULTS };
  }
  return cache;
}

export function setSetting(key, value) {
  const s = getSettings();
  s[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ }
  if (key === 'theme') applyTheme(value);
  if (['tileset', 'tileScale', 'shadows', 'tileArt', 'cornerNumbers'].includes(key)) applyAppearance(s);
  for (const fn of listeners) fn(key, value);
  return s;
}

export function onSettingChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
}

/** Apply the visual settings to <html> so the CSS can key off them. */
export function applyAppearance(s = getSettings()) {
  const root = document.documentElement;
  root.dataset.tileart = s.tileArt ?? 'svg';
  root.dataset.corners = s.cornerNumbers === false ? 'off' : 'on';
  root.dataset.tiles = s.tileset;
  root.dataset.tilesize = s.tileScale;
  root.dataset.shadows = s.shadows;
  // the tile faces are either drawn from code or taken from the platform's
  // Unicode mahjong font (U+1F000-1F02B)
  setTileArtMode(s.tileArt ?? 'svg');
}

export function initSettings() {
  const s = getSettings();
  applyTheme(s.theme);
  applyAppearance(s);
  return s;
}

export const THEMES = [
  { id: 'emerald', name: 'Emerald' },
  { id: 'teal', name: 'Teal' },
  { id: 'felt', name: 'Green Felt' },
  { id: 'night', name: 'Midnight' },
  { id: 'wood', name: 'Walnut' },
  { id: 'ocean', name: 'Ocean' },
  { id: 'paper', name: 'Paper' },
];

export const TILESETS = [
  { id: 'classic', name: 'Classic', hint: 'Warm ivory' },
  { id: 'minimal', name: 'Minimal', hint: 'Plain white' },
  { id: 'jade', name: 'Jade', hint: 'Pale green stone' },
  { id: 'dark', name: 'Dark', hint: 'Slate, light colours' },
  { id: 'contrast', name: 'High contrast', hint: 'White, darker ink' },
];

export const TILE_ART = [
  { id: 'painted', name: 'Painted' },
  { id: 'svg', name: 'Drawn' },
  { id: 'unicode', name: 'Unicode glyphs' },
  { id: 'commons', name: 'Wikimedia' },
];

export const TILE_SIZES = [
  { id: 'small', name: 'Small' },
  { id: 'medium', name: 'Medium' },
  { id: 'large', name: 'Large' },
];

export const SHADOWS = [
  { id: 'off', name: 'None' },
  { id: 'soft', name: 'Soft' },
  { id: 'deep', name: 'Deep' },
];

/**
 * Reaction time: how long the table waits after a play before the next one
 * happens. This is the pause that lets you follow what was discarded, and the
 * window an opponent has to answer your discard.
 */
export const REACTION_TIMES = [
  { id: 'instant', name: 'Instant', ms: 0 },
  { id: 'quick', name: 'Quick', ms: 300 },
  { id: 'normal', name: 'Normal', ms: 750 },
  { id: 'relaxed', name: 'Relaxed', ms: 1400 },
  { id: 'slow', name: 'Slow', ms: 2200 },
];

/** Old saved values from before this was renamed. */
const LEGACY_PACE = { fast: 'quick', slow: 'relaxed' };

export const TURN_TIMERS = [
  { id: 0, name: 'Off' },
  { id: 10, name: '10s' },
  { id: 20, name: '20s' },
  { id: 30, name: '30s' },
];

/** Milliseconds the table waits before the next play. */
export function aiDelay() {
  let id = getSettings().reactionTime;
  // only remap ids that no longer exist — "slow" is a current option, so it
  // must not be rewritten by the legacy table
  if (!REACTION_TIMES.some((r) => r.id === id) && LEGACY_PACE[id]) id = LEGACY_PACE[id];
  return REACTION_TIMES.find((r) => r.id === id)?.ms ?? 750;
}
