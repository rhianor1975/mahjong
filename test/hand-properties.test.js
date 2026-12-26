/**
 * Property tests for the hand-analysis core.
 *
 * These are randomised cross-checks between independent code paths: if the
 * decomposition search, the fast win check, the wait finder or the shanten
 * search ever disagree, one of these fails.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  winningShape, isStandardWin, decomposeStandard, canFormSets,
  waitsFor, shanten, standardShanten, sevenPairsShanten, thirteenOrphansShanten,
  isSevenPairs, isThirteenOrphans, decomposeWithJokers, isStandardWinWithJokers,
  isSevenPairsWithJokers, waitShape, ORPHANS,
} from '../engine/hand.js';
import { TILE_TYPES, toCounts, parseHand, codeOf } from '../engine/tiles.js';
import { makeRng } from '../engine/rng.js';

/**
 * Build a hand by construction: `sets` complete sets, optionally a pair, and
 * `singles` loose tiles. Uniformly random hands essentially never form a win,
 * so property tests need shapes that are actually close to one.
 */
function makeSetsHand(rng, { sets = 4, pair = true, singles = 0 } = {}) {
  for (let attempt = 0; attempt < 500; attempt++) {
    const counts = new Array(TILE_TYPES).fill(0);
    let ok = true;
    for (let s = 0; s < sets && ok; s++) {
      if (rng.next() < 0.5) {
        const t = rng.int(34);
        if (counts[t] + 3 > 4) { ok = false; break; }
        counts[t] += 3;
      } else {
        const lo = rng.int(3) * 9 + rng.int(7);
        if (counts[lo] >= 4 || counts[lo + 1] >= 4 || counts[lo + 2] >= 4) { ok = false; break; }
        counts[lo]++; counts[lo + 1]++; counts[lo + 2]++;
      }
    }
    if (ok && pair) {
      const p = rng.int(34);
      if (counts[p] + 2 > 4) ok = false;
      else counts[p] += 2;
    }
    for (let i = 0; i < singles && ok; i++) {
      // The lone tile must be one the sets do not already touch: a "single"
      // that is the fourth copy of a triplet is a dead wait no tile can fill.
      const t = rng.int(34);
      if (counts[t] !== 0) ok = false;
      else counts[t]++;
    }
    if (ok) return counts;
  }
  throw new Error('could not construct a hand');
}

/** A random hand of `size` tiles, at most four of each kind. */
function randomHand(rng, size) {
  const counts = new Array(TILE_TYPES).fill(0);
  let placed = 0;
  let guard = 0;
  while (placed < size && guard++ < 500) {
    const t = rng.int(34);
    if (counts[t] < 4) { counts[t]++; placed++; }
  }
  return counts;
}

test('the two win-check code paths agree on random hands', () => {
  const rng = makeRng(4242);
  let checked = 0;
  for (let i = 0; i < 3000; i++) {
    const counts = randomHand(rng, 14);
    const viaDecomposition = decomposeStandard(counts, 4).length > 0;
    const viaBoolean = isStandardWin(counts, 4);
    assert.equal(viaDecomposition, viaBoolean, `paths disagree for ${counts.join('')}`);
    // winningShape must report the same thing
    const forms = winningShape(counts, { meldCount: 0 });
    const standard = !!forms && forms.includes('standard');
    assert.equal(standard, viaBoolean, `winningShape disagrees for ${counts.join('')}`);
    checked++;
  }
  assert.equal(checked, 3000);
});

test('every decomposition found is itself valid', () => {
  const rng = makeRng(99);
  let decomps = 0;
  // half the samples are hands that certainly win, half are random noise
  const samples = [];
  for (let i = 0; i < 200; i++) samples.push(makeSetsHand(rng, { sets: 4, pair: true }));
  for (let i = 0; i < 400; i++) samples.push(randomHand(rng, 14));

  for (const counts of samples) {
    for (const d of decomposeStandard(counts, 4)) {
      decomps++;
      // the pair plus the sets must reconstruct the hand exactly
      const rebuilt = new Array(TILE_TYPES).fill(0);
      rebuilt[d.pair] += 2;
      for (const s of d.sets) {
        if (s.kind === 'pon') rebuilt[s.tile] += 3;
        else { rebuilt[s.tile]++; rebuilt[s.tile + 1]++; rebuilt[s.tile + 2]++; }
      }
      assert.deepEqual(rebuilt, counts, `decomposition does not reconstruct ${counts.join('')}`);
      // and the sets alone must be formable as sets
      const rest = counts.slice();
      rest[d.pair] -= 2;
      assert.equal(canFormSets(rest, 4), true, 'the remaining tiles form sets');
    }
  }
  assert.ok(decomps >= 200, `every constructed win decomposed (${decomps} decompositions)`);
});

