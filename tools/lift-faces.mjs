// Lifts the painted artwork off the Wikimedia tile pictures (CC BY-SA 4.0, see
// web/assets/tiles/ATTRIBUTION.md) as transparent PNGs. Changed: cropped, background removed.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
const src = 'web/assets/tiles/', files = JSON.parse(readFileSync(src + 'manifest.json')).files;
const X = 40, Y = 126, W = 342, H = 444;
const read = (f) => execFileSync('magick', [src + f + '.png', '-crop', `${W}x${H}+${X}+${Y}`, '+repage', '-depth', '8', 'rgba:-'], { maxBuffer: 1e8 });
// the blank face colour of each row, read off the left margin of a tile whose art never reaches it
const blank = read(files[10]);
for (const [t, f] of Object.entries(files)) {
  const b = read(f);
  for (let y = 0; y < H; y++) {
    const k = (y * W + 40) * 4, bg = [blank[k], blank[k + 1], blank[k + 2]];
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      let a = 0; for (let c = 0; c < 3; c++) a = Math.max(a, (bg[c] - b[i + c]) / bg[c]);
      a = Math.min(1, Math.max(0, (a - 0.06) / 0.62));
      if (a > 0) for (let c = 0; c < 3; c++) b[i + c] = Math.max(0, Math.min(255, (b[i + c] - (1 - a) * bg[c]) / a));
      if (Math.min(x, W - 1 - x) + Math.min(y, H - 1 - y) < 26 || y < 3 || y > H - 4) a = 0;
      b[i + 3] = Math.round(a * 255);
    }
  }
  execFileSync('magick', ['-size', `${W}x${H}`, '-depth', '8', 'rgba:-', '-resize', '50%', `web/assets/tiles/faces/${t}.png`], { input: b });
}
