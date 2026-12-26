/**
 * Tests for the American (NMJL style) ruleset.
 *
 * Run with:  node --test test/american.test.js
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import american, {
  CARD, SIMPLE_HANDS, DIFFICULTIES, JOKER_PENALTY, CARD_HAND_SIZE,
  cardPatterns, matchCard, bestPatternFor, naturalCounts, describeDemand,
} from '../engine/rulesets/american.js';
import { parseHand, toCounts, JOKER_FIRST } from '../engine/tiles.js';
import { makeMeld } from '../engine/melds.js';

/* ------------------------------------------------------------------ *
 * Test helpers
 * ------------------------------------------------------------------ */

/**
 * Build an evaluate() ctx exactly the way engine/game.js `evaluateWin` does.
 *
 * `hand` is a notation string of the CONCEALED tiles (including the winning
 * tile). Jokers are never written in the notation — they live in `hand.jokers`
 * in the engine, so they are passed as `jokers`.
 */
function makeCtx(opts = {}) {
  const {
    hand = '',
    jokers = 0,
    melds = [],
    winTile = null,
    isTsumo = false,
    isRobKong = false,
    isLastTile = false,
    isFirstTurn = false,
    seat = 0,
    seatWind = 27,
    roundWind = 27,
    dealer = false,
    riichi = false,
    doubleRiichi = false,
    ippatsu = false,
    doraIndicators = [],
    kanCount = 0,
    setAside = [],
    winForms = american.rules.winForms,
    setsTotal = 4,
    state = null,
  } = opts;

  const concealed = Array.isArray(hand) ? hand.slice() : toCounts(parseHand(hand));

  return {
    concealed,
    melds,
    jokers,
    winTile,
    isTsumo,
    isRobKong,
    isLastTile,
    isFirstTurn,
    seat,
    seatWind,
    roundWind,
    dealer,
    riichi,
    doubleRiichi,
    ippatsu,
    doraIndicators,
    kanCount,
    ruleset: american,
    state,
    winForms,
    setAside,
    setsTotal,
  };
}

/** Score a synthetic hand through the ruleset's scorer. */
function score(opts) {
  return american.scoring.evaluate(makeCtx(opts));
}

/* ------------------------------------------------------------------ *
 * 1. Ruleset shape
 * ------------------------------------------------------------------ */

test('ruleset declares the American tile set, seat count and rule flags', () => {
  assert.equal(american.id, 'american');
  assert.equal(american.family, 'american');
  assert.equal(american.handSize, 13);
  assert.equal(american.seats, 4);

  // 152 tiles: 108 suited + 28 honours + 8 flowers/seasons + 8 jokers
  const ts = american.tileSet;
  assert.deepEqual(ts.suits, [0, 1, 2]);
  assert.equal(ts.honors, true);
  assert.equal(ts.flowers, 8);
  assert.equal(ts.jokers, 8);
  assert.equal(ts.copies, 4);
  const total = ts.suits.length * 9 * ts.copies + 7 * ts.copies + ts.flowers + ts.jokers;
  assert.equal(total, 152);

  const r = american.rules;
  assert.equal(r.chow, true);
  assert.equal(r.pong, true);
  assert.equal(r.kong, true);
  assert.equal(r.concealedKong, true);
  assert.equal(r.addedKong, true);
  assert.equal(r.robKong, true);
  assert.equal(r.chowFromLeftOnly, true);
  assert.equal(r.jokers, true);
  assert.equal(r.flowers, true);
  assert.equal(r.flowerReplacement, true);
  assert.deepEqual(r.winForms, ['standard']);
  assert.equal(r.yakuRequired, false);
  assert.equal(r.minFan, 0);

  assert.equal(typeof american.cardNotes, 'string');
  assert.ok(american.cardNotes.length > 40);
  assert.ok(Array.isArray(american.handCard));
  assert.equal(american.handCard, CARD);
});

/* ------------------------------------------------------------------ *
 * 2. Every card entry is well formed
 * ------------------------------------------------------------------ */

