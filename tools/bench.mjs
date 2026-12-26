import { toCounts, parseHand } from '../engine/tiles.js';
import { shanten, standardShanten } from '../engine/hand.js';
const hands = [
  '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p',
  '1m 3m 5m 7m 9m 2p 4p 6p 8p 1s 3s 5s E',
  '1m 1m 2m 2m 3m 3m 4m 4m 5m 5m 6m 6m 7m',
  '1m 1m 1m 2m 3m 4m 5m 6m 7m 8m 9m 9m 9m',
];
for (const h of hands) {
  const c = toCounts(parseHand(h));
  const t0 = performance.now();
  let r;
  for (let i = 0; i < 20; i++) r = standardShanten(c);
  const t1 = performance.now();
  console.log(`${h.slice(0,30).padEnd(32)} shanten=${r}  ${((t1-t0)/20).toFixed(2)} ms/call`);
}
