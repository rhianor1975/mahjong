# Ruleset contract (Ultimate Mahjong)

A ruleset is a plain ES module object. It describes how one regional variant
differs from the baseline; the engine (`engine/game.js`) consults it, and the
variant supplies a scorer. **No dependency outside `engine/` is allowed.**

## Module shape

```js
import { defineRuleset } from './base.js';
import { ... } from './common.js';

export default defineRuleset({
  id: 'unique-id',              // kebab-case
  name: 'Display Name',
  family: 'chinese' | 'japanese' | 'american' | 'asian',
  description: 'One or two sentences.',
  tags: ['classic'],

  tileSet: {
    suits: [0, 1, 2],   // 0 characters (m), 1 bamboo (s), 2 dots (p)
    honors: true,       // 27..33 (E S W N, then white green red dragons)
    flowers: 0,         // count of bonus tiles appended from type 34
    jokers: 0,          // count of joker tiles appended from type 42
    copies: 4,
    omit: [],           // tile types to leave out (e.g. sanma: 1m..7m is [1,2,3,4,5,6,7])
  },
  handSize: 13,         // 13 for 14-tile mahjong, 16 for Taiwanese
  seats: 4,

  rules: { /* overrides of DEFAULT_RULES from base.js */ },

  scoring: {
    evaluate(ctx) { /* -> ScoreResult */ },
    settle(ctx) { /* -> Payment[]  (optional, defaults to winner-takes-points) */ },
    settleDraw(ctx) { /* -> Payment[] (optional, e.g. riichi noten penalty) */ },
  },

  setupHand(game) {},       // optional, called once after dealing
  onHandEnd(game) {},       // optional, called when the hand finishes
});
```

## `rules` flags the engine honours

| flag | meaning |
| --- | --- |
| `chow`, `pong`, `kong` | which melds may be declared |
| `concealedKong`, `addedKong` | concealed / added-on kongs allowed |
| `robKong` | unfinished added kong may be won on |
| `chowFromLeftOnly` | chow only from the player to the left |
| `minFan` | minimum points to declare (Hong Kong: 3) |
| `yakuRequired` | hand needs at least one scoring pattern (riichi) |
| `winForms` | subset of `['standard','sevenPairs','thirteenOrphans']` |
| `multipleRon` | several players may win one discard |
| `bloodBattle` | winner leaves, play continues (Sichuan) |
| `missingSuit` | players void a suit before play (Sichuan) |
| `riichi`, `furiten`, `dora`, `kanDora`, `ippatsu`, `uraDora` | riichi mechanics |
| `jokers` | wild tiles in the tile set (American) |
| `flowers`, `flowerReplacement` | bonus tiles, replaced from the wall |
| `deadWall` | size of the dead wall (riichi: 14) |
| `mustHu` | a legal win may not be declined |
| `kuikaeForbidden` | no discarding the tile type you just claimed |
| `forcedClaims` | reserved |

## `evaluate(ctx)` — the ctx object

```js
{
  concealed,      // counts[34] of concealed tiles, INCLUDING the winning tile
  melds,          // declared melds: { kind:'chow'|'pong'|'kong', tile, concealed, added, from }
  jokers,         // number of joker tiles in hand (only when rules.jokers)
  winTile,        // tile type that completed the hand
  isTsumo,        // true when self-drawn
  isRobKong,      // true when winning on an added kong
  isLastTile,     // true when the wall is exhausted
  isFirstTurn,    // first go-around
  seat,           // 0..3
  seatWind,       // 27..30
  roundWind,      // 27..30
  dealer,         // boolean
  riichi, doubleRiichi, ippatsu,
  doraIndicators, // array of indicator tiles (dora revealed so far)
  kanCount,
  setAside,       // flowers/seasons collected by the winner
  winForms,       // allowed win forms from rules
  setsTotal,      // 4 (or 5 for 16-tile rulesets)
  ruleset, state, // state is the game state object (read-only)
}
```

## Return value

```js
{
  valid: true,                // false → the hand may not be declared
  points: 12,                 // what settlement uses (fan, han, points…)
  fan: 12,                    // optional alias used for display ordering
  breakdown: [{ name: 'Full Flush (清一色)', value: 7 }, ...],
  handName: 'Full Flush',     // short label for the win banner
  reason: 'needs 3 fan',      // why it was rejected, when valid === false
  limit: false,               // true when a limit hand caps the score
}
```

The engine never throws from a scorer: a thrown error becomes `valid: false`
with `error` set, but a ruleset must not rely on that.

## `settle(ctx)` — payments

```js
settle({ result, state, ruleset, game }) // state = game.state
```

* `result`: `{ winner, from, isTsumo, points, fan }`
* `state`: `{ players: [{seat, score, out, wind, isDealer}], ... }` — use `game.players`
  for the live player records.
* Return `[{ from: seatNumber | null, to: seatNumber, amount: integer }, ...]`.
  `from: null` means the pot pays.

Default (`defaultSettle`): the discarder pays `points`; on a self-draw every
other player pays `points`.

## Hand analysis helpers (import from `./common.js`)

`decompositions(ctx)` → every legal interpretation
`[{ form, pair, sets, wait }]`; `setsOf(ctx, decomposition)` → declared melds
plus concealed sets flattened; `handTiles(ctx)` → full tile list;
`isFullFlush`, `isHalfFlush`, `isAllPungs`, `isAllHonors`, `isAllTerminals`,
`isAllTerminalsAndHonors`, `isAllSimples`, `isClosedHand`, `tripletCount`,
`concealedTriplets`, `dragonPongCount`, `windPongCount`, `duplicateChows`,
`hasPureStraight`, `isNineGates`, `isSevenPairsHand`, `isThirteenOrphansHand`,
`countDora`, `doraFromIndicator`, `suitCounts`, `countTile`.

From `../hand.js`: `decomposeStandard`, `winningShape`, `waitsFor`, `shanten`,
`isStandardWin`, `isSevenPairs`, `isThirteenOrphans`, `waitShape`, `ORPHANS`.

From `../tiles.js`: `TILE_TYPES` (34), `isSuited`, `isHonor`, `isTerminal`,
`isTerminalOrHonor`, `isWind`, `isDragon`, `suitOf`, `rankOf`, `codeOf`,
`isValueHonor(t, seatWind, roundWind)`, and the constants `WIND_EAST`..`WIND_NORTH`,
`DRAGON_WHITE`/`GREEN`/`RED`, `JOKER_FIRST`.

## Scoring a hand that is not a standard shape

`decompositions(ctx)` returns an empty array for shapes it does not recognise.
A ruleset that supports extra shapes (American card hands, Taiwanese special
hands) must do its own matching using `ctx.concealed` and `ctx.melds`, and must
not return `valid: true` for a hand that is not a legal win in its rules.

## Style rules

* Pure functions, no globals, no I/O, no randomness.
* Never mutate `ctx`, `ctx.concealed`, `ctx.melds` or `ctx.state`.
* Keep breakdown names as `English (CJK)` where a CJK term exists.
* Provide at least six tests per ruleset in `test/<id>.test.js` using
  `node:test` and `node:assert/strict`, scoring synthetic hands through
  `ruleset.scoring.evaluate(ctx)` with a helper that builds a ctx.