test('every card entry is well formed: unique id, name, points, difficulty, demands', () => {
  assert.ok(CARD.length >= 10, `expected at least 10 card patterns, got ${CARD.length}`);

  const ids = new Set();
  for (const p of CARD) {
    assert.equal(typeof p.id, 'string', 'id must be a string');
    assert.ok(p.id.length > 0);
    assert.equal(ids.has(p.id), false, `duplicate card id: ${p.id}`);
    ids.add(p.id);

    assert.equal(typeof p.name, 'string', `name for ${p.id}`);
    assert.ok(p.name.length > 0, `name for ${p.id} must not be empty`);

    assert.equal(typeof p.points, 'number', `points for ${p.id}`);
    assert.ok(Number.isFinite(p.points) && p.points > 0, `points for ${p.id} must be positive`);

    assert.ok(DIFFICULTIES.includes(p.difficulty), `bad difficulty ${p.difficulty} on ${p.id}`);

    assert.equal(typeof p.description, 'string', `description for ${p.id}`);
    assert.ok(p.description.length > 10, `description for ${p.id} is too short`);

    assert.equal(typeof p.match, 'function', `match() for ${p.id}`);
    assert.ok(Array.isArray(p.demands) && p.demands.length > 0, `demands for ${p.id}`);

    for (const d of p.demands) {
      assert.equal(d.total, CARD_HAND_SIZE, `${p.id} demand must total ${CARD_HAND_SIZE}`);
      assert.equal(d.counts.length, 34, `${p.id} demand counts must cover all 34 tile types`);
      const sum = d.counts.reduce((a, b) => a + b, 0);
      assert.equal(sum, CARD_HAND_SIZE, `${p.id} demand counts must sum to ${CARD_HAND_SIZE}`);
      assert.equal(typeof describeDemand(d), 'string');
    }
  }

  // increasing difficulty roughly mirrors increasing value
  const easyMax = Math.max(...CARD.filter((p) => p.difficulty === 'easy').map((p) => p.points));
  const hardMin = Math.min(...CARD.filter((p) => p.difficulty === 'hard').map((p) => p.points));
  assert.ok(hardMin > easyMax, `hard hands (min ${hardMin}) should outscore easy hands (max ${easyMax})`);
});

/* ------------------------------------------------------------------ *
 * 3. The "simple hands" teaching subset
 * ------------------------------------------------------------------ */

test('the simple hands subset holds exactly 3 easy patterns', () => {
  const easy = cardPatterns({ difficulty: 'easy' });
  assert.equal(easy.length, 3);
  assert.equal(SIMPLE_HANDS.length, 3);
  assert.deepEqual(easy.map((p) => p.id), SIMPLE_HANDS.map((p) => p.id));
  for (const p of SIMPLE_HANDS) assert.equal(p.difficulty, 'easy');

  // the rest of the card is tagged medium/hard and nothing is untagged
  for (const p of CARD) {
    assert.ok(['easy', 'medium', 'hard'].includes(p.difficulty));
  }
  assert.ok(cardPatterns({ difficulty: 'medium' }).length >= 3);
  assert.ok(cardPatterns({ difficulty: 'hard' }).length >= 3);
  assert.equal(cardPatterns().length, CARD.length);
});

/* ------------------------------------------------------------------ *
 * 4. A natural match on an easy pattern
 * ------------------------------------------------------------------ */

test('a natural NEWS hand matches the easy NEWS pattern', () => {
  // EEE SSS WWW NNN + a pair of 5p — 14 natural tiles, no jokers
  const res = score({ hand: 'E E E S S S W W W N N N 5p 5p', winTile: parseHand('5p')[0] });

  assert.equal(res.valid, true);
  assert.equal(res.handName, 'NEWS');
  assert.equal(res.points, 20);
  assert.equal(res.fan, 20);
  assert.equal(res.cardValue, 20);
  assert.equal(res.jokersUsed, 0);
  assert.equal(res.jokerPenalty, 0);
  assert.equal(res.reason, null);

  // breakdown: pattern name + value, and the total
  const first = res.breakdown[0];
  assert.equal(first.name, 'NEWS');
  assert.equal(first.value, 20);
  assert.equal(res.breakdown[res.breakdown.length - 1].value, res.points);

  // the pattern's own match() agrees
  const news = CARD.find((p) => p.id === 'news');
  assert.equal(news.match(makeCtx({ hand: 'E E E S S S W W W N N N 5p 5p' })), true);
  assert.equal(news.match(makeCtx({ hand: 'E E E S S S W W W N N N 5p 6p' })), false);
});

