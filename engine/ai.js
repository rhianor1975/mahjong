/**
 * Ultimate Mahjong — opponent AI and the coaching/hint engine.
 *
 * `analyzeDiscards()` ranks every legal discard by shanten distance and tile
 * acceptance (ukeire). It powers both the bots and the in-game hint panel, so
 * what the AI recommends is exactly what the coach explains.
 */

import {
  TILE_TYPES, isSuited, isHonor, isTerminal, isTerminalOrHonor, isWind, isDragon,
  suitOf, rankOf, codeOf, JOKER_FIRST, isJoker,
} from './tiles.js';
import { shanten, waitsFor } from './hand.js';

/** Copies of each tile type still unaccounted for (our hand, rivers, melds). */
export function visibleCounts(game, seat) {
  const st = game.state;
  const seen = new Array(TILE_TYPES).fill(0);
  // our own concealed tiles
  const mine = st.hands[seat].concealed;
  for (let t = 0; t < TILE_TYPES; t++) seen[t] += mine[t];
  // every discard (claimed ones are in melds, but keep them visible)
  for (const river of st.discards) {
    for (const d of river) seen[d.tile]++;
  }
  // open melds of every player
  for (const s of game.players) {
    for (const m of st.hands[s.seat].melds) {
      if (m.kind === 'kong') seen[m.tile] += 4;
      else if (m.kind === 'pong') seen[m.tile] += 3;
      else { seen[m.tile]++; seen[m.tile + 1]++; seen[m.tile + 2]++; }
    }
  }
  // dora indicators are visible to everyone
  for (const ind of st.doraIndicators ?? []) seen[ind]++;
  return seen;
}

export function remainingCopies(game, seat, tile) {
  const seen = visibleCounts(game, seat);
  return Math.max(0, 4 - seen[tile]);
}

/** Win forms allowed by the ruleset. */
function formOpts(game) {
  const r = game.rules;
  return {
    allowSevenPairs: r.winForms.includes('sevenPairs'),
    allowThirteenOrphans: r.winForms.includes('thirteenOrphans'),
    setsTotal: game.ruleset.setsTotal ?? 4,
  };
}

/**
 * Score a 13-tile-ish hand: shanten plus ukeire.
 * @param {number[]} counts
 * @param {object} game
 * @param {number} seat
 * @param {number} meldCount
 */
export function evaluateHandShape(counts, game, seat, meldCount, jokers = 0) {
  const opts = { meldCount, jokers, ...formOpts(game) };
  const sh = shanten(counts, opts);
  if (sh < 0) return { shanten: sh, ukeire: 0, improving: [] };

  const improving = [];
  let ukeire = 0;
  const seen = visibleCounts(game, seat);
  const limit = sh <= 2 ? TILE_TYPES : TILE_TYPES; // always full scan for correctness
  for (let t = 0; t < limit; t++) {
    if (counts[t] >= 4) continue;
    counts[t]++;
    const next = shanten(counts, opts);
    counts[t]--;
    if (next < sh) {
      const left = Math.max(0, 4 - seen[t] - (counts[t] > 0 ? 0 : 0));
      improving.push({ tile: t, left });
      ukeire += left;
    }
  }
  return { shanten: sh, ukeire, improving };
}

/**
 * Rank every legal discard.
 * @returns {Array<{ tile, shanten, ukeire, improving, waits, score, reuse }>}
 */
