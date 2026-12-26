/**
 * Ultimate Mahjong — tile model.
 *
 * A tile is represented by an integer type index. Physical copies are not
 * distinguished in the engine; a hand is a "counts" array over types.
 *
 *   0..8    characters  1m..9m   (萬 / 万 / wàn / man)
 *   9..17   bamboo      1s..9s   (條 / 索 / tiáo / sou)
 *  18..26   dots        1p..9p   (筒 / 筒 / tǒng / pin)
 *  27..30   winds            E S W N   (東 南 西 北)
 *  31..33   dragons          P F C   (白 發 中 — white, green, red)
 *  34..41   bonus: flowers 34..37, seasons 38..41 — never part of a hand
 *  42..49   jokers (wild tiles, American mahjong)
 *  50..65   bonus quartets: Arts 50..53, Professions 54..57,
 *           Emperors 58..61, Empresses 62..65
 *
 * The extra bonus quartets exist because regional sets differ: the Malaysian
 * four-player set adds the Four Arts and Four Professions, and the Vietnamese
 * set adds the Four Emperors and Four Empresses (see the regional tile-set
 * comparison in the Wikipedia "Mahjong tiles" article).
 */

export const TILE_TYPES = 34; // normal tile types
export const BONUS_FIRST = 34; // first bonus tile type
export const BONUS_COUNT = 8; // 4 flowers + 4 seasons
export const JOKER_FIRST = 42; // American mahjong jokers (wild tiles)
export const JOKER_COUNT = 8;

/** Extra bonus tiles some regional sets add. */
export const EXTRA_BONUS_FIRST = 50;
export const ARTS_FIRST = 50; // 琴 棋 書 畫 — Four Arts (Malaysian)
export const PROFESSIONS_FIRST = 54; // 漁 樵 耕 讀 — Four Professions (Malaysian)
export const EMPERORS_FIRST = 58; // 四皇 (Vietnamese)
export const EMPRESSES_FIRST = 62; // 四后 (Vietnamese)
export const ANIMALS_FIRST = 66; // four animal tiles (Singapore / Malaysian)
export const FACES_FIRST = 70; // two face tiles, two copies each (Singapore / Malaysian)
export const EXTRA_BONUS_COUNT = 22;

/**
 * The extra bonus groups a regional set can carry: how many kinds, and how
 * many copies of each. Singapore and the Malaysian sets add four animals and
 * two faces (two copies each) on top of their flowers.
 */
export const EXTRA_BONUS_GROUPS = {
  arts: { first: ARTS_FIRST, kinds: 4, copies: 1 },
  professions: { first: PROFESSIONS_FIRST, kinds: 4, copies: 1 },
  emperors: { first: EMPERORS_FIRST, kinds: 4, copies: 1 },
  empresses: { first: EMPRESSES_FIRST, kinds: 4, copies: 1 },
  animals: { first: ANIMALS_FIRST, kinds: 4, copies: 1 },
  faces: { first: FACES_FIRST, kinds: 2, copies: 2 },
};

export const TOTAL_TYPES = EXTRA_BONUS_FIRST + EXTRA_BONUS_COUNT; // 72
export const TOTAL_WITH_JOKERS = TOTAL_TYPES;

export const SUIT_CHARACTERS = 0;
export const SUIT_BAMBOO = 1;
export const SUIT_DOTS = 2;

export const WIND_EAST = 27;
export const WIND_SOUTH = 28;
export const WIND_WEST = 29;
export const WIND_NORTH = 30;

export const DRAGON_WHITE = 31;
export const DRAGON_GREEN = 32;
export const DRAGON_RED = 33;

export const FLOWER_TYPES = [34, 35, 36, 37];
export const SEASON_TYPES = [38, 39, 40, 41];

const SUIT_LETTERS = ['m', 's', 'p'];

/** Compact codes, one per tile type. Index == tile type. */
export const CODES = [
  '1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m',
  '1s', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s',
  '1p', '2p', '3p', '4p', '5p', '6p', '7p', '8p', '9p',
  'E', 'S', 'W', 'N', 'P', 'F', 'C',
  'f1', 'f2', 'f3', 'f4', 's1', 's2', 's3', 's4',
  'J', 'J', 'J', 'J', 'J', 'J', 'J', 'J',
  'a1', 'a2', 'a3', 'a4', 'p1', 'p2', 'p3', 'p4',
  'e1', 'e2', 'e3', 'e4', 'q1', 'q2', 'q3', 'q4',
  'n1', 'n2', 'n3', 'n4', 'h1', 'h2',
];