test('a natural Dragon Pungs hand matches its easy pattern', () => {
  // PPP FFF CCC + EEE + a pair of 7s
  const res = score({ hand: 'P P P F F F C C C E E E 7s 7s' });
  assert.equal(res.valid, true);
  assert.equal(res.handName, 'Dragon Pungs');
  assert.equal(res.points, 20);
  assert.ok(res.matches.includes('dragon-pungs'));
});

/* ------------------------------------------------------------------ *
 * 5. A hand that matches no card pattern is rejected
 * ------------------------------------------------------------------ */

test('a hand that matches no card pattern is rejected', () => {
  // 14 unrelated tiles: no pungs, no runs, no pairs beyond one
  const scattered = '1m 3m 5m 7m 9m 2s 4s 6s 8s 1p 3p 5p 7p 9p';
  const res = score({ hand: scattered });

  assert.equal(res.valid, false);
  assert.equal(res.points, 0);
  assert.deepEqual(res.breakdown, []);
  assert.equal(res.handName, null);
  assert.match(res.reason, /card/i);
  assert.deepEqual(matchCard(makeCtx({ hand: scattered })), []);
});

test('a classical winning hand that is not on the card is still rejected', () => {
  // This is a legal Hong Kong win (123456789m + 111p + 55p) but it is NOT on
  // the American card — the scorer must not fall back on decompositions().
  const hk = '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p 5p';
  const res = score({ hand: hk, isTsumo: true, isFirstTurn: true, dealer: true });

  assert.equal(res.valid, false);
  assert.equal(res.points, 0);
  assert.match(res.reason, /card/i);
});

test('a near miss with the right tile types but wrong multiplicities is rejected', () => {
  // NEWS needs four wind pungs; here the North is only a pair and 5p is a pung,
  // so the demand cannot be covered even though all 14 tiles are "plausible".
  const res = score({ hand: 'E E E S S S W W W N N 5p 5p 5p' });
  assert.equal(res.valid, false);
  assert.match(res.reason, /card/i);
});

/* ------------------------------------------------------------------ *
 * 6. Joker substitution
 * ------------------------------------------------------------------ */

test('a joker substitutes for a missing tile and completes the pattern', () => {
  // NEWS needs NNN; the hand holds only two Norths plus one joker.
  const withoutJoker = 'E E E S S S W W W N N 5p 5p';        // 13 tiles
  const withJoker = 'E E E S S S W W W N N N 5p';            // 13 natural

  assert.equal(score({ hand: withoutJoker }).valid, false, '13 tiles is not a hand');
  assert.equal(score({ hand: withJoker }).valid, false, '13 natural tiles with no joker');

  const res = score({ hand: withJoker, jokers: 1 });
  assert.equal(res.valid, true);
  assert.equal(res.handName, 'NEWS');
  assert.equal(res.jokersUsed, 1);
  assert.equal(res.cardValue, 20);
  assert.equal(res.points, 10, '20 card points minus 10 for one joker');
});

test('jokers can fill a completely different role than their neighbours', () => {
  // Two jokers stand in for the missing 4m and 5m of a Quad Cascade hand.
  const res = score({ hand: '1m 1m 1m 1m 2m 2m 2m 2m 3m 3m 3m 3m', jokers: 2 });
  assert.equal(res.valid, true);
  assert.equal(res.handName, 'Quad Cascade');
  assert.equal(res.cardValue, 50);
  assert.equal(res.points, 50 - 2 * JOKER_PENALTY);
});

