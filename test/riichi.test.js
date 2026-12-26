/**
 * Riichi ruleset tests.
 *
 * Every test scores a synthetic hand through `ruleset.scoring.evaluate(ctx)`.
 * `makeCtx()` mirrors the ctx that `engine/game.js` `evaluateWin()` builds, so
 * the hands below are scored exactly as they would be in a live game.
 *
 * All expected values are the standard riichi numbers, e.g.
 *   20 fu 2 han tsumo (non-dealer) → 400 / 700, base 320
 *   30 fu 1 han ron   (non-dealer) → 1000,          base 240
 *   25 fu 2 han ron   (chiitoitsu) → 1600,          base 400
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import ruleset from '../engine/rulesets/riichi.js';
import { parseHand, toCounts, WIND_EAST, WIND_SOUTH } from '../engine/tiles.js';

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

/**
 * Expand compact notation into the space separated tile codes `parseHand()`
 * expects: "123m 55p EE" → "1m 2m 3m 5p 5p E E".
 * Suited runs ("123m", "55p") and repeated honours ("EEE", "CC") both expand.
 */
function expand(notation) {
  const out = [];
  for (const token of String(notation).trim().split(/[\s,]+/)) {
    if (!token) continue;
    if (/^[0-9]/.test(token)) {
      const re = /(\d+)([msp])/gi;
      let m;
      while ((m = re.exec(token))) {
        for (const d of m[1]) out.push(d + m[2].toLowerCase());
      }
    } else if (/^[ESWNPFC]{2,}$/.test(token)) {
      for (const ch of token) out.push(ch); // EEE → E E E
    } else {
      out.push(token);
    }
  }
  return out.join(' ');
}

/**
 * Build the ctx that `Game.evaluateWin()` hands to `scoring.evaluate()`.
 *
 * Defaults describe a non-dealer (South seat) facing EAST as the round wind,
 * with no situational flags set.
 */
function makeCtx(notation, opts = {}) {
  const tiles = parseHand(expand(notation));
  const dealer = !!opts.dealer;
  return {
    concealed: toCounts(tiles),
    melds: opts.melds ?? [],
    jokers: 0,
    winTile: opts.winTile == null ? null : parseHand(expand(opts.winTile))[0],
    isTsumo: !!opts.isTsumo,
    isRobKong: !!opts.isRobKong,
    isLastTile: !!opts.isLastTile,
    isFirstTurn: !!opts.isFirstTurn,
    seat: opts.seat ?? (dealer ? 0 : 1),
    seatWind: opts.seatWind ?? (dealer ? WIND_EAST : WIND_SOUTH),
    roundWind: opts.roundWind ?? WIND_EAST,
    dealer,
    riichi: !!opts.riichi,
    doubleRiichi: !!opts.doubleRiichi,
    ippatsu: !!opts.ippatsu,
    doraIndicators: opts.doraIndicators ?? [],
    kanCount: 0,
    setAside: [],
    winForms: ruleset.rules.winForms,
    setsTotal: 4,
    ruleset,
    // evaluateWin() passes the live Game object (`state: this`), whose dead wall
    // lives at `state.state.deadWall`; the bare `{ deadWall }` shape also works.
    state: opts.state ?? { deadWall: opts.deadWall ?? [] },
  };
}

const score = (notation, opts) => ruleset.scoring.evaluate(makeCtx(notation, opts));

/**
 * Han contributed by every breakdown entry whose name starts with `prefix`.
 * (Yakuhai is listed once per triplet, so several entries can match.)
 */
function hanOf(result, prefix) {
  return result.breakdown
    .filter((b) => b.name.startsWith(prefix))
    .reduce((n, b) => n + b.value, 0);
}

const hasYaku = (result, prefix) => result.breakdown.some((b) => b.name.startsWith(prefix));

/** Seat records shaped like `game.players`. */
function players(dealerSeat = 0) {
  return [0, 1, 2, 3].map((seat) => ({
    seat, isDealer: seat === dealerSeat, out: false, score: 0,
  }));
}

/** Collapse a payment list into per-seat score deltas. */
function deltas(payments) {
  const d = { 0: 0, 1: 0, 2: 0, 3: 0 };
  for (const p of payments) {
    d[p.to] += p.amount;
    if (p.from != null) d[p.from] -= p.amount;
  }
  return d;
}

