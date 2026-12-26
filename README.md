# Ultimate Mahjong

Four-player mahjong with 22 regional rulesets, computer opponents and a coach that explains every move.
For Mac, Windows and Linux, and in a browser.

**[Download the app](https://github.com/rhianor1975/mahjong/releases/latest)** · [Run it from source](#run-it-from-source) · [The rulesets](docs/rulesets.md)

![A Hong Kong hand on the emerald table, with the discards in the centre and the coach on the right](docs/pictures/table.jpg)

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/pictures/menu.jpg" alt="The menu with its 22 rulesets"><br><b>22 ways to play</b></td>
    <td align="center" width="33%"><img src="docs/pictures/winning-hand.jpg" alt="A winning hand laid out set by set, with its score"><br><b>Every win explained</b></td>
    <td align="center" width="33%"><img src="docs/pictures/riichi-teal.jpg" alt="A Riichi hand on the teal table"><br><b>Riichi, on the teal table</b></td>
  </tr>
  <tr>
    <td align="center" width="33%"><img src="docs/pictures/walnut.jpg" alt="A Taiwanese hand on the walnut table"><br><b>Walnut</b></td>
    <td align="center" width="33%"><img src="docs/pictures/midnight.jpg" alt="A Taiwanese hand on the midnight table"><br><b>Midnight</b></td>
    <td align="center" width="33%"><img src="docs/pictures/paper.jpg" alt="A Taiwanese hand on the paper table"><br><b>Paper</b></td>
  </tr>
</table>

## What is inside

- **Rulesets:** Hong Kong, Riichi for four or three, Sichuan Blood Battle, American style with jokers and a hand card, Chinese Official, Taiwanese 16-tile, Singaporean, Malaysian, Vietnamese, Korean, Zung Jung and [more](docs/rulesets.md).
- **Opponents:** three computer players, at easy, normal or hard.
- **Coach:** which tile to discard, why, what you are waiting for and how many are left. It can be turned off.
- **Pass and play:** several people on one device, with a privacy screen between turns.
- **Online rooms:** play with people on your network. Only when run from source, because the apps have no server.
- **Learning:** a short tutorial, the rules of each ruleset, a tile gallery and small numbers in the corners of the tiles.
- **Looks:** seven tables, five colours of tile, four styles of tile art and three tile sizes.

Your game is saved after every move, on your own computer.

## Run it from source

It needs [Node](https://nodejs.org/) 18 or later and nothing else: there is nothing to install or build.

    node tools/launcher.js     # starts the game and opens it in your browser
    node server/server.js      # only the server, at http://localhost:8080/web/
    node --test                # all the tests

- [How the game is built](docs/architecture.md), with how to add a ruleset
- [What a ruleset file contains](docs/RULESET-CONTRACT.md)

## Building the apps

The apps are the same page inside a native window ([Tauri 2](https://tauri.app/)). Rust must be installed.

    cd desktop && npm install
    npm run mac        # Ultimate Mahjong.app
    npm run appimage   # one file for most 64-bit PC distros from 2022 on; needs Docker and a PC with Linux
    npm run windows    # the installer for 64-bit Windows; needs Docker and a PC with Linux

## Licence

The code is under the MIT licence ([LICENSE](LICENSE)). The painted and Wikimedia tiles are pictures from Wikimedia
Commons by Cangjie6, Jerry Crimson Mann and others, under CC BY-SA 4.0: see [the credits](web/assets/tiles/ATTRIBUTION.md).
