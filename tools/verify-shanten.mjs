import { standardShanten } from '../engine/hand.js';
import { isSuited, rankOf, TILE_TYPES } from '../engine/tiles.js';
import { makeRng } from '../engine/rng.js';

// brute-force reference (the original DFS)
function slowShanten(countsIn, openMelds = 0) {
  let best = 8;
  const c = countsIn.slice();
  const memo = new Set();
  const dfs = (i, melds, partials, hasPair) => {
    if (i >= TILE_TYPES) {
      let m = melds + openMelds;
      let t = partials;
      if (m > 4) m = 4;
      if (m + t > 4) t = 4 - m;
      const sh = 8 - 2 * m - t - (hasPair ? 1 : 0);
      if (sh < best) best = sh;
      return;
    }
    const key = `${i}|${melds}|${partials}|${hasPair?1:0}|${c.slice(i).join('')}`;
    if (memo.has(key)) return; memo.add(key);
    if (c[i] === 0) { dfs(i + 1, melds, partials, hasPair); return; }
    if (c[i] >= 3) { c[i] -= 3; dfs(i, melds + 1, partials, hasPair); c[i] += 3; }
    if (isSuited(i) && rankOf(i) <= 7 && c[i+1] > 0 && c[i+2] > 0) {
      c[i]--; c[i+1]--; c[i+2]--; dfs(i, melds + 1, partials, hasPair); c[i]++; c[i+1]++; c[i+2]++;
    }
    if (c[i] >= 2) {
      if (!hasPair) { c[i] -= 2; dfs(i, melds, partials, true); c[i] += 2; }
      c[i] -= 2; dfs(i, melds, partials + 1, hasPair); c[i] += 2;
    }
    if (isSuited(i) && rankOf(i) <= 8 && c[i+1] > 0) { c[i]--; c[i+1]--; dfs(i, melds, partials + 1, hasPair); c[i]++; c[i+1]++; }
    if (isSuited(i) && rankOf(i) <= 7 && c[i+2] > 0) { c[i]--; c[i+2]--; dfs(i, melds, partials + 1, hasPair); c[i]++; c[i+2]++; }
    c[i]--; dfs(i, melds, partials, hasPair); c[i]++;
  };
  dfs(0, 0, 0, false);
  return best;
}

const rng = makeRng(12345);
let checked = 0, mismatches = 0;
for (let trial = 0; trial < 4000; trial++) {
  const counts = new Array(TILE_TYPES).fill(0);
  const size = trial % 3 === 0 ? 13 : (trial % 3 === 1 ? 10 : 7);
  let placed = 0, guard = 0;
  while (placed < size && guard++ < 200) {
    const t = rng.int(34);
    if (counts[t] < 4) { counts[t]++; placed++; }
  }
  for (const open of [0, 1, 2]) {
    if (open * 3 + placed > 14) continue;
    const fast = standardShanten(counts, open);
    const slow = slowShanten(counts, open);
    checked++;
    if (fast !== slow) { mismatches++; if (mismatches < 6) console.log('MISMATCH', counts.join(''), 'open', open, 'fast', fast, 'slow', slow); }
  }
}
console.log({ checked, mismatches });
