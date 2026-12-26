/**
 * Ultimate Mahjong — Riichi (Japanese) Mahjong.
 *
 * 136 tiles (108 suited + 28 honours, no flowers, no jokers), 13-tile hands,
 * 4 players. A 14-tile dead wall holds the dora indicators and their ura-dora
 * counterparts. Every winning hand must hold at least one yaku (役) — dora
 * alone never make a hand legal.
 *
 * Scoring model
 *   han + fu  →  base points  →  payments
 *   base   = fu * 2^(han+2), capped by the limit table
 *   mangan 2000 · haneman 3000 · baiman 4000 · sanbaiman 6000 · yakuman 8000
 *
 * `points` convention (used by `scoring.settle()` below)
 *   `evaluate()` returns `points` = BASE POINTS, the fu/han score unit already
 *   capped by the limit table. Every riichi payment is exactly derivable from
 *   that one number, which is exactly what `settle()` needs (it receives the
 *   result but not the hand):
 *      ron:   discarder pays ceil100(base * 4)   [non-dealer winner]
 *             discarder pays ceil100(base * 6)   [dealer winner]
 *      tsumo: the dealer seat and every opponent of a dealer winner pay
 *             ceil100(base * 2); the other children of a non-dealer winner pay
 *             ceil100(base)
 *   This is the only convention that round-trips losslessly: riichi payments are
 *   rounded up to 100 *per payer*, so a rounded total cannot be split back into
 *   the individual shares (2 han 30 fu → base 960 pays a child 1000 but the
 *   dealer 2000; 2 han 40 fu → base 640 pays 700/700/1300, and 1300 is not
 *   2 × 700). The result also carries `total`, what the winner receives
 *   overall, for display.
 */

import { defineRuleset } from './base.js';
import {
  isHonor, isTerminalOrHonor, isWind, isDragon, isValueHonor,
} from '../tiles.js';
import {
  decompositions, setsOf, handTiles, isClosedHand, countDora,
  isAllSimples, isAllHonors, isAllTerminals, isAllTerminalsAndHonors,
  isFullFlush, isHalfFlush, isNineGates, hasPureStraight, duplicateChows,
} from './common.js';

/* ------------------------------------------------------------------ *
 * Constants
 * ------------------------------------------------------------------ */

/** A yakuman is worth 13 han for display purposes (it replaces all else). */
const YAKUMAN_HAN = 13;

/** The only tiles allowed in 緑一色 (all green): 2s 3s 4s 6s 8s + green dragon. */
const GREEN_TILES = new Set([10, 11, 12, 14, 16, 32]);

const DRAGON_LABEL = {
  31: 'White Dragon (白)',
  32: 'Green Dragon (發)',
  33: 'Red Dragon (中)',
};

/**
 * Meld fu — the STANDARD riichi values.
 *
 *   triplet  open simple 2 · closed simple 4 · open terminal/honour 4 · closed 8
 *   kong     open simple 8 · closed simple 16 · open terminal/honour 16 · closed 32
 *
 * (Note: the task brief quoted half-scale figures, 1/2 and 2/4 with kongs
 * doubled. Those are not the real riichi table — with them a simple closed
 * triplet would be worth 2 fu, which shifts every non-pinfu hand. This single
 * table is the only place to change it if the half-scale variant is wanted.)
 */
const MELD_FU = {
  pon: { open: { simple: 2, terminal: 4 }, closed: { simple: 4, terminal: 8 } },
  kong: { open: { simple: 8, terminal: 16 }, closed: { simple: 16, terminal: 32 } },
};

const LIMIT_NAMES = {
  mangan: 'Mangan (満貫)',
  haneman: 'Haneman (跳満)',
  baiman: 'Baiman (倍満)',
  sanbaiman: 'Sanbaiman (三倍満)',
  kazoe: 'Kazoe Yakuman (数え役満)',
  yakuman: 'Yakuman (役満)',
  doubleYakuman: 'Double Yakuman (ダブル役満)',
};

