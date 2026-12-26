/** The painted look: tile faces, the shared discard block, and old saved settings. */

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { installDom } from './helpers/minidom.js';

installDom();
const { el } = await import('../web/js/ui.js');
const { tileSVG, setTileArtMode, cornerMark, spokenName } = await import('../web/js/tileart.js');
const { TableView, discardPile } = await import('../web/js/table.js');
const { Game } = await import('../engine/game.js');
const { getRuleset } = await import('../engine/rulesets/index.js');
const { TOTAL_TYPES } = await import('../engine/tiles.js');

test('every tile type has a painted face on disk', () => {
  setTileArtMode('painted');
  for (let t = 0; t < TOTAL_TYPES; t++) {
    assert.ok(tileSVG(t).includes(`assets/tiles/faces/${t}.png`));
    assert.ok(existsSync(new URL(`../web/assets/tiles/faces/${t}.png`, import.meta.url)), `face ${t}`);
  }
  setTileArtMode('svg');
});

test('corner marks and spoken names', () => {
  assert.deepEqual([0, 17, 27, 31, 34, 42].map(cornerMark), ['1', '9', 'E', 'P', '', '']);
  assert.equal(spokenName(20), '3 Dots');
  assert.equal(spokenName(18), '1 Dot');
  assert.equal(spokenName(16), '8 Bamboo');
});

test('the centre block shows unclaimed discards in the order they were played', () => {
  const snap = {
    discards: [
      [{ tile: 1, turn: 0 }, { tile: 5, turn: 4 }],
      [{ tile: 2, turn: 1, claimed: true }],
      [{ tile: 3, turn: 2 }],
      [{ tile: 4, turn: 3 }],
    ],
  };
  assert.deepEqual(discardPile(snap).map((d) => [d.tile, d.from]), [[1, 0], [3, 2], [4, 3], [5, 0]]);
});

test('only one copy of the suggested discard is raised', () => {
  const table = new TableView(el('div'), { getSettings: () => ({ autoSort: true }) });
  const game = new Game({ ruleset: getRuleset('hongkong'), seed: 5, players: [] });
  game.start();
  const snap = game.snapshot(0);
  const tile = snap.hand.concealed.findIndex((n) => n > 0);
  snap.hand.concealed[tile] = 3;
  table.setOverlay({ hintTile: tile });
  table.render(snap);
  assert.equal(table.table.querySelectorAll('.tile-hint').length, 1);
});

test('settings saved before the new look move to it once, keeping the rest', async () => {
  const KEY = 'ultimate-mahjong.settings.v1';
  localStorage.setItem(KEY, JSON.stringify({ theme: 'felt', tileArt: 'svg', aiLevel: 'hard' }));
  const old = await import('../web/js/settings.js?old');
  assert.equal(old.getSettings().theme, 'emerald');
  assert.equal(old.getSettings().tileArt, 'painted');
  assert.equal(old.getSettings().aiLevel, 'hard');
  // a theme chosen afterwards sticks, even the old default
  old.setSetting('theme', 'felt');
  const next = await import('../web/js/settings.js?next');
  assert.equal(next.getSettings().theme, 'felt');
  localStorage.removeItem(KEY);
});

test('the menu lists every ruleset and prints nothing stray when no game is saved', async () => {
  const { renderMenu } = await import('../web/js/menu.js');
  const { listRulesets } = await import('../engine/rulesets/index.js');
  localStorage.removeItem('ultimate-mahjong.save.v1');
  const root = el('div');
  // the browser prints null as text; make the test DOM just as strict
  const strict = Object.getPrototypeOf(root);
  const append = strict.append;
  strict.append = function (...nodes) {
    assert.ok(nodes.every((n) => n != null), 'append() was given null');
    return append.apply(this, nodes);
  };
  try { renderMenu(root, {}); } finally { strict.append = append; }
  assert.equal(root.querySelectorAll('.ruleset-row').length, listRulesets().length);
  assert.equal(root.querySelectorAll('.play').length, 1);
});

