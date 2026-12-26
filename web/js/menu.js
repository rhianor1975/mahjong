/**
 * Ultimate Mahjong — main menu: ruleset picker, mode picker, settings,
 * rules reference and the guided tutorial entry point.
 */

import { listRulesets } from '../../engine/rulesets/index.js';
import { describeRuleset } from '../../engine/rulesets/base.js';
import {
  getSettings, setSetting, THEMES, TILESETS, TILE_ART, TILE_SIZES, SHADOWS, REACTION_TIMES, TURN_TIMERS,
} from './settings.js';
import { el, clear, isDesktopApp, openModal, toast } from './ui.js';
import { tileEl } from './tileart.js';
import { unlockAudio } from './sound.js';
import { Game } from '../../engine/game.js';
import { describeSave, resumeSaved, clearSave } from './persistence.js';

/** The tile that stands for each ruleset in the list. */
const SIGNATURE = {
  hongkong: 33, riichi: 18, sanma: 24, sichuan: 9, american: 42, mcr: 32, taiwanese: 8,
  singapore: 66, classical: 27, vietnamese: 58, shanghai: 13, european: 29, wuhan: 40,
  changsha: 1, tianjin: 43, thai: 68, filipino: 26, beijing: 28, zungjung: 34, korean: 30,
  malaysian: 51, malaysian3: 31,
};

/** "Sichuan Blood Battle (血戰到底)" → "Sichuan Blood Battle" */
const shortName = (name) => name.replace(/ *\([^)]*[^\x00-\x7f][^)]*\)/, '');

export function renderMenu(root, app) {
  const s = getSettings();
  const rulesets = listRulesets();
  clear(root);

  let selected = s.lastRuleset;
  if (!rulesets.some((r) => r.id === selected)) selected = rulesets[0]?.id;

  /* ---------------- title ------------------------------------------- */
  const fan = el('div', { class: 'menu-fan' });
  [27, 9, 18, 33, 34].forEach((t, i) => {
    const tile = tileEl(t, { className: 'tile-static', title: false });
    tile.style.transform = `rotate(${(i - 2) * 7}deg)`;
    tile.tabIndex = -1;
    fan.append(tile);
  });
  root.append(
    el('header', { class: 'menu-title' },
      el('h1', { text: 'Ultimate Mahjong' }),
      el('p', { text: `${rulesets.length} ways to play, from Hong Kong to Tianjin` })),
    fan,
  );

  /* ---------------- ruleset list and details ------------------------ */
  const list = el('div', { class: 'ruleset-list' });
  const detail = el('div', { class: 'ruleset-detail' });
  const cards = new Map();

  const startLocal = (mode) => {
    unlockAudio();
    app.startLocal({ rulesetId: selected, mode, aiLevel: getSettings().aiLevel });
  };

  function renderDetail() {
    const rs = rulesets.find((r) => r.id === selected);
    clear(detail);
    if (!rs) return;

    const levels = el('div', { class: 'levels' });
    for (const level of ['easy', 'normal', 'hard']) {
      levels.append(el('button', {
        class: getSettings().aiLevel === level ? 'on' : '',
        text: level[0].toUpperCase() + level.slice(1),
        onclick: () => { setSetting('aiLevel', level); renderDetail(); },
      }));
    }

    const saved = describeSave();
    detail.append(
      el('h2', { text: shortName(rs.name) }),
      el('p', { class: 'desc', text: rs.description ?? '' }),
      el('div', { class: 'label', text: 'Opponents' }),
      levels,
      el('div', { class: 'spacer' }),
      ...(saved ? [el('div', { class: 'resume' },
        el('button', { class: 'resume-go', onclick: () => { unlockAudio(); resumeSaved(app); } },
          el('b', { text: 'Continue your game' }),
          el('span', { text: `${shortName(saved.rulesetName)}, hand ${saved.handNumber}, ${saved.when}` })),
        el('button', {
          class: 'resume-drop',
          title: 'Discard the saved game',
          'aria-label': 'Discard the saved game',
          text: '✕',
          onclick: () => { clearSave(); toast('Saved game discarded'); renderDetail(); },
        }))] : []),
      el('button', { class: 'play', text: saved ? 'New game' : 'Play', onclick: () => startLocal('single') }),
      el('div', { class: 'more' },
        el('button', { text: 'Pass and play', title: 'Several people on this device, with a privacy screen between turns', onclick: () => startLocal('hotseat') }),
        // rooms need the game's own server, which the desktop app does not carry
        ...(isDesktopApp() ? [] : [el('button', { text: 'Online room', title: 'Create or join a room on your network', onclick: () => startOnline(app, selected) })]),
        el('button', { text: 'Rules', onclick: () => showRulesReference(rs) }),
        el('button', { text: 'Tutorial', onclick: () => startTutorial(app, selected) }),
        el('button', { text: 'Tile gallery', onclick: () => showTileGallery() }),
        el('button', { text: 'Settings', onclick: () => showSettings(app) })),
    );
  }

  for (const rs of rulesets) {
    const card = el('button', {
      class: `ruleset-row${rs.id === selected ? ' selected' : ''}`,
      onclick: () => {
        unlockAudio();
        selected = rs.id;
        setSetting('lastRuleset', rs.id);
        for (const [id, node] of cards) node.classList.toggle('selected', id === rs.id);
        renderDetail();
      },
    });
    const face = tileEl(SIGNATURE[rs.id] ?? 33, { className: 'tile-static' });
    card.append(
      el('span', { class: face.className, html: face.innerHTML }),
      el('span', {},
        el('b', { text: shortName(rs.name) }),
        el('small', { text: `${rs.seats} players · ${rs.handSize}-tile hands` })));
    cards.set(rs.id, card);
    list.append(card);
  }
  root.append(list, detail);
  renderDetail();
}

