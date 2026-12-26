/**
 * Static consistency checks — the "did we forget something" tests.
 *
 * These catch the class of bug that no single ruleset's tests would notice:
 * a ruleset that was written but never registered, a file the service worker
 * does not cache (so offline play breaks), a tileset id with no CSS behind it,
 * or metadata that drifts out of shape.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { listRulesets, getRuleset } from '../engine/rulesets/index.js';
import { Game } from '../engine/game.js';
import { TOTAL_TYPES, EXTRA_BONUS_GROUPS } from '../engine/tiles.js';
import { TILESETS, TILE_SIZES, SHADOWS, THEMES, REACTION_TIMES, TURN_TIMERS } from '../web/js/settings.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => readFileSync(path.join(ROOT, rel), 'utf8');

const CSS = read('web/css/app.css');
const SW = read('web/sw.js');

/* ------------------------------------------------------------------ *
 * Registry shape
 * ------------------------------------------------------------------ */

test('every ruleset is well formed and internally consistent', () => {
  const seen = new Set();
  for (const rs of listRulesets()) {
    assert.match(rs.id, /^[a-z0-9]+$/, `${rs.id} is a plain lowercase id`);
    assert.ok(!seen.has(rs.id), `${rs.id} is unique`);
    seen.add(rs.id);

    assert.ok(rs.name && rs.name.length >= 3, `${rs.id} has a name`);
    assert.ok(['chinese', 'japanese', 'american', 'asian'].includes(rs.family), `${rs.id} family is known`);
    assert.ok((rs.description ?? '').length > 30, `${rs.id} has a real description`);
    assert.equal(typeof rs.scoring?.evaluate, 'function', `${rs.id} has a scorer`);
    assert.equal(typeof rs.scoring?.settle, 'function', `${rs.id} can settle payments`);
    assert.ok(Array.isArray(rs.rules.winForms) && rs.rules.winForms.length > 0, `${rs.id} declares win forms`);
    assert.ok([2, 3, 4].includes(rs.seats), `${rs.id} seat count is playable`);
    assert.ok([13, 16].includes(rs.handSize), `${rs.id} hand size is recognised`);

    for (const form of rs.rules.winForms) {
      assert.ok(['standard', 'sevenPairs', 'thirteenOrphans'].includes(form), `${rs.id}: unknown win form ${form}`);
    }

    // wild tiles must be declared in both places, or the engine will not help
    if ((rs.tileSet.jokers ?? 0) > 0) {
      assert.equal(rs.rules.jokers, true, `${rs.id} deals jokers but does not set rules.jokers`);
    }
    // flowers must be declared in both places too
    if ((rs.tileSet.flowers ?? 0) > 0 && rs.rules.flowers) {
      assert.equal(rs.rules.flowerReplacement, true, `${rs.id} scores flowers but never replaces them`);
    }
  }
});

test('each ruleset deals exactly the tile count its tile set describes', () => {
  for (const rs of listRulesets()) {
    const ts = rs.tileSet;
    const suits = (ts.suits ?? [0, 1, 2]).length;
    const omit = new Set(ts.omit ?? []);
    let expected = 0;
    for (const suit of ts.suits ?? [0, 1, 2]) {
      for (let r = 0; r < 9; r++) {
        if (!omit.has(suit * 9 + r)) expected += ts.copies ?? 4;
      }
    }
    if (ts.honors !== false) {
      for (let t = 27; t < 34; t++) if (!omit.has(t)) expected += ts.copies ?? 4;
    }
    expected += ts.flowers ?? 0;
    expected += ts.jokers ?? 0;
    // regional bonus groups: each contributes kinds × copies tiles
    for (const group of ts.extras ?? []) {
      const spec = EXTRA_BONUS_GROUPS[group];
      if (spec) expected += spec.kinds * spec.copies;
    }

    const pool = new Game({ ruleset: rs, seed: 1, players: [] }).buildTilePool();
    assert.equal(pool.length, expected, `${rs.id} pool size`);
    assert.ok(suits >= 1, `${rs.id} keeps at least one suit`);
    // the physical pool must only contain types the model knows
    for (const t of pool) {
      assert.ok(t >= 0 && t < TOTAL_TYPES, `${rs.id} produced an unknown tile type ${t}`);
    }
  }
});

