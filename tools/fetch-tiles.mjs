#!/usr/bin/env node
/**
 * Ultimate Mahjong — fetch the Wikimedia Commons tile illustrations.
 *
 * The "SVG Oblique illustrations of Mahjong tiles" set on Wikimedia Commons is
 * licensed CC BY-SA 4.0 (Cangjie6, after Jerry Crimson Mann), so it can be
 * bundled as long as the attribution travels with it. This script downloads the
 * files this game needs into web/assets/tiles/, writes the manifest the app
 * reads, and writes ATTRIBUTION.md next to them.
 *
 *   node tools/fetch-tiles.mjs [--force]
 *
 * The game ships without these files: the default tile faces are drawn in code
 * and the Unicode block is available as an alternative. This is the third
 * option ("Wikimedia illustrations" in the menu) and needs the network once.
 */

import { writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { COMMONS_TILE_MAP as MAP, COMMONS_FILES, commonsThumbUrl } from './tile-map.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'web', 'assets', 'tiles');

const UA = 'UltimateMahjong/1.0 (tile artwork fetch; local game)';
const force = process.argv.includes('--force');

const uniqueFiles = COMMONS_FILES;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The thumbnail host only renders certain widths (60, 120 and 500 work; 150-300
// are rejected with HTTP 400), so 500px is used for crisp tiles with 120px as
// the fallback.
const THUMB_WIDTHS = [500, 120];
const THUMB_WIDTH = THUMB_WIDTHS[0];

async function download(svgName) {
  // saved as <base>.png — a 240px PNG render of the Commons SVG, which is what
  // the Wikipedia articles themselves show, served from the thumbnail host
  const dest = path.join(OUT, svgName.replace(/\.svg$/, '.png'));
  if (!force && existsSync(dest) && statSync(dest).size > 200) return 'cached';
  const md5 = (s) => createHash('md5').update(s).digest('hex');
  const urls = [
    ...THUMB_WIDTHS.map((w) => commonsThumbUrl(svgName, md5, w)),
    `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(svgName)}`,
  ];
  for (let attempt = 1; attempt <= 6; attempt++) {
    const url = urls[(attempt - 1) % urls.length];
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA }, redirect: 'follow' });
      if (res.status === 429) {
        // Commons throttles bursts: back off hard and try again
        const wait = Math.min(60000, 12000 * attempt);
        process.stdout.write(`  … ${name} rate-limited, waiting ${wait / 1000}s\n`);
        await sleep(wait);
        throw new Error('HTTP 429');
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = Buffer.from(await res.arrayBuffer());
      const isPng = body.length > 8 && body.readUInt32BE(0) === 0x89504e47;
      const isSvg = body.toString('utf8', 0, 2000).includes('<svg');
      if (body.length < 200 || (!isPng && !isSvg)) throw new Error('not an image');
      writeFileSync(dest, body);
      return `${body.length}b`;
    } catch (err) {
      if (attempt === 6) return `FAILED (${err.message})`;
      if (err.message !== 'HTTP 429') await sleep(2500 * attempt);
    }
  }
  return 'FAILED';
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  console.log(`fetching ${uniqueFiles.length} thumbnails (${THUMB_WIDTH}px) into ${path.relative(ROOT, OUT)}`);

  const results = [];
  for (const name of uniqueFiles) {
    const status = await download(name);
    results.push([name, status]);
    process.stdout.write(status.startsWith('FAILED') ? `  ✖ ${name} ${status}\n` : `  · ${name} ${status}\n`);
    await sleep(700); // polite, but thumbnails are cheap to serve
  }

  const failed = results.filter(([, s]) => s.startsWith('FAILED'));

  // Only list the illustrations that are really here: a partial download must
  // still work, with the remaining tiles falling back to the drawn faces.
  const present = new Set(
    results
      .filter(([, status]) => !status.startsWith('FAILED'))
      .map(([name]) => name.replace(/\.svg$/, '')),
  );
  const files = {};
  for (const [type, base] of Object.entries(MAP)) {
    if (present.has(base)) files[type] = base;
  }

  writeFileSync(
    path.join(OUT, 'manifest.json'),
    `${JSON.stringify({
      source: 'Wikimedia Commons — Category:SVG Oblique illustrations of Mahjong tiles',
      license: 'CC BY-SA 4.0',
      attribution: 'Cangjie6 (remake), Jerry Crimson Mann (original), and other Commons contributors',
      note: 'Map of engine tile type → SVG file in this folder. Tiles missing here fall back to the drawn faces.',
      complete: Object.keys(files).length === Object.keys(MAP).length,
      files,
    }, null, 2)}\n`,
  );
  console.log(`manifest lists ${Object.keys(files).length} of ${Object.keys(MAP).length} tile types`);

  writeFileSync(
    path.join(OUT, 'ATTRIBUTION.md'),
    `# Tile artwork attribution

The SVG files in this folder are **not** part of the original Ultimate Mahjong
source. They are illustrations from Wikimedia Commons, used under
**CC BY-SA 4.0**.

- Source: [Category:SVG Oblique illustrations of Mahjong tiles](https://commons.wikimedia.org/wiki/Category:SVG_Oblique_illustrations_of_Mahjong_tiles)
- License: [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) (a copy: https://creativecommons.org/licenses/by-sa/4.0/legalcode)
- Authors: Cangjie6 (remake), Jerry Crimson Mann (original), and other Commons contributors
- Individual file pages: https://commons.wikimedia.org/wiki/File:<name>.svg

Under CC BY-SA 4.0 you may copy and redistribute these files, including
commercially, provided you give the attribution above, link to the license, and
indicate if changes were made. **The files are redistributed unmodified here.**
The share-alike condition applies to the files and any derivatives of them — not
to the rest of this application, which merely loads them.

The game does not require these files: the default tile faces are drawn in code
(\`web/js/tileart.js\`) and the Unicode mahjong block is the other alternative.
Run \`node tools/fetch-tiles.mjs\` to (re)download them.
`,
  );

  console.log(`\nmanifest + ATTRIBUTION.md written · ${results.length - failed.length}/${results.length} files ready`);
  if (failed.length) {
    console.log(`${failed.length} file(s) could not be fetched — re-run to retry (cached files are skipped)`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