/* ------------------------------------------------------------------ *
 * Settings
 * ------------------------------------------------------------------ */

export function showSettings(app) {
  const root = el('div', { class: 'settings' });
  const themeRow = el('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' } });
  themeRow.append(el('span', { text: 'Table theme', class: 'set-label' }));
  const themeSeg = el('div', { class: 'seg' });
  for (const t of THEMES) {
    const btn = el('button', {
      class: getSettings().theme === t.id ? 'on' : '',
      text: t.name,
      onclick: () => {
        setSetting('theme', t.id);
        for (const b of themeSeg.children) b.classList.remove('on');
        btn.classList.add('on');
      },
    });
    themeSeg.append(btn);
  }
  themeRow.append(themeSeg);
  root.append(themeRow);

  /* ---- tileset, size, shadows, pace ---------------------------------- */
  const lookRow = el('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '16px' } });

  // tileset cards with live previews
  const tilesetCards = new Map();
  const tilesetGrid = el('div', {
    style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px' },
  });
  for (const ts of TILESETS) {
    const card = el('button', {
      class: `ruleset-card${getSettings().tileset === ts.id ? ' selected' : ''}`,
      onclick: () => {
        setSetting('tileset', ts.id);
        for (const [id, node] of tilesetCards) node.classList.toggle('selected', id === ts.id);
      },
    });
    const preview = el('div', { dataset: { tiles: ts.id }, style: { display: 'flex', gap: '2px', marginBottom: '6px' } });
    for (const t of [0, 22, 33]) preview.append(tileEl(t, { className: 'tile-static' }));
    card.append(preview, el('div', { class: 'name', text: ts.name }), el('div', { class: 'desc', text: ts.hint }));
    tilesetCards.set(ts.id, card);
    tilesetGrid.append(card);
  }
  lookRow.append(el('div', { class: 'section-title', style: { margin: '0' }, text: 'Tilesets' }), tilesetGrid);

  /** Build a labelled segmented control bound to one setting. */
  const segRow = (label, options, key, valueOf = (id) => id) => {
    const row = el('div', { style: { display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' } });
    row.append(el('span', { text: label, class: 'set-label' }));
    const seg = el('div', { class: 'seg' });
    for (const option of options) {
      const id = valueOf(option.id);
      const btn = el('button', {
        class: getSettings()[key] === option.id ? 'on' : '',
        text: option.name,
        onclick: () => {
          setSetting(key, option.id);
          for (const b of seg.children) b.classList.remove('on');
          btn.classList.add('on');
          if (app.game) app.render();
        },
      });
      seg.append(btn);
    }
    row.append(seg);
    return row;
  };

  lookRow.append(
    segRow('Tile art', TILE_ART, 'tileArt'),
    segRow('Tile size', TILE_SIZES, 'tileScale'),
    segRow('Shadows', SHADOWS, 'shadows'),
    segRow('Reaction time', REACTION_TIMES, 'reactionTime'),
    segRow('Turn timer', TURN_TIMERS, 'turnTimer'),
  );
  root.append(lookRow);

  const toggles = el('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '16px' } });
  const toggleDefs = [
    ['coach', 'Coach panel'],
    ['showCard', 'Hand card'],
    ['showShanten', 'Distance to ready'],
    ['tileCounter', 'Tile counter'],
    ['cornerNumbers', 'Corner numbers'],
    ['tileLabels', 'Tile codes'],
    ['moveLog', 'Move log'],
    ['sound', 'Sound'],
    ['autoSort', 'Auto-sort hand'],
  ];
  for (const [key, label] of toggleDefs) {
    const btn = el('button', {
      class: `btn${getSettings()[key] ? ' btn-primary' : ''}`,
      text: label,
      onclick: () => {
        const next = !getSettings()[key];
        setSetting(key, next);
        btn.classList.toggle('btn-primary', next);
      },
    });
    toggles.append(btn);
  }
  root.append(toggles);


  root.append(el('div', { class: 'why', style: { marginTop: '16px' },
    text: 'Keys during a game: H hint, C coach, T tile counter, L move log, K tile codes, S sort, 1 to 0 discard.' }));

  openModal({
    title: 'Settings',
    body: root,
    buttons: [{ label: 'Done', value: null, className: 'btn-primary' }],
    width: 'min(94vw, 860px)',
  });
}

/* ------------------------------------------------------------------ *
 * Rules reference
 * ------------------------------------------------------------------ */

function showRulesReference(ruleset) {
  if (!ruleset) return;
  const body = el('div', {});
  body.append(el('p', { text: ruleset.description ?? '' }));
  const r = ruleset.rules;
  const rows = [
    ['Tiles', String(new Game({ ruleset, seed: 1, players: [] }).buildTilePool().length)],
    ['Hand size', `${ruleset.handSize} tiles`],
    ['Players', `${ruleset.seats}`],
    ['Chow / Pong / Kong', `${r.chow ? 'yes' : 'no'} / ${r.pong ? 'yes' : 'no'} / ${r.kong ? 'yes' : 'no'}`],
    ['Minimum to win', r.minFan ? `${r.minFan} ${ruleset.family === 'japanese' ? 'han' : 'fan'}` : (r.yakuRequired ? 'a yaku is required' : 'any legal hand')],
    ['Flowers', r.flowers ? 'yes, score when collected' : 'no'],
    ['Dead wall', r.deadWall ? `${r.deadWall} tiles` : 'none'],
    ['Riichi', r.riichi ? 'yes' : 'no'],
    ['Missing suit', r.missingSuit ? 'yes — each player voids one suit' : 'no'],
    ['Blood battle', r.bloodBattle ? 'yes — play continues after a win' : 'no'],
    ['Multiple winners', r.multipleRon ? 'allowed' : 'first claim only'],
  ];
  const table = el('table', { style: { width: '100%', fontSize: '13px', borderCollapse: 'collapse' } });
  for (const [k, v] of rows) {
    table.append(el('tr', {},
      el('td', { text: k, style: { padding: '5px 0', color: 'var(--ink-dim)' } }),
      el('td', { text: v, style: { padding: '5px 0', fontWeight: '600', textAlign: 'right' } })));
  }
  body.append(table);

  if (ruleset.cardNotes) {
    body.append(el('div', { class: 'section-title', text: 'Hand card' }));
    body.append(el('p', { style: { fontSize: '13px', lineHeight: 1.6 }, text: ruleset.cardNotes }));
  }
  if (ruleset.handCard?.length) {
    const list = el('div', { style: { display: 'grid', gap: '6px' } });
    for (const pattern of ruleset.handCard) {
      list.append(el('div', { class: 'ruleset-card', style: { cursor: 'default' } },
        el('div', { class: 'name', text: `${pattern.name} — ${pattern.points} pts` }),
        el('div', { class: 'desc', text: `${pattern.difficulty ?? ''}${pattern.description ? ' · ' + pattern.description : ''}` })));
    }
    body.append(list);
  }

  openModal({
    title: ruleset.name,
    subtitle: describeRuleset(ruleset),
    body,
    buttons: [{ label: 'Close', value: null, className: 'btn-primary' }],
    width: 'min(92vw, 620px)',
  });
}

/* ------------------------------------------------------------------ *
 * Tile gallery — a visual index of every tile and its code
 * ------------------------------------------------------------------ */

function showTileGallery() {
  const body = el('div', {});
  body.append(el('p', { style: { fontSize: '12.5px', color: 'var(--ink-dim)' },
    text: 'Every tile the engine can produce, with its compact code. Codes are used in the coach panel and move log.' }));

  const grid = el('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(9, 1fr)', gap: '6px', marginTop: '10px' } });
  for (let t = 0; t < 34; t++) {
    const cell = el('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' } });
    cell.append(tileEl(t, { className: 'tile-static' }));
    grid.append(cell);
  }
  body.append(el('div', { class: 'section-title', text: 'Suited & honour tiles' }), grid);

  const bonusGrid = el('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(8, 1fr)', gap: '6px' } });
  for (let t = 34; t < 42; t++) {
    bonusGrid.append(tileEl(t, { className: 'tile-static' }));
  }
  body.append(el('div', { class: 'section-title', text: 'Flowers & seasons' }), bonusGrid);

  const jokerGrid = el('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' } });
  for (let i = 0; i < 4; i++) jokerGrid.append(tileEl(42 + i, { className: 'tile-static' }));
  body.append(el('div', { class: 'section-title', text: 'Jokers (American mahjong)' }), jokerGrid);

  openModal({
    title: 'Tile gallery',
    body,
    buttons: [{ label: 'Close', value: null, className: 'btn-primary' }],
    width: 'min(92vw, 620px)',
  });
}