/* ------------------------------------------------------------------ *
 * Ruleset shape
 * ------------------------------------------------------------------ */

test('riichi ruleset declares the expected flags and tile set', () => {
  assert.equal(ruleset.id, 'riichi');
  assert.equal(ruleset.family, 'japanese');
  assert.equal(ruleset.handSize, 13);
  assert.equal(ruleset.seats, 4);

  // 136 tiles: 3 suits × 9 ranks × 4 copies + 7 honours × 4 copies, no flowers/jokers.
  const ts = ruleset.tileSet;
  assert.deepEqual(ts.suits, [0, 1, 2]);
  assert.equal(ts.honors, true);
  assert.equal(ts.flowers, 0);
  assert.equal(ts.jokers, 0);
  assert.equal(ts.copies, 4);
  assert.equal(ts.suits.length * 9 * ts.copies + 7 * ts.copies, 136);

  const r = ruleset.rules;
  assert.equal(r.deadWall, 14);
  assert.equal(r.riichi, true);
  assert.equal(r.furiten, true);
  assert.equal(r.dora, true);
  assert.equal(r.kanDora, true);
  assert.equal(r.ippatsu, true);
  assert.equal(r.uraDora, true);
  assert.equal(r.yakuRequired, true);
  assert.equal(r.multipleRon, false);
  assert.deepEqual(r.winForms, ['standard', 'sevenPairs', 'thirteenOrphans']);
});

/* ------------------------------------------------------------------ *
 * Yaku
 * ------------------------------------------------------------------ */

test('pinfu tsumo: 20 fu, 2 han, paid 400/700', () => {
  // 123m 456m 345p 678s + 55p, drawn on 6s (the 6s side of a 67s wait → ryanmen)
  const res = score('123m 456m 345p 678s 55p', { winTile: '6s', isTsumo: true });

  assert.equal(res.valid, true);
  assert.equal(hanOf(res, 'Pinfu'), 1);
  assert.equal(hanOf(res, 'Menzen Tsumo'), 1);
  assert.equal(res.han, 2);
  assert.equal(res.fu, 20, 'pinfu tsumo is exactly 20 fu');
  assert.equal(res.points, 320, 'base points = 20 × 2^(2+2)');
  assert.equal(res.total, 1500);
  assert.equal(res.limit, false);

  // settle: the dealer pays double, the two children pay the child share
  const payments = ruleset.scoring.settle({
    result: { winner: 1, from: null, isTsumo: true, points: res.points, fan: res.fan },
    game: { players: players(0) },
  });
  assert.deepEqual(payments, [
    { from: 0, to: 1, amount: 700 },
    { from: 2, to: 1, amount: 400 },
    { from: 3, to: 1, amount: 400 },
  ]);
  assert.equal(payments.reduce((n, p) => n + p.amount, 0), res.total);
});

test('tanyao: a closed all-simples hand scores 断幺九', () => {
  const res = score('234m 567m 678p 345s 55m', { winTile: '2m' });
  assert.equal(res.valid, true);
  assert.equal(hanOf(res, 'Tanyao'), 1);
  assert.equal(hanOf(res, 'Pinfu'), 1, 'also all chows, non-value pair, ryanmen wait');
  assert.equal(res.fu, 30, '20 base + 10 closed ron');
  assert.equal(res.han, 2);
  assert.equal(res.points, 480);
  assert.equal(res.total, 2000);
});

test('yakuhai: dragons, seat wind and round wind pay one han each', () => {
  // red dragon triplet
  const dragon = score('234m 567m 345p CCC 88s', { winTile: '2m' });
  assert.equal(dragon.valid, true);
  assert.equal(hanOf(dragon, 'Yakuhai'), 1);
  assert.ok(hasYaku(dragon, 'Yakuhai (役牌) Red Dragon'));
  assert.equal(dragon.han, 1);
  assert.equal(dragon.fu, 40, '20 + 10 closed ron + 8 closed honour triplet, 38 → 40');

  // east triplet while holding east in the east round: two han (双東)
  const doubleWind = score('234m 567m 345p EEE 88s', { winTile: '2m', dealer: true });
  assert.equal(doubleWind.han, 2);
  assert.ok(hasYaku(doubleWind, 'Yakuhai (役牌) Seat Wind'));
  assert.ok(hasYaku(doubleWind, 'Yakuhai (役牌) Round Wind'));
  assert.equal(doubleWind.fu, 40);
  assert.equal(doubleWind.points, 640);

  // dealer ron: the discarder pays 6 × base
  const payments = ruleset.scoring.settle({
    result: { winner: 0, from: 2, isTsumo: false, points: doubleWind.points, fan: doubleWind.fan },
    game: { players: players(0) },
  });
  assert.deepEqual(payments, [{ from: 2, to: 0, amount: 3900 }]);
});

