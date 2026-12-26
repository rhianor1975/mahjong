/**
 * Ultimate Mahjong — meld model.
 *
 * A meld is { kind, tile, concealed, added, from } where
 *   kind      'chow' | 'pong' | 'kong'
 *   tile      the claimed tile; for a chow this is the LOWEST tile of the run
 *   concealed true for a concealed kong (ankan) or a hand-concealed triplet used in scoring
 *   added     true for a kong added onto an existing pong (kakan)
 *   from      seat index the meld was claimed from, or null for a concealed kong
 */

import { isSuited, rankOf, isHonor, TILE_TYPES } from './tiles.js';

export function makeMeld(kind, tile, extra = {}) {
  return {
    kind,
    tile,
    concealed: extra.concealed ?? false,
    added: extra.added ?? false,
    from: extra.from ?? null,
  };
}

export function meldSize(meld) {
  return meld.kind === 'kong' ? 4 : 3;
}

export function meldTiles(meld) {
  if (meld.kind === 'kong') return [meld.tile, meld.tile, meld.tile, meld.tile];
  if (meld.kind === 'pong') return [meld.tile, meld.tile, meld.tile];
  return [meld.tile, meld.tile + 1, meld.tile + 2];
}

export function isKong(meld) {
  return meld.kind === 'kong';
}

/** Total physical tiles locked in melds (a kong uses 4 of the 13-slot budget as 4 tiles). */
export function meldTileCount(melds) {
  return melds.reduce((n, m) => n + meldSize(m), 0);
}

/** Number of sets represented (a kong still counts as one set). */
export function meldSetCount(melds) {
  return melds.length;
}

/** Every chow a player could form with `tile` as the claimed tile. */
export function chowOptions(tile) {
  if (!isSuited(tile)) return [];
  const rank = rankOf(tile);
  const base = tile - (rank - 1);
  const out = [];
  if (rank >= 3) out.push(base + rank - 3); // (r-2, r-1, r)
  if (rank >= 2 && rank <= 8) out.push(base + rank - 2); // (r-1, r, r+1)
  if (rank <= 7) out.push(base + rank - 1); // (r, r+1, r+2)
  return out;
}

/** Does the concealed hand contain the tiles needed for this chow (excluding the claimed tile)? */
export function canChowWith(counts, meld, claimedTile) {
  const need = new Map();
  for (const t of [meld.tile, meld.tile + 1, meld.tile + 2]) {
    need.set(t, (need.get(t) || 0) + 1);
  }
  need.set(claimedTile, (need.get(claimedTile) || 0) - 1);
  for (const [t, n] of need) {
    if (n <= 0) continue;
    if ((counts[t] || 0) < n) return false;
  }
  return true;
}

export function canPongWith(counts, tile) {
  return (counts[tile] || 0) >= 2;
}

export function canKongWith(counts, tile) {
  return (counts[tile] || 0) >= 3;
}

export function describeMeld(meld) {
  const t = meld.tile;
  if (meld.kind === 'chow') return `chow ${t}-${t + 1}-${t + 2}`;
  if (meld.kind === 'kong' && meld.concealed) return `concealed kong ${t}`;
  if (meld.kind === 'kong') return `kong ${t}`;
  return `pong ${t}`;
}

/** Serializable copy (states are cloned between server and client). */
export function cloneMeld(meld) {
  return { ...meld };
}

export { TILE_TYPES, isHonor };