/** CJK glyphs — the primary face shown on tiles. */
export const GLYPHS = [
  '一萬', '二萬', '三萬', '四萬', '五萬', '六萬', '七萬', '八萬', '九萬',
  '一條', '二條', '三條', '四條', '五條', '六條', '七條', '八條', '九條',
  '一筒', '二筒', '三筒', '四筒', '五筒', '六筒', '七筒', '八筒', '九筒',
  '東', '南', '西', '北', '白', '發', '中',
  '梅', '蘭', '菊', '竹', '春', '夏', '秋', '冬',
  '百搭', '百搭', '百搭', '百搭', '百搭', '百搭', '百搭', '百搭',
  '琴', '棋', '書', '畫',
  '漁', '樵', '耕', '讀',
  '堯', '舜', '禹', '湯',
  '娥', '英', '女', '媧',
  '鼠', '牛', '虎', '兔',
  '人', '仙',
];

export const ENGLISH_NAMES = [
  '1 Character', '2 Characters', '3 Characters', '4 Characters', '5 Characters',
  '6 Characters', '7 Characters', '8 Characters', '9 Characters',
  '1 Bamboo', '2 Bamboo', '3 Bamboo', '4 Bamboo', '5 Bamboo',
  '6 Bamboo', '7 Bamboo', '8 Bamboo', '9 Bamboo',
  '1 Dot', '2 Dot', '3 Dot', '4 Dot', '5 Dot', '6 Dot', '7 Dot', '8 Dot', '9 Dot',
  'East Wind', 'South Wind', 'West Wind', 'North Wind',
  'White Dragon', 'Green Dragon', 'Red Dragon',
  'Plum Flower', 'Orchid Flower', 'Chrysanthemum Flower', 'Bamboo Flower',
  'Spring Season', 'Summer Season', 'Autumn Season', 'Winter Season',
  'Joker', 'Joker', 'Joker', 'Joker', 'Joker', 'Joker', 'Joker', 'Joker',
  'Qin (Four Arts)', 'Qi (Four Arts)', 'Shu (Four Arts)', 'Hua (Four Arts)',
  'Fisherman (Four Professions)', 'Woodcutter (Four Professions)',
  'Farmer (Four Professions)', 'Scholar (Four Professions)',
  'Emperor Yao', 'Emperor Shun', 'Emperor Yu', 'Emperor Tang',
  'Empress E', 'Empress Ying', 'Empress Nu', 'Empress Wa',
  'Animal Rat', 'Animal Ox', 'Animal Tiger', 'Animal Rabbit',
  'Face Tile (two copies)', 'Face Tile (two copies)',
];

const CODE_TO_INDEX = new Map(CODES.map((c, i) => [c.toLowerCase(), i]));

/** True for character/bamboo/dot tiles. */
export function isSuited(t) {
  return t >= 0 && t < 27;
}

/** 0 characters, 1 bamboo, 2 dots, 3 honors, 4 bonus. */
export function categoryOf(t) {
  if (t < 27) return Math.floor(t / 9);
  if (t < 34) return 3;
  return 4;
}

/** Suit index for suited tiles, -1 otherwise. */
export function suitOf(t) {
  return isSuited(t) ? Math.floor(t / 9) : -1;
}

/** 1..9 for suited tiles, 0 otherwise. */
export function rankOf(t) {
  return isSuited(t) ? (t % 9) + 1 : 0;
}

export function isWind(t) {
  return t >= WIND_EAST && t <= WIND_NORTH;
}

export function isDragon(t) {
  return t >= DRAGON_WHITE && t <= DRAGON_RED;
}

export function isHonor(t) {
  return t >= WIND_EAST && t <= DRAGON_RED;
}

export function isBonus(t) {
  // the classic flowers/seasons and the extra regional quartets
  return (t >= BONUS_FIRST && t < BONUS_FIRST + BONUS_COUNT)
    || (t >= EXTRA_BONUS_FIRST && t < TOTAL_TYPES);
}

/** Jokers are wild tiles (American mahjong). */
export function isJoker(t) {
  return t >= JOKER_FIRST && t < JOKER_FIRST + JOKER_COUNT;
}

/** 1 or 9 in any suit. */
export function isTerminal(t) {
  return isSuited(t) && (t % 9 === 0 || t % 9 === 8);
}

/** 2..8 in any suit. */
export function isSimple(t) {
  return isSuited(t) && !isTerminal(t);
}

export function isTerminalOrHonor(t) {
  return isTerminal(t) || isHonor(t);
}