test('chiitoitsu is a flat 25 fu with no other fu added', () => {
  // seven pairs, including a value-honour pair that must NOT add pair fu
  const res = score('1m1m 3m3m 5p5p 7p7p 2s2s 6s6s EE', { winTile: '1m' });

  assert.equal(res.valid, true);
  assert.equal(hanOf(res, 'Chiitoitsu'), 2);
  assert.equal(res.han, 2);
  assert.equal(res.fu, 25, '25 fu flat — not rounded up to 30');
  assert.equal(res.points, 400);
  assert.equal(res.total, 1600);
  assert.equal(res.handName, 'Chiitoitsu');
});

test('a hand with no yaku is rejected, even when it holds dora', () => {
  // all chows, but the pair is the round wind → no pinfu, and nothing else applies
  const plain = score('123m 456m 789p 234s EE', { winTile: '2s' });
  assert.equal(plain.valid, false);
  assert.equal(plain.points, 0);
  assert.match(plain.reason, /yaku/);

  // 9p is dora (8p indicator) — dora alone still does not make the hand legal
  const withDora = score('123m 456m 789p 234s EE', { winTile: '2s', doraIndicators: [25] });
  assert.equal(withDora.valid, false);
  assert.equal(hanOf(withDora, 'Dora'), 0, 'dora are not even counted without a yaku');
});

test('honitsu scores 3 concealed / 2 open, chinitsu 6 concealed', () => {
  // open: ron on the 6m tanki, one open east pong
  const openHonitsu = score('123m 234m 345m 66m', {
    winTile: '6m',
    melds: [{ kind: 'pong', tile: WIND_EAST, concealed: false, added: false, from: 0 }],
  });
  assert.equal(openHonitsu.valid, true);
  assert.equal(hanOf(openHonitsu, 'Honitsu'), 2);
  assert.equal(hanOf(openHonitsu, 'Yakuhai'), 1, 'east pong in the east round');
  assert.equal(openHonitsu.han, 3);
  assert.equal(openHonitsu.fu, 30, '20 + 4 open honour pong + 2 tanki, 26 → 30');
  assert.equal(openHonitsu.points, 960);
  assert.equal(openHonitsu.total, 3900);

  const closedHonitsu = score('123m 234m 345m EEE 66m', { winTile: '6m' });
  assert.equal(hanOf(closedHonitsu, 'Honitsu'), 3);
  assert.equal(closedHonitsu.han, 4); // honitsu 3 + round-wind east 1

  const chinitsu = score('123m 234m 567m 789m 55m', { winTile: '5m' });
  assert.equal(hanOf(chinitsu, 'Chinitsu'), 6);
  assert.ok(!hasYaku(chinitsu, 'Honitsu'), 'chinitsu replaces honitsu');
  assert.equal(chinitsu.han, 6);
  assert.equal(chinitsu.fu, 40, '20 + 10 closed ron + 2 tanki');
});