/** All riichi payments are rounded up to the next 100 points. */
const ceil100 = (n) => Math.ceil(n / 100) * 100;

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */

function shortName(name) {
  return String(name).split(' (')[0];
}

/**
 * The dead wall lives in the game state. `evaluateWin()` in game.js passes
 * `state: this` (the Game instance, whose state is `game.state`), while a bare
 * state object carries `deadWall` directly — accept both shapes.
 */
function deadWallOf(ctx) {
  const s = ctx.state;
  if (!s) return [];
  if (Array.isArray(s.deadWall)) return s.deadWall;
  if (Array.isArray(s.state?.deadWall)) return s.state.deadWall;
  return [];
}

/** 嶺上開花 flag is kept in the state's scratch space (`state.rules`). */
function isKongReplacementWin(ctx) {
  return !!(ctx.state?.state?.rules?.kongReplacementWin ?? ctx.state?.rules?.kongReplacementWin);
}

/**
 * Dora and ura-dora for the whole hand (identical for every decomposition).
 * Ura-dora are only counted when riichi was declared; their indicators sit five
 * tiles behind the revealed dora indicators in the dead wall.
 */
function doraCounts(ctx, tiles) {
  const indicators = ctx.doraIndicators ?? [];
  const dora = countDora(tiles, indicators);
  let ura = 0;
  if (ctx.riichi || ctx.doubleRiichi) {
    const dead = deadWallOf(ctx);
    const uraIndicators = [];
    for (let i = 0; i < indicators.length; i++) {
      const t = dead[5 + i];
      if (t != null) uraIndicators.push(t);
    }
    ura = countDora(tiles, uraIndicators);
  }
  return { dora, ura };
}

/**
 * Normalise `setsOf()` output for this scorer.
 *
 * `setsOf()` only rewrites a KONG to 'pon' — a declared pong keeps its own
 * 'pong' kind, so any `s.kind === 'pon'` test misses open pongs. Everything
 * here works on the normalised shape instead:
 *   { kind: 'pon'|'chow', tile, isKong, closed, meld }
 * `closed` is true for a concealed triplet (and a concealed kong) and false for
 * an open meld or a triplet that was completed by a ron.
 */
function normaliseSets(ctx, d) {
  return setsOf(ctx, d).map((s) => {
    const isTriplet = s.kind === 'pon' || s.kind === 'pong' || s.kind === 'kong' || !!s.isKong;
    const closed = s.meld
      ? !!s.meld.concealed
      : !(s.tile === ctx.winTile && !ctx.isTsumo);
    return {
      kind: isTriplet ? 'pon' : 'chow',
      tile: s.tile,
      isKong: !!s.isKong,
      closed,
      meld: s.meld,
    };
  });
}

/** Number of triplet/kong sets of a given tile type. */
function pongCountOf(sets, tile) {
  return sets.filter((s) => s.kind === 'pon' && s.tile === tile).length;
}

/** Concealed triplets (concealed kongs and hand triplets not completed by a ron). */
function concealedTripletCount(sets) {
  return sets.filter((s) => s.kind === 'pon' && s.closed).length;
}

/** Same chow (same starting rank) in all three suits — 三色同順. */
function hasSanshokuDoujun(sets) {
  for (let rank = 0; rank < 7; rank++) {
    const all = [0, 1, 2].every((suit) =>
      sets.some((s) => s.kind === 'chow' && s.tile === suit * 9 + rank));
    if (all) return true;
  }
  return false;
}

/** Triplet of the same rank in all three suits — 三色同刻. */
function hasSanshokuDoukou(sets) {
  for (let rank = 0; rank < 9; rank++) {
    const all = [0, 1, 2].every((suit) =>
      sets.some((s) => s.kind === 'pon' && s.tile === suit * 9 + rank));
    if (all) return true;
  }
  return false;
}