/* ------------------------------------------------------------------ *
 * 7. The joker penalty
 * ------------------------------------------------------------------ */

test('the joker penalty of 10 points per joker is applied and itemised', () => {
  // NEWS with two jokers: 20 - 20 = 0 points, still a legal win.
  const res = score({ hand: 'E E E S S S W W N N 5p 5p', jokers: 2 });
  assert.equal(res.valid, true);
  assert.equal(res.handName, 'NEWS');
  assert.equal(res.cardValue, 20);
  assert.equal(res.jokersUsed, 2);
  assert.equal(res.jokerPenalty, 20);
  assert.equal(res.points, 0);
  assert.equal(res.fan, 0);

  // the penalty is spelled out in the breakdown
  const penaltyRow = res.breakdown.find((b) => /joker penalty/i.test(b.name));
  assert.ok(penaltyRow, 'breakdown must list the joker penalty');
  assert.equal(penaltyRow.value, -20);

  // points never go negative
  assert.ok(res.points >= 0);

  // One joker on a 45-point hand: 45 - 10 = 35.
  const honors = score({ hand: 'P P P F F F C C C E E E S', jokers: 1 });
  assert.equal(honors.valid, true);
  assert.equal(honors.handName, 'All Honors');
  assert.equal(honors.cardValue, 45);
  assert.equal(honors.points, 45 - JOKER_PENALTY);
});

/* ------------------------------------------------------------------ *
 * 8. All-joker hands are never a win
 * ------------------------------------------------------------------ */

test('a hand made entirely of jokers is rejected', () => {
  const res = score({ hand: '', jokers: 14 });
  assert.equal(res.valid, false);
  assert.equal(res.points, 0);
  assert.match(res.reason, /joker/i);

  // no card pattern accepts an all-joker hand either
  for (const p of CARD) {
    assert.equal(p.match(makeCtx({ hand: '', jokers: 14 })), false, `${p.id} accepted an all-joker hand`);
  }
  assert.equal(bestPatternFor(makeCtx({ hand: '', jokers: 14 })), null);
  assert.deepEqual(matchCard(makeCtx({ hand: '', jokers: 14 })), []);
});

/* ------------------------------------------------------------------ *
 * 9. A hard pattern with quads
 * ------------------------------------------------------------------ */

test('a hard quad pattern is matched and valued correctly', () => {
  // Quad Cascade: 1111 2222 3333 + 44 in one suit
  const res = score({ hand: '1m 1m 1m 1m 2m 2m 2m 2m 3m 3m 3m 3m 4m 4m' });

  assert.equal(res.valid, true);
  assert.equal(res.handName, 'Quad Cascade');
  assert.equal(res.points, 50);
  assert.equal(res.pattern.difficulty, 'hard');
  assert.equal(res.breakdown[0].name, 'Quad Cascade');
  assert.equal(res.breakdown[0].value, 50);
  assert.deepEqual(matchCard(makeCtx({ hand: '1m 1m 1m 1m 2m 2m 2m 2m 3m 3m 3m 3m 4m 4m' })).map((p) => p.id),
    ['quad-cascade']);

  // Twin Quads: 1111 2222 333 444, no pair
  const twin = score({ hand: '5s 5s 5s 5s 6s 6s 6s 6s 7s 7s 7s 8s 8s 8s' });
  assert.equal(twin.valid, true);
  assert.equal(twin.handName, 'Twin Quads');
  assert.equal(twin.points, 40);

  // the quad must be natural — with only three 1m the equal-length hand fails
  const broken = score({ hand: '1m 1m 1m 2m 2m 2m 2m 3m 3m 3m 3m 4m 4m 5m' });
  assert.equal(broken.valid, false);
});

/* ------------------------------------------------------------------ *
 * 10. Melds are counted as three-tile sets
 * ------------------------------------------------------------------ */

