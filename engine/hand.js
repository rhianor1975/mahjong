/**
 * Ultimate Mahjong — hand analysis: decomposition, win detection, shanten and waits.
 *
 * All functions take a "counts" array of length 34 describing the CONCEALED part
 * of a hand (melds already declared are passed separately as a meld count).
 */

import {
  TILE_TYPES, isSuited, isHonor, isTerminal, isTerminalOrHonor, rankOf, suitOf,
} from './tiles.js';

export const ORPHANS = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33]; // 13 terminals & honors

/* ------------------------------------------------------------------ *
 * Standard-form decomposition: 4 sets + 1 pair
 * ------------------------------------------------------------------ */

/**
 * Can `counts` be split into exactly `setsNeeded` sets (pong/chow)?
 * Memoised recursion; `counts` is mutated in place and restored.
 */
export function canFormSets(counts, setsNeeded, i = 0) {
  // find first non-zero tile
  while (i < TILE_TYPES && counts[i] === 0) i++;
  if (i >= TILE_TYPES) return setsNeeded === 0;
  if (setsNeeded === 0) return false;

  // triplet
  if (counts[i] >= 3) {
    counts[i] -= 3;
    const ok = canFormSets(counts, setsNeeded - 1, i);
    counts[i] += 3;
    if (ok) return true;
  }
  // run (chow)
  if (isSuited(i) && rankOf(i) <= 7 && counts[i + 1] > 0 && counts[i + 2] > 0) {
    counts[i]--; counts[i + 1]--; counts[i + 2]--;
    const ok = canFormSets(counts, setsNeeded - 1, i);
    counts[i]++; counts[i + 1]++; counts[i + 2]++;
    if (ok) return true;
  }
  return false;
}

/**
 * All standard decompositions of `counts` into `setsNeeded` sets plus one pair.
 * Returns [{ pair, sets: [{ kind: 'pon'|'chow', tile }] }].
 * A kong declared as a meld is not part of counts, so it never appears here.
 */
export function decomposeStandard(counts, setsNeeded) {
  const results = [];
  const c = counts.slice();
  const seen = new Set();

  const collectSets = (i, remaining, acc) => {
    while (i < TILE_TYPES && c[i] === 0) i++;
    if (i >= TILE_TYPES) {
      if (remaining === 0) {
        const key = acc.map((s) => `${s.kind}:${s.tile}`).sort().join(',');
        if (!seen.has(key)) {
          seen.add(key);
          results.push({ pair: currentPair, sets: acc.slice() });
        }
      }
      return;
    }
    if (remaining === 0) return;

    if (c[i] >= 3) {
      c[i] -= 3;
      acc.push({ kind: 'pon', tile: i });
      collectSets(i, remaining - 1, acc);
      acc.pop();
      c[i] += 3;
    }
    if (isSuited(i) && rankOf(i) <= 7 && c[i + 1] > 0 && c[i + 2] > 0) {
      c[i]--; c[i + 1]--; c[i + 2]--;
      acc.push({ kind: 'chow', tile: i });
      collectSets(i, remaining - 1, acc);
      acc.pop();
      c[i]++; c[i + 1]++; c[i + 2]++;
    }
  };

  let currentPair = -1;
  for (let p = 0; p < TILE_TYPES; p++) {
    if (c[p] < 2) continue;
    c[p] -= 2;
    currentPair = p;
    collectSets(0, setsNeeded, []);
    c[p] += 2;
  }
  return results;
}

/* ------------------------------------------------------------------ *
 * Wild tiles (jokers / 財神 / 百搭)
 *
 * A wild tile stands in for any tile. `decomposeWithJokers` finds every way to
 * complete the hand when some of the tiles are wild, and records which sets
 * were completed by a wild so a scorer can reason about them.
 * ------------------------------------------------------------------ */

/**
 * @param {number[]} counts concealed natural tiles (wilds are NOT counted here)
 * @param {number} setsNeeded sets still to form (4 - declared melds)
 * @param {number} jokers how many wild tiles the hand holds
 * @returns {Array<{pair:number|null, sets:Array, jokersUsed:number}>}
 */