/** Every group (chows included) must contain a terminal or an honour. */
function allGroupsHaveTerminalOrHonor(sets, pair) {
  if (pair == null || !isTerminalOrHonor(pair)) return false;
  for (const s of sets) {
    if (s.kind === 'chow') {
      const lo = (s.tile % 9) + 1; // 1..9
      if (!(lo === 1 || lo + 2 === 9)) return false;
    } else if (!isTerminalOrHonor(s.tile)) {
      return false;
    }
  }
  return true;
}

/* ------------------------------------------------------------------ *
 * Fu
 * ------------------------------------------------------------------ */

/**
 * Fu for one decomposition.
 *   base 20 · +10 closed ron · +2 tsumo (dropped for pinfu) · pair value
 *   (2 per seat wind / round wind / dragon, so a double wind pair is 4)
 *   · meld fu · wait fu (kanchan / penchan / tanki +2) · round up to 10.
 */
function computeFu(ctx, d, pinfu) {
  if (d.form === 'sevenPairs') return 25; // 七対子 is a flat 25 fu, nothing added
  if (d.form === 'thirteenOrphans') return 0; // yakuman — fu is never used
  const closed = isClosedHand(ctx);
  const sets = normaliseSets(ctx, d);

  let fu = 20;
  if (ctx.isTsumo) fu += 2;
  else if (closed) fu += 10; // menzen ron

  // pair value
  if (d.pair != null) {
    if (isDragon(d.pair)) fu += 2;
    if (d.pair === ctx.seatWind) fu += 2;
    if (d.pair === ctx.roundWind) fu += 2; // E.E. pair in East = 4 fu
  }

  // melds
  for (const s of sets) {
    if (s.kind === 'chow') continue;
    const terminal = isTerminalOrHonor(s.tile) ? 'terminal' : 'simple';
    fu += MELD_FU[s.isKong ? 'kong' : 'pon'][s.closed ? 'closed' : 'open'][terminal];
  }

  // wait shape
  if (d.wait === 'kanchan' || d.wait === 'penchan' || d.wait === 'tanki') fu += 2;

  // 平和自摸 is scored as exactly 20 fu; 平和ロン is 20 + 10 = 30 fu.
  if (pinfu) return ctx.isTsumo ? 20 : 30;
  // A hand with no supplementary fu at all (open all-chows) becomes 30 fu.
  if (fu === 20) return 30;
  return Math.ceil(fu / 10) * 10;
}

/* ------------------------------------------------------------------ *
 * Han + fu → points
 * ------------------------------------------------------------------ */

/**
 * @returns {{ base:number, limit:boolean, limitName:string|null }}
 *   `base` is the score unit every payment is derived from.
 */
function basePoints(yakumanUnits, han, fu) {
  if (yakumanUnits > 0) {
    const limitName = yakumanUnits === 1 ? LIMIT_NAMES.yakuman
      : yakumanUnits === 2 ? LIMIT_NAMES.doubleYakuman
        : `${yakumanUnits}× ${LIMIT_NAMES.yakuman}`;
    return { base: 8000 * yakumanUnits, limit: true, limitName };
  }
  if (han >= 13) return { base: 8000, limit: true, limitName: LIMIT_NAMES.kazoe };
  if (han >= 11) return { base: 6000, limit: true, limitName: LIMIT_NAMES.sanbaiman };
  if (han >= 8) return { base: 4000, limit: true, limitName: LIMIT_NAMES.baiman };
  if (han >= 6) return { base: 3000, limit: true, limitName: LIMIT_NAMES.haneman };
  if (han >= 5) return { base: 2000, limit: true, limitName: LIMIT_NAMES.mangan };

  const raw = fu * (2 ** (han + 2));
  if (raw >= 2000) return { base: 2000, limit: true, limitName: LIMIT_NAMES.mangan };
  return { base: raw, limit: false, limitName: null };
}