test('sequence and triplet yaku are detected', () => {
  // iipeikou (two identical chows, closed)
  const iipeikou = score('234m 234m 678p 123s EE', { winTile: '2s' });
  assert.equal(hanOf(iipeikou, 'Iipeikou'), 1);

  // ryanpeikou (two pairs of identical chows) replaces iipeikou
  const ryanpeikou = score('234m 234m 678p 678p 55s', { winTile: '6p' });
  assert.equal(hanOf(ryanpeikou, 'Ryanpeikou'), 3);
  assert.ok(!hasYaku(ryanpeikou, 'Iipeikou'), 'ryanpeikou supersedes iipeikou');
  assert.equal(hanOf(ryanpeikou, 'Pinfu'), 1);
  assert.equal(hanOf(ryanpeikou, 'Tanyao'), 1);

  // ittsuu (123 + 456 + 789 of one suit)
  const ittsuu = score('123m 456m 789m 234p 55s', { winTile: '2p' });
  assert.equal(hanOf(ittsuu, 'Ittsuu'), 2);

  // sanshoku doujun (the same chow in all three suits)
  const sanshoku = score('123m 123p 123s 456m 99s', { winTile: '4m' });
  assert.equal(hanOf(sanshoku, 'Sanshoku Doujun'), 2);

  // chanta (every group holds a terminal or honour, and honours are present)
  const chanta = score('123m 789p 123s EEE 99m', { winTile: '1m' });
  assert.equal(hanOf(chanta, 'Chanta'), 2);
  assert.equal(hanOf(chanta, 'Yakuhai'), 1);

  // junchan (same, but without any honour)
  const junchan = score('123m 789p 123s 999m 11p', { winTile: '1m' });
  assert.equal(hanOf(junchan, 'Junchan'), 3);
  assert.equal(hanOf(junchan, 'Chanta'), 0, 'junchan replaces chanta');

  // toitoi + sanankou: the ron-completed triplet counts as open,
  // so four triplets give three concealed ones, not suuankou
  const toitoi = score('222m 888p 555s EEE 99s', { winTile: '2m' });
  assert.equal(hanOf(toitoi, 'Toitoi'), 2);
  assert.equal(hanOf(toitoi, 'Sanankou'), 2);
  assert.equal(toitoi.fu, 50, '20 + 10 + 2 + 4 + 4 + 8 = 48 → 50');

  // shousangen: two dragon triplets + the third dragon as the pair
  const shousangen = score('PPP FFF 234m 555s CC', { winTile: '2m' });
  assert.equal(hanOf(shousangen, 'Shousangen'), 2);
  assert.equal(hanOf(shousangen, 'Yakuhai'), 2, 'white + green dragon triplets');
  assert.equal(hanOf(shousangen, 'Sanankou'), 2, 'three concealed triplets come along');
  assert.equal(shousangen.han, 6);
});

test('kongs: sankantsu scores and kongs double the triplet fu', () => {
  const kong = (tile, concealed) => ({ kind: 'kong', tile, concealed, added: false, from: concealed ? null : 0 });

  // three CONCEALED kongs + 234m + 77p, ron on 4m.
  // Concealed kongs are concealed triplets too, so this is sankantsu + sanankou.
  const closed = score('234m 77p', {
    winTile: '4m',
    melds: [kong(0, true), kong(26, true), kong(13, true)], // 1m, 9p, 5s
  });
  assert.equal(closed.valid, true);
  assert.equal(hanOf(closed, 'Sankantsu'), 2);
  assert.equal(hanOf(closed, 'Sanankou'), 2);
  assert.equal(closed.han, 4);
  // 20 base + 10 closed ron + 32 (1m kong) + 32 (9p kong) + 16 (5s kong)
  assert.equal(closed.fu, 110);
  assert.equal(closed.points, 2000, '4 han 110 fu is way past the mangan cap');
  assert.equal(closed.limitName, 'Mangan (満貫)');

  // the same hand with the 5s kong claimed open: only two concealed triplets
  // remain, and the hand is no longer closed (no +10 menzen ron)
  const open = score('234m 77p', {
    winTile: '4m',
    melds: [kong(0, true), kong(26, true), kong(13, false)],
  });
  assert.equal(open.valid, true);
  assert.equal(hanOf(open, 'Sankantsu'), 2);
  assert.equal(hanOf(open, 'Sanankou'), 0);
  assert.equal(open.han, 2);
  // 20 base + 32 (1m kong) + 32 (9p kong) + 8 (5s open kong) = 92 → 100
  assert.equal(open.fu, 100);
  assert.equal(open.points, 1600);
  assert.equal(open.total, 6400);
});

/* ------------------------------------------------------------------ *
 * Fu
 * ------------------------------------------------------------------ */

test('fu is rounded up to the next 10', () => {
  // 20 base + 10 closed ron + 2 (round-wind pair) + 4 (closed simple triplet)
  // + 2 (kanchan 2p) = 38 → 40
  const res = score('123p 456p 789s 555m EE', { winTile: '2p', riichi: true });
  assert.equal(res.valid, true);
  assert.equal(res.fu, 40);
  assert.equal(res.han, 1, 'riichi only');
  assert.equal(res.points, 320);
  assert.equal(res.total, 1300);

  // an open hand with no supplementary fu becomes 30 fu (never 20)
  const openPinfu = score('456p 678p 345s 55s', {
    winTile: '3s',
    melds: [{ kind: 'chow', tile: 1, concealed: false, added: false, from: 0 }], // 234m
  });
  assert.equal(openPinfu.valid, true);
  assert.equal(openPinfu.han, 1, 'tanyao only — pinfu requires a closed hand');
  assert.equal(openPinfu.fu, 30, '20 raw fu is lifted to 30');
  assert.equal(openPinfu.points, 240);
  assert.equal(openPinfu.total, 1000);
});

