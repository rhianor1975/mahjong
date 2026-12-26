# How the game is built

Plain JavaScript modules: no build step and no dependencies. The desktop apps are the same page in a window, made with
Tauri from `desktop/`.

```
engine/
  tiles.js       tile model, codes, categories (34 types + flowers + jokers)
  hand.js        decomposition, win shapes, shanten, waits, wait-shape
  melds.js       chow/pong/kong legality and helpers
  game.js        the state machine: deal, draw, discard, claims, kongs,
                 riichi, missing suit, blood battle, scoring hooks
  ai.js          discard analysis, bot policy, coaching reports
  rng.js         seeded PRNG (reproducible games and tests)
  rulesets/
    base.js      the ruleset contract and defaults
    common.js    shared hand analysis used by every scorer
    one file per ruleset
web/
  index.html, manifest.webmanifest, sw.js, assets/
  css/app.css    themes and the whole visual system
  js/tileart.js  tile faces: painted, drawn in SVG, or Unicode
  js/table.js    snapshot → table renderer
  js/coach.js    hint payload, coach panel, tile counter, move log
  js/card.js     the American hand-card panel
  js/app.js      session controller (single / hotseat / online)
  js/menu.js     ruleset picker, settings, rules reference, tutorial
  js/sound.js    WebAudio effects
  js/timer.js    per-turn countdown and hand clock
  js/persistence.js  save/resume of a local hand
tools/
  tile-sheet.mjs   procedural tile sheet (standalone SVG)
  verify-art.mjs   PNG decoder + per-tile artwork/colour checks
server/
  server.js      static host + JSON API + WebSocket upgrade
  ws.js          RFC 6455 WebSocket server, dependency-free
  rooms.js       rooms, seats, bots, redaction, broadcasts
```

### How a hand flows

1. `Game#start()` builds the tile pool from the ruleset, shuffles with the seed,
   deals, and carves out the dead wall if the variant has one.
2. `actionsFor(seat)` lists exactly what a seat may do right now — discards,
   self-draw, concealed/added kongs, riichi, missing-suit declaration, and any
   claim during a claim window.
3. `act(seat, action)` validates and applies it. Claims open a window in which
   every eligible seat answers; priority is win > kong/pong > chow, ties broken
   by seat order from the discarder.
4. Winning runs the ruleset's `scoring.evaluate(ctx)`, which returns points, a
   fan/han total and a breakdown; `scoring.settle(...)` turns that into payments.
5. `snapshot(seat)` produces the redacted view the UI (or the server) renders —
   other players' hands never leave the engine.

### Determinism

Every `Game` is a pure function of its seed. `makeRng(seed)` drives the shuffle,
so a hand can be replayed exactly — which is what the tests rely on.

## Rule enforcement details

The engine enforces the fiddly rules, not just the happy path:

* **Riichi** — you may only declare on tenpai; once declared the hand is frozen
  (no pong/chow/kong claims), every discard must keep the same waits, and a
  concealed kong is allowed only when it preserves them.
* **Furiten** — a winning tile in your own river blocks a ron (permanent),
  passing on a win blocks the ron until your next draw (temporary), and doing
  either in riichi makes it permanent. Self-draw is never affected.
* **Kuikae** — you may not throw back the tile type you just claimed.
* **Sichuan** — voiding a suit keeps the full hand; you must shed void tiles
  first, and play continues until three players have won.
* **Kongs** — added kongs are provisional until the rob-the-kong window closes,
  and every kong draws a replacement from the dead wall.
* **American** — the AI matches the published card (12 patterns) and declines
  melds, because a card hand is not a classical shape.
* **Regional tile sets** — the tile model carries 72 types: the 34 playable
  tiles, eight flowers/seasons, eight jokers and 22 regional bonus tiles (the
  Four Arts, Four Professions, Four Emperors, Four Empresses, four animals and
  two face tiles, the faces with two copies each). A ruleset picks what it deals
  through `tileSet.extras`.
* **Wild tiles (財神 / 百搭)** — a wild stands in for any tile: `decomposeWithJokers`
  finds every completion, records which sets consumed a wild, and the scorer
  itemises them. Wilds can complete a run from the middle, pair a lone tile, or
  form an entire set.

## Tile artwork