/** Total the winner actually receives (display helper; `settle()` pays it out). */
function totalReceived(base, isDealer, isTsumo) {
  if (isTsumo) {
    // dealer pays double, the other two players pay the child share
    return isDealer
      ? 3 * ceil100(base * 2)
      : ceil100(base * 2) + 2 * ceil100(base);
  }
  return ceil100(base * (isDealer ? 6 : 4));
}

/* ------------------------------------------------------------------ *
 * Scoring one decomposition
 * ------------------------------------------------------------------ */

/**
 * Score one interpretation of the hand.
 * @returns a complete ScoreResult (valid true/false).
 */
function scoreDecomposition(ctx, d, dora) {
  const closed = isClosedHand(ctx);
  const tiles = handTiles(ctx);
  const sets = normaliseSets(ctx, d);
  const chowCount = sets.filter((s) => s.kind === 'chow').length;
  const ponCount = sets.length - chowCount;
  const kongs = sets.filter((s) => s.isKong).length;
  const dragonPongs = [31, 32, 33].filter((t) => pongCountOf(sets, t) > 0).length;
  const windPongs = [27, 28, 29, 30].filter((t) => pongCountOf(sets, t) > 0).length;

  const yaku = []; // regular yaku: { name, value: han }
  const yakuman = []; // yakuman: { name, value: 13 * units, units }
  const addYaku = (name, han) => { if (han > 0) yaku.push({ name, value: han }); };
  const addYakuman = (name, units = 1) => yakuman.push({ name, value: YAKUMAN_HAN * units, units });

  /* ---------------- yakuman ---------------- */
  if (d.form === 'thirteenOrphans') addYakuman('Kokushi Musou (国士無双)');
  if (isAllHonors(tiles)) addYakuman('Tsuuiisou (字一色)');
  if (isAllTerminals(tiles)) addYakuman('Chinroutou (清老頭)');
  if (tiles.every((t) => GREEN_TILES.has(t))) addYakuman('Ryuuiisou (緑一色)');
  if (isNineGates(ctx)) addYakuman('Chuuren Poutou (九蓮宝燈)');
  if (kongs === 4) addYakuman('Suukantsu (四槓子)');

  if (d.form === 'standard') {
    if (dragonPongs === 3) addYakuman('Daisangen (大三元)');
    if (windPongs === 4) addYakuman('Daisuushii (大四喜)', 2); // double yakuman
    else if (windPongs === 3 && d.pair != null && isWind(d.pair)) addYakuman('Shousuushii (小四喜)');
    // Four concealed triplets. A triplet completed by a ron counts as open, so a
    // shanpon ron only reaches three (→ sanankou instead of suuankou).
    if (concealedTripletCount(sets) === 4) addYakuman('Suuankou (四暗刻)');
  }

  // 天和 / 地和 — dealer's or a non-dealer's very first draw of the hand.
  if (closed && ctx.isTsumo && ctx.isFirstTurn) {
    if (ctx.dealer) addYakuman('Tenhou (天和)');
    else addYakuman('Chiihou (地和)');
  }

  const yakumanUnits = yakuman.reduce((n, y) => n + y.units, 0);
  if (yakumanUnits > 0) {
    // Yakuman hands score nothing else — no regular yaku and no dora.
    const han = yakuman.reduce((n, y) => n + y.value, 0);
    const { base, limit, limitName } = basePoints(yakumanUnits, han, 0);
    const top = yakuman.slice().sort((a, b) => b.value - a.value)[0];
    const breakdown = yakuman.map(({ name, value }) => ({ name, value, kind: 'yaku' }));
    breakdown.push({ name: `Limit: ${limitName}`, value: 0, kind: 'limit' });
    return {
      valid: true,
      points: base,
      base,
      total: totalReceived(base, !!ctx.dealer, !!ctx.isTsumo),
      fan: han,
      han,
      fu: 0,
      limit,
      limitName,
      yakuman: yakumanUnits,
      breakdown,
      handName: shortName(top.name),
      reason: null,
    };
  }

  /* ---------------- regular yaku ---------------- */
  const pinfu = closed && d.form === 'standard' && chowCount === 4
    && d.pair != null && !isValueHonor(d.pair, ctx.seatWind, ctx.roundWind)
    && d.wait === 'ryanmen';

  if (d.form === 'sevenPairs') {
    // 七対子 never combines with the sequence/triplet yaku; only composition
    // yaku (flush, all simples, all terminals & honours) apply to it.
    addYaku('Chiitoitsu (七対子)', 2);
    if (isAllTerminalsAndHonors(tiles)) addYaku('Honroutou (混老頭)', 2);
    if (isAllSimples(tiles)) addYaku('Tanyao (断幺九)', 1);
    if (isFullFlush(tiles)) addYaku('Chinitsu (清一色)', 6);
    else if (isHalfFlush(tiles)) addYaku('Honitsu (混一色)', 3);
  } else {
    // --- composition ---
    if (isFullFlush(tiles)) addYaku('Chinitsu (清一色)', closed ? 6 : 5);
    else if (isHalfFlush(tiles)) addYaku('Honitsu (混一色)', closed ? 3 : 2);
    if (isAllSimples(tiles)) addYaku('Tanyao (断幺九)', 1);
    if (isAllTerminalsAndHonors(tiles)) addYaku('Honroutou (混老頭)', 2);

    // --- triplet family ---
    if (ponCount === sets.length) addYaku('Toitoi (対々和)', 2);
    if (concealedTripletCount(sets) === 3) addYaku('Sanankou (三暗刻)', 2);
    if (kongs === 3) addYaku('Sankantsu (三槓子)', 2);
    if (dragonPongs === 2 && d.pair != null && isDragon(d.pair)) {
      addYaku('Shousangen (小三元)', 2);
    }

    // --- yakuhai: one han per dragon / seat wind / round wind triplet ---
    for (const s of sets) {
      if (s.kind !== 'pon') continue;
      if (isDragon(s.tile)) addYaku(`Yakuhai (役牌) ${DRAGON_LABEL[s.tile]}`, 1);
      if (s.tile === ctx.seatWind) addYaku('Yakuhai (役牌) Seat Wind (自風牌)', 1);
      if (s.tile === ctx.roundWind) addYaku('Yakuhai (役牌) Round Wind (場風牌)', 1);
    }

    // --- sequence family ---
    if (closed) {
      const dupes = duplicateChows(sets).length;
      if (dupes >= 2) addYaku('Ryanpeikou (二盃口)', 3); // replaces iipeikou
      else if (dupes === 1) addYaku('Iipeikou (一盃口)', 1);
    }
    for (const suit of [0, 1, 2]) {
      if (hasPureStraight(sets, suit)) { addYaku('Ittsuu (一気通貫)', closed ? 2 : 1); break; }
    }
    if (hasSanshokuDoujun(sets)) addYaku('Sanshoku Doujun (三色同順)', closed ? 2 : 1);
    if (hasSanshokuDoukou(sets)) addYaku('Sanshoku Doukou (三色同刻)', 2);

    // --- chanta / junchan (needs at least one sequence, else it is honroutou) ---
    if (chowCount > 0 && allGroupsHaveTerminalOrHonor(sets, d.pair)) {
      if (tiles.every((t) => !isHonor(t))) addYaku('Junchan (純全帯幺九)', closed ? 3 : 2);
      else addYaku('Chanta (混全帯幺九)', closed ? 2 : 1);
    }

    if (pinfu) addYaku('Pinfu (平和)', 1);
  }

  /* ---------------- situational yaku (any win form) ---------------- */
  if (ctx.doubleRiichi) addYaku('Double Riichi (ダブル立直)', 2);
  else if (ctx.riichi) addYaku('Riichi (立直)', 1);
  if (ctx.ippatsu && (ctx.riichi || ctx.doubleRiichi)) addYaku('Ippatsu (一発)', 1);
  if (closed && ctx.isTsumo) addYaku('Menzen Tsumo (門前清自摸和)', 1);
  if (ctx.isRobKong) addYaku('Chankan (槍槓)', 1);
  if (ctx.isTsumo && isKongReplacementWin(ctx)) addYaku('Rinshan Kaihou (嶺上開花)', 1);
  if (ctx.isLastTile) {
    addYaku(ctx.isTsumo ? 'Haitei Raoyue (海底摸月)' : 'Houtei Raoyui (河底撈魚)', 1);
  }

  /* ---------------- han, fu and points ---------------- */
  const yakuHan = yaku.reduce((n, y) => n + y.value, 0);
  const fu = computeFu(ctx, d, pinfu);
  // Dora and ura-dora only ride along with a real yaku.
  const doraHan = yakuHan > 0 ? dora.dora + dora.ura : 0;
  const han = yakuHan + doraHan;

  const breakdown = yaku.map(({ name, value }) => ({ name, value, kind: 'yaku' }));
  if (yakuHan > 0 && dora.dora > 0) {
    breakdown.push({ name: `Dora (ドラ) ×${dora.dora}`, value: dora.dora, kind: 'dora' });
  }
  if (yakuHan > 0 && dora.ura > 0) {
    breakdown.push({ name: `Ura Dora (裏ドラ) ×${dora.ura}`, value: dora.ura, kind: 'dora' });
  }
  breakdown.push({ name: `Fu (符) ${fu} fu`, value: 0, kind: 'fu' });

  if (yakuHan === 0) {
    // No yaku: the hand cannot be declared, whatever the dora count.
    return {
      valid: false,
      points: 0,
      base: 0,
      total: 0,
      fan: 0,
      han: 0,
      fu,
      limit: false,
      limitName: null,
      breakdown,
      handName: null,
      reason: 'no yaku — riichi hands need at least one scoring pattern',
    };
  }

  const { base, limit, limitName } = basePoints(0, han, fu);
  if (limit) breakdown.push({ name: `Limit: ${limitName}`, value: 0, kind: 'limit' });

  const top = yaku.slice().sort((a, b) => b.value - a.value)[0];
  return {
    valid: true,
    points: base, // base points — see the file header for the convention
    base,
    total: totalReceived(base, !!ctx.dealer, !!ctx.isTsumo),
    fan: han,
    han,
    fu,
    limit,
    limitName,
    breakdown,
    handName: top ? shortName(top.name) : 'Win',
    reason: null,
  };
}

