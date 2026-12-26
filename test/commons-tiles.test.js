/**
 * The Wikimedia Commons tile illustrations (optional assets).
 *
 * The game must work without them — the drawn faces are the default — so these
 * tests check two things separately:
 *   1. the mapping from tile type to Commons file is complete and consistent
 *      with the naming scheme of that category, and
 *   2. when the files have been fetched, every mapped file really is there and
 *      the attribution/licence note travels with them.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, statSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { TOTAL_TYPES } from '../engine/tiles.js';
import { COMMONS_TILE_MAP as MAP } from '../tools/tile-map.mjs';
import { setTileArtMode, setCommonsManifest, tileSVG, commonsAvailable, commonsCount } from '../web/js/tileart.js';
import { installDom } from './helpers/minidom.js';

installDom();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const TILES = path.join(ROOT, 'web', 'assets', 'tiles');

test('every tile type has a Wikimedia illustration mapped', () => {
  for (let t = 0; t < TOTAL_TYPES; t++) {
    assert.ok(MAP[t], `tile type ${t} has no illustration mapped`);
    assert.match(MAP[t], /^MJ[a-z]+\d*-?$/, `type ${t} maps to a Commons file name`);
  }

  // the naming scheme of the category, as documented on Commons:
  //   MJw = 萬 (characters), MJs = 索 (bamboo), MJt = 筒 (dots)
  //   MJf = 風 (winds), MJd = dragons, MJh = 花 (seasons/flowers/arts/professions)
  //   MJe/MJq = Vietnamese emperors/empresses, MJat = animals, MJcl = faces
  for (let r = 1; r <= 9; r++) {
    assert.equal(MAP[r - 1], `MJw${r}-`, `character ${r}`);
    assert.equal(MAP[9 + r - 1], `MJs${r}-`, `bamboo ${r}`);
    assert.equal(MAP[18 + r - 1], `MJt${r}-`, `dot ${r}`);
  }
  assert.equal(MAP[27], 'MJf1-', 'East is the first wind file');
  assert.equal(MAP[33], 'MJd1-', 'the red dragon is MJd1 (its Commons description says 中)');
  assert.equal(MAP[32], 'MJd2-', 'green dragon 發');
  assert.equal(MAP[31], 'MJd3-', 'white dragon 白');
  assert.equal(MAP[38], 'MJh1-', 'spring is the first bonus file');
  assert.equal(MAP[34], 'MJh5-', 'the plum blossom is MJh5');
  assert.equal(MAP[50], 'MJh9-', 'the Four Arts start at MJh9');
  assert.equal(MAP[54], 'MJh13-', 'the Four Professions start at MJh13');
  assert.equal(MAP[70], 'MJcl1-', 'face tiles');

  // jokers share one illustration, the Vietnamese sets use their own files
  assert.equal(new Set([MAP[42], MAP[43], MAP[49]]).size, 1, 'all jokers share one illustration');
  assert.equal(MAP[58], 'MJe1-', 'Vietnamese emperors');
  assert.equal(MAP[62], 'MJq1-', 'Vietnamese empresses');
  assert.equal(MAP[66], 'MJat1-', 'animals');
});

test('the asset folder carries the licence and attribution', () => {
  const attribution = path.join(TILES, 'ATTRIBUTION.md');
  if (!existsSync(attribution)) {
    // assets not fetched — that is fine, the game does not ship them
    return;
  }
  const text = readFileSync(attribution, 'utf8');
  assert.match(text, /CC BY-SA 4\.0/, 'the licence is named');
  assert.match(text, /creativecommons\.org\/licenses\/by-sa\/4\.0/, 'the licence is linked');
  assert.match(text, /Cangjie6/, 'the remaker is credited');
  assert.match(text, /Jerry Crimson Mann/, 'the original author is credited');
  assert.match(text, /commons\.wikimedia\.org\/wiki\/Category:/, 'the source category is cited');
  assert.match(text, /unmodified/i, 'derivative status is stated');
});

test('when the illustrations were fetched, every mapped file exists and is an image', () => {
  const manifestPath = path.join(TILES, 'manifest.json');
  if (!existsSync(manifestPath)) return; // assets not fetched

  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.license, 'CC BY-SA 4.0', 'the manifest records the licence');
  assert.ok(manifest.attribution?.length > 10, 'and the attribution');

  // every file the manifest promises must be there and be an SVG; a partial
  // download is allowed, the rest of the tiles fall back to the drawn faces
  const files = new Set(Object.values(manifest.files));
  for (const name of files) {
    // the thumbnails are PNG renders of the Commons SVGs
    const file = path.join(TILES, `${name}.png`);
    assert.ok(existsSync(file), `manifest references a missing file: ${name}.png`);
    const buf = readFileSync(file);
    assert.ok(buf.length > 500, `${name}.png is not empty`);
    assert.equal(buf.readUInt32BE(0), 0x89504e47, `${name}.png is a PNG`);
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    assert.ok(w >= 60 && h >= 60, `${name}.png is at least 60px tall (${w}×${h})`);
  }
  assert.ok(Object.keys(manifest.files).length > 0, 'the manifest maps at least one tile');
  if (manifest.complete) {
    assert.equal(Object.keys(manifest.files).length, 72, 'a complete set maps all 72 tile types');
  }
});

test('the commons art mode renders an image element and falls back when absent', () => {
  setTileArtMode('commons');

  // without a manifest the drawn face is used
  setCommonsManifest(null);
  const fallback = tileSVG(0);
  assert.ok(fallback.includes('<svg'), 'no manifest: falls back to the drawn tile');

  // with a manifest the illustration is used
  setCommonsManifest({ 0: 'MJw1-', 22: 'MJt5-', 70: 'MJcl1-' });
  assert.equal(commonsAvailable(), true);
  assert.equal(commonsCount(), 3);
  const illustrated = tileSVG(0);
  assert.ok(illustrated.includes('<img'), 'renders an image');
  assert.ok(illustrated.includes('assets/tiles/MJw1-.png'), 'pointing at the right file');
  assert.ok(illustrated.includes('alt="1 Character"'), 'with a descriptive alt text');
  assert.ok(illustrated.includes('tile-illustration'), 'and the styling hook');

  // a type with no illustration still falls back to the drawn face
  const unmapped = tileSVG(60);
  assert.ok(unmapped.includes('<svg'), 'unmapped types keep the drawn face');

  setTileArtMode('svg');
  setCommonsManifest(null);
  assert.equal(commonsAvailable(), false);
});
