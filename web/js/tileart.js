/**
 * Ultimate Mahjong — procedural tile art.
 *
 * Every tile face is generated as SVG at runtime: no image assets, crisp at any
 * size, and themeable through CSS custom properties. The same module is used by
 * the table, the rivers, the melds and the rules reference.
 */

import {
  TILE_TYPES, suitOf, rankOf, isSuited, isHonor, isJoker, isBonus,
  codeOf, nameOf, unicodeTile,
} from '../../engine/tiles.js';

/**
 * 'painted' — brush-painted faces on the game's own tile body (the app default)
 * 'svg'     — the tile is drawn from code (no assets)
 * 'unicode' — the platform's mahjong font, U+1F000–U+1F02B
 * 'commons' — the Wikimedia Commons illustrations in assets/tiles/
 */
let artMode = 'svg';

/** Tile type → Commons file, filled in from assets/tiles/manifest.json. */
let commonsFiles = null;

export function setCommonsManifest(files) {
  commonsFiles = files ?? null;
  FACE_CACHE.clear();
}

/** True once assets/tiles/manifest.json has loaded. */
export function commonsAvailable() {
  return !!commonsFiles;
}

/** How many tile types have an illustration ready. */
export function commonsCount() {
  return commonsFiles ? Object.keys(commonsFiles).length : 0;
}

export function setTileArtMode(mode) {
  artMode = ['painted', 'unicode', 'commons'].includes(mode) ? mode : 'svg';
  FACE_CACHE.clear();
}

export function tileArtMode() {
  return artMode;
}

const NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
const WINDS = ['東', '南', '西', '北'];
// Dragon colours resolve through CSS variables so a tileset can restyle them
// exactly like every other accent.
const DRAGONS = {
  31: { glyph: '白', color: 'var(--tile-accent-blue)' },
  32: { glyph: '發', color: 'var(--tile-accent-green)' },
  33: { glyph: '中', color: 'var(--tile-accent-red)' },
};
const FLOWER_GLYPHS = { 34: '梅', 35: '蘭', 36: '菊', 37: '竹' };
const SEASON_GLYPHS = { 38: '春', 39: '夏', 40: '秋', 41: '冬' };

/** Regional bonus quartets: glyph, colour and a small caption. */
const EXTRA_BONUS = {
  50: { glyph: '琴', caption: '藝', color: 'var(--tile-accent-green)' },
  51: { glyph: '棋', caption: '藝', color: 'var(--tile-accent-green)' },
  52: { glyph: '書', caption: '藝', color: 'var(--tile-accent-green)' },
  53: { glyph: '畫', caption: '藝', color: 'var(--tile-accent-green)' },
  54: { glyph: '漁', caption: '業', color: 'var(--tile-accent-green)' },
  55: { glyph: '樵', caption: '業', color: 'var(--tile-accent-green)' },
  56: { glyph: '耕', caption: '業', color: 'var(--tile-accent-green)' },
  57: { glyph: '讀', caption: '業', color: 'var(--tile-accent-green)' },
  58: { glyph: '堯', caption: '帝', color: 'var(--tile-accent-red)' },
  59: { glyph: '舜', caption: '帝', color: 'var(--tile-accent-red)' },
  60: { glyph: '禹', caption: '帝', color: 'var(--tile-accent-red)' },
  61: { glyph: '湯', caption: '帝', color: 'var(--tile-accent-red)' },
  62: { glyph: '娥', caption: '后', color: 'var(--tile-accent-blue)' },
  63: { glyph: '英', caption: '后', color: 'var(--tile-accent-blue)' },
  64: { glyph: '女', caption: '后', color: 'var(--tile-accent-blue)' },
  65: { glyph: '媧', caption: '后', color: 'var(--tile-accent-blue)' },
  66: { glyph: '鼠', caption: '動', color: 'var(--tile-accent-gold)' },
  67: { glyph: '牛', caption: '動', color: 'var(--tile-accent-gold)' },
  68: { glyph: '虎', caption: '動', color: 'var(--tile-accent-gold)' },
  69: { glyph: '兔', caption: '動', color: 'var(--tile-accent-gold)' },
  70: { glyph: '人', caption: '面', color: 'var(--tile-accent-ink)' },
  71: { glyph: '仙', caption: '面', color: 'var(--tile-accent-ink)' },
};

