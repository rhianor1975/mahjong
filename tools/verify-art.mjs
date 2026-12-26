#!/usr/bin/env node
/**
 * Ultimate Mahjong — objective check of the rendered tile art.
 *
 * The tile faces are generated SVG, so "does it look right?" is normally an
 * eyeball question. This tool answers it mechanically: it rasterises the
 * contact sheet (via `sips -s format png`, macOS) and checks that every tile
 * cell contains the right accent colour — dots are blue, bamboo green,
 * characters ink+red, the red dragon red, the white dragon blue, jokers gold,
 * and nothing is blank.
 *
 *   node tools/tile-sheet.mjs tools/out/tile-sheet.svg
 *   sips -s format png tools/out/tile-sheet.svg --out tools/out/tile-sheet.png
 *   node tools/verify-art.mjs tools/out/tile-sheet.png
 */

import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { allEntries, buildSheet, PALETTE } from './tile-sheet.mjs';

/* ------------------------------------------------------------------ *
 * Minimal PNG decoder (8-bit, non-interlaced — what sips writes)
 * ------------------------------------------------------------------ */

export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  const idat = [];
  while (pos < buf.length) {
    const length = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      bitDepth = body[8];
      colorType = body[9];
    } else if (type === 'IDAT') {
      idat.push(body);
    } else if (type === 'IEND') break;
    pos += 12 + length;
  }
  if (bitDepth !== 8) throw new Error(`unsupported bit depth ${bitDepth}`);
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error(`unsupported colour type ${colorType}`);

  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(height * stride);
  let prev = Buffer.alloc(stride);
  let p = 0;

  for (let y = 0; y < height; y++) {
    const filter = raw[p++];
    const line = Buffer.from(raw.subarray(p, p + stride));
    p += stride;
    const bpp = channels;

    if (filter === 1) {
      for (let i = bpp; i < stride; i++) line[i] = (line[i] + line[i - bpp]) & 255;
    } else if (filter === 2) {
      for (let i = 0; i < stride; i++) line[i] = (line[i] + prev[i]) & 255;
    } else if (filter === 3) {
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? line[i - bpp] : 0;
        line[i] = (line[i] + ((a + prev[i]) >> 1)) & 255;
      }
    } else if (filter === 4) {
      for (let i = 0; i < stride; i++) {
        const a = i >= bpp ? line[i - bpp] : 0;
        const b = prev[i];
        const c = i >= bpp ? prev[i - bpp] : 0;
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        const pr = pa <= pb && pa <= pc ? a : (pb <= pc ? b : c);
        line[i] = (line[i] + pr) & 255;
      }
    }
    line.copy(out, y * stride);
    prev = line;
  }
  return { width, height, channels, data: out };
}

/* ------------------------------------------------------------------ *
 * Colour probing
 * ------------------------------------------------------------------ */

function hexToRgb(hex) {
  return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
}

const RGB = Object.fromEntries(Object.entries(PALETTE).map(([k, v]) => [k, hexToRgb(v)]));

/**
 * Count neutral (achromatic) dark pixels — i.e. drawn ink.
 * Exact-colour matching undercounts thin glyphs: antialiasing blends the ink
 * toward the tile face, so "一" (one horizontal bar) yields only a handful of
 * pure-ink pixels while still being crisply drawn.
 */
function countInk(img, x0, y0, w, h) {
  let n = 0;
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      const i = (y * img.width + x) * img.channels;
      const r = img.data[i];
      const g = img.data[i + 1];
      const b = img.data[i + 2];
      const neutral = Math.abs(r - g) < 26 && Math.abs(g - b) < 26;
      const lum = r * 0.299 + g * 0.587 + b * 0.114;
      if (neutral && lum < 170) n++;
    }
  }
  return n;
}

/** Count pixels in a rectangle that are within `tol` of `rgb`. */
function countColor(img, x0, y0, w, h, rgb, tol = 26) {
  let n = 0;
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      const i = (y * img.width + x) * img.channels;
      const r = img.data[i];
      const g = img.data[i + 1];
      const b = img.data[i + 2];
      if (Math.abs(r - rgb[0]) <= tol && Math.abs(g - rgb[1]) <= tol && Math.abs(b - rgb[2]) <= tol) n++;
    }
  }
  return n;
}