export function analyzeDiscards(game, seat) {
  const st = game.state;
  const hand = st.hands[seat];
  const tiles = [];
  for (let t = 0; t < TILE_TYPES; t++) if (hand.concealed[t] > 0) tiles.push(t);
  if (hand.jokers > 0) tiles.push(JOKER_FIRST);

  const seen = visibleCounts(game, seat);
  const meldCount = hand.melds.length;
  const opts = { meldCount, jokers: hand.jokers, ...formOpts(game) };
  // Pattern rulesets (American mahjong) are driven by the published card, where
  // shanten is meaningless: rank discards by how many card tiles they keep.
  const card = game.ruleset?.handCard?.length ? game.ruleset.handCard : null;
  const out = [];

  for (const tile of new Set(tiles)) {
    const counts = hand.concealed.slice();
    if (!isJoker(tile)) counts[tile]--;
    else continue; // never discard a joker
    const { shanten: sh, ukeire, improving } = evaluateHandShape(counts, game, seat, meldCount, hand.jokers);
    const waits = sh === 0 ? waitsFor(counts, opts) : [];

    // ---- tie-breakers ------------------------------------------------
    // `keepValue` measures how much we lose by throwing this tile away, so a
    // HIGHER value means a worse discard.
    const keep = hand.concealed[tile]; // copies held before the discard
    let neighbours = 0;
    if (isSuited(tile)) {
      const rank = rankOf(tile);
      for (let d = -2; d <= 2; d++) {
        if (d === 0) continue;
        const r = rank + d;
        if (r < 1 || r > 9) continue;
        neighbours += counts[tile + d] ?? 0; // counts is the post-discard hand
      }
    }
    const isolated = keep === 1 && neighbours === 0 ? 1 : 0;

    let keepValue = 0;
    if (isSuited(tile)) {
      // middle tiles connect to more runs than terminals do
      keepValue += 3 - Math.abs(rankOf(tile) - 5) * 0.4;
      keepValue += neighbours * 0.6;
    }
    if (keep >= 2) keepValue += 4; // a pair is a set in waiting
    if (isTerminal(tile) || isHonor(tile)) keepValue -= 1.5;
    if (isolated) keepValue -= 2.5;
    const valueHonor = isDragon(tile) || tile === game.players[seat].wind || tile === game.roundWind;
    if (valueHonor && keep >= 2) keepValue += 2.5;

    // shanten dominates; ukeire breaks ties; then keep the more useful tiles
    let score = (100 - sh * 1000) + ukeire * 10 - keepValue * 2;
    let fit = null;
    if (card) {
      fit = cardFit(counts, hand.jokers, card);
      // the card decision dwarfs the generic shape heuristic
      score = fit.filled * 100000 + (fit.pattern.points ?? 0) * 10 - keepValue;
    }
    out.push({
      tile,
      shanten: sh,
      ukeire,
      improving,
      waits,
      score,
      cardFit: fit ? { filled: fit.filled, holes: fit.holes, pattern: fit.pattern.name } : null,
      isolated,
      keepValue,
      remaining: Math.max(0, 4 - seen[tile]),
    });
  }

  out.sort((a, b) => b.score - a.score);
  return out;
}


/* ------------------------------------------------------------------ *
 * Card-aware play (American mahjong)
 * ------------------------------------------------------------------ */

/**
 * How close is this hand to a pattern on the published card?
 *
 * A pattern is a set of "demands": 14-tile multisets. A hand fits a demand by
 * the number of tiles it already supplies, with jokers filling the largest
 * holes available. Higher `filled` means fewer draws are needed.
 *
 * @returns {{filled:number, matched:number, holes:number, wildsUsed:number, pattern:object}|null}
 */
export function cardFit(counts, jokers, card) {
  if (!card?.length) return null;
  let best = null;
  for (const pattern of card) {
    const demands = pattern.demands?.length ? pattern.demands : [pattern];
    for (const demand of demands) {
      const dc = demand.counts;
      if (!dc) continue;
      let matched = 0;
      for (let t = 0; t < TILE_TYPES; t++) {
        const held = counts[t] || 0;
        const want = dc[t] || 0;
        matched += held < want ? held : want;
      }
      const holes = (demand.total ?? 14) - matched;
      const wildsUsed = Math.min(jokers, holes);
      const filled = matched + wildsUsed;
      // Rank by how complete the hand is, then by how few wilds it costs (a
      // joker is worth points and flexibility), then by the pattern's value.
      const score = filled * 100000 - wildsUsed * 1000 + (pattern.points ?? 0);
      if (!best || score > best.score) {
        best = { score, filled, matched, holes, wildsUsed, pattern };
      }
    }
  }
  return best;
}

/* ------------------------------------------------------------------ *
 * Defence against a riichi / tenpai opponent
 * ------------------------------------------------------------------ */

/** Tiles already discarded by `opponent` — the safest concrete suit tiles. */
function isSafeAgainst(game, opponent, tile) {
  const river = game.state.discards[opponent];
  if (river.some((d) => d.tile === tile && !d.claimed)) return true;
  // honours seen three times are safest, but keep it simple
  return false;
}

function anyOpponentRiichi(game, seat) {
  return game.players.some((p) => p.seat !== seat && !p.out && game.state.hands[p.seat].riichi);
}

/**
 * Full coaching report for the current discard decision.
 * @returns {{
 *   candidates: Array, best: object|null,
 *   advice: string, why: string[], danger: string|null
 * }}
 */