Four ways to draw a tile, chosen under **Tile art** in the settings:

| Mode | Where it comes from |
| --- | --- |
| **Painted** (default) | the faces of the Wikimedia illustrations, cut out by `tools/lift-faces.mjs` and put on the game's own tile |
| **Drawn** | drawn by code in `web/js/tileart.js` |
| **Unicode glyphs** | the font's own mahjong characters, U+1F000 to U+1F02B; tiles without one are drawn |
| **Wikimedia** | the *SVG Oblique illustrations of Mahjong tiles* from Wikimedia Commons, unmodified |

The painted and Wikimedia pictures are CC BY-SA 4.0: see [the credits](../web/assets/tiles/ATTRIBUTION.md).
`tools/fetch-tiles.mjs` downloads the originals again, and `tools/tile-map.mjs` says which file is which tile.

## Writing a new ruleset

1. Copy `engine/rulesets/hongkong.js` as a starting point.
2. Fill in `tileSet`, `handSize`, `rules` and `scoring.evaluate(ctx)`.
3. Register it in `engine/rulesets/index.js`.
4. Add it to the `SHELL` list in `web/sw.js` so the PWA caches it offline.
5. Write tests with synthetic hands; see `test/variants.test.js` for a shared
   `makeCtx` helper.

The full contract — every ctx field, every legal return value — is in
[`RULESET-CONTRACT.md`](RULESET-CONTRACT.md).

## Tests

`node --test` runs everything. The tile sheet colours are only checked on a Mac, where `sips` exists.

| File | What it guards |
| --- | --- |
| `core.test.js` | tile model, win shapes, shanten, waits, meld helpers |
| `hand-properties.test.js` | randomised cross-checks — the decomposition search, the fast win check, the wait finder and the shanten estimator must agree on thousands of generated hands, including wilds, dead waits and the special forms |
| `rules-matrix.test.js` | **every ruleset's rules**: a configuration matrix (seats, hand size, tile count, minimum, flowers, wilds, flags), unknown-flag detection so a mistyped rule cannot be silently ignored, and the scoring-result shape for a real win and a non-hand |
| `invariants.test.js` | across all 22 rulesets: everything `actionsFor` offers is accepted by `act`, tile conservation after every move, determinism from a seed, redaction of hidden information, illegal actions refused, zero-sum settlement |
| `regressions.test.js` | one test per bug found during development — riichi never being declarable, the offer/accept mismatch, furiten, kuikae, double-drawn kongs, invisible open pongs, Sichuan's void-tile shedding, the AI's inverted discard heuristic, and the fast shanten search agreeing with brute force |
| `riichi-rules.test.js`, `riichi.test.js` | yaku, fu, han, limits, noten penalty, and the engine's riichi enforcement |
| `sichuan.test.js`, `american.test.js`, `variants.test.js`, `wild.test.js`, `regional.test.js`, `sanma.test.js` | per-variant scoring and flow |
| `card-ai.test.js` | the card-aware AI, including the wild-cost tiebreak |
| `serialize.test.js` | save/resume fidelity, including mid-claim-window and identity of subsequent play |
| `edge-cases.test.js` | claim priority, kong replacement draws, exhaustive draws, turn order, wind assignment |
| `online.test.js`, `rooms.test.js` | a live WebSocket session end to end, and the room logic directly (seating, reconnects, bot fill, ready-to-advance) |
| `ui.test.js`, `appearance.test.js` | the browser UI through a small DOM harness: rendering, phase sweep, hotseat privacy, save/resume, card panel, tilesets, shadows, timers |
| `art.test.js` | the tile artwork — structural checks everywhere, plus per-tile colour verification of a rasterised sheet where `sips` exists |
| `tile-census.test.js` | the regional tile census: every documented set deals exactly the tiles its real-world counterpart does |
| `commons-tiles.test.js` | the Wikimedia illustration mapping, the licence/attribution file, and the art-mode fallback when the assets are absent |
| `launcher.test.js` | shutdown: Ctrl+C stops the launcher and frees the port, a hard-killed launcher takes its server with it, and no server is ever left behind |
| `consistency.test.js` | static wiring: every module registered and cached by the service worker, every UI setting backed by CSS, icons present and correctly sized |