/* Pip layouts for dots (circles) and bamboo (sticks), in a 60x84 box. */
const PIPS = {
  1: [[30, 42, 11]],
  2: [[30, 26, 8], [30, 58, 8]],
  3: [[17, 22, 7.5], [30, 42, 7.5], [43, 62, 7.5]],
  4: [[19, 26, 7.5], [41, 26, 7.5], [19, 58, 7.5], [41, 58, 7.5]],
  5: [[18, 24, 7], [42, 24, 7], [30, 42, 7], [18, 60, 7], [42, 60, 7]],
  6: [[19, 21, 6.5], [41, 21, 6.5], [19, 42, 6.5], [41, 42, 6.5], [19, 63, 6.5], [41, 63, 6.5]],
  7: [[18, 17, 6], [42, 17, 6], [18, 33, 6], [42, 33, 6], [18, 49, 6], [42, 49, 6], [30, 66, 6.5]],
  8: [[19, 15, 6], [41, 15, 6], [19, 31, 6], [41, 31, 6], [19, 47, 6], [41, 47, 6], [19, 63, 6], [41, 63, 6]],
  9: [[18, 20, 6], [30, 20, 6], [42, 20, 6], [18, 42, 6], [30, 42, 6], [42, 42, 6], [18, 64, 6], [30, 64, 6], [42, 64, 6]],
};

/**
 * Circles (筒): each pip is a ring with an inner ring and a solid centre, the
 * way a real dot tile is engraved. The middle pip of the five is the red one,
 * as it is on most Chinese sets.
 */
function pipCircles(rank, color) {
  const middle = rank === 5 ? PIPS[rank][2] : null;
  return PIPS[rank].map(([cx, cy, r]) => {
    const centre = middle && cx === middle[0] && cy === middle[1]
      ? 'var(--tile-accent-red)'
      : color;
    const outer = r > 9 ? 3.2 : 2.2;
    return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${centre}" stroke-width="${outer}"/>`
      + `<circle cx="${cx}" cy="${cy}" r="${Math.max(1.8, r * 0.52)}" fill="none" stroke="${centre}" stroke-width="${Math.max(0.8, r * 0.13)}"/>`
      + `<circle cx="${cx}" cy="${cy}" r="${Math.max(1.1, r * 0.2)}" fill="${centre}"/>`;
  }).join('');
}


/**
 * Bamboo (索): each stick is a length of bamboo with rounded ends, a lighter
 * shaft and two node lines. The middle stick of the five is red, as on most
 * Chinese sets.
 */
function pipSticks(rank, color, accent) {
  const middle = rank === 5 ? PIPS[rank][2] : null;
  return PIPS[rank].map(([cx, cy]) => {
    const h = rank === 1 ? 40 : 16;
    const w = rank === 1 ? 12 : 7;
    const isMiddle = middle && cx === middle[0] && cy === middle[1];
    const body = isMiddle ? 'var(--tile-accent-red)' : color;
    const shaft = isMiddle ? 'var(--tile-accent-red)' : accent;
    const node = isMiddle ? 'var(--tile-accent-red)' : body;
    const top = cy - h / 2;
    return `<rect x="${cx - w / 2}" y="${top}" width="${w}" height="${h}" rx="${w / 2}" fill="${body}"/>`
      + `<rect x="${cx - w / 4}" y="${top + 2}" width="${w / 2}" height="${h - 4}" rx="${w / 4}" fill="${shaft}" opacity="0.5"/>`
      // node lines near both ends
      + `<rect x="${cx - w / 2}" y="${top + h * 0.28}" width="${w}" height="${Math.max(1, w * 0.18)}" fill="${node}" opacity="0.85"/>`
      + `<rect x="${cx - w / 2}" y="${top + h * 0.62}" width="${w}" height="${Math.max(1, w * 0.18)}" fill="${node}" opacity="0.85"/>`
      + `<circle cx="${cx}" cy="${cy}" r="${w / 2.4}" fill="${node}"/>`;
  }).join('');
}

/**
 * 一索 — the one bamboo, drawn as a bird perched on a branch, which is how it
 * looks on Chinese, Hong Kong and Vietnamese sets (the "sparrow" the game is
 * named after).
 */