export function hintFor(game, seat) {
  const st = game.state;
  const actions = game.actionsFor(seat);
  const discards = actions.filter((a) => a.type === 'discard');
  // a void suit (Sichuan) or a riichi hand limits what may be thrown
  const legal = new Set(discards.map((a) => a.tile));
  const candidates = discards.length ? analyzeDiscards(game, seat).filter((c) => legal.has(c.tile)) : [];

  const win = actions.find((a) => a.type === 'tsumo');
  const dangerSeats = game.players.filter((p) => p.seat !== seat && !p.out && st.hands[p.seat].riichi);

  let best = candidates[0] ?? null;
  if (dangerSeats.length && candidates.length > 1) {
    const danger = dangerSeats[0];
    const safe = candidates.find((c) => c.shanten <= best.shanten + 1 && isSafeAgainst(game, danger.seat, c.tile));
    if (safe) best = safe;
  }

  const why = [];
  if (best) {
    why.push(`Shanten ${best.shanten}: ${describeShanten(best.shanten)}`);
    if (best.waits?.length) {
      why.push(`Waits on ${best.waits.map((t) => codeOf(t)).join(', ')} (${best.ukeire} tiles live)`);
    } else if (best.improving?.length) {
      const list = best.improving.slice().sort((a, b) => b.left - a.left).slice(0, 5)
        .map((i) => `${codeOf(i.tile)}×${i.left}`).join(', ');
      why.push(`Improves on ${list} (${best.ukeire} tiles live)`);
    }
    why.push(`Discarding ${codeOf(best.tile)} keeps ${candidates.length ? 'the best shape' : 'shape'} (score ${Math.round(best.score)})`);
  }

  let advice = 'Discard';
  if (win) advice = 'You can win now — declare the win';
  else if (best) advice = `Discard ${codeOf(best.tile)}`;
  if (dangerSeats.length) advice += ' — careful: opponent declared riichi';

  if (best?.cardFit) {
    why.unshift(
      `Aiming at ${best.cardFit.pattern} — ${best.cardFit.holes} tile${best.cardFit.holes === 1 ? '' : 's'} short`
      + (best.cardFit.filled >= 13 ? ' (one away!)' : ''),
    );
  }

  return {
    candidates,
    best,
    advice,
    why,
    danger: dangerSeats.length ? dangerSeats.map((d) => d.name) : null,
  };
}

export function describeShanten(n) {
  if (n < 0) return 'complete';
  if (n === 0) return 'tenpai (one tile away)';
  if (n === 1) return 'one tile from tenpai';
  return `${n} tiles from tenpai`;
}

/* ------------------------------------------------------------------ *
 * Bot decision making
 * ------------------------------------------------------------------ */

const AI_LEVELS = {
  easy: { claimAggression: 0.25, riichi: 0.5, defense: 0, blunder: 0.35 },
  normal: { claimAggression: 0.6, riichi: 0.85, defense: 0.6, blunder: 0.08 },
  hard: { claimAggression: 0.85, riichi: 1, defense: 1, blunder: 0 },
};

/**
 * Pick an action for an AI seat.
 * @param {object} game
 * @param {number} seat
 * @param {{level?: 'easy'|'normal'|'hard', rng?: object}} opts
 */
