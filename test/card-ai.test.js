/**
 * The AI must play toward the published card in pattern rulesets — otherwise
 * American mahjong can never be won, because a card hand is not a
 * four-sets-plus-pair shape.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { Game, PHASES } from '../engine/game.js';
import { getRuleset } from '../engine/rulesets/index.js';
import { analyzeDiscards, chooseAction, cardFit, hintFor } from '../engine/ai.js';
import { makeRng } from '../engine/rng.js';
import { parseHand, toCounts, codeOf } from '../engine/tiles.js';

const american = getRuleset('american');

test('cardFit measures how many card tiles a hand already supplies', () => {
  const card = american.handCard;
  // EEE SSS WWW NNN + a pair is the NEWS pattern
  const counts = toCounts(parseHand('E E E S S S W W W N N N 5p 5p'));
  const fit = cardFit(counts, 0, card);
  assert.ok(fit, 'a fit was found');
  assert.equal(fit.holes, 0, 'a complete card hand has no holes');
  assert.equal(fit.matched, 14);
  assert.equal(fit.pattern.name, 'NEWS');

  // one tile away
  const near = toCounts(parseHand('E E E S S S W W W N N N 5p 9m'));
  const nearFit = cardFit(near, 0, card);
  assert.ok(nearFit.holes >= 1, 'a broken hand has holes');

  // a joker fills a hole
  const withJoker = cardFit(toCounts(parseHand('E E E S S S W W W N N N 5p')), 1, card);
  assert.equal(withJoker.filled >= 14, true, 'the joker completes the pattern');
});

test('the AI discards toward the card, not toward shanten', () => {
  const game = new Game({ ruleset: american, seed: 3, players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }] });
  game.start();

  // a hand one tile from NEWS plus an unrelated 9m: the 9m must go
  game.state.hands[0].concealed = toCounts(parseHand('E E E S S S W W W N N N 5p 9m'));
  game.state.hands[0].melds = [];
  game.state.turn = 0;
  game.state.phase = PHASES.DISCARD;

  const ranked = analyzeDiscards(game, 0);
  assert.ok(ranked.length > 0);
  assert.equal(codeOf(ranked[0].tile), '9m', `expected 9m to be discarded, got ${codeOf(ranked[0].tile)}`);
  assert.equal(ranked[0].cardFit.pattern, 'NEWS');
  assert.equal(ranked[0].cardFit.holes, 1, 'one tile short of the pattern');

  const hint = hintFor(game, 0);
  assert.match(hint.advice, /Discard 9m/);
  assert.ok(hint.why.some((line) => /Aiming at NEWS/.test(line)), `hint explains the target: ${hint.why.join(' | ')}`);
});

test('American games produce wins when the AI plays the card', () => {
  let wins = 0;
  let draws = 0;
  let stuck = 0;
  for (let seed = 1; seed <= 16; seed++) {
    const game = new Game({
      ruleset: american,
      seed: seed * 101,
      players: [{ name: 'A', isAI: true }, { name: 'B', isAI: true }, { name: 'C', isAI: true }, { name: 'D', isAI: true }],
    });
    game.start();
    const rng = makeRng(seed * 13);
    let guard = 0;
    while (game.state.phase !== PHASES.ENDED && guard++ < 4000) {
      const seat = game.currentSeats()[0];
      if (seat == null) break;
      const actions = game.actionsFor(seat);
      if (!actions.length) break;
      game.act(seat, chooseAction(game, seat, { level: 'normal', rng }) ?? actions[0]);
    }
    if (game.state.phase !== PHASES.ENDED) { stuck++; continue; }
    if (game.state.result.type === 'win') {
      wins++;
      const total = game.players.reduce((n, p) => n + p.score, 0);
      assert.equal(total, 0, `seed ${seed} settlements are zero-sum`);
    } else {
      draws++;
    }
  }
  assert.equal(stuck, 0, 'no American game stalls');
  assert.ok(wins > 0, `expected some wins, got ${wins} wins / ${draws} draws`);
});

test('card rulesets do not change the AI for ordinary rulesets', () => {
  const game = new Game({
    ruleset: getRuleset('hongkong'),
    seed: 4,
    players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }],
  });
  game.start();
  game.state.hands[0].concealed = toCounts(parseHand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p 9p'));
  game.state.hands[0].melds = [];
  game.state.turn = 0;
  game.state.phase = PHASES.DISCARD;
  const ranked = analyzeDiscards(game, 0);
  assert.equal(ranked[0].cardFit, null, 'no card fit for a non-card ruleset');
  assert.equal(codeOf(ranked[0].tile), '9p', 'ordinary shanten play is unchanged');
});

test('regression: a card pattern that needs fewer wilds wins the tie', () => {
  // With two jokers in hand, both NEWS and All Honors can reach 14 tiles on
  // this hand — but All Honors would burn both wilds (worth points each).
  const card = american.handCard;
  const counts = toCounts(parseHand('E E E S S S W W W N N N 5p 9m'));

  for (const jokers of [0, 1, 2]) {
    const fit = cardFit(counts, jokers, card);
    assert.equal(fit.pattern.name, 'NEWS', `with ${jokers} jokers the target is still NEWS`);
    assert.equal(fit.holes, 1, 'it is one tile short');
    assert.ok(fit.wildsUsed <= 1, `it spends at most one wild (spent ${fit.wildsUsed})`);
  }

  // and the coach agrees, at any joker count
  for (const jokers of [0, 1, 2]) {
    const game = new Game({ ruleset: american, seed: 3, players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }] });
    game.start();
    game.state.hands[0].concealed = counts.slice();
    game.state.hands[0].melds = [];
    game.state.hands[0].jokers = jokers;
    game.state.turn = 0;
    game.state.phase = PHASES.DISCARD;
    const hint = hintFor(game, 0);
    assert.ok(hint.why.some((l) => /Aiming at NEWS/.test(l)), `hint with ${jokers} jokers: ${hint.why.join(' | ')}`);
  }
});
