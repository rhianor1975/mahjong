/**
 * Ultimate Mahjong — saving and resuming a local game.
 *
 * The engine serialises a hand completely (wall order, every hand, the claim
 * window, variant scratch space), so a resumed game continues exactly as if
 * the tab had never been closed. Only local play is saved: online rooms live
 * on the server and are re-joined through the room code.
 */

import { Game } from '../../engine/game.js';
import { getRuleset } from '../../engine/rulesets/index.js';

const KEY = 'ultimate-mahjong.save.v1';

/** Persist the current local session. Failures are never fatal. */
export function saveGame({ session, game, viewSeat, revealedSeat }) {
  if (!game || !session) return false;
  if (session.mode === 'online') return false;
  try {
    localStorage.setItem(KEY, JSON.stringify({
      savedAt: Date.now(),
      session,
      game: game.toJSON(),
      viewSeat,
      revealedSeat,
    }));
    return true;
  } catch {
    return false; // private mode / quota — playing continues regardless
  }
}

/** Read a resumable save, or null. */
export function loadSave() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data?.game?.state) return null;
    if (data.game.format !== 'ultimate-mahjong.game') return null;
    return data;
  } catch {
    return null;
  }
}

export function clearSave() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** A short description for the menu card. */
export function describeSave(data = loadSave()) {
  if (!data) return null;
  const rulesetId = data.game.rulesetId;
  let rulesetName = rulesetId;
  try {
    rulesetName = getRuleset(rulesetId).name;
  } catch {
    /* unknown ruleset — still show something */
  }
  const mode = data.session?.mode === 'hotseat' ? 'Hotseat' : 'Single player';
  const mins = Math.max(0, Math.round((Date.now() - (data.savedAt ?? Date.now())) / 60000));
  const when = mins < 1 ? 'just now' : mins < 60 ? `${mins} min ago` : `${Math.round(mins / 60)} h ago`;
  return {
    rulesetId,
    rulesetName,
    handNumber: data.session?.handNumber ?? 1,
    mode,
    when,
    savedAt: data.savedAt,
  };
}

/**
 * Restore a saved game into the app and put the player back at the table.
 * @returns {boolean} true when a game was resumed
 */
export function resumeSaved(app) {
  const data = loadSave();
  if (!data) return false;

  let ruleset;
  try {
    ruleset = getRuleset(data.game.rulesetId);
  } catch {
    clearSave();
    return false;
  }

  let game;
  try {
    game = Game.fromJSON(data.game, ruleset);
  } catch {
    clearSave(); // corrupt or incompatible save — never brick the app
    return false;
  }

  app.adoptGame({
    game,
    session: data.session,
    viewSeat: data.viewSeat ?? 0,
    revealedSeat: data.revealedSeat ?? 0,
  });
  return true;
}