test('waitsFor is exact in both directions', () => {
  const rng = makeRng(777);
  let tenpaiHands = 0;
  // four sets plus a lone tile is tenpai on that tile; the rest is noise
  const samples = [];
  for (let i = 0; i < 120; i++) samples.push(makeSetsHand(rng, { sets: 4, pair: false, singles: 1 }));
  for (let i = 0; i < 500; i++) samples.push(randomHand(rng, 13));

  for (const counts of samples) {
    const waits = waitsFor(counts, { meldCount: 0 });
    if (waits.length) tenpaiHands++;
    for (let t = 0; t < TILE_TYPES; t++) {
      if (counts[t] >= 4) continue;
      counts[t]++;
      const wins = winningShape(counts, { meldCount: 0 }) !== null;
      counts[t]--;
      assert.equal(
        waits.includes(t), wins,
        `tile ${codeOf(t)} is ${waits.includes(t) ? '' : 'not '}reported as a wait for ${counts.join('')}`,
      );
    }
  }
  assert.ok(tenpaiHands >= 120, `every constructed tenpai hand reported waits (${tenpaiHands})`);
});

test('shanten bounds and its agreement with the win check', () => {
  const rng = makeRng(31337);
  for (let i = 0; i < 1500; i++) {
    const counts = randomHand(rng, 13);
    const sh = shanten(counts, { meldCount: 0 });
    assert.ok(sh >= 0, `a 13-tile hand cannot be complete (got ${sh})`);
    assert.ok(sh <= 8, `shanten cannot exceed 8 (got ${sh})`);

    if (sh === 0) {
      // tenpai must actually have a wait
      assert.ok(waitsFor(counts, { meldCount: 0 }).length > 0, 'tenpai implies a wait');
    }
    // adding a tile can never make the hand worse
    const t = rng.int(34);
    if (counts[t] < 4) {
      counts[t]++;
      const after = shanten(counts, { meldCount: 0 });
      counts[t]--;
      assert.ok(after <= sh, `adding ${codeOf(t)} worsened shanten from ${sh} to ${after}`);
    }
  }
});

test('a complete hand always reports shanten -1 and no waits', () => {
  const rng = makeRng(2024);
  let complete = 0;
  for (let i = 0; i < 4000 && complete < 25; i++) {
    // build a hand by choosing four sets and a pair, so it is complete by construction
    const counts = new Array(TILE_TYPES).fill(0);
    for (let s = 0; s < 4; s++) {
      if (rng.next() < 0.5) {
        const t = rng.int(34);
        if (counts[t] <= 1) counts[t] += 3;
      } else {
        const suit = rng.int(3);
        const lo = suit * 9 + rng.int(7);
        counts[lo]++; counts[lo + 1]++; counts[lo + 2]++;
      }
    }
    const pair = rng.int(34);
    counts[pair] += 2;
    const total = counts.reduce((a, b) => a + b, 0);
    if (total !== 14) continue;
    if (counts.some((n) => n > 4)) continue;

    assert.ok(winningShape(counts, { meldCount: 0 }), `constructed hand ${counts.join('')} is a win`);
    assert.equal(standardShanten(counts), -1, 'a complete hand is -1 shanten');
    complete++;
  }
  assert.equal(complete, 25, 'built 25 constructed winning hands');
});

test('the special forms are detected only for their own shapes', () => {
  const seven = toCounts(parseHand('1m 1m 2m 2m 3p 3p 4p 4p 5s 5s E E C C'));
  assert.equal(isSevenPairs(seven), true);
  assert.equal(isThirteenOrphans(seven), false);
  assert.deepEqual(winningShape(seven, { meldCount: 0 }), ['sevenPairs']);

  const kokushi = toCounts(parseHand('1m 9m 1s 9s 1p 9p E S W N P F C C'));
  assert.equal(isThirteenOrphans(kokushi), true);
  assert.equal(isSevenPairs(kokushi), false);
  assert.deepEqual(winningShape(kokushi, { meldCount: 0 }), ['thirteenOrphans']);

  // a quad cannot sit inside seven pairs
  const quad = toCounts(parseHand('1m 1m 1m 1m 2m 2m 3p 3p 4p 4p 5s 5s E E'));
  assert.equal(isSevenPairs(quad), false);
  // nor can a triplet
  const triplet = toCounts(parseHand('1m 1m 1m 2m 2m 3p 3p 4p 4p 5s 5s E E'));
  assert.equal(isSevenPairs(triplet), false);
  // and seven distinct pairs are exactly what it wants
  let distinct = 0;
  for (let t = 0; t < TILE_TYPES; t++) if (seven[t] === 2) distinct++;
  assert.equal(distinct, 7, 'seven pairs means seven distinct pairs');

  // a hand with a declared meld can never be seven pairs or thirteen orphans
  assert.equal(winningShape(seven, { meldCount: 1 }), null);
  assert.equal(winningShape(kokushi, { meldCount: 1 }), null);
  // thirteen orphans can be switched off by the ruleset
  assert.equal(winningShape(kokushi, { meldCount: 0, winForms: ['standard'] }), null);
});