/** What each tile type must show. */
export function expectedFor(type) {
  if (type <= 8) return { ink: true, red: true, name: 'character 萬' };
  if (type <= 17) return { green: true, name: 'bamboo 條' };
  if (type <= 26) return { blue: true, name: 'dot 筒' };
  if (type <= 30) return { ink: true, name: 'wind 風' };
  if (type === 31) return { blue: true, name: 'white dragon 白' };
  if (type === 32) return { green: true, name: 'green dragon 發' };
  if (type === 33) return { red: true, name: 'red dragon 中' };
  if (type <= 37) return { red: true, name: 'flower 花' };
  if (type <= 41) return { blue: true, name: 'season 季' };
  if (type <= 49) return { gold: true, name: 'joker 百搭' };
  if (type <= 57) return { green: true, name: 'regional quartet 藝/業' };
  if (type <= 61) return { red: true, name: 'emperor 帝' };
  if (type <= 65) return { blue: true, name: 'empress 后' };
  if (type <= 69) return { gold: true, name: 'animal 動物' };
  if (type <= 71) return { ink: true, name: 'face 人頭' };
  return { gold: true, name: 'joker 百搭' };
}

const KEY_TO_RGB = { ink: RGB['--tile-accent-ink'], red: RGB['--tile-accent-red'], green: RGB['--tile-accent-green'], blue: RGB['--tile-accent-blue'], gold: RGB['--tile-accent-gold'] };

/** Check a rasterised sheet; returns { failures, cells }. */
export function verifySheet(img) {
  const entries = allEntries();
  const sheet = buildSheet(entries);
  const failures = [];
  const cells = [];

  entries.forEach((entry, i) => {
    const col = i % sheet.cols;
    const row = Math.floor(i / sheet.cols);
    const x = sheet.pad + col * sheet.cellWidth;
    const y = sheet.pad + row * sheet.cellHeight;
    const w = 60;
    const h = 84;

    const ink = countInk(img, x, y, w, h);
    const red = countColor(img, x, y, w, h, KEY_TO_RGB.red);
    const green = countColor(img, x, y, w, h, KEY_TO_RGB.green);
    const blue = countColor(img, x, y, w, h, KEY_TO_RGB.blue);
    const gold = countColor(img, x, y, w, h, KEY_TO_RGB.gold);
    const face = countColor(img, x, y, w, h, RGB['--tile-face']);

    const expect = expectedFor(entry.type);
    const stats = { ink, red, green, blue, gold, face };
    cells.push({ code: entry.code, type: entry.type, expect: expect.name, ...stats });

    if (face < 200) failures.push(`${entry.code}: tile face missing (only ${face} face pixels)`);
    const total = ink + red + green + blue + gold;
    // "一" is a single bar, so the floor has to allow for it
    if (total < 25) failures.push(`${entry.code}: no artwork drawn (${total} ink+accent pixels)`);

    for (const key of ['ink', 'red', 'green', 'blue', 'gold']) {
      const floor = key === 'ink' ? 25 : 12;
      if (expect[key] && stats[key] < floor) {
        failures.push(`${entry.code} (${expect.name}): expected ${key} artwork, found ${stats[key]} pixels`);
      }
    }
  });

  return { failures, cells };
}

/* ------------------------------------------------------------------ */

const invokedDirectly = process.argv[1]
  && process.argv[1].endsWith('verify-art.mjs');

if (invokedDirectly) {
  const file = process.argv[2] ?? 'tools/out/tile-sheet.png';
  const img = decodePng(readFileSync(file));
  const { failures, cells } = verifySheet(img);

  console.log(`sheet: ${file} — ${img.width}×${img.height}, ${img.channels} channels`);
  console.log('code  type  ink  red  green blue gold  face');
  for (const c of cells) {
    console.log(
      `${c.code.padEnd(5)} ${String(c.type).padStart(4)} ${String(c.ink).padStart(5)} ${String(c.red).padStart(4)} `
      + `${String(c.green).padStart(5)} ${String(c.blue).padStart(4)} ${String(c.gold).padStart(4)} ${String(c.face).padStart(5)}`,
    );
  }
  console.log('');
  if (failures.length) {
    console.log(`${failures.length} problem(s):`);
    for (const f of failures) console.log('  ✖ ' + f);
    process.exit(1);
  }
  console.log(`✔ all ${cells.length} tiles render with the expected artwork and colours`);
}