function sparrowTile() {
  const green = 'var(--tile-accent-green)';
  const red = 'var(--tile-accent-red)';
  const blue = 'var(--tile-accent-blue)';
  return `<g>
    <path d="M8 72 C20 66, 40 66, 52 72" fill="none" stroke="${green}" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M18 68 Q14 60 20 58" fill="none" stroke="${green}" stroke-width="1.6"/>
    <path d="M40 70 Q44 62 39 60" fill="none" stroke="${green}" stroke-width="1.6"/>
    <ellipse cx="30" cy="50" rx="13" ry="17" fill="${green}"/>
    <ellipse cx="30" cy="52" rx="8" ry="11" fill="var(--tile-accent-green-light)" opacity="0.75"/>
    <path d="M30 64 L37 79 L30 74 L23 79 Z" fill="${blue}" opacity="0.85"/>
    <circle cx="30" cy="28" r="10" fill="${green}"/>
    <circle cx="33" cy="25" r="2.4" fill="var(--tile-accent-ink)"/>
    <path d="M38 28 L48 30 L38 33 Z" fill="${red}"/>
    <path d="M22 22 Q30 14 38 22" fill="none" stroke="${red}" stroke-width="1.8"/>
  </g>`;
}

/**
 * @param {number} tile tile type 0..49
 * @returns {string} inner SVG markup (a 60x84 viewBox)
 */
export function faceMarkup(tile) {
  if (artMode === 'unicode') {
    const glyph = unicodeTile(tile);
    // the regional bonus tiles have no Unicode code point: draw them as usual
    if (glyph) {
      return `<text x="30" y="58" text-anchor="middle" font-size="46"
        font-family="'Segoe UI Symbol','Apple Symbols','Noto Sans Symbols 2',sans-serif"
        fill="var(--tile-accent-ink)">${glyph}</text>`;
    }
  }
  if (tile >= 0 && tile < 27) {
    const suit = suitOf(tile);
    const rank = rankOf(tile);
    if (suit === 2) { // dots
      return `<g>${pipCircles(rank, 'var(--tile-accent-blue)')}</g>`;
    }
    if (suit === 1) { // bamboo
      if (rank === 1) return sparrowTile();
      return `<g>${pipSticks(rank, 'var(--tile-accent-green)', 'var(--tile-accent-green-light)')}</g>`;
    }
    // characters: numeral above 萬
    return `<text x="30" y="34" text-anchor="middle" font-size="30" class="tile-glyph"
      fill="var(--tile-accent-ink)">${NUMERALS[rank - 1]}</text>`
      + `<text x="30" y="70" text-anchor="middle" font-size="26" class="tile-glyph"
      fill="var(--tile-accent-red)">萬</text>`;
  }
  if (isHonor(tile)) {
    const wind = WINDS[tile - 27];
    if (wind) {
      return `<text x="30" y="56" text-anchor="middle" font-size="40" class="tile-glyph"
        fill="var(--tile-accent-ink)">${wind}</text>`;
    }
    const d = DRAGONS[tile];
    return `<text x="30" y="56" text-anchor="middle" font-size="40" class="tile-glyph"
      fill="${d.color}">${d.glyph}</text>`;
  }
  if (isBonus(tile)) {
    const extra = EXTRA_BONUS[tile];
    if (extra) {
      return `<text x="30" y="44" text-anchor="middle" font-size="30" class="tile-glyph"
        fill="${extra.color}">${extra.glyph}</text>`
        + `<text x="30" y="72" text-anchor="middle" font-size="12" class="tile-glyph"
        fill="${extra.color}" opacity="0.8">${extra.caption}</text>`;
    }
    const isFlower = tile < 38;
    const glyph = isFlower ? FLOWER_GLYPHS[tile] : SEASON_GLYPHS[tile];
    const color = isFlower ? 'var(--tile-accent-red)' : 'var(--tile-accent-blue)';
    return `<text x="30" y="44" text-anchor="middle" font-size="30" class="tile-glyph" fill="${color}">${glyph}</text>`
      + `<text x="30" y="72" text-anchor="middle" font-size="12" class="tile-glyph" fill="${color}" opacity="0.8">${isFlower ? '花' : '季'}</text>`;
  }
  if (isJoker(tile)) {
    return `<text x="30" y="40" text-anchor="middle" font-size="20" class="tile-glyph" fill="var(--tile-accent-gold)">JOKER</text>`
      + `<text x="30" y="66" text-anchor="middle" font-size="26" class="tile-glyph" fill="var(--tile-accent-gold)">百搭</text>`;
  }
  return '';
}

const FACE_CACHE = new Map();

/** The small corner mark: 1-9 for the suits, a letter for winds and dragons. */
export function cornerMark(tile) {
  if (tile >= 0 && tile < 27) return String(rankOf(tile));
  return isHonor(tile) ? codeOf(tile) : '';
}

