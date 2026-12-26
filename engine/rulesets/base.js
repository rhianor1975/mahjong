/**
 * Ultimate Mahjong — ruleset interface.
 *
 * A ruleset is a plain object describing how a variant differs from the
 * baseline. The engine (`engine/game.js`) consults these fields; the variant
 * provides `scoring.evaluate(ctx)` to turn a winning hand into a score.
 *
 * Required fields
 *   id            unique string
 *   name          display name
 *   family        'chinese' | 'japanese' | 'american' | 'asian'
 *   tileSet       { suits, honors, flowers, jokers, omit }
 *   scoring       { evaluate(ctx) -> ScoreResult, settle(ctx) -> Payment[] }
 *
 * `scoring.evaluate(ctx)` receives:
 *   {
 *     concealed   counts[34] of the concealed tiles, INCLUDING the winning tile
 *     melds       declared melds[]
 *     jokers      number of joker tiles in the hand (American)
 *     winTile     tile type that completed the hand
 *     isTsumo     true when self-drawn
 *     isRobKong   true when the win was on an added kong
 *     isLastTile  true when the wall is exhausted on this draw
 *     isFirstTurn true on the very first go-around (heavenly/earthly hands)
 *     seat        seat index 0..3
 *     seatWind    tile type of the winner's wind (27..30)
 *     roundWind   tile type of the prevailing wind (27..30)
 *     riichi      true if the winner declared riichi
 *     ippatsu     true if won within one turn of riichi
 *     doraCount   number of dora in hand (riichi)
 *     uraCount    number of ura-dora in hand (riichi)
 *     state       full game state (read only)
 *   }
 *   and returns { valid, points, fan?, breakdown: [{ name, value }], limit?, handName? }
 *   `valid === false` means the hand does not meet the ruleset's minimum
 *   (e.g. fewer than 3 fan in Hong Kong) and cannot be declared.
 *
 * `scoring.settle(ctx)` receives the win result plus state and returns
 * payments: [{ from: seat|'pot', to: seat, amount }]. `from: null` means the pot.
 */

export const DEFAULT_RULES = {
  chow: true,
  pong: true,
  kong: true,
  concealedKong: true,
  addedKong: true,
  robKong: true,
  chowFromLeftOnly: true,
  minFan: 0,
  yakuRequired: false,
  winForms: ['standard', 'sevenPairs', 'thirteenOrphans'],
  multipleRon: false,
  bloodBattle: false,
  missingSuit: false,
  riichi: false,
  furiten: false,
  dora: false,
  ippatsu: false,
  uraDora: false,
  kanDora: false,
  jokers: false,
  flowers: false,
  flowerReplacement: false,
  deadWall: 0,
  mustHu: false,
  /** forces a claim when a legal claim exists (Sichuan: must pong a pong-able tile) */
  forcedClaims: false,
  /** the wall runs out → flush/exhaustive draw, no tenpai payments */
  tiesAllowed: true,
  /** player who claimed a discard cannot discard the tile they just took */
  kuikaeForbidden: false,
  /** bonus for self-draw / penalty for tsumo loss, expressed in ruleset units */
  tsumoBonus: 0,
  /** Sichuan: a declared missing suit cannot be played */
  discardSuitLimit: null,
};

export const DEFAULT_TILE_SET = {
  suits: [0, 1, 2],
  honors: true,
  flowers: 0,
  jokers: 0,
  copies: 4,
  omit: [],
};

/** Fill in defaults so variant files stay short. */
export function defineRuleset(spec) {
  const ruleset = {
    ...spec,
    rules: { ...DEFAULT_RULES, ...(spec.rules || {}) },
    tileSet: { ...DEFAULT_TILE_SET, ...(spec.tileSet || {}) },
    handSize: spec.handSize ?? 13,
    seats: spec.seats ?? 4,
  };
  if (!ruleset.id) throw new Error('ruleset needs an id');
  if (!ruleset.scoring?.evaluate) throw new Error(`ruleset ${ruleset.id} needs scoring.evaluate`);
  if (!ruleset.scoring.settle) {
    ruleset.scoring.settle = defaultSettle;
  }
  return ruleset;
}

/**
 * Default settlement: the winner takes `points` from the discarder, or from
 * every opponent on a self-draw.
 */
export function defaultSettle({ result, state, ruleset, game }) {
  const winner = result.winner;
  const payments = [];
  const points = result.points;
  const players = game?.players ?? state?.players ?? [];
  if (result.isTsumo) {
    for (const p of players) {
      if (p.seat === winner || p.out) continue;
      payments.push({ from: p.seat, to: winner, amount: points });
    }
  } else if (result.from != null) {
    payments.push({ from: result.from, to: winner, amount: points });
  }
  return payments;
}

/** Human-readable summary of a ruleset for the UI. */
export function describeRuleset(ruleset) {
  const r = ruleset.rules;
  const bits = [];
  bits.push(`${ruleset.seats} players`);
  bits.push(`${ruleset.handSize}-tile hand`);
  if (r.flowers) bits.push('flowers/seasons');
  if (r.jokers) bits.push('jokers');
  if (r.deadWall) bits.push(`dead wall ${r.deadWall}`);
  if (r.riichi) bits.push('riichi');
  if (r.missingSuit) bits.push('missing-suit rule');
  if (r.bloodBattle) bits.push('blood battle');
  if (r.minFan > 0) bits.push(`${r.minFan} fan minimum`);
  if (r.yakuRequired) bits.push('yaku required');
  return bits.join(' · ');
}