test('declared pongs and kongs each count as one three-tile set on the card', () => {
  // Three wind pungs exposed, North pung + 5p pair concealed → NEWS.
  const melds = [
    makeMeld('pong', 27, { from: 1 }), // EEE
    makeMeld('pong', 28, { from: 1 }), // SSS
    makeMeld('pong', 29, { from: 1 }), // WWW
  ];
  const res = score({ hand: 'N N N 5p 5p', melds });
  assert.equal(res.valid, true);
  assert.equal(res.handName, 'NEWS');
  assert.equal(res.points, 20);

  // The same three sets declared as kongs (4 physical tiles each) still count
  // as three card tiles each, so the hand is still a 14-tile card hand.
  const kongs = [
    makeMeld('kong', 27, { concealed: true }),
    makeMeld('kong', 28, { concealed: true }),
    makeMeld('kong', 29, { concealed: true }),
  ];
  const kongRes = score({ hand: 'N N N 5p 5p', melds: kongs });
  assert.equal(kongRes.valid, true);
  assert.equal(kongRes.handName, 'NEWS');

  // Sanity: the normalised multiset really is 14 tiles either way.
  assert.equal(naturalCounts(makeCtx({ hand: 'N N N 5p 5p', melds: kongs })).reduce((a, b) => a + b, 0), 14);

  // A concealed chow meld is expanded to its three tiles.
  const chows = [
    makeMeld('chow', parseHand('1m')[0], { from: 1 }), // 123m
    makeMeld('chow', parseHand('4m')[0], { from: 1 }), // 456m
    makeMeld('chow', parseHand('7m')[0], { from: 1 }), // 789m
  ];
  const chowRes = score({ hand: 'E E E P P', melds: chows });
  assert.equal(chowRes.valid, true);
  assert.equal(chowRes.handName, 'Run Sequence');
  assert.equal(chowRes.points, 35);
});

/* ------------------------------------------------------------------ *
 * 11. The remaining named patterns all match real hands
 * ------------------------------------------------------------------ */

test('medium patterns match their natural hands and score their printed value', () => {
  const cases = [
    ['consecutive-pungs', '1m 1m 1m 2m 2m 2m 3m 3m 3m 4m 4m 4m 5m 5m', 30],
    ['like-numbers', '3m 3m 3m 3s 3s 3s 3p 3p 3p E E E P P', 30],
    ['odd-numbers', '1p 1p 1p 3p 3p 3p 5p 5p 5p 7p 7p 7p 9p 9p', 30],
    ['even-numbers', '2s 2s 2s 4s 4s 4s 6s 6s 6s 8s 8s 8s 5s 5s', 30],
  ];
  for (const [id, hand, points] of cases) {
    const res = score({ hand });
    assert.equal(res.valid, true, `${id} should be valid`);
    assert.equal(res.points, points, `${id} points`);
    assert.ok(res.matches.includes(id), `${id} should be among the matches (got ${res.matches})`);
  }
});

test('the high-value joker-driven quint hand needs jokers and pays the penalty', () => {
  // Joker Frenzy: 1m×5 2m×5 3m×2 4m×2 — two jokers supply the two quints.
  const res = score({ hand: '1m 1m 1m 1m 2m 2m 2m 2m 3m 3m 4m 4m', jokers: 2 });

  assert.equal(res.valid, true);
  assert.equal(res.handName, 'Joker Frenzy');
  assert.equal(res.cardValue, 100);
  assert.equal(res.jokersUsed, 2);
  assert.equal(res.points, 100 - 2 * JOKER_PENALTY);
  assert.equal(res.pattern.difficulty, 'hard');
});

/* ------------------------------------------------------------------ *
 * 12. The scorer never mutates the context
 * ------------------------------------------------------------------ */

test('evaluate() does not mutate the ctx it is given', () => {
  const ctx = makeCtx({
    hand: 'E E E S S S W W W N N N 5p 5p',
    melds: [makeMeld('pong', 27, { from: 1 })],
  });
  const beforeConcealed = ctx.concealed.slice();
  const beforeMelds = JSON.stringify(ctx.melds);
  const beforeJokers = ctx.jokers;

  american.scoring.evaluate(ctx);
  american.scoring.evaluate(ctx);

  assert.deepEqual(ctx.concealed, beforeConcealed);
  assert.equal(JSON.stringify(ctx.melds), beforeMelds);
  assert.equal(ctx.jokers, beforeJokers);
});