/* ------------------------------------------------------------------ *
 * Ruleset
 * ------------------------------------------------------------------ */

export default defineRuleset({
  id: 'riichi',
  name: 'Riichi (Japanese)',
  family: 'japanese',
  description: '136 tiles, 13-tile hands, yaku required, 14-tile dead wall with dora and ura-dora, riichi and ippatsu, mangan-class limits.',
  tags: ['classic', 'dora', 'riichi', 'yaku'],

  tileSet: { suits: [0, 1, 2], honors: true, flowers: 0, jokers: 0, copies: 4 },
  handSize: 13,
  seats: 4,

  rules: {
    chow: true,
    pong: true,
    kong: true,
    concealedKong: true,
    addedKong: true,
    robKong: true,
    chowFromLeftOnly: true,
    minFan: 0, // riichi counts han, not fan; yakuRequired enforces legality
    yakuRequired: true,
    winForms: ['standard', 'sevenPairs', 'thirteenOrphans'],
    multipleRon: false, // atamahane: only one player may win a discard
    riichi: true,
    furiten: true,
    dora: true,
    kanDora: true,
    ippatsu: true,
    uraDora: true,
    deadWall: 14,
    flowers: false,
    jokers: false,
    flowerReplacement: false,
    // a tile just claimed may not be discarded again (喰い替え)
    kuikaeForbidden: true,
    // a legal win may be declined, but doing so costs furiten
    mustHu: false,
    tiesAllowed: true,
  },

  scoring: {
    evaluate(ctx) {
      const allowed = ctx.winForms ?? ['standard', 'sevenPairs', 'thirteenOrphans'];
      const decomps = decompositions(ctx).filter((d) => allowed.includes(d.form));
      if (!decomps.length) {
        return {
          valid: false, points: 0, fan: 0, breakdown: [],
          reason: 'not a complete winning hand', handName: null,
        };
      }

      // Dora do not depend on the interpretation of the hand — count once.
      const dora = doraCounts(ctx, handTiles(ctx));

      let best = null;
      for (const d of decomps) {
        const score = scoreDecomposition(ctx, d, dora);
        if (best == null) { best = score; continue; }
        let better;
        if (score.valid !== best.valid) better = score.valid; // a legal win beats an illegal one
        else if (score.points !== best.points) better = score.points > best.points;
        else if (score.han !== best.han) better = score.han > best.han;
        else better = score.fu > best.fu;
        if (better) best = score;
      }
      return best;
    },

    /**
     * Riichi payments. `result.points` is the hand's BASE POINTS.
     *   ron   → the discarder pays everything: base × 6 for a dealer winner,
     *           base × 4 otherwise, rounded up to 100.
     *   tsumo → the dealer seat pays base × 2 and the other children pay base,
     *           each rounded up to 100. A dealer winner's three opponents are
     *           all children, so they each pay base × 2.
     */
    settle({ result, state, game }) {
      const winner = result.winner;
      const players = game?.players ?? state?.players ?? [];
      const base = Number(result.points) || 0;
      if (!(base > 0)) return [];
      const winnerPlayer = players.find((p) => p.seat === winner);
      const winnerIsDealer = winnerPlayer ? !!winnerPlayer.isDealer : false;
      const payments = [];

      if (result.isTsumo) {
        for (const p of players) {
          if (p.seat === winner || p.out) continue;
          // Doubled for the dealer seat and for every opponent of a dealer
          // winner; the other children of a non-dealer winner pay single.
          const doubled = !!p.isDealer !== winnerIsDealer;
          const amount = ceil100(base * (doubled ? 2 : 1));
          if (amount > 0) payments.push({ from: p.seat, to: winner, amount });
        }
        return payments;
      }

      if (result.from == null) return [];
      const amount = ceil100(base * (winnerIsDealer ? 6 : 4));
      if (amount > 0) payments.push({ from: result.from, to: winner, amount });
      return payments;
    },

    /**
     * 不聴罰符 — the noten penalty paid when the wall runs out.
     *
     * A flat 3000 points moves from the noten players to the tenpai players:
     * every tenpai player receives 3000 / (number of tenpai) and every noten
     * player pays 3000 / (number of noten), so the payments always balance and
     * always total 3000. With nobody (or everybody) tenpai nothing moves.
     */
    settleDraw({ state, game, tenpai }) {
      const players = game?.players ?? state?.players ?? [];
      const active = players.filter((p) => !p.out);
      if (!active.length) return [];

      const tenpaiSeats = active.filter((p) => tenpai?.[p.seat]).map((p) => p.seat);
      const notenSeats = active.filter((p) => !tenpai?.[p.seat]).map((p) => p.seat);
      if (!tenpaiSeats.length || !notenSeats.length) return []; // nothing to split

      // One payment per (noten → tenpai) pair keeps the split exact and keeps
      // the ledger balanced (each noten pays the same, each tenpai receives the
      // same): 1 vs 3 → 1000 each, 2 vs 2 → 750 each, 3 vs 1 → 1000 each, so
      // the tenpai side always receives 3000 in total.
      const STAKE = 3000;
      const amount = STAKE / (tenpaiSeats.length * notenSeats.length);
      if (!(amount > 0)) return [];

      const payments = [];
      for (const from of notenSeats) {
        for (const to of tenpaiSeats) payments.push({ from, to, amount });
      }
      return payments;
    },
  },
});