test('every ruleset can start, deal and serialise', () => {
  for (const rs of listRulesets()) {
    const players = Array.from({ length: rs.seats }, (_, i) => ({ name: `P${i}`, isAI: true }));
    const game = new Game({ ruleset: rs, seed: 7, players });
    game.start();
    const st = game.state;

    // the deal respects the hand size (dealer holds one extra)
    for (let s = 0; s < rs.seats; s++) {
      const concealed = st.hands[s].concealed.reduce((a, b) => a + b, 0) + st.hands[s].jokers;
      const expected = s === game.dealerSeat ? rs.handSize + 1 : rs.handSize;
      assert.equal(concealed, expected, `${rs.id} seat ${s} dealt ${expected} tiles`);
    }

    // a round trip must be lossless
    const revived = Game.fromJSON(JSON.parse(JSON.stringify(game.toJSON())), rs);
    assert.deepEqual(revived.snapshot(0), game.snapshot(0), `${rs.id} round-trips`);
  }
});

/* ------------------------------------------------------------------ *
 * The browser app's static wiring
 * ------------------------------------------------------------------ */

test('the service worker caches every module the app can load', () => {
  const listed = new Set([...SW.matchAll(/'\.\.?\/[^']+'/g)].map((m) => m[0].slice(1, -1)));

  const jsFiles = readdirSync(path.join(ROOT, 'web', 'js'))
    .filter((f) => f.endsWith('.js'))
    .map((f) => `./js/${f}`);
  const rulesetFiles = readdirSync(path.join(ROOT, 'engine', 'rulesets'))
    .filter((f) => f.endsWith('.js'))
    .map((f) => `../engine/rulesets/${f}`);
  const engineFiles = readdirSync(path.join(ROOT, 'engine'))
    .filter((f) => f.endsWith('.js'))
    .map((f) => `../engine/${f}`);

  for (const file of [...jsFiles, ...rulesetFiles, ...engineFiles]) {
    assert.ok(listed.has(file), `${file} is missing from the service-worker shell`);
  }
  // and every listed path must actually exist
  for (const rel of listed) {
    const resolved = path.resolve(ROOT, 'web', rel);
    assert.ok(existsSync(resolved), `service worker lists a missing file: ${rel}`);
  }
});

test('the page loads every stylesheet and script it needs', () => {
  const html = read('web/index.html');
  assert.match(html, /<link[^>]+href="\.\/css\/app\.css"/, 'the stylesheet is linked');
  assert.match(html, /<script type="module" src="\.\/js\/main\.js"/, 'the entry module is loaded');
  assert.match(html, /rel="manifest"/, 'the PWA manifest is declared');
  assert.match(html, /id="screen-menu"/, 'the menu screen exists');
  assert.match(html, /id="screen-game"/, 'the game screen exists');
  assert.match(html, /id="topbar"/, 'the topbar exists');

  // the manifest must point at files that exist
  const manifest = JSON.parse(read('web/manifest.webmanifest'));
  assert.ok(manifest.name && manifest.start_url, 'manifest has a name and start url');
  for (const icon of manifest.icons ?? []) {
    assert.ok(existsSync(path.resolve(ROOT, 'web', icon.src)), `manifest icon missing: ${icon.src}`);
  }
});

test('every UI setting offered in the menu has CSS or code behind it', () => {
  // tilesets: classic is the :root palette, the rest need a block
  for (const ts of TILESETS) {
    if (ts.id === 'classic') continue;
    assert.ok(CSS.includes(`[data-tiles="${ts.id}"]`), `no CSS for tileset ${ts.id}`);
  }
  for (const size of TILE_SIZES) {
    if (size.id === 'medium') continue;
    assert.ok(CSS.includes(`[data-tilesize="${size.id}"]`), `no CSS for tile size ${size.id}`);
  }
  for (const shadow of SHADOWS) {
    assert.ok(CSS.includes(`[data-shadows="${shadow.id}"]`), `no CSS for shadow level ${shadow.id}`);
  }
  for (const theme of THEMES) {
    if (theme.id === 'felt') continue;
    assert.ok(CSS.includes(`[data-theme="${theme.id}"]`), `no CSS for theme ${theme.id}`);
  }
  // the settings must be distinct and ordered
  const reaction = REACTION_TIMES.map((r) => r.ms);
  for (let i = 1; i < reaction.length; i++) assert.ok(reaction[i] > reaction[i - 1], 'reaction times increase');
  assert.ok(TURN_TIMERS.some((t) => t.id === 0), 'the turn timer can be switched off');
});

test('the coach and card panels are exposed to CSS and wired in the app', () => {
  const app = read('web/js/app.js');
  const appGraph = readdirSync(path.join(ROOT, 'web', 'js'))
    .map((f) => read(`web/js/${f}`))
    .join('\n');
  for (const cls of ['.coach', '.tile-counter', '.move-log', '.card-panel', '.turn-timer-pill', '.hand-clock']) {
    assert.ok(CSS.includes(cls), `no CSS for ${cls}`);
  }
  for (const mod of ['coach.js', 'card.js', 'timer.js', 'persistence.js', 'table.js', 'tileart.js']) {
    assert.ok(appGraph.includes(`./${mod}`), `no module in web/js imports ${mod}`);
  }
  for (const mod of ['coach.js', 'card.js', 'timer.js', 'persistence.js']) {
    assert.ok(app.includes(`./${mod}`), `app.js itself must import ${mod}`);
  }
  // the tile art must reach the engine's tile model, not duplicate it
  const tileart = read('web/js/tileart.js');
  assert.ok(tileart.includes("from '../../engine/tiles.js'"), 'tile art uses the engine tile model');
});

test('every registered ruleset id appears in the table in docs/rulesets.md', () => {
  const readme = read('docs/rulesets.md').toLowerCase();
  const strip = (s) => s.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z一-鿿 ]/g, '').replace(/\s+/g, ' ').trim();
  for (const rs of listRulesets()) {
    // the table may use the plain name, the id, or (for grouped families) a
    // shared family label
    const plain = strip(rs.name);
    const family = { malaysian3: 'malaysian', thai: 'thai', wuhan: 'wuhan', changsha: 'changsha', tianjin: 'tianjin', filipino: 'filipino' }[rs.id];
    const mentioned = readme.includes(plain)
      || readme.includes(rs.id)
      || (family && readme.includes(family))
      || strip(rs.name).split(' ').some((word) => word.length > 5 && readme.includes(word));
    assert.ok(mentioned, `${rs.id} (${rs.name}) is missing from docs/rulesets.md`);
  }

  // the icons the manifest points at must be real PNGs of the right size
  const manifest = JSON.parse(read('web/manifest.webmanifest'));
  for (const icon of manifest.icons ?? []) {
    if (!icon.sizes || icon.sizes === 'any') continue;
    const file = path.join(ROOT, 'web', icon.src);
    const buf = readFileSync(file);
    assert.equal(buf.readUInt32BE(0), 0x89504e47, `${icon.src} is a PNG`);
    const [w, h] = icon.sizes.split('x').map(Number);
    assert.equal(buf.readUInt32BE(16), w, `${icon.src} width matches the manifest`);
    assert.equal(buf.readUInt32BE(20), h, `${icon.src} height matches the manifest`);
  }
});

test('the module tree has no stray files that nothing imports', () => {
  const appFiles = readdirSync(path.join(ROOT, 'web', 'js')).filter((f) => f.endsWith('.js'));
  const importGraph = appFiles.map((f) => read(`web/js/${f}`)).join('\n');
  for (const file of appFiles) {
    if (file === 'main.js') continue; // the entry point is imported by index.html
    assert.ok(importGraph.includes(`./${file}`), `web/js/${file} is never imported`);
  }
  const rulesetFiles = readdirSync(path.join(ROOT, 'engine', 'rulesets')).filter((f) => f.endsWith('.js'));
  const index = read('engine/rulesets/index.js');
  const family = read('engine/rulesets/wildfamily.js');
  for (const file of rulesetFiles) {
    if (file === 'index.js' || file === 'base.js' || file === 'common.js') continue;
    const referenced = index.includes(`./${file}`) || family.includes(`./${file}`);
    assert.ok(referenced, `engine/rulesets/${file} is not imported anywhere`);
  }
});
