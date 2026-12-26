/** Ultimate Mahjong — bootstrap: menu wiring, keyboard shortcuts, PWA. */

import { App } from './app.js';
import { renderMenu } from './menu.js';
import { initSettings, getSettings, setSetting } from './settings.js';
import { unlockAudio } from './sound.js';
import { isDesktopApp, toast } from './ui.js';
import { setCommonsManifest, preloadPainted } from './tileart.js';
import { TOTAL_TYPES } from '../../engine/tiles.js';

initSettings();
preloadPainted(TOTAL_TYPES);

// The Wikimedia tile illustrations are optional assets: load the manifest when
// present so the "Wikimedia" tile-art mode can use them.
fetch('./assets/tiles/manifest.json')
  .then((res) => (res.ok ? res.json() : null))
  .then((manifest) => {
    if (manifest?.files) {
      setCommonsManifest(manifest.files);
      if (getSettings().tileArt === 'commons') toast('Wikimedia tile illustrations loaded');
    }
  })
  .catch(() => {
    // no assets: the drawn faces are always available
  });

const app = new App();
app.onMenuShown = () => renderMenu(app.menuRoot, app);
app.showMenu();
renderMenu(app.menuRoot, app);

/* ------------------------------------------------------------------ *
 * Keyboard shortcuts
 * ------------------------------------------------------------------ */

document.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  unlockAudio();
  const inGame = app.screenGame.classList.contains('active');
  if (!inGame) return;
  // leave Cmd+C, Cmd+1 and friends to the browser, and never play behind a window
  if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
  if (document.querySelector('.modal-backdrop, .privacy-screen')) return;

  const key = e.key.toLowerCase();

  if (key === 'h') { e.preventDefault(); app.forceHint(); return; }
  if (key === 'c') { setSetting('coach', !getSettings().coach); toast(`Coach ${getSettings().coach ? 'on' : 'off'}`); return; }
  if (key === 't') { setSetting('tileCounter', !getSettings().tileCounter); return; }
  if (key === 'l') { setSetting('moveLog', !getSettings().moveLog); return; }
  if (key === 'k') { setSetting('tileLabels', !getSettings().tileLabels); app.render(); return; }
  if (key === 's') { setSetting('autoSort', !getSettings().autoSort); app.render(); return; }

  // 1..0 discard the matching tile in the hand
  if (/^[0-9]$/.test(key)) {
    const tiles = [...document.querySelectorAll('.my-hand .tile-playable')];
    const index = key === '0' ? 9 : Number(key) - 1;
    const node = tiles[index];
    if (node) {
      node.click();
      e.preventDefault();
    }
  }
});

/* ------------------------------------------------------------------ *
 * First-run niceties
 * ------------------------------------------------------------------ */

document.addEventListener('click', () => unlockAudio(), { once: true });

if (!getSettings().tutorialDone) {
  setTimeout(() => {
    toast('New here? Try the Tutorial button, or press H during a game for a hint.', 5200);
  }, 900);
}

/* ------------------------------------------------------------------ *
 * PWA: offline caching so the game installs as a desktop/mobile app
 * ------------------------------------------------------------------ */

// the desktop app carries its own files, so a cache would only serve old ones after an update
if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !isDesktopApp()) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // offline caching is a bonus, never a requirement
    });
  });
}

// expose for debugging in the console
window.__mahjong = { app };
