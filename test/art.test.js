/**
 * Visual-regression cover for the procedural tile art.
 *
 * The faces are generated SVG, so the structural checks here run everywhere.
 * Where a rasteriser is available (macOS `sips`) the sheet is also rasterised
 * and every tile is checked for the right artwork and colour — that is what
 * catches a tile that renders blank or in the wrong palette.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { allEntries, buildSheet, PALETTE } from '../tools/tile-sheet.mjs';
import { faceMarkup, tileSVG } from '../web/js/tileart.js';

const hasSips = (() => {
  try {
    execFileSync('sips', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

test('every tile face is valid, non-empty SVG with its own artwork', () => {
  for (let t = 0; t < 42; t++) {
    const markup = faceMarkup(t);
    assert.ok(markup.length > 20, `tile ${t} has artwork`);
    // no unresolved template artefacts, and balanced tags
    assert.ok(!markup.includes('undefined'), `tile ${t} has no undefined values`);
    assert.ok(!markup.includes('NaN'), `tile ${t} has no NaN coordinates`);

    const svg = tileSVG(t);
    assert.match(svg, /^<svg [^>]*viewBox="0 0 60 84"/, `tile ${t} uses the 60×84 tile box`);
    const opens = (svg.match(/<(text|circle|rect)\b/g) ?? []).length;
    const closes = (svg.match(/<\/text>|\/>/g) ?? []).length;
    assert.ok(opens > 0 && closes >= opens, `tile ${t} tags are closed (${opens} open / ${closes} closed)`);
  }
  for (let t = 42; t < 50; t++) {
    assert.ok(faceMarkup(t).includes('JOKER'), `joker ${t}`);
  }
});

test('the contact sheet lays out one cell per tile', () => {
  const entries = allEntries();
  assert.equal(entries.length, 65, '34 normal + 8 bonus + 1 joker + 22 regional bonus');
  const sheet = buildSheet(entries);
  assert.match(sheet.svg, /^<svg [^>]*width="\d+" height="\d+"/);
  // every palette variable is resolved to a concrete colour
  assert.ok(!/var\(/.test(sheet.svg), 'no unresolved CSS variables in the sheet');
  for (const hex of Object.values(PALETTE)) {
    if (hex === '#b9a67c') continue; // tile edge, used as a stroke attribute
    assert.ok(sheet.svg.includes(hex), `palette colour ${hex} appears in the sheet`);
  }
  // one label per tile
  for (const entry of entries) {
    assert.ok(sheet.svg.includes(`>${entry.code}<`), `label for ${entry.code}`);
  }
});

test('the rasterised sheet shows the right artwork on every tile', { skip: !hasSips ? 'sips (macOS) not available' : false }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'mahjong-art-'));
  const svgPath = path.join(dir, 'sheet.svg');
  const pngPath = path.join(dir, 'sheet.png');
  writeFileSync(svgPath, buildSheet(allEntries()).svg);

  execFileSync('sips', ['-s', 'format', 'png', svgPath, '--out', pngPath], { stdio: 'ignore' });
  assert.ok(existsSync(pngPath), 'the sheet rasterised');

  // imported lazily so the PNG decoder only loads when a rasteriser exists
  const { decodePng, verifySheet } = await import('../tools/verify-art.mjs');
  const img = decodePng(readFileSync(pngPath));
  const sheet = buildSheet(allEntries());
  assert.equal(img.width, sheet.width, 'sheet width matches the layout');
  assert.equal(img.height, sheet.height, 'sheet height matches the layout');

  const { failures, cells } = verifySheet(img);
  assert.equal(cells.length, 65);
  assert.deepEqual(failures, [], `artwork problems: ${failures.join(' | ')}`);

  // spot-check the signature tiles
  const byCode = Object.fromEntries(cells.map((c) => [c.code, c]));
  assert.ok(byCode['5p'].blue > 100, 'dots draw in blue');
  assert.ok(byCode['5s'].green > 100, 'bamboo draws in green');
  assert.ok(byCode['5m'].red > 50 && byCode['5m'].ink > 50, 'characters draw 萬 in red and the numeral in ink');
  assert.ok(byCode['C'].red > 50, 'red dragon is red');
  assert.ok(byCode['F'].green > 50, 'green dragon is green');
  assert.ok(byCode['P'].blue > 50, 'white dragon is blue');
  assert.ok(byCode['J'].gold > 50, 'joker is gold');
  // the one-bar numeral is thin but present
  assert.ok(byCode['1m'].ink > 25, '1m draws its single-stroke numeral');
});
