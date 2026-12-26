/**
 * Tilesets, shadows, tile size, opponent pace and the turn timer.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { installDom } from './helpers/minidom.js';

installDom();

const { el } = await import('../web/js/ui.js');
const {
  getSettings, setSetting, initSettings, applyAppearance, aiDelay,
  TILESETS, TILE_SIZES, SHADOWS, REACTION_TIMES, TURN_TIMERS,
} = await import('../web/js/settings.js');
const { App } = await import('../web/js/app.js');
const { PHASES } = await import('../engine/game.js');
const { parseHand, toCounts } = await import('../engine/tiles.js');

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CSS = readFileSync(path.join(__dirname, '..', 'web', 'css', 'app.css'), 'utf8');

function shell() {
  const { body } = installDom();
  body.append(el('div', { id: 'topbar' }));
  const screenMenu = el('section', { class: 'screen', id: 'screen-menu' });
  screenMenu.append(el('div', { id: 'menu-root' }));
  const screenGame = el('section', { class: 'screen', id: 'screen-game' });
  screenGame.append(el('div', { id: 'table-root' }));
  body.append(screenMenu, screenGame);
  return body;
}

test('every tileset, size and shadow level has matching CSS', () => {
  for (const ts of TILESETS) {
    if (ts.id === 'classic') continue; // classic IS the :root palette
    assert.ok(
      CSS.includes(`[data-tiles="${ts.id}"]`),
      `no CSS block for tileset ${ts.id}`,
    );
  }
  for (const size of TILE_SIZES) {
    if (size.id === 'medium') continue; // the default scale needs no rule
    assert.ok(CSS.includes(`[data-tilesize="${size.id}"]`), `no CSS for tile size ${size.id}`);
  }
  for (const shadow of SHADOWS) {
    assert.ok(CSS.includes(`[data-shadows="${shadow.id}"]`), `no CSS for shadows ${shadow.id}`);
  }
  assert.ok(TILESETS.length >= 5, 'at least five tilesets offered');
  assert.ok(TURN_TIMERS.some((t) => t.id === 0), 'the turn timer can be turned off');
});

test('appearance settings drive the document attributes', () => {
  const root = globalThis.document.documentElement;

  setSetting('tileset', 'jade');
  assert.equal(root.dataset.tiles, 'jade', 'tileset applied');

  setSetting('tileScale', 'large');
  assert.equal(root.dataset.tilesize, 'large', 'tile size applied');

  setSetting('shadows', 'deep');
  assert.equal(root.dataset.shadows, 'deep', 'shadow level applied');

  // a fresh boot re-applies whatever was saved
  root.dataset.tiles = '';
  root.dataset.tilesize = '';
  root.dataset.shadows = '';
  initSettings();
  assert.equal(root.dataset.tiles, 'jade', 'saved tileset restored on boot');
  assert.equal(root.dataset.tilesize, 'large');
  assert.equal(root.dataset.shadows, 'deep');

  // back to defaults for the rest of the suite
  setSetting('tileset', 'classic');
  setSetting('tileScale', 'medium');
  setSetting('shadows', 'soft');
});

test('reaction time maps to a concrete pause after a play', () => {
  const expected = { instant: 0, quick: 300, normal: 750, relaxed: 1400, slow: 2200 };
  for (const [id, ms] of Object.entries(expected)) {
    setSetting('reactionTime', id);
    assert.equal(aiDelay(), ms, `reaction time ${id}`);
  }
  // monotonic: every step waits longer than the last
  const values = REACTION_TIMES.map((r) => r.ms);
  for (let i = 1; i < values.length; i++) assert.ok(values[i] > values[i - 1], 'options get slower');

  // a save from the old setting name still resolves
  setSetting('reactionTime', 'fast');
  assert.equal(aiDelay(), 300, 'legacy value maps to Quick');

  setSetting('reactionTime', 'normal');
});

test('the hand clock runs while a hand is in progress and stops at the end', () => {
  shell();
  const app = new App();
  app.startLocal({ rulesetId: 'hongkong', mode: 'single', aiLevel: 'easy' });
  app.stopAi();
  assert.equal(app.handClock.startedAt > 0, true, 'the clock started with the deal');
  assert.equal(app.handClock.node.classList.contains('hidden'), false, 'and it is visible');

  app.showMenu();
  assert.equal(app.handClock.startedAt, 0, 'leaving the table stops the clock');
  assert.equal(app.handClock.node.classList.contains('hidden'), true);
});

test('the turn timer auto-plays a decision when it runs out', async () => {
  shell();
  setSetting('turnTimer', 1);
  setSetting('reactionTime', 'instant');

  const app = new App();
  app.startLocal({ rulesetId: 'hongkong', mode: 'single', aiLevel: 'easy' });
  app.stopAi();
  app.render();

  assert.equal(app.turnTimer.running, true, 'the countdown starts on the human decision');
  assert.equal(app.turnTimer.node.classList.contains('hidden'), false);

  const beforeDiscards = app.game.state.discards[0].length;
  const beforeTurn = app.game.state.turn;

  await new Promise((resolve) => setTimeout(resolve, 1600));

  const moved = app.game.state.discards[0].length > beforeDiscards
    || app.game.state.turn !== beforeTurn
    || app.game.state.phase === PHASES.ENDED;
  assert.equal(moved, true, 'the game moved on without the player');

  app.turnTimer.stop();
  app.handClock.stop();
  app.stopAi();
  setSetting('turnTimer', 0);
});

test('the timer only runs on a real decision and never in online play', () => {
  shell();
  setSetting('turnTimer', 5);
  const app = new App();
  app.startLocal({ rulesetId: 'hongkong', mode: 'single', aiLevel: 'easy' });
  app.stopAi();
  app.render();

  // on the human's discard decision it runs
  assert.equal(app.turnTimer.running, true);

  // a claim window that does not involve us must not run a timer
  app.game.state.phase = PHASES.CLAIMS;
  app.game.state.pending = { kind: 'discard', tile: 0, from: 2, seats: [1], options: { 1: [] }, responses: {} };
  app.render();
  assert.equal(app.turnTimer.running, false, 'no timer while someone else is deciding');

  // an ended hand has no timer
  app.game.state.phase = PHASES.ENDED;
  app.game.state.result = { type: 'draw', reason: 'wallEmpty', tenpai: {} };
  app.render();
  assert.equal(app.turnTimer.running, false, 'no timer after the hand ends');

  app.turnTimer.stop();
  app.handClock.stop();
  app.stopAi();
  setSetting('turnTimer', 0);
});

test('with the timer off, nothing auto-plays', async () => {
  shell();
  setSetting('turnTimer', 0);
  const app = new App();
  app.startLocal({ rulesetId: 'hongkong', mode: 'single', aiLevel: 'easy' });
  app.stopAi();
  app.render();
  assert.equal(app.turnTimer.running, false, 'no countdown when the timer is off');

  const before = app.game.state.discards[0].length;
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.equal(app.game.state.discards[0].length, before, 'and the position is untouched');

  app.handClock.stop();
  app.stopAi();
});

test('tilesets restyle the SVG through CSS variables, not just the palette', () => {
  // the tile art must reference variables so a tileset can repaint it
  assert.ok(CSS.includes('--tile-accent-ink'), 'ink is a variable');
  const tileArt = readFileSync(path.join(__dirname, '..', 'web', 'js', 'tileart.js'), 'utf8');
  for (const token of ['--tile-accent-blue', '--tile-accent-green', '--tile-accent-red', '--tile-accent-ink']) {
    assert.ok(tileArt.includes(token), `tileart uses ${token}`);
  }
  // dragon glyphs must not hard-code hex colours any more
  const dragonBlock = tileArt.slice(tileArt.indexOf('const DRAGONS'), tileArt.indexOf('const FLOWER_GLYPHS'));
  assert.ok(!/#[0-9a-f]{6}/i.test(dragonBlock), 'dragon colours are variables, not literals');
});

test('the Unicode mahjong block is mapped correctly for the glyph tileset', async () => {
  const { UNICODE_TILES, unicodeTile } = await import('../engine/tiles.js');

  // 43 tiles have a code point: the 34 playable ones, 8 flowers/seasons, a joker
  const mapped = [];
  for (let t = 0; t < 50; t++) if (unicodeTile(t)) mapped.push(unicodeTile(t));
  assert.equal(mapped.length, 43, '43 tile types map onto the Unicode block');
  assert.equal(new Set(mapped).size, 43, 'every one is a distinct code point');
  for (const t of mapped) {
    const cp = t.codePointAt(0);
    assert.ok(cp >= 0x1f000 && cp <= 0x1f02b, `${cp.toString(16)} is inside U+1F000–U+1F02B`);
  }

  // the block's own order: dragons, winds, then the three suits 1-9 in order
  assert.equal(unicodeTile(33), String.fromCodePoint(0x1f004), 'red dragon');
  assert.equal(unicodeTile(32), String.fromCodePoint(0x1f005), 'green dragon');
  assert.equal(unicodeTile(31), String.fromCodePoint(0x1f006), 'white dragon');
  assert.equal(unicodeTile(27), String.fromCodePoint(0x1f000), 'East is first');
  assert.equal(unicodeTile(30), String.fromCodePoint(0x1f003), 'North');
  for (let r = 0; r < 9; r++) {
    assert.equal(unicodeTile(r), String.fromCodePoint(0x1f007 + r), `character ${r + 1}`);
    assert.equal(unicodeTile(9 + r), String.fromCodePoint(0x1f010 + r), `bamboo ${r + 1}`);
    assert.equal(unicodeTile(18 + r), String.fromCodePoint(0x1f019 + r), `circle ${r + 1}`);
  }
  // the block lists bamboo before chrysanthemum, unlike our flower order
  assert.equal(unicodeTile(34), String.fromCodePoint(0x1f022), 'plum');
  assert.equal(unicodeTile(35), String.fromCodePoint(0x1f023), 'orchid');
  assert.equal(unicodeTile(37), String.fromCodePoint(0x1f024), 'bamboo flower');
  assert.equal(unicodeTile(36), String.fromCodePoint(0x1f025), 'chrysanthemum');
  assert.equal(unicodeTile(38), String.fromCodePoint(0x1f026), 'spring');
  assert.equal(unicodeTile(42), String.fromCodePoint(0x1f02a), 'joker');

  // the regional bonus tiles have no code point and must stay null
  for (let t = 50; t < 72; t++) assert.equal(unicodeTile(t), null, `type ${t} has no glyph`);
});

test('the tile-art mode switches between drawn SVG and the Unicode glyphs', async () => {
  const { faceMarkup, setTileArtMode, tileArtMode } = await import('../web/js/tileart.js');

  setTileArtMode('svg');
  assert.equal(tileArtMode(), 'svg');
  const drawn = faceMarkup(0); // 1m
  assert.ok(drawn.includes('萬'), 'the drawn face shows 萬');
  assert.ok(!drawn.includes('\u{1F007}'), 'and not the Unicode glyph');

  setTileArtMode('unicode');
  assert.equal(tileArtMode(), 'unicode');
  const glyph = faceMarkup(0);
  assert.ok(glyph.includes('\u{1F007}'), 'the glyph face shows 🀇');
  assert.ok(glyph.includes('font-family'), 'with a symbol-font stack');
  // a tile with no code point falls back to the drawn art
  const regional = faceMarkup(50);
  assert.ok(regional.includes('琴'), 'regional bonus tiles keep their drawn face');

  setTileArtMode('svg'); // leave the suite in the default mode
  assert.equal(tileArtMode(), 'svg');
});
