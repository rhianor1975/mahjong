# The rulesets

| Ruleset | Tiles | Hand | Notes |
| --- | --- | --- | --- |
| **Hong Kong (Cantonese)** | 144 | 13 | Flowers score & replace, 3-fan minimum |
| **Riichi (Japanese)** | 136 | 13 | Dead wall, dora/ura, riichi, furiten, kuikae, fu + han, noten penalty |
| **Riichi Sanma (3-player)** | 108 | 13 | Characters 1 and 9 only; reuses the full riichi scorer |
| **Sichuan Blood Battle 血战到底** | 108 | 13 | No honours, no flowers; void a suit, play to three winners |
| **American (NMJL-style)** | 152 | 13 | 8 jokers, 12-pattern hand card in 3 difficulties; the AI plays the card |
| **Chinese Official (MCR)** | 144 | 13 | 79 fan patterns with exclusion rules, 8-fan minimum |
| **Taiwanese 16-tile** | 144 | 16 | Five sets + pair, 31 tai |
| **Singaporean** | 156 | 13 | Flowers, four animals, two faces, four jokers |
| **Malaysian (4-player)** | 164 | 13 | Adds the Four Arts and Four Professions on top of Singapore |
| **Malaysian (3-player)** | 84 | 13 | Circles only — no bamboo or characters |
| **Chinese Classical** | 144 | 13 | 79 fan patterns, heavenly/earthly hands |
| **Shanghai (New Style)** | 144 | 13 | ~20 preset fan patterns, 1-fan minimum |
| **European (British)** | 144 | 13 | Classical table, minimum relaxed to 1 fan |
| **Zung Jung 中庸** | 136 | 13 | No minimum — a patternless hand is a 1-point Chicken Hand |
| **Korean (3-player)** | 108 | 13 | Bamboo 1 and 9 only, winds East/South/West, four flowers |
| **Beijing (simplified)** | 136 | 13 | No flowers, any completed hand scores |
| **Vietnamese** | 160 | 13 | Four Emperors and Four Empresses plus eight jokers |
| **Wuhan / Changsha / Tianjin / Thai / Filipino** | 118–152 | 13 | Wild-tile (財神) family: 2–8 wilds, Tianjin's seven are documented, Filipino drops honours |

The tile counts for Hong Kong, Sichuan, Japanese (4 and 3 players), Korean, Singapore, Malaysian (4 and 3 players),
Vietnamese and American are checked by `test/tile-census.test.js` against the comparison table in Wikipedia's
[Mahjong tiles](https://en.wikipedia.org/wiki/Mahjong_tiles) article. Rulesets marked "simplified" in the game leave out
some of the local scoring.