/* ------------------------------------------------------------------ *
 * 13. A hand filling several patterns scores the best one
 * ------------------------------------------------------------------ */

test('a hand that fills several patterns scores the highest-valued one', () => {
  // Four honour pungs plus an honour pair is "All Honors" (45). It is NOT
  // "Dragon Pungs", which needs a *number* pair, so 45 is the only value.
  const allHonors = score({ hand: 'P P P F F F C C C E E E S S' });
  assert.equal(allHonors.valid, true);
  assert.equal(allHonors.handName, 'All Honors');
  assert.equal(allHonors.points, 45);
  assert.deepEqual(allHonors.matches, ['all-honors']);

  // 222 333 444 555m + 66m is on the card as "Simple Pungs" (25).
  const simple = score({ hand: '2m 2m 2m 3m 3m 3m 4m 4m 4m 5m 5m 5m 6m 6m' });
  assert.equal(simple.valid, true);
  assert.equal(simple.handName, 'Simple Pungs');
  assert.equal(simple.points, 25);

  // Whatever a hand fills, the reported score is always the best of the hits.
  const hits = matchCard(makeCtx({ hand: '2m 2m 2m 3m 3m 3m 4m 4m 4m 5m 5m 5m 6m 6m' }));
  assert.ok(hits.length >= 1);
  assert.equal(hits[0].points, Math.max(...hits.map((p) => p.points)));
  assert.equal(
    bestPatternFor(makeCtx({ hand: '2m 2m 2m 3m 3m 3m 4m 4m 4m 5m 5m 5m 6m 6m' })).id,
    hits[0].id,
  );

  // The joker-heavy quint hand also fills Quad Cascade (50), but Joker Frenzy
  // (100) wins the comparison.
  const frenzy = score({ hand: '1m 1m 1m 1m 2m 2m 2m 2m 3m 3m 4m 4m', jokers: 2 });
  assert.ok(frenzy.matches.includes('joker-frenzy'));
  assert.ok(frenzy.matches.includes('quad-cascade'));
  assert.equal(frenzy.handName, 'Joker Frenzy');
  assert.equal(frenzy.cardValue, 100);
});

/* ------------------------------------------------------------------ *
 * 14. Guard rails
 * ------------------------------------------------------------------ */

test('hands of the wrong size are refused with an explanatory reason', () => {
  const tooFew = score({ hand: 'E E E S S S W W W N N' });       // 11 tiles
  assert.equal(tooFew.valid, false);
  assert.match(tooFew.reason, /14/);

  const tooMany = score({ hand: 'E E E S S S W W W N N N 5p 5p 5p' }); // 15 tiles
  assert.equal(tooMany.valid, false);
  assert.match(tooMany.reason, /14/);
});

test('jokers are tile types 42..49 and never collide with a demand', () => {
  // A joker is not one of the 34 normal types, so it can never be mistaken for
  // "the tile it already is": it is only ever counted in ctx.jokers.
  const ctx = makeCtx({ hand: 'E E E S S S W W W N N N 5p', jokers: 1 });
  assert.equal(ctx.concealed.length, 34);
  assert.equal(ctx.concealed[JOKER_FIRST] ?? 0, 0, 'jokers never live in counts[34]');
  assert.equal(american.scoring.evaluate(ctx).valid, true);

  // A hand whose counts array wrongly carries a joker index still only ever
  // contributes its normal tiles to the card.
  const bogus = new Array(34).fill(0);
  bogus[JOKER_FIRST] = 3; // out of range for the card but harmless
  assert.equal(naturalCounts({ concealed: bogus, melds: [], jokers: 0 }).reduce((a, b) => a + b, 0), 0);
});