/** Dragon and player's own wind — the tiles that score points in most rulesets. */
export function isValueHonor(t, seatWind, roundWind) {
  return isDragon(t) || t === seatWind || t === roundWind;
}

export function codeOf(t) {
  return CODES[t];
}

export function nameOf(t) {
  return ENGLISH_NAMES[t] ?? `#${t}`;
}

export function glyphOf(t) {
  return GLYPHS[t] ?? `?${t}`;
}

/** Parse one code or short name into a tile type, or -1. */
export function parseTile(str) {
  if (typeof str === 'number') return str;
  const s = String(str).trim().toLowerCase();
  const direct = CODE_TO_INDEX.get(s);
  if (direct !== undefined) return direct;
  const alias = { e: 'E', south: 'S', west: 'W', north: 'N', white: 'P', green: 'F', red: 'C' };
  if (alias[s] || alias[s.toUpperCase()]) {
    const v = CODE_TO_INDEX.get(alias[s] ?? alias[s.toUpperCase()]);
    if (v !== undefined) return v;
  }
  return -1;
}

/**
 * Parse a whitespace/comma separated hand notation, e.g.
 *   "1m 2m 3m 5p 5p E E E 7s 8s 9s 1p 2p 3p 5p"
 * Returns an array of tile types. Throws on unknown codes.
 */
export function parseHand(notation) {
  const out = [];
  for (const part of String(notation).split(/[\s,]+/).filter(Boolean)) {
    const t = parseTile(part);
    if (t < 0) throw new Error(`Unknown tile code: ${part}`);
    out.push(t);
  }
  return out;
}

/** Build a counts array (length 34) from a list of tile types. Bonus tiles ignored. */
export function toCounts(tiles) {
  const counts = new Array(TILE_TYPES).fill(0);
  for (const t of tiles) {
    if (t >= 0 && t < TILE_TYPES) counts[t]++;
  }
  return counts;
}

/** Expand a counts array back into a sorted list of tile types. */
export function fromCounts(counts) {
  const out = [];
  for (let t = 0; t < TILE_TYPES; t++) {
    for (let i = 0; i < (counts[t] || 0); i++) out.push(t);
  }
  return out;
}

export function handToString(tiles) {
  return fromCounts(toCounts(tiles)).map(codeOf).join(' ');
}

export function cloneCounts(counts) {
  return counts.slice();
}

/**
 * Unicode Mahjong Tiles block (U+1F000–U+1F02B), as documented in the
 * Wikipedia "Mahjong tiles" article. This is an optional alternative way to
 * draw a tile face: the platform's own font, no image assets.
 *
 * Order of the block: E/S/W/N winds, red/green/white dragon, then 1-9 of
 * characters, bamboo and circles, then plum/orchid/bamboo/chrysanthemum and
 * spring/summer/autumn/winter, then a joker and a tile back.
 */
export const UNICODE_TILES = (() => {
  const map = new Array(50).fill(null);
  map[27] = 0x1f000; // East
  map[28] = 0x1f001; // South
  map[29] = 0x1f002; // West
  map[30] = 0x1f003; // North
  map[33] = 0x1f004; // red dragon 中
  map[32] = 0x1f005; // green dragon 發
  map[31] = 0x1f006; // white dragon 白
  for (let r = 0; r < 9; r++) {
    map[r] = 0x1f007 + r;        // 1m..9m
    map[9 + r] = 0x1f010 + r;    // 1s..9s
    map[18 + r] = 0x1f019 + r;   // 1p..9p
  }
  map[34] = 0x1f022; // plum 梅
  map[35] = 0x1f023; // orchid 蘭
  map[37] = 0x1f024; // bamboo 竹 — note the block puts bamboo before chrysanthemum
  map[36] = 0x1f025; // chrysanthemum 菊
  map[38] = 0x1f026; // spring
  map[39] = 0x1f027; // summer
  map[40] = 0x1f028; // autumn
  map[41] = 0x1f029; // winter
  map[42] = 0x1f02a; // joker
  return map;
})();

/** The Unicode character for a tile type, or null when there is none. */
export function unicodeTile(tile) {
  const cp = UNICODE_TILES[tile];
  return cp ? String.fromCodePoint(cp) : null;
}

/** All 34 tile types that are legal in a given tile set. */
export function tileTypesFor({ includeHonors = true, suits = [0, 1, 2] } = {}) {
  const out = [];
  for (const suit of suits) {
    for (let r = 0; r < 9; r++) out.push(suit * 9 + r);
  }
  if (includeHonors) for (let t = 27; t < 34; t++) out.push(t);
  return out;
}

export { SUIT_LETTERS };