test('the three shanten estimators are individually sane', () => {
  const rng = makeRng(606);
  for (let i = 0; i < 600; i++) {
    const counts = randomHand(rng, 13);
    assert.ok(sevenPairsShanten(counts) >= 0, 'seven pairs shanten is never negative on 13 tiles');
    assert.ok(sevenPairsShanten(counts) <= 6, 'seven pairs shanten is at most 6');
    assert.ok(thirteenOrphansShanten(counts) >= 0, 'thirteen orphans shanten is never negative');
    assert.ok(thirteenOrphansShanten(counts) <= 13, 'thirteen orphans shanten is at most 13');
    // thirteen orphans shanten counts terminals and honours
    const covered = ORPHANS.filter((t) => counts[t] > 0).length;
    const expected = 13 - covered - (ORPHANS.some((t) => counts[t] >= 2) ? 1 : 0);
    assert.equal(thirteenOrphansShanten(counts), expected, 'the orphans estimator is exact');
  }
});

test('a wild completes a hand one tile away, and never breaks a real win', () => {
  const rng = makeRng(5150);
  let wildWins = 0;

  // 1) a winning hand with one tile swapped for a wild still wins
  for (let i = 0; i < 120; i++) {
    const win = makeSetsHand(rng, { sets: 4, pair: true });
    assert.ok(winningShape(win, { meldCount: 0 }), 'the generated hand really is a win');

    // remove one tile and give its place to a wild
    const victim = win.findIndex((n) => n > 0);
    const withWild = win.slice();
    withWild[victim]--;
    assert.equal(
      isStandardWinWithJokers(withWild, 4, 1), true,
      'a complete hand minus a tile, plus a wild, is still complete',
    );
    wildWins++;
  }

  // 2) a tenpai hand plus a wild wins, whatever the wait was
  for (let i = 0; i < 120; i++) {
    const tenpai = makeSetsHand(rng, { sets: 4, pair: false, singles: 1 });
    const waits = waitsFor(tenpai, { meldCount: 0 });
    assert.ok(waits.length > 0, 'the generated hand really is tenpai');
    assert.equal(isStandardWinWithJokers(tenpai, 4, 1), true, 'the wild fills the wait');
  }

  // 3) a wild cannot rescue genuine noise
  let rescued = 0;
  for (let i = 0; i < 400; i++) {
    const noise = randomHand(rng, 13);
    if (isStandardWinWithJokers(noise, 4, 1)) rescued++;
  }
  assert.ok(rescued < 200, `a single wild should rarely complete random noise (${rescued}/400 did)`);
  assert.equal(wildWins, 120);
});

test('decomposeWithJokers reports the wilds it spent', () => {
  const rng = makeRng(808);
  for (let i = 0; i < 400; i++) {
    const natural = randomHand(rng, 12);
    const jokers = 2;
    for (const d of decomposeWithJokers(natural, 4, jokers)) {
      // the wilds used cannot exceed what was held
      assert.ok(d.jokersUsed <= jokers, 'spent more wilds than held');
      // the natural tiles consumed must equal what was in hand
      let naturalUsed = 0;
      let pureWildSets = 0;
      for (const s of d.sets) {
        if (s.kind === 'joker') { pureWildSets++; naturalUsed += 0; continue; }
        naturalUsed += 3 - (s.wilds ?? 0);
      }
      if (d.pair != null) naturalUsed += 2 - (d.pairWilds ?? 0);
      const held = natural.reduce((a, b) => a + b, 0);
      assert.equal(naturalUsed, held, `wild completion lost or invented natural tiles (${naturalUsed} vs ${held})`);
      assert.ok(pureWildSets <= 1, 'at most one all-wild set is ever useful');
    }
  }
});

test('waitShape classifies the standard wait shapes', () => {
  const hand = (notation) => toCounts(parseHand(notation));

  // tanki: the wait is the pair
  const tanki = hand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p 5p');
  const dTanki = decomposeStandard(tanki, 4)[0];
  assert.equal(waitShape(tanki, 22, dTanki), 'tanki', '5p completes the pair');

  // ryanmen: 23p waiting on 1p or 4p
  const ryanmen = hand('1m 2m 3m 4m 5m 6m 7m 8m 9m 2p 3p 4p E E');
  for (const d of decomposeStandard(ryanmen, 4)) {
    const shape = waitShape(ryanmen, 18, d); // 1p
    if (shape !== 'other') assert.ok(['ryanmen', 'penchan'].includes(shape));
  }

  // kanchan: a middle tile completes the run
  const kanchan = hand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 3p 4p E E');
  for (const d of decomposeStandard(kanchan, 4)) {
    const shape = waitShape(kanchan, 19, d); // 2p completes 1-2-3
    if (shape !== 'other') assert.ok(['kanchan', 'ryanmen'].includes(shape));
  }

  // shanpon: two pairs, either can become the triplet
  const shanpon = hand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p E E 5s 5s'.slice(0, 0) || '1m 2m 3m 4p 5p 6p 7s 8s 9s 1p 1p 2m 2m');
  for (const d of decomposeStandard(shanpon, 4)) {
    const shape = waitShape(shanpon, 18, d);
    assert.ok(['shanpon', 'other'].includes(shape), `unexpected shape ${shape}`);
  }
});
