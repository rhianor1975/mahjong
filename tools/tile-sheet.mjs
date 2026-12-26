#!/usr/bin/env node
/**
 * Ultimate Mahjong — tile contact sheet.
 *
 * Renders every tile the engine can produce into one standalone SVG, using the
 * same `faceMarkup()` the browser uses, with the theme's CSS variables
 * resolved to concrete colours so the file stands alone.
 *
 *   node tools/tile-sheet.mjs [outfile]
 *
 * Feed the result to `sips -s format png` (macOS) to get a raster image, or
 * open it in any browser.
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { faceMarkup } from '../web/js/tileart.js';
import { codeOf, EXTRA_BONUS_FIRST, TOTAL_TYPES } from '../engine/tiles.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** The :root palette from web/css/app.css, resolved for a standalone file. */
export const PALETTE = {
  '--tile-accent-ink': '#1a1a1a',
  '--tile-accent-red': '#c0392b',
  '--tile-accent-green': '#1f7a4d',
  '--tile-accent-green-light': '#7ecfa4',
  '--tile-accent-blue': '#2f6fbf',
  '--tile-accent-gold': '#b8860b',
  '--tile-body': '#d9c9a3',
  '--tile-face': '#fbf7ec',
  '--tile-edge': '#b9a67c',
};

const TILE_W = 60;
const TILE_H = 84;
const COLS = 9;
const PAD = 10;
const LABEL_H = 14;

/** Resolve `var(--x)` references against the palette. */
function resolveVars(svg) {
  return svg.replace(/var\((--[a-z-]+)\)/g, (m, name) => PALETTE[name] ?? m);
}

/** One tile as a standalone <g> placed at (x, y). */
function tileGroup(type, x, y, code) {
  return `<g transform="translate(${x} ${y})">
    <rect class="tile-body" x="1" y="1" width="58" height="82" rx="7" fill="${PALETTE['--tile-body']}" stroke="${PALETTE['--tile-edge']}" stroke-width="1"/>
    <rect class="tile-face" x="4" y="3" width="52" height="78" rx="5" fill="${PALETTE['--tile-face']}"/>
    ${faceMarkup(type)}
    <text x="30" y="96" text-anchor="middle" font-size="11" font-family="system-ui, sans-serif" fill="#c9c3b4">${code}</text>
  </g>`;
}

/**
 * Build the contact sheet.
 * @param {Array<{type:number, code:string}>} entries
 */
export function buildSheet(entries) {
  const rows = Math.ceil(entries.length / COLS);
  const width = PAD * 2 + COLS * (TILE_W + PAD);
  const height = PAD * 2 + rows * (TILE_H + LABEL_H + PAD);

  const cells = entries.map((entry, i) => {
    const col = i % COLS;
    const row = Math.floor(i / COLS);
    const x = PAD + col * (TILE_W + PAD);
    const y = PAD + row * (TILE_H + LABEL_H + PAD);
    return tileGroup(entry.type, x, y, entry.code);
  }).join('\n  ');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#0c3a2c"/>
  ${cells}
</svg>
`;
  // the sheet carries the resolved colours already, but resolve once more so
  // any var() left inside faceMarkup is expanded too
  const resolved = resolveVars(svg);
  return {
    svg: resolved,
    width,
    height,
    cellWidth: TILE_W + PAD,
    cellHeight: TILE_H + LABEL_H + PAD,
    pad: PAD,
    cols: COLS,
  };
}

/** Every tile the engine can produce, in display order. */
export function allEntries() {
  const entries = [];
  // 34 normal tiles, the 8 classic flowers/seasons, one joker, then the
  // regional bonus quartets
  for (let t = 0; t < 34; t++) entries.push({ type: t, code: codeOf(t) });
  for (let t = 34; t < 42; t++) entries.push({ type: t, code: codeOf(t) });
  entries.push({ type: 42, code: 'J' });
  for (let t = EXTRA_BONUS_FIRST; t < TOTAL_TYPES; t++) entries.push({ type: t, code: codeOf(t) });
  return entries;
}

const invokedDirectly = process.argv[1]
  && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  const out = process.argv[2] ?? path.join(__dirname, 'out', 'tile-sheet.svg');
  mkdirSync(path.dirname(out), { recursive: true });
  const sheet = buildSheet(allEntries());
  writeFileSync(out, sheet.svg);
  console.log(`wrote ${out} (${sheet.width}×${sheet.height}, ${allEntries().length} tiles)`);
}