export function decomposeWithJokers(counts, setsNeeded, jokers) {
  const out = [];
  const c = counts.slice();
  let currentPair = null;
  let pairWilds = 0;
  const seen = new Set();

  const record = (sets) => {
    // one entry per distinct shape; the wild placement matters for scoring so
    // the key includes which sets consumed a wild
    const key = [
      currentPair ?? 'w',
      pairWilds,
      ...sets.map((x) => `${x.kind}:${x.tile}:${x.wilds ?? 0}`).sort(),
    ].join('|');
    if (seen.has(key)) return;
    seen.add(key);
    out.push({
      pair: currentPair,
      pairWilds,
      sets,
      jokersUsed: sets.reduce((n, x) => n + (x.wilds ?? 0), 0) + pairWilds,
    });
  };

  const collect = (i, remaining, j, acc) => {
    while (i < TILE_TYPES && c[i] === 0) i++;
    if (remaining === 0) {
      if (j === 0) record(acc.slice());
      return;
    }
    if (i >= TILE_TYPES) {
      // no natural tiles left: the remaining sets are made entirely of wilds
      if (j === remaining * 3) {
        const extra = [];
        for (let k = 0; k < remaining; k++) extra.push({ kind: 'joker', tile: null, wilds: 3 });
        record(acc.concat(extra));
      }
      return;
    }

    // --- triplet of i (may spend wilds if fewer than three copies are held)
    const useI = Math.min(3, c[i]);
    const needJ = 3 - useI;
    if (needJ <= j) {
      c[i] -= useI;
      acc.push({ kind: 'pon', tile: i, wilds: needJ });
      collect(i, remaining - 1, j - needJ, acc);
      acc.pop();
      c[i] += useI;
    }

    // --- runs that contain i (i may be the low, middle or high tile; any
    //     missing companion can be a wild)
    if (isSuited(i)) {
      const rank = rankOf(i);
      for (const offset of [0, 1, 2]) {
        const loRank = rank - offset;
        if (loRank < 1 || loRank > 7) continue;
        const lo = i - offset;
        let need = 0;
        const spend = [];
        for (let k = 0; k < 3; k++) {
          const t = lo + k;
          if (t === i) { spend.push(i); continue; }
          if (c[t] > 0) spend.push(t);
          else need++;
        }
        if (need > j) continue;
        for (const t of spend) c[t]--;
        acc.push({ kind: 'chow', tile: lo, wilds: need });
        collect(i, remaining - 1, j - need, acc);
        acc.pop();
        for (const t of spend) c[t]++;
      }
    }
  };

  for (let p = 0; p < TILE_TYPES; p++) {
    if (c[p] >= 2) {
      c[p] -= 2;
      currentPair = p; pairWilds = 0;
      collect(0, setsNeeded, jokers, []);
      c[p] += 2;
    } else if (c[p] >= 1 && jokers >= 1) {
      c[p] -= 1;
      currentPair = p; pairWilds = 1;
      collect(0, setsNeeded, jokers - 1, []);
      c[p] += 1;
    }
  }
  if (jokers >= 2) {
    currentPair = null; pairWilds = 2;
    collect(0, setsNeeded, jokers - 2, []);
  }
  return out;
}

/** Fast boolean: does the hand complete when `jokers` tiles are wild? */
export function isStandardWinWithJokers(counts, setsNeeded, jokers) {
  if (jokers === 0) return isStandardWin(counts, setsNeeded);
  const total = counts.reduce((a, b) => a + b, 0) + jokers;
  if (total !== setsNeeded * 3 + 2) return false;
  return decomposeWithJokers(counts, setsNeeded, jokers).length > 0;
}

/** Fast boolean: is this a standard winning shape? */
export function isStandardWin(counts, setsNeeded) {
  const c = counts.slice();
  for (let p = 0; p < TILE_TYPES; p++) {
    if (c[p] < 2) continue;
    c[p] -= 2;
    const ok = canFormSets(c, setsNeeded);
    c[p] += 2;
    if (ok) return true;
  }
  return false;
}

/** Seven pairs: 14 concealed tiles forming 7 distinct pairs. */
export function isSevenPairs(counts) {
  let pairs = 0;
  let total = 0;
  for (let t = 0; t < TILE_TYPES; t++) {
    const n = counts[t];
    if (n === 0) continue;
    total += n;
    if (n === 2) pairs++;
    else return false; // any single, triple or quad breaks it
  }
  return total === 14 && pairs === 7;
}