/** The tile's name as you would say it: "3 Dots", "8 Characters", "1 Dot". */
export function spokenName(tile) {
  return nameOf(tile).replace(/^([2-9] (?:Dot|Character))$/, '$1s');
}

const paintedFile = (tile) => `assets/tiles/faces/${tile}.png`;

/** Keep the painted faces decoded so redrawing the table never flickers. */
const preloaded = [];
export function preloadPainted(count) {
  if (typeof Image === 'undefined' || preloaded.length) return;
  for (let t = 0; t < count; t++) {
    const img = new Image();
    img.src = paintedFile(t);
    preloaded.push(img);
  }
}

/**
 * Full standalone SVG string for one tile.
 * @param {number} tile
 * @param {{label?: boolean}} opts label adds the compact code (learning aid)
 */
export function tileSVG(tile, opts = {}) {
  const key = `${artMode}|${tile}|${opts.label ? 1 : 0}`;
  const cached = FACE_CACHE.get(key);
  if (cached) return cached;

  if (artMode === 'painted') {
    const corner = cornerMark(tile);
    const painted = `<span class="tile-painted${corner ? ' has-corner' : ''}">`
      + (corner ? `<span class="tile-corner">${corner}</span>` : '')
      + `<img src="${paintedFile(tile)}" alt="" decoding="sync" draggable="false">`
      + (opts.label ? `<span class="tile-code">${codeOf(tile)}</span>` : '')
      + '</span>';
    FACE_CACHE.set(key, painted);
    return painted;
  }
  if (artMode === 'commons' && commonsFiles) {
    const file = commonsFiles[tile];
    if (file) {
      // the illustration is already a whole tile: show it as an image
      const img = `<img class="tile-illustration" src="assets/tiles/${file}.png"
        alt="${nameOf(tile)}" draggable="false">`;
      const wrapped = `<div class="tile-illustration-wrap">${img}${
        opts.label ? `<span class="tile-code">${codeOf(tile)}</span>` : ''
      }</div>`;
      FACE_CACHE.set(key, wrapped);
      return wrapped;
    }
  }
  const svg = `<svg class="tile-svg" viewBox="0 0 60 84" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect class="tile-body" x="1" y="1" width="58" height="82" rx="7"/>
    <rect class="tile-face" x="4" y="3" width="52" height="78" rx="5"/>
    ${faceMarkup(tile)}
    ${opts.label ? `<text x="30" y="80" text-anchor="middle" font-size="10" class="tile-code">${codeOf(tile)}</text>` : ''}
  </svg>`;
  FACE_CACHE.set(key, svg);
  return svg;
}

/** A face-down tile back. */
export function tileBackSVG() {
  return `<svg class="tile-svg" viewBox="0 0 60 84" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <rect class="tile-body" x="1" y="1" width="58" height="82" rx="7"/>
    <rect class="tile-back" x="4" y="3" width="52" height="78" rx="5"/>
    <rect class="tile-back-inner" x="9" y="8" width="42" height="68" rx="4"/>
    <circle cx="30" cy="42" r="9" class="tile-back-mark"/>
  </svg>`;
}

/** Build a DOM element for a tile. */
export function tileEl(tile, opts = {}) {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `tile${opts.faceDown ? ' tile-down' : ''}${opts.className ? ` ${opts.className}` : ''}`;
  el.dataset.tile = String(tile);
  el.innerHTML = opts.faceDown ? tileBackSVG() : tileSVG(tile, opts);
  el.setAttribute('aria-label', opts.faceDown ? 'face down tile' : nameOf(tile));
  if (opts.title !== false && !opts.faceDown) el.title = `${nameOf(tile)} (${codeOf(tile)})`;
  if (!opts.faceDown) el.dataset.code = codeOf(tile);
  return el;
}

/** A row of face-down tiles (an opponent's hand). */
export function hiddenHandEl(count, { small = true } = {}) {
  const wrap = document.createElement('div');
  wrap.className = `hand-hidden${small ? ' small' : ''}`;
  for (let i = 0; i < count; i++) {
    const el = document.createElement('div');
    el.className = 'tile tile-static tile-down';
    wrap.append(el);
  }
  return wrap;
}

export { NUMERALS, WINDS, DRAGONS, FLOWER_GLYPHS, SEASON_GLYPHS };