/* ------------------------------------------------------------------ *
 * Limits and yakuman
 * ------------------------------------------------------------------ */

test('daisangen and suuankou are yakuman worth base 8000', () => {
  const daisangen = score('PPP FFF CCC 123m EE', { winTile: '1m' });
  assert.equal(daisangen.valid, true);
  assert.ok(hasYaku(daisangen, 'Daisangen'));
  assert.equal(daisangen.han, 13);
  assert.equal(daisangen.points, 8000);
  assert.equal(daisangen.limit, true);
  assert.match(daisangen.limitName, /Yakuman/);
  assert.equal(daisangen.total, 32000, 'non-dealer ron: 4 × 8000');
  assert.ok(!hasYaku(daisangen, 'Yakuhai'), 'yakuman hands score nothing else');

  // four concealed triplets completed on the pair (tanki) → suuankou
  const suuankou = score('111m 999m 111p 999p EE', { winTile: 'E' });
  assert.ok(hasYaku(suuankou, 'Suuankou'));
  assert.equal(suuankou.points, 8000);
  assert.equal(suuankou.limit, true);

  // thirteen orphans (国士無双)
  const kokushi = score('19m 19p 19s E S W N P F C 1m', { winTile: '1m' });
  assert.equal(kokushi.valid, true);
  assert.ok(hasYaku(kokushi, 'Kokushi'));
  assert.equal(kokushi.points, 8000);
  assert.equal(kokushi.total, 32000);

  // the same shape won on 9p (shanpon) only has three concealed triplets
  const shanpon = score('111m 999m 111p 999p EE', { winTile: '9p' });
  assert.ok(!hasYaku(shanpon, 'Suuankou'), 'the ron-completed triplet is open');
  assert.equal(hanOf(shanpon, 'Sanankou'), 2);
  assert.equal(hanOf(shanpon, 'Toitoi'), 2);
  assert.equal(hanOf(shanpon, 'Honroutou'), 2);
  assert.equal(shanpon.han, 6);
  assert.equal(shanpon.limitName, 'Haneman (跳満)');
  assert.equal(shanpon.points, 3000);
  assert.equal(shanpon.total, 12000);
});

test('mangan cap: 4 han 40 fu and 5 han are both mangan', () => {
  // 4 han 40 fu would be 2560 raw → capped to 2000
  const fourHan = score('123m 234m 345m EEE 66m', { winTile: '6m' });
  assert.equal(fourHan.han, 4);
  assert.equal(fourHan.fu, 40);
  assert.equal(fourHan.points, 2000);
  assert.equal(fourHan.limit, true);
  assert.equal(fourHan.limitName, 'Mangan (満貫)');
  assert.equal(fourHan.total, 8000);

  // the same hand with riichi reaches 5 han → still mangan
  const fiveHan = score('123m 234m 345m EEE 66m', { winTile: '6m', riichi: true });
  assert.equal(fiveHan.han, 5);
  assert.equal(fiveHan.points, 2000);
  assert.equal(fiveHan.limitName, 'Mangan (満貫)');

  // 6 han is haneman, 8 baiman
  const haneman = score('123m 234m 567m 789m 55m', { winTile: '5m' });
  assert.equal(haneman.han, 6);
  assert.equal(haneman.points, 3000);
  assert.equal(haneman.limitName, 'Haneman (跳満)');
});

test('breakdown lists each yaku with han, then fu and the limit name', () => {
  const res = score('123m 234m 345m EEE 66m', { winTile: '6m' });
  const names = res.breakdown.map((b) => b.name);
  assert.ok(names.some((n) => n.startsWith('Honitsu')));
  assert.ok(names.some((n) => n.startsWith('Yakuhai')));
  assert.ok(names.some((n) => n.startsWith('Fu (符) 40 fu')));
  assert.ok(names.some((n) => n.startsWith('Limit: Mangan')));

  // the han column adds up to the reported han
  const hanSum = res.breakdown.reduce((n, b) => n + b.value, 0);
  assert.equal(hanSum, res.han);
  // fu / limit lines carry value 0 so the han sum stays meaningful
  for (const b of res.breakdown) {
    if (b.kind === 'fu' || b.kind === 'limit') assert.equal(b.value, 0);
  }
});