/* ------------------------------------------------------------------ *
 * Guided tutorial
 * ------------------------------------------------------------------ */

const TUTORIAL_STEPS = [
  {
    title: 'Welcome to Mahjong',
    text: 'You are building a hand of <b>14 tiles</b> made of <b>four sets plus one pair</b>. A set is either three of a kind (pong) or a run of three in one suit (chow). A pair is two identical tiles.',
  },
  {
    title: 'The turn cycle',
    text: 'You <b>draw</b> a tile, then <b>discard</b> one. Play passes to the right (counter-clockwise). You may also <b>claim</b> a tile someone else discards — a pong, a kong, a chow (only from the player to your left) or a ron to win.',
  },
  {
    title: 'How far you are',
    text: 'The coach counts how many tiles you are <b>away from ready</b>. When you are ready, called <b>tenpai</b>, one more tile wins the hand. Aim to get one step closer whenever you can.',
  },
  {
    title: 'Read the coach',
    text: 'The highlighted tile is the coach\'s recommendation. The panel tells you which tiles would improve your hand and how many remain unseen, so you learn to count tiles and shape hands.',
  },
  {
    title: 'Try it',
    text: 'Your first game starts now with the coach on. Follow the raised tile, watch the winning tiles appear, and press <b>H</b> whenever you want a hint. Good luck!',
  },
];