export function chooseAction(game, seat, opts = {}) {
  const level = AI_LEVELS[opts.level ?? 'normal'];
  const rng = opts.rng ?? game.rng ?? makeFallbackRng();
  const actions = game.actionsFor(seat);
  if (!actions.length) return null;

  const ofType = (t) => actions.filter((a) => a.type === t);

  // ---- Sichuan: void the suit we hold the fewest tiles of ---------------
  const suitChoices = ofType('missingSuit');
  if (suitChoices.length) {
    const hand = game.state.hands[seat];
    const counts = [0, 0, 0];
    for (let t = 0; t < TILE_TYPES; t++) {
      if (isSuited(t)) counts[suitOf(t)] += hand.concealed[t];
    }
    let best = suitChoices[0];
    let lowest = Infinity;
    for (const choice of suitChoices) {
      const n = counts[choice.suit] ?? 0;
      if (n < lowest) { lowest = n; best = choice; }
    }
    return best;
  }

  // ---- always take a win -------------------------------------------------
  const tsumo = ofType('tsumo')[0];
  if (tsumo) return tsumo;
  const ron = ofType('ron')[0];
  if (ron) {
    // mustHu rulesets only ever offer the win
    if (game.rules.mustHu || rng.next() < 0.96) return ron;
  }

  // ---- riichi ------------------------------------------------------------
  const riichi = ofType('riichi')[0];
  if (riichi && rng.next() < level.riichi) {
    const shape = analyzeDiscards(game, seat)[0];
    // only riichi a decent shape
    if (shape && shape.shanten === 0) return riichi;
  }

  // ---- claims ------------------------------------------------------------
  const claims = actions.filter((a) => ['pong', 'chow', 'kong'].includes(a.type));
  if (claims.length && rng.next() < level.claimAggression) {
    const chosen = chooseClaim(game, seat, claims, level, rng);
    if (chosen) return chosen;
  }

  // ---- kongs from hand ---------------------------------------------------
  const kan = ofType('kan');
  if (kan.length && game.rules.concealedKong) {
    // concealed kong when it does not wreck the hand
    const best = kan[0];
    const withoutKan = kan.filter((k) => k.concealed);
    if (withoutKan.length && rng.next() < 0.7) {
      const before = analyzeDiscards(game, seat)[0]?.shanten ?? 9;
      // a concealed kong of a tile that is part of a run is a bad idea
      if (before <= 2) return withoutKan[0];
    }
  }

  // ---- pass on claims we are not taking ----------------------------------
  const discards = ofType('discard');
  if (discards.length) {
    return pickDiscard(game, seat, discards, level, rng);
  }
  const pass = ofType('pass')[0];
  if (pass) return pass;
  return actions[0];
}

function pickDiscard(game, seat, discards, level, rng) {
  const ranked = analyzeDiscards(game, seat);
  const legal = new Set(discards.map((d) => d.tile));
  const pool = ranked.filter((c) => legal.has(c.tile));

  if (!pool.length) return discards[0];
  if (rng.next() < level.blunder) return rng.pick(discards);

  const top = pool[0];
  // defence: when an opponent is in riichi, prefer a tile they have discarded
  if (level.defense > 0 && anyOpponentRiichi(game, seat)) {
    const dangerous = game.players.find((p) => p.seat !== seat && !p.out && game.state.hands[p.seat].riichi);
    const nearBest = pool.filter((c) => c.shanten <= top.shanten + 1);
    const safe = nearBest.filter((c) => isSafeAgainst(game, dangerous.seat, c.tile));
    if (safe.length) return { type: 'discard', tile: safe[0].tile };
  }
  return { type: 'discard', tile: top.tile };
}

function chooseClaim(game, seat, claims, level, rng) {
  // A card hand is completed by drawing into a pattern; exposing a meld fixes
  // tiles in place and rarely helps, so the bot simply never calls.
  if (game.ruleset?.handCard?.length) return null;
  const hand = game.state.hands[seat];
  const before = analyzeDiscards(game, seat);
  const beforeShanten = before[0]?.shanten ?? 9;
  const closed = hand.melds.every((m) => m.concealed);

  // in riichi, claiming opens the hand and forfeits yaku — be picky
  const riichiStyle = game.rules.yakuRequired;

  for (const claim of claims) {
    const tile = claim.tile;
    const kind = claim.type;
    const counts = hand.concealed.slice();

    if (kind === 'pong') { counts[tile] -= 2; }
    else if (kind === 'kong') { counts[tile] -= 3; }
    else if (kind === 'chow') {
      const lo = claim.tile;
      const claimed = claim.claimed ?? tile;
      for (const t of [lo, lo + 1, lo + 2]) if (t !== claimed) counts[t]--;
    }

    const newMelds = hand.melds.length + 1;
    const after = evaluateHandShape(counts, game, seat, newMelds, hand.jokers);
    const gain = beforeShanten - after.shanten;

    if (kind === 'kong' && !riichiStyle) return claim; // free points, same shape
    if (gain > 0 && !riichiStyle) return claim;
    if (gain > 0 && riichiStyle && !closed) return claim; // already open, take the speed
    if (gain >= 2 && riichiStyle && closed && rng.next() < 0.35) {
      // opening up is justified by a big shape gain
      return claim;
    }
  }
  return null;
}

function makeFallbackRng() {
  return {
    next: () => Math.random(),
    pick: (arr) => arr[Math.floor(Math.random() * arr.length)],
  };
}

export { AI_LEVELS };
