import test from 'node:test';
import assert from 'node:assert/strict';

import {
  parseHand, toCounts, fromCounts, codeOf, TILE_TYPES, CODES,
  isSuited, isHonor, isTerminal, isTerminalOrHonor, suitOf, rankOf, isJoker, isBonus,
} from '../engine/tiles.js';
import {
  winningShape, isStandardWin, isSevenPairs, isThirteenOrphans,
  decomposeStandard, shanten, waitsFor, isTenpai, standardShanten,
  sevenPairsShanten, thirteenOrphansShanten,
} from '../engine/hand.js';
import { makeMeld, chowOptions, canChowWith, meldTiles, meldSize } from '../engine/melds.js';

const C = (s) => toCounts(parseHand(s));

test('tile model: codes round-trip and categories', () => {
  assert.equal(CODES.length, 72, '34 normal + 8 bonus + 8 jokers + 22 regional bonus');
  for (let t = 0; t < 34; t++) {
    assert.equal(parseHand(codeOf(t)).length, 1, `round trip ${t}`);
  }
  assert.ok(isSuited(0) && isSuited(26) && !isSuited(27));
  assert.ok(isHonor(27) && isHonor(33) && !isHonor(26));
  assert.ok(isTerminal(0) && isTerminal(8) && isTerminal(9) && !isTerminal(1));
  assert.ok(isTerminalOrHonor(27) && !isTerminalOrHonor(4));
  assert.equal(suitOf(13), 1);
  assert.equal(rankOf(13), 5); // 5s
  assert.ok(isBonus(34) && isBonus(41) && !isBonus(33));
  assert.ok(isJoker(42) && isJoker(49) && !isJoker(41));
});

test('standard win detection', () => {
  const win = C('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p 5p');
  assert.equal(isStandardWin(win, 4), true);
  assert.deepEqual(winningShape(win, { meldCount: 0 }), ['standard']);

  const notWin = C('1m 3m 5m 7m 9m 1p 3p 5p 7p 9p E S W N P');
  assert.equal(isStandardWin(notWin, 4), false);
  assert.equal(winningShape(notWin, {}), null);
});

test('standard win with declared melds', () => {
  // 2 concealed sets + pair, 2 melds declared
  const win = C('1m 2m 3m 4p 5p 6p E E');
  assert.equal(isStandardWin(win, 2), true);
  // a kong still counts as one set
  const melds = [makeMeld('kong', 33, { concealed: true }), makeMeld('pong', 27, { from: 1 })];
  assert.equal(winningShape(win, { meldCount: melds.length }).includes('standard'), true);
});

test('seven pairs and thirteen orphans', () => {
  const seven = C('1m 1m 2m 2m 3p 3p 4p 4p 5s 5s E E C C');
  assert.equal(isSevenPairs(seven), true);
  assert.deepEqual(winningShape(seven, {}), ['sevenPairs']);

  // a quad is not two pairs for seven pairs
  const quad = C('1m 1m 1m 1m 2m 2m 3p 3p 4p 4p 5s 5s E E');
  assert.equal(isSevenPairs(quad), false);

  const kokushi = C('1m 9m 1s 9s 1p 9p E S W N P F C C');
  assert.equal(isThirteenOrphans(kokushi), true);
  assert.deepEqual(winningShape(kokushi, {}), ['thirteenOrphans']);

  // missing an orphan
  const badKokushi = C('1m 9m 1s 9s 1p 9p E S W N P F C 2m');
  assert.equal(isThirteenOrphans(badKokushi), false);
});

test('decomposeStandard finds every interpretation', () => {
  // 111222333m: can be three pongs or three chows
  const counts = C('1m 1m 1m 2m 2m 2m 3m 3m 3m 5p 5p 5p E E');
  const decomps = decomposeStandard(counts, 4);
  assert.ok(decomps.length >= 2);
  assert.ok(decomps.some((d) => d.sets.every((s) => s.kind === 'pon')));
  assert.ok(decomps.some((d) => d.sets.some((s) => s.kind === 'chow')));
  assert.ok(decomps.every((d) => d.pair === 27)); // East pair
});

test('shanten values', () => {
  // complete hand: -1
  assert.equal(standardShanten(C('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p 5p')), -1);
  // tenpai: 0
  assert.equal(standardShanten(C('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p')), 0);
  // 1-shanten
  assert.equal(standardShanten(C('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 5p 9s')), 1);
  // thirteen unrelated tiles: 8 shanten at worst
  const scattered = standardShanten(C('1m 3m 5m 7m 9m 2p 4p 6p 8p 1s 3s 5s E'));
  assert.ok(scattered <= 8 && scattered >= 3, `scattered=${scattered}`);

  assert.equal(sevenPairsShanten(C('1m 1m 2m 2m 3p 3p 4p 4p 5s 5s E E C C')), -1);
  assert.equal(sevenPairsShanten(C('1m 1m 2m 2m 3p 3p 4p 4p 5s 5s E E C')), 0);
  assert.equal(thirteenOrphansShanten(C('1m 9m 1s 9s 1p 9p E S W N P F C C')), -1);
  assert.equal(thirteenOrphansShanten(C('1m 9m 1s 9s 1p 9p E S W N P F C')), 0);
});

test('waits and tenpai', () => {
  // 123m456m789m 111p waiting on 5p (tanki)
  const t1 = C('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p');
  assert.deepEqual(waitsFor(t1).map(codeOf), ['5p']);
  assert.equal(isTenpai(t1), true);

  // two-sided wait: 123m456m789m + 23p → 1p and 4p
  const t2 = C('1m 2m 3m 4m 5m 6m 7m 8m 9m 2p 3p E E');
  assert.deepEqual(waitsFor(t2).map(codeOf).sort(), ['1p', '4p']);
});

test('meld helpers', () => {
  assert.equal(meldSize(makeMeld('kong', 5)), 4);
  assert.equal(meldSize(makeMeld('pong', 5)), 3);
  assert.deepEqual(meldTiles(makeMeld('chow', 3)), [3, 4, 5]);
  // chow options for 5m: 345, 456, 567
  assert.deepEqual(chowOptions(4).map(codeOf), ['3m', '4m', '5m']);
  assert.deepEqual(chowOptions(0).map(codeOf), ['1m']);
  assert.deepEqual(chowOptions(27), []); // honors cannot chow

  const counts = C('3m 4m');
  assert.equal(canChowWith(counts, makeMeld('chow', 2), 4), true); // 3m4m + claimed 5m
  assert.equal(canChowWith(counts, makeMeld('chow', 4), 4), false); // 4m5m6m needs 5m6m
});