async function startTutorial(app, rulesetId) {
  for (let i = 0; i < TUTORIAL_STEPS.length; i++) {
    const step = TUTORIAL_STEPS[i];
    await openModal({
      title: `${i + 1}/${TUTORIAL_STEPS.length} · ${step.title}`,
      body: el('div', { style: { fontSize: '14px', lineHeight: 1.65 }, html: step.text }),
      buttons: [{ label: i === TUTORIAL_STEPS.length - 1 ? 'Start playing' : 'Next', value: true, className: 'btn-primary' }],
      dismissible: i === TUTORIAL_STEPS.length - 1,
    });
  }
  setSetting('tutorialDone', true);
  setSetting('coach', true);
  setSetting('showShanten', true);
  app.startLocal({ rulesetId, mode: 'single', aiLevel: 'easy' });
  toast('Coach is on — press H for a hint at any time');
}

/* ------------------------------------------------------------------ *
 * Online room dialog
 * ------------------------------------------------------------------ */

async function startOnline(app, rulesetId) {
  const name = getSettings().playerName || 'Player';
  const body = el('div', { style: { display: 'grid', gap: '10px' } });

  const nameInput = el('input', {
    type: 'text', value: name, placeholder: 'Your name',
    style: { padding: '10px', borderRadius: '10px', border: '1px solid var(--panel-border)', background: 'rgba(0,0,0,0.3)', color: 'var(--ink)', fontSize: '14px' },
  });
  const codeInput = el('input', {
    type: 'text', placeholder: 'Room code (leave empty to create one)',
    style: { padding: '10px', borderRadius: '10px', border: '1px solid var(--panel-border)', background: 'rgba(0,0,0,0.3)', color: 'var(--ink)', fontSize: '14px' },
  });
  body.append(
    el('div', { text: 'Your name', style: { fontSize: '12px', color: 'var(--ink-dim)' } }), nameInput,
    el('div', { text: 'Join a room (optional)', style: { fontSize: '12px', color: 'var(--ink-dim)' } }), codeInput,
  );

  const answer = await openModal({
    title: 'Play online',
    subtitle: 'Rooms are hosted by the local server. Share the code with friends on the same network.',
    body,
    buttons: [
      { label: 'Cancel', value: null },
      { label: 'Create room', value: 'create' },
      { label: 'Join room', value: 'join', className: 'btn-primary' },
    ],
  });
  if (!answer) return;

  const playerName = nameInput.value.trim() || 'Player';
  setSetting('playerName', playerName);

  // the online module is loaded lazily so offline play never needs it
  const { connect } = await import('./net.js');
  connect(app, {
    name: playerName,
    rulesetId,
    room: answer === 'join' ? codeInput.value.trim().toUpperCase() : null,
  });
}