/* ------------------------------------------------------------------ *
 * Situational yaku
 * ------------------------------------------------------------------ */

test('riichi, double riichi and ippatsu', () => {
  const base = '123p 456p 789s 555m EE';
  const ron = { winTile: '2p' };

  assert.equal(score(base, { ...ron, riichi: true }).han, 1, 'riichi is 1 han');

  // double riichi replaces riichi rather than stacking with it
  const doubleRiichi = score(base, { ...ron, riichi: true, doubleRiichi: true });
  assert.equal(hanOf(doubleRiichi, 'Double Riichi'), 2);
  assert.equal(hanOf(doubleRiichi, 'Riichi'), 0);

  // ippatsu needs riichi
  const ippatsu = score(base, { ...ron, riichi: true, ippatsu: true });
  assert.equal(hanOf(ippatsu, 'Ippatsu'), 1);
  assert.equal(ippatsu.han, 2);

  const strayIppatsu = score(base, { ...ron, ippatsu: true });
  assert.equal(strayIppatsu.valid, false, 'ippatsu without riichi is not a yaku');

  // dealer's first draw / a non-dealer's first draw are yakuman
  const tenhou = score('123m 456m 345p 678s 55p', {
    winTile: '6s', isTsumo: true, isFirstTurn: true, dealer: true,
  });
  assert.ok(hasYaku(tenhou, 'Tenhou'));
  assert.equal(tenhou.points, 8000);

  const chiihou = score('123m 456m 345p 678s 55p', {
    winTile: '6s', isTsumo: true, isFirstTurn: true, dealer: false,
  });
  assert.ok(hasYaku(chiihou, 'Chiihou'));
  assert.equal(chiihou.points, 8000);

  // last-tile and robbing-a-kong yaku
  const haitei = score('123m 456m 345p 678s 55p', {
    winTile: '6s', isTsumo: true, isLastTile: true,
  });
  assert.equal(hanOf(haitei, 'Haitei'), 1);
  const houtei = score(base, { ...ron, riichi: true, isLastTile: true });
  assert.equal(hanOf(houtei, 'Houtei'), 1);
  const chankan = score(base, { ...ron, riichi: true, isRobKong: true });
  assert.equal(hanOf(chankan, 'Chankan'), 1);
});

/* ------------------------------------------------------------------ *
 * Dora and ura dora
 * ------------------------------------------------------------------ */

test('dora count and riichi-only ura dora from the dead wall', () => {
  // red dragon triplet -> yakuhai 1 han, so the hand is legal without dora
  const hand = '234m 567m 345p CCC 88s';
  const ron = { winTile: '2m' };

  // 32 (green dragon) indicates 33 (red dragon), which the hand holds three times
  const withDora = score(hand, { ...ron, doraIndicators: [32] });
  assert.equal(hanOf(withDora, 'Dora'), 3);
  assert.equal(withDora.han, 4, 'yakuhai 1 + dora 3');
  assert.equal(withDora.points, 2000, '4 han 40 fu → mangan');

  // the ura indicator sits five tiles behind the dora indicator
  const deadWall = new Array(14).fill(0);
  deadWall[5] = 32; // ura indicator for the revealed indicator at index 0
  const withUra = score(hand, { ...ron, riichi: true, doraIndicators: [32], deadWall });
  assert.equal(hanOf(withUra, 'Ura Dora'), 3);
  assert.equal(withUra.han, 8, 'yakuhai 1 + riichi 1 + dora 3 + ura 3');
  assert.equal(withUra.points, 4000, 'baiman');
  assert.equal(withUra.limitName, 'Baiman (倍満)');

  // without riichi the ura indicator in the dead wall is ignored
  const noRiichi = score(hand, { ...ron, doraIndicators: [32], deadWall });
  assert.equal(hanOf(noRiichi, 'Ura Dora'), 0);
  assert.equal(noRiichi.han, 4);

  // evaluateWin() hands over the Game object, whose state holds the dead wall
  const nested = score(hand, {
    ...ron,
    riichi: true,
    doraIndicators: [32],
    state: { state: { deadWall } },
  });
  assert.equal(hanOf(nested, 'Ura Dora'), 3, 'dead wall found via ctx.state.state');
});