/** Seven pairs when some tiles are wild: every single is patched by a wild. */
export function isSevenPairsWithJokers(counts, jokers) {
  let pairs = 0;
  let singles = 0;
  for (let t = 0; t < TILE_TYPES; t++) {
    const n = counts[t];
    if (n === 0) continue;
    if (n === 2) pairs++;
    else if (n === 1) singles++;
    else return false; // a triplet or quad cannot sit in a seven-pairs hand
  }
  // each single needs one wild to become a pair; leftover wilds make new pairs
  if (singles > jokers) return false;
  let left = jokers - singles;
  pairs += singles;
  if (left % 2 !== 0) return false; // a lone wild cannot pair up
  pairs += left / 2;
  return pairs === 7;
}

/** Thirteen orphans: 13 terminals/honors plus one duplicate. */
export function isThirteenOrphans(counts) {
  let total = 0;
  let dupes = 0;
  let covered = 0;
  for (const t of ORPHANS) {
    const n = counts[t];
    total += n;
    if (n > 0) covered++;
    if (n === 2) dupes++;
    else if (n > 2) return false;
  }
  // no non-orphan tiles allowed
  let others = 0;
  for (let t = 0; t < TILE_TYPES; t++) {
    if (!ORPHANS.includes(t)) others += counts[t];
  }
  return others === 0 && total === 14 && covered === 13 && dupes === 1;
}

/**
 * Does this concealed hand complete a winning shape?
 * @param {number[]} counts concealed tiles (including the winning tile)
 * @param {object} opts { meldCount, allowSevenPairs, allowThirteenOrphans, winForms }
 */
export function winningShape(counts, opts = {}) {
  const {
    meldCount = 0,
    setsTotal = 4,
    allowSevenPairs = true,
    allowThirteenOrphans = true,
    winForms = null,
    jokers = 0,
  } = opts;
  const setsNeeded = setsTotal - meldCount;
  const total = counts.reduce((a, b) => a + b, 0) + jokers;
  if (total !== setsNeeded * 3 + 2) return null;

  const forms = [];
  if (jokers > 0 ? isStandardWinWithJokers(counts, setsNeeded, jokers) : isStandardWin(counts, setsNeeded)) {
    forms.push('standard');
  }
  if (allowSevenPairs && meldCount === 0) {
    if (jokers > 0 ? isSevenPairsWithJokers(counts, jokers) : isSevenPairs(counts)) forms.push('sevenPairs');
  }
  if (allowThirteenOrphans && meldCount === 0 && jokers === 0 && isThirteenOrphans(counts)) {
    forms.push('thirteenOrphans');
  }

  const allowed = winForms ? forms.filter((f) => winForms.includes(f)) : forms;
  return allowed.length ? allowed : null;
}

/* ------------------------------------------------------------------ *
 * Shanten (distance to tenpai). Lower is better; -1 means already won.
 * ------------------------------------------------------------------ */

/**
 * Per-group (one suit, or the honours) reachable (melds, partials, pair) states.
 * Packed as melds*100 + partials*10 + pair.
 */
function groupStates(counts, start, len, allowChow) {
  const c = new Array(len);
  for (let i = 0; i < len; i++) c[i] = counts[start + i];
  const states = new Set();

  const dfs = (i, m, p, pair) => {
    while (i < len && c[i] === 0) i++;
    if (i >= len) { states.add(m * 100 + p * 10 + pair); return; }

    if (c[i] >= 3) { c[i] -= 3; dfs(i, m + 1, p, pair); c[i] += 3; }
    if (allowChow && i + 2 < len && c[i + 1] > 0 && c[i + 2] > 0) {
      c[i]--; c[i + 1]--; c[i + 2]--; dfs(i, m + 1, p, pair); c[i]++; c[i + 1]++; c[i + 2]++;
    }
    if (c[i] >= 2) {
      if (!pair) { c[i] -= 2; dfs(i, m, p, 1); c[i] += 2; }
      c[i] -= 2; dfs(i, m, p + 1, pair); c[i] += 2;
    }
    if (allowChow && i + 1 < len && c[i + 1] > 0) {
      c[i]--; c[i + 1]--; dfs(i, m, p + 1, pair); c[i]++; c[i + 1]++;
    }
    if (allowChow && i + 2 < len && c[i + 2] > 0) {
      c[i]--; c[i + 2]--; dfs(i, m, p + 1, pair); c[i]++; c[i + 2]++;
    }
    c[i]--; dfs(i, m, p, pair); c[i]++;
  };
  dfs(0, 0, 0, 0);
  return [...states];
}

const shantenMemo = new Map();

