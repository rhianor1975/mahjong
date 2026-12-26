# Tile artwork attribution

The SVG files in this folder are **not** part of the original Ultimate Mahjong
source. They are illustrations from Wikimedia Commons, used under
**CC BY-SA 4.0**.

- Source: [Category:SVG Oblique illustrations of Mahjong tiles](https://commons.wikimedia.org/wiki/Category:SVG_Oblique_illustrations_of_Mahjong_tiles)
- License: [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) (a copy: https://creativecommons.org/licenses/by-sa/4.0/legalcode)
- Authors: Cangjie6 (remake), Jerry Crimson Mann (original), and other Commons contributors
- Individual file pages: https://commons.wikimedia.org/wiki/File:<name>.svg

Under CC BY-SA 4.0 you may copy and redistribute these files, including
commercially, provided you give the attribution above, link to the license, and
indicate if changes were made. **The files are redistributed unmodified here.**
The share-alike condition applies to the files and any derivatives of them — not
to the rest of this application, which merely loads them.

The game does not require these files: the default tile faces are drawn in code
(`web/js/tileart.js`) and the Unicode mahjong block is the other alternative.
Run `node tools/fetch-tiles.mjs` to (re)download them.

## The `faces/` folder: modified versions

The PNG files in `faces/` are **changed** copies of these illustrations, made by
`node tools/lift-faces.mjs`: the painted face was cropped out of the tile and its
background made transparent, so the game can put it on its own tile body. They
are derivatives, credited to the same authors and shared under the same licence,
CC BY-SA 4.0.