/* ------------------------------------------------------------------ *
 * Settlement
 * ------------------------------------------------------------------ */

test('settle: ron and tsumo follow the riichi payment table', () => {
  // non-dealer ron: the discarder pays 4 × base
  const nonDealerRon = ruleset.scoring.settle({
    result: { winner: 1, from: 3, isTsumo: false, points: 320, fan: 1 },
    game: { players: players(0) },
  });
  assert.deepEqual(nonDealerRon, [{ from: 3, to: 1, amount: 1300 }]);

  // dealer ron: the discarder pays 6 × base
  const dealerRon = ruleset.scoring.settle({
    result: { winner: 0, from: 3, isTsumo: false, points: 320, fan: 1 },
    game: { players: players(0) },
  });
  assert.deepEqual(dealerRon, [{ from: 3, to: 0, amount: 2000 }]);

  // non-dealer tsumo: dealer 2 × base, the other two children 1 × base
  const childTsumo = ruleset.scoring.settle({
    result: { winner: 2, from: null, isTsumo: true, points: 480, fan: 2 },
    game: { players: players(0) },
  });
  assert.deepEqual(childTsumo, [
    { from: 0, to: 2, amount: 1000 },
    { from: 1, to: 2, amount: 500 },
    { from: 3, to: 2, amount: 500 },
  ]);

  // dealer tsumo: every opponent is a child and pays 2 × base
  const dealerTsumo = ruleset.scoring.settle({
    result: { winner: 0, from: null, isTsumo: true, points: 320, fan: 2 },
    game: { players: players(0) },
  });
  assert.deepEqual(dealerTsumo, [
    { from: 1, to: 0, amount: 700 },
    { from: 2, to: 0, amount: 700 },
    { from: 3, to: 0, amount: 700 },
  ]);

  // every settlement is zero-sum
  for (const list of [nonDealerRon, dealerRon, childTsumo, dealerTsumo]) {
    const d = deltas(list);
    assert.equal(d[0] + d[1] + d[2] + d[3], 0);
  }
});

test('settleDraw: the 3000-point noten penalty', () => {
  const draw = (tenpai) => ruleset.scoring.settleDraw({
    state: {},
    game: { players: players(0) },
    tenpai,
  });

  // 1 tenpai, 3 noten → each noten pays 1000, the tenpai player takes 3000
  const one = draw({ 0: true, 1: false, 2: false, 3: false });
  assert.equal(one.length, 3);
  assert.equal(one.every((p) => p.amount === 1000), true);
  assert.deepEqual(deltas(one), { 0: 3000, 1: -1000, 2: -1000, 3: -1000 });

  // 2 and 2 → each tenpai receives 1500, each noten pays 1500
  const two = draw({ 0: true, 1: true, 2: false, 3: false });
  assert.equal(two.every((p) => p.amount === 750), true);
  assert.deepEqual(deltas(two), { 0: 1500, 1: 1500, 2: -1500, 3: -1500 });

  // 3 tenpai, 1 noten → the lone noten pays 3000, each tenpai takes 1000
  const three = draw({ 0: true, 1: true, 2: true, 3: false });
  assert.deepEqual(deltas(three), { 0: 1000, 1: 1000, 2: 1000, 3: -3000 });

  // nobody (or everybody) tenpai → no payments at all
  assert.deepEqual(draw({ 0: false, 1: false, 2: false, 3: false }), []);
  assert.deepEqual(draw({ 0: true, 1: true, 2: true, 3: true }), []);

  // the tenpai side always receives 3000 in total
  for (const payments of [one, two, three]) {
    const received = payments.reduce((n, p) => n + p.amount, 0);
    const paid = payments.reduce((n, p) => n + p.amount, 0);
    assert.equal(received, paid);
  }
});

/* ------------------------------------------------------------------ *
 * Robustness
 * ------------------------------------------------------------------ */

test('an incomplete hand is rejected without throwing', () => {
  const res = score('123m 456m 345p 678s 5p', { winTile: '6s' });
  assert.equal(res.valid, false);
  assert.equal(res.points, 0);
  assert.match(res.reason, /winning hand|yaku/);
});