/**
 * Standard-form shanten. Suits and honours are decomposed independently and
 * then merged, which is exact and roughly two orders of magnitude faster than
 * a whole-hand search.
 */
export function standardShanten(counts, openMelds = 0, setsTotal = 4) {
  let key = '';
  for (let i = 0; i < 34; i++) key += counts[i];
  const memoKey = `${key}|${openMelds}|${setsTotal}`;
  const cached = shantenMemo.get(memoKey);
  if (cached !== undefined) return cached;

  const groups = [
    groupStates(counts, 0, 9, true),
    groupStates(counts, 9, 9, true),
    groupStates(counts, 18, 9, true),
    groupStates(counts, 27, 7, false),
  ];

  let cur = new Set([0]);
  for (const g of groups) {
    const next = new Set();
    for (const a of cur) {
      const am = Math.floor(a / 100);
      const ap = Math.floor(a / 10) % 10;
      const apair = a % 10;
      for (const b of g) {
        const pair = apair + (b % 10);
        if (pair > 1) continue;
        let m = am + Math.floor(b / 100);
        let p = ap + (Math.floor(b / 10) % 10);
        if (m > setsTotal) m = setsTotal;
        if (p > setsTotal) p = setsTotal;
        next.add(m * 100 + p * 10 + pair);
      }
    }
    cur = next;
  }

  let best = 2 * setsTotal;
  for (const v of cur) {
    let m = Math.floor(v / 100) + openMelds;
    let p = Math.floor(v / 10) % 10;
    const pair = v % 10;
    if (m > setsTotal) m = setsTotal;
    if (m + p > setsTotal) p = setsTotal - m;
    const sh = 2 * setsTotal - 2 * m - p - pair;
    if (sh < best) best = sh;
  }

  shantenMemo.set(memoKey, best);
  if (shantenMemo.size > 40000) shantenMemo.clear();
  return best;
}

export function sevenPairsShanten(counts) {
  let pairs = 0;
  let kinds = 0;
  for (let t = 0; t < TILE_TYPES; t++) {
    if (counts[t] > 0) { kinds++; if (counts[t] >= 2) pairs++; }
  }
  return 6 - pairs + Math.max(0, 7 - kinds);
}

export function thirteenOrphansShanten(counts) {
  let covered = 0;
  let dupes = 0;
  for (const t of ORPHANS) {
    if (counts[t] > 0) covered++;
    if (counts[t] >= 2) dupes++;
  }
  return 13 - covered - (dupes > 0 ? 1 : 0);
}

/** Minimum shanten across the allowed forms. */
export function shanten(counts, opts = {}) {
  const {
    meldCount = 0, allowSevenPairs = true, allowThirteenOrphans = true,
    setsTotal = 4, jokers = 0,
  } = opts;
  let best = standardShanten(counts, meldCount, setsTotal);
  if (meldCount === 0) {
    if (allowSevenPairs) best = Math.min(best, sevenPairsShanten(counts));
    if (allowThirteenOrphans) best = Math.min(best, thirteenOrphansShanten(counts));
  }
  // A wild tile closes roughly one gap; this is the standard approximation and
  // it is only used for heuristics (the real check is decomposeWithJokers).
  if (jokers > 0) best = Math.max(-1, best - jokers);
  return best;
}

/* ------------------------------------------------------------------ *
 * Waits — which tiles complete the hand?
 * ------------------------------------------------------------------ */

/**
 * @returns {number[]} tile types that would complete the 13-ish tile concealed hand
 */
export function waitsFor(counts, opts = {}) {
  const {
    meldCount = 0, allowSevenPairs = true, allowThirteenOrphans = true,
    legalTiles = null, setsTotal = 4, jokers = 0,
  } = opts;
  const waits = [];
  const list = legalTiles ?? Array.from({ length: TILE_TYPES }, (_, i) => i);
  for (const t of list) {
    if (counts[t] >= 4) continue;
    counts[t]++;
    const forms = winningShape(counts, { meldCount, allowSevenPairs, allowThirteenOrphans, setsTotal, jokers });
    counts[t]--;
    if (forms) waits.push(t);
  }
  return waits;
}

/** Is the concealed hand tenpai (0 shanten with at least one wait)? */
export function isTenpai(counts, opts = {}) {
  return waitsFor(counts, opts).length > 0;
}

/* ------------------------------------------------------------------ *
 * Wait-shape classification for scoring (fu / yaku)
 * ------------------------------------------------------------------ */