test('the result window shows every winning hand, whole', async () => {
  const { chooseAction } = await import('../engine/ai.js');
  const { makeRng } = await import('../engine/rng.js');
  const { winningHandEl } = await import('../web/js/winhand.js');
  const { meldTileCount } = await import('../engine/melds.js');
  // one game each of: plain, dealer-out blood battle, 16 tiles, wild tiles, three players
  for (const id of ['hongkong', 'sichuan', 'taiwanese', 'vietnamese', 'sanma']) {
    let wins = 0;
    for (let seed = 1; seed <= 40 && wins < 1; seed++) {
      const ruleset = getRuleset(id);
      const players = Array.from({ length: ruleset.seats }, (_, i) => ({ name: `P${i}`, isAI: true }));
      const game = new Game({ ruleset, seed, players });
      game.start();
      const rng = makeRng(seed);
      for (let n = 0; n < 2000 && game.state.phase !== 'ended'; n++) {
        const seat = game.currentSeats()[0];
        const midway = game.snapshot(0).result;
        assert.ok(![...(midway?.results ?? []), ...(midway?.history ?? [])].some((r) => r.hand), `${id}: a hand shown before the end`);
        game.act(seat, chooseAction(game, seat, { rng }));
      }
      const res = game.snapshot(0).result;
      const won = res?.history ?? res?.results ?? [];
      assert.equal(new Set(won.map((e) => e.winner)).size, won.length, `${id}: each winner once`);
      if (id === 'sichuan') assert.equal(won.length, game.players.filter((p) => p.out).length, 'every blood battle winner is kept');
      for (const entry of won) {
        wins++;
        const { hand } = entry;
        const node = winningHandEl(entry);
        const row = node.querySelectorAll('.win-row')[0];
        const total = hand.concealed.reduce((a, b) => a + b, 0) + hand.jokers + meldTileCount(hand.melds);
        const kongs = hand.melds.filter((m) => m.kind === 'kong').length;
        assert.equal(total - kongs, hand.setsTotal * 3 + 2, `${id} seed ${seed}: hand size`);
        assert.equal(row.querySelectorAll('.tile').length, total, `${id} seed ${seed}: tiles shown`);
        if (hand.tile != null) assert.equal(node.querySelectorAll('.win-tile').length, 1, `${id} seed ${seed}: winning tile`);
      }
    }
    assert.ok(wins, `${id}: nobody won in 40 hands`);
  }
});

test('a finished hand is split into sets, and odd shapes by matching tiles', async () => {
  const { winningGroups } = await import('../engine/hand.js');
  const { toCounts, parseTile } = await import('../engine/tiles.js');
  const split = (hand, opts) => winningGroups(
    toCounts([...hand.matchAll(/(\d+)([a-z])/g)].flatMap(([, ranks, suit]) => [...ranks].map((r) => parseTile(r + suit)))), opts);
  assert.deepEqual(split('123m456m55p', { setsNeeded: 2 }), [[0, 1, 2], [3, 4, 5], [22, 22]]);
  // the wild (null) sits in the gap it fills
  assert.deepEqual(split('13m55p', { setsNeeded: 1, jokers: 1 }), [[0, null, 2], [22, 22]]);
  assert.equal(split('1133557799m1133p').length, 7, 'seven pairs');
  const orphans = toCounts([0, 0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33]);
  assert.equal(winningGroups(orphans).length, 13, 'thirteen orphans');
});

test('the rules window states the real number of tiles', async () => {
  const { renderMenu } = await import('../web/js/menu.js');
  const { body } = installDom();
  const root = el('div');
  renderMenu(root, {});
  root.querySelectorAll('.ruleset-row')[2].click(); // three-player riichi
  root.querySelectorAll('button').find((b) => b.textContent === 'Rules').click();
  const text = body.querySelectorAll('.modal')[0].textContent;
  assert.match(text, /Tiles108/);
  assert.match(text, /Chow \/ Pong \/ Kongno \/ yes \/ yes/);
});

test('the move log speaks properly to you and about others', async () => {
  const { describeLogEntry } = await import('../web/js/coach.js');
  const players = [{ name: 'You' }, { name: 'Aiko' }];
  const say = (e) => describeLogEntry(e, players);
  assert.equal(say({ type: 'draw', seat: 0 }), 'You draw a tile');
  assert.equal(say({ type: 'draw', seat: 1 }), 'Aiko draws a tile');
  assert.equal(say({ type: 'claim', seat: 1, from: 0, kind: 'pong', tile: 0 }), 'Aiko pongs 1 Character from you');
  assert.equal(say({ type: 'win', results: [{ winner: 1 }] }), 'Aiko wins!');
  assert.equal(say({ type: 'win', results: [{ winner: 0 }] }), 'You win!');
});

test('the desktop app is recognised, so it can leave out what needs the server', async () => {
  const { isDesktopApp } = await import('../web/js/ui.js');
  const had = globalThis.window;
  try {
    globalThis.window = {};
    assert.equal(isDesktopApp(), false, 'a browser');
    globalThis.window = { __TAURI_INTERNALS__: {} };
    assert.equal(isDesktopApp(), true, 'the app');
  } finally { globalThis.window = had; }
});

test('the result window puts the keyboard on Next hand, never on a tile', async () => {
  const { installDom } = await import('./helpers/minidom.js');
  const { body } = installDom();
  const { openModal, el } = await import('../web/js/ui.js');
  const { tileEl } = await import('../web/js/tileart.js');
  const seen = [];
  const proto = Object.getPrototypeOf(document.createElement('button'));
  const old = proto.focus;
  proto.focus = function () { seen.push(this.textContent); };
  try {
    openModal({ title: 'Hand complete', body: el('div', {}, tileEl(0)), buttons: [{ label: 'Back to menu' }, { label: 'Next hand', focus: true }] });
    openModal({ title: 'Sure?', body: el('div', {}, tileEl(0)), buttons: [{ label: 'Cancel' }, { label: 'Confirm' }] });
  } finally { proto.focus = old; }
  assert.deepEqual(seen, ['Next hand', 'Cancel']);
  assert.ok(body);
});
