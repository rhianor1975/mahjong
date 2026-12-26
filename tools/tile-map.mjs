/**
 * Engine tile type → Wikimedia Commons illustration file.
 *
 * The naming scheme of the Commons category "SVG Oblique illustrations of
 * Mahjong tiles":
 *   MJw<n>-  characters 萬 (1-9)
 *   MJs<n>-  sticks/bamboo 索 (1-9)
 *   MJt<n>-  circles/dots 筒 (1-9)
 *   MJf<n>-  winds 風 (1-4 = East, South, West, North)
 *   MJd<n>-  dragons (1 = red 中, 2 = green 發, 3 = white 白)
 *   MJh<n>-  bonus 花: 1-4 seasons, 5-8 flowers, 9-12 Four Arts, 13-16 Four Professions
 *   MJe<n>-  Vietnamese emperors, MJq<n>- Vietnamese empresses
 *   MJat<n>- animal tiles, MJcl1-/MJcl2- the two face tiles, MJj1- the joker
 */

export const COMMONS_TILE_MAP = {};
const MAP = COMMONS_TILE_MAP;

for (let r = 1; r <= 9; r++) {
  MAP[r - 1] = `MJw${r}-`; // characters 1m..9m
  MAP[9 + r - 1] = `MJs${r}-`; // bamboo 1s..9s
  MAP[18 + r - 1] = `MJt${r}-`; // dots 1p..9p
}
MAP[27] = 'MJf1-'; // East
MAP[28] = 'MJf2-'; // South
MAP[29] = 'MJf3-'; // West
MAP[30] = 'MJf4-'; // North
MAP[31] = 'MJd3-'; // white dragon 白
MAP[32] = 'MJd2-'; // green dragon 發
MAP[33] = 'MJd1-'; // red dragon 中
MAP[34] = 'MJh5-'; // plum
MAP[35] = 'MJh6-'; // orchid
MAP[36] = 'MJh7-'; // chrysanthemum
MAP[37] = 'MJh8-'; // bamboo flower
MAP[38] = 'MJh1-'; // spring
MAP[39] = 'MJh2-'; // summer
MAP[40] = 'MJh3-'; // autumn
MAP[41] = 'MJh4-'; // winter
for (let j = 0; j < 8; j++) MAP[42 + j] = 'MJj1-'; // jokers share one illustration
MAP[50] = 'MJh9-'; // qin
MAP[51] = 'MJh10-'; // qi
MAP[52] = 'MJh11-'; // shu
MAP[53] = 'MJh12-'; // hua
MAP[54] = 'MJh13-'; // fisherman
MAP[55] = 'MJh14-'; // woodcutter
MAP[56] = 'MJh15-'; // farmer
MAP[57] = 'MJh16-'; // scholar
for (let i = 0; i < 4; i++) {
  MAP[58 + i] = `MJe${i + 1}-`; // Vietnamese emperors
  MAP[62 + i] = `MJq${i + 1}-`; // Vietnamese empresses
  MAP[66 + i] = `MJat${i + 1}-`; // animals
}
MAP[70] = 'MJcl1-'; // face tile: male
MAP[71] = 'MJcl2-'; // face tile: female

/** Every distinct file the map needs, as `<name>.svg`. */
export const COMMONS_FILES = [...new Set(Object.values(MAP))].map((n) => `${n}.svg`);

/**
 * The upload.wikimedia.org URL for a file. Commons stores files under the first
 * hex digit and first two hex digits of the MD5 of the file name.
 */
export function commonsUrl(fileName, md5) {
  const hash = md5(fileName);
  return `https://upload.wikimedia.org/wikipedia/commons/${hash[0]}/${hash.slice(0, 2)}/${fileName}`;
}

/**
 * The thumbnail host URL — the endpoint the Wikipedia articles themselves use
 * (`thumb.wikimedia.org`). It serves a PNG render of the SVG at any width and
 * is not subject to the same throttling as the original-file host.
 */
export function commonsThumbUrl(fileName, md5, width = 240) {
  const hash = md5(fileName);
  return `https://thumb.wikimedia.org/wikipedia/commons/thumb/${hash[0]}/${hash.slice(0, 2)}/${fileName}/${width}px-${fileName}.png`;
}