/**
 * Classify how `winTile` completes the hand.
 * @param {number[]} counts concealed tiles INCLUDING winTile
 * @param {number} winTile
 * @param {object} decomposition one entry from decomposeStandard
 * @returns {'ryanmen'|'kanchan'|'penchan'|'shanpon'|'tanki'|'other'}
 */
export function waitShape(counts, winTile, decomposition) {
  if (decomposition.pair === winTile) return 'tanki';
  // find the set that consumes the winning tile
  let best = 'other';
  for (const set of decomposition.sets) {
    if (set.kind === 'pon' && set.tile === winTile) { best = 'shanpon'; continue; }
    if (set.kind !== 'chow') continue;
    const lo = set.tile;
    if (winTile !== lo && winTile !== lo + 1 && winTile !== lo + 2) continue;
    const rank = rankOf(winTile);
    if (rank === 3 && winTile === lo + 2) return 'penchan';
    if (rank === 7 && winTile === lo) return 'penchan';
    if (winTile === lo + 1) return 'kanchan';
    if (winTile === lo || winTile === lo + 2) return 'ryanmen';
  }
  return best;
}

/** True if a decomposition uses only triplets (for toitoi / fu scoring). */
export function isTripletOnly(decomposition) {
  return decomposition.sets.every((s) => s.kind === 'pon');
}

/** Count of concealed triplets in a decomposition (for sanankou scoring). */
export function concealedTripletCount(decomposition, winTile, isTsumo) {
  let n = 0;
  for (const s of decomposition.sets) {
    if (s.kind !== 'pon') continue;
    if (s.tile === winTile && !isTsumo) continue; // completed by ron → open for scoring
    n++;
  }
  return n;
}

export { isSuited, isHonor, isTerminal, isTerminalOrHonor, rankOf, suitOf };

/* ------------------------------------------------------------------ *
 * Laying out a finished hand
 * ------------------------------------------------------------------ */

/** Pick real tiles for each set, leaving gaps where a wild stands in. */
function dealOut(counts, sets) {
  if (!sets.length) return counts.every((n) => n === 0) ? [] : null;
  const [set, ...rest] = sets;
  const want = set.kind === 'chow' ? [set.tile, set.tile + 1, set.tile + 2]
    : new Array(set.kind === 'pair' ? 2 : 3).fill(set.tile);
  // try each way of putting `wilds` gaps into the set
  for (let mask = 0; mask < 1 << want.length; mask++) {
    const gaps = want.filter((_, i) => mask & (1 << i)).length;
    if (gaps !== (set.wilds ?? 0)) continue;
    const c = counts.slice();
    const tiles = want.map((t, i) => {
      if (mask & (1 << i)) return null;
      c[t]--;
      return t;
    });
    if (tiles.some((t) => t != null && c[t] < 0)) continue;
    const others = dealOut(c, rest);
    if (others) return [tiles, ...others];
  }
  return null;
}

/**
 * Split the concealed part of a finished hand into the groups a player would
 * lay on the table: the sets, then the pair. Hands with another shape (seven
 * pairs, thirteen orphans, the American card) are grouped by identical tiles.
 * Every tile appears exactly once; a wild shows as `null`.
 *
 * @param {number[]} concealed natural tiles, including the winning tile
 * @param {object} opts { jokers, setsNeeded, preferred } where `preferred` is
 *   the decomposition the scorer used, when it reports one
 * @returns {Array<Array<number|null>>}
 */
export function winningGroups(concealed, { jokers = 0, setsNeeded = 4, preferred = null } = {}) {
  const total = concealed.reduce((a, b) => a + b, 0) + jokers;
  const shapes = preferred ? [preferred] : [];
  if (total === setsNeeded * 3 + 2) {
    shapes.push(...(jokers ? decomposeWithJokers(concealed, setsNeeded, jokers) : decomposeStandard(concealed, setsNeeded)));
  }
  for (const d of shapes) {
    const groups = dealOut(concealed, [...d.sets, { kind: 'pair', tile: d.pair, wilds: d.pairWilds ?? 0 }]);
    if (groups && groups.flat().filter((t) => t == null).length === jokers) return groups;
  }
  const groups = [];
  concealed.forEach((n, t) => { if (n) groups.push(new Array(n).fill(t)); });
  if (jokers) groups.push(new Array(jokers).fill(null));
  return groups;
}
