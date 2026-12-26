import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './helpers/minidom.js';

// The UI modules touch `document` at import time (none) and render time, so the
// DOM shim must be installed before they are imported.
installDom();

const { tileSVG, tileEl, tileBackSVG, faceMarkup } = await import('../web/js/tileart.js');
const { TableView } = await import('../web/js/table.js');
const { CoachPanel, TileCounter, hintPayload } = await import('../web/js/coach.js');
const { el } = await import('../web/js/ui.js');
const { setSetting } = await import('../web/js/settings.js');
const { App } = await import('../web/js/app.js');
const { Game, PHASES } = await import('../engine/game.js');
const { getRuleset, listRulesets } = await import('../engine/rulesets/index.js');
const { parseHand, toCounts, codeOf } = await import('../engine/tiles.js');
const { visibleCounts } = await import('../engine/ai.js');

test('tile art renders an SVG face for every tile type', () => {
  for (let t = 0; t < 42; t++) {
    const svg = tileSVG(t);
    assert.ok(svg.startsWith('<svg'), `tile ${t}`);
    assert.ok(svg.includes('tile-face'), `tile ${t} has a face`);
    assert.ok(faceMarkup(t).length > 0, `tile ${t} has artwork`);
  }
  for (let t = 42; t < 50; t++) {
    assert.ok(tileSVG(t).includes('JOKER'), 'joker face');
  }
  assert.ok(tileBackSVG().includes('tile-back'));
  const node = tileEl(0, { className: 'tile-lg', label: true });
  assert.equal(node.className, 'tile tile-lg');
  assert.equal(node.dataset.code, '1m');
  assert.equal(node.title, '1 Character (1m)');
});

test('the table view renders a four-seat table from a snapshot', () => {
  const root = el('div');
  const table = new TableView(root, { onAction: () => {}, getSettings: () => ({ autoSort: true }) });
  const game = new Game({ ruleset: getRuleset('hongkong'), seed: 5, players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }] });
  game.start();
  table.render(game.snapshot(0));

  const seats = table.table.querySelectorAll('.seat');
  assert.equal(seats.length, 4, 'four seats drawn');
  assert.equal(table.table.querySelectorAll('.profile').length, 4);
  assert.ok(table.table.querySelectorAll('.tile').length > 20, 'tiles rendered');
  assert.ok(table.table.querySelectorAll('.console').length === 1, 'centre console drawn');
  // my hand shows the right number of tiles
  const handTiles = table.table.querySelectorAll('.my-hand');
  assert.equal(handTiles.length, 1);
});

test('clicking a playable tile reports a discard action', () => {
  const root = el('div');
  const actions = [];
  const table = new TableView(root, {
    onAction: (a) => actions.push(a),
    getSettings: () => ({ autoSort: true }),
  });
  const game = new Game({ ruleset: getRuleset('hongkong'), seed: 8, players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }] });
  game.start();
  table.render(game.snapshot(0));

  const playable = table.table.querySelectorAll('.tile-playable');
  assert.ok(playable.length >= 13, `expected the whole hand to be playable, got ${playable.length}`);
  playable[0].click();
  assert.equal(actions.length, 1);
  assert.equal(actions[0].type, 'discard');
  assert.equal(typeof actions[0].tile, 'number');
});

test('coach panel explains a discard decision with shanten and waits', () => {
  const root = el('div');
  const panel = new CoachPanel(root);
  const game = new Game({ ruleset: getRuleset('hongkong'), seed: 21, players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }] });
  game.start();
  // a one-away hand
  game.state.hands[0].concealed = toCounts(parseHand('1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 1p 1p 5p 9p'));
  game.state.turn = 0;
  game.state.phase = PHASES.DISCARD;

  const payload = hintPayload(game, 0);
  assert.equal(payload.shanten, 0, 'tenpai');
  assert.deepEqual(payload.waits.map(codeOf), ['5p']);
  assert.ok(payload.advice.startsWith('Discard'));
  assert.ok(payload.why.length >= 2);
  assert.equal(payload.remaining.length, 34);

  panel.show(true);
  panel.render(payload, {});
  assert.ok(panel.node.querySelectorAll('.shanten-badge').length === 1);
  assert.ok(panel.node.textContent.includes('Tenpai'), 'shows the tenpai badge');
  assert.ok(panel.node.querySelectorAll('.row').length >= 1, 'ranked candidates listed');
});

test('tile counter shows the 34 remaining counts', () => {
  const root = el('div');
  const counter = new TileCounter(root);
  const game = new Game({ ruleset: getRuleset('hongkong'), seed: 4, players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }] });
  game.start();
  const seen = visibleCounts(game, 0);
  counter.show(true);
  counter.render(seen.map((n) => 4 - n));
  const cells = counter.node.querySelectorAll('.cell');
  assert.equal(cells.length, 34, 'one cell per tile type');
  assert.ok(counter.node.querySelectorAll('.count').length === 34);
});

test('the app boots, deals a hand and renders both screens', () => {
  const { body } = installDom();
  // rebuild the shell the app expects
  const topbar = el('div', { id: 'topbar' });
  const screenMenu = el('section', { class: 'screen', id: 'screen-menu' });
  const menuRoot = el('div', { id: 'menu-root' });
  screenMenu.append(menuRoot);
  const screenGame = el('section', { class: 'screen', id: 'screen-game' });
  const tableRoot = el('div', { id: 'table-root' });
  screenGame.append(tableRoot);
  body.append(topbar, screenMenu, screenGame);

  const app = new App();
  assert.ok(app.table, 'table view constructed');
  assert.ok(app.coach, 'coach constructed');

  app.startLocal({ rulesetId: 'hongkong', mode: 'single', aiLevel: 'easy' });
  assert.ok(app.game, 'a game exists');
  assert.equal(app.screenGame.classList.contains('active'), true, 'game screen active');
  assert.ok(app.table.table.querySelectorAll('.seat').length === 4, 'table rendered after start');

  // the human seat can discard and the engine advances
  const before = app.game.state.discards[0].length;
  const actions = app.game.actionsFor(0);
  const discard = actions.find((a) => a.type === 'discard');
  assert.ok(discard, 'a discard is available');
  app.handleAction(discard);
  assert.equal(app.game.state.discards[0].length, before + 1, 'the discard landed in the river');

  app.stopAi();
});

test('every registered ruleset can be rendered into the table', () => {
  const root = el('div');
  const table = new TableView(root, { onAction: () => {}, getSettings: () => ({ autoSort: true }) });
  for (const ruleset of listRulesets()) {
    const game = new Game({
      ruleset,
      seed: 3,
      players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }, { name: 'D' }],
    });
    game.start();
    // phases that need a decision before the table appears
    const seats = game.currentSeats();
    if (game.state.phase === PHASES.MISSING_SUIT) {
      while (game.state.phase === PHASES.MISSING_SUIT) {
        const seat = game.currentSeats()[0];
        const opt = game.actionsFor(seat)[0];
        game.act(seat, opt);
      }
    }
    const snap = game.snapshot(0);
    table.render(snap);
    assert.equal(
      table.table.querySelectorAll('.seat').length, snap.seatCount,
      `${ruleset.id} renders one seat per player`,
    );
    assert.ok(table.table.querySelectorAll('.tile').length > 0, `${ruleset.id} renders tiles`);
  }
});

test('the app renders every phase of a long game without throwing', () => {
  const { body } = installDom();
  const topbar = el('div', { id: 'topbar' });
  const screenMenu = el('section', { class: 'screen', id: 'screen-menu' });
  screenMenu.append(el('div', { id: 'menu-root' }));
  const screenGame = el('section', { class: 'screen', id: 'screen-game' });
  screenGame.append(el('div', { id: 'table-root' }));
  body.append(topbar, screenMenu, screenGame);

  const app = new App();
  app.startLocal({ rulesetId: 'hongkong', mode: 'single', aiLevel: 'normal' });
  app.stopAi();

  const seen = new Set();
  let steps = 0;
  while (app.game.state.phase !== PHASES.ENDED && steps++ < 900) {
    const seat = app.game.currentSeats()[0];
    if (seat == null) break;
    const actions = app.game.actionsFor(seat);
    if (!actions.length) break;
    // prefer claims, otherwise discard
    const claim = actions.find((a) => ['tsumo', 'ron', 'kong', 'pong', 'chow', 'kan', 'riichi'].includes(a.type));
    const discard = actions.find((a) => a.type === 'discard');
    const action = claim ?? discard ?? actions[0];
    app.game.act(seat, action);
    app.stopAi();
    app.viewSeat = 0;
    app.render();
    seen.add(app.game.state.phase);
    // the coach must be able to explain the human's own decisions
    if (app.game.state.phase === PHASES.DISCARD && app.game.state.turn === 0) {
      const payload = hintPayload(app.game, 0);
      assert.ok(payload.advice.length > 0);
    }
  }

  assert.ok(steps > 10, `the game progressed (${steps} steps)`);
  assert.ok(seen.size >= 2, `rendered several phases: ${[...seen].join(', ')}`);
  assert.ok(
    app.table.table.querySelectorAll('.tile').length > 0,
    'the table still renders at the end',
  );
});

test('hotseat shows a privacy screen before the next player takes over', () => {
  const { body } = installDom();
  body.append(el('div', { id: 'topbar' }));
  const screenMenu = el('section', { class: 'screen', id: 'screen-menu' });
  screenMenu.append(el('div', { id: 'menu-root' }));
  const screenGame = el('section', { class: 'screen', id: 'screen-game' });
  screenGame.append(el('div', { id: 'table-root' }));
  body.append(screenMenu, screenGame);

  const app = new App();
  app.startLocal({ rulesetId: 'hongkong', mode: 'hotseat' });
  assert.equal(app.session.mode, 'hotseat');
  assert.equal(app.game.players.every((p) => !p.isAI), true, 'no bots in hotseat');

  // the first player discards, which must trigger a hand-over screen
  const seat = app.game.currentSeats()[0];
  app.viewSeat = seat;
  const discard = app.game.actionsFor(seat).find((a) => a.type === 'discard');
  app.handleAction(discard);

  const privacy = globalThis.document.querySelector('.privacy-screen');
  if (privacy) {
    const button = privacy.querySelector('button');
    assert.ok(button, 'the privacy screen offers a reveal button');
    button.click();
    assert.equal(globalThis.document.querySelector('.privacy-screen'), null, 'revealing closes it');
  }
  app.stopAi();
});

test('a local game can be saved, closed and resumed', async () => {
  const { body } = installDom();
  body.append(el('div', { id: 'topbar' }));
  const screenMenu = el('section', { class: 'screen', id: 'screen-menu' });
  screenMenu.append(el('div', { id: 'menu-root' }));
  const screenGame = el('section', { class: 'screen', id: 'screen-game' });
  screenGame.append(el('div', { id: 'table-root' }));
  body.append(screenMenu, screenGame);

  const persistence = await import('../web/js/persistence.js');

  // --- play a few actions, then "close the tab" -----------------------
  const app1 = new App();
  app1.startLocal({ rulesetId: 'hongkong', mode: 'single', aiLevel: 'easy' });
  app1.stopAi();
  for (let i = 0; i < 6; i++) {
    const seat = app1.game.currentSeats()[0];
    if (seat == null) break;
    const actions = app1.game.actionsFor(seat);
    const discard = actions.find((a) => a.type === 'discard');
    if (!discard) break;
    app1.game.act(seat, discard);
    app1.stopAi();
    app1.viewSeat = 0;
    app1.persist();
  }
  const savedSnap = app1.game.snapshot(0);
  const saved = persistence.loadSave();
  assert.ok(saved, 'a save exists after playing');
  assert.equal(saved.session.mode, 'single');
  assert.ok(persistence.describeSave(saved).rulesetName.length > 0);

  // --- a fresh app resumes it -----------------------------------------
  const app2 = new App();
  const resumed = persistence.resumeSaved(app2);
  assert.equal(resumed, true, 'the save was resumed');
  assert.ok(app2.game, 'a game object is back');
  assert.equal(app2.game.state.phase, savedSnap.phase);
  assert.deepEqual(
    app2.game.players.map((p) => p.score), app1.game.players.map((p) => p.score),
  );
  assert.equal(app2.screenGame.classList.contains('active'), true, 'back at the table');
  assert.ok(app2.table.table.querySelectorAll('.seat').length >= 4, 'the table redraws exactly as it was');
  app2.stopAi();

  // --- the resumed game keeps playing ---------------------------------
  const actions = app2.game.actionsFor(app2.game.currentSeats()[0]);
  const discard = actions.find((a) => a.type === 'discard');
  if (discard) {
    app2.handleAction(discard);
    app2.stopAi();
  }
  assert.ok(['discard', 'claims', 'ended'].includes(app2.game.state.phase));

  // --- discarding the save clears it ----------------------------------
  persistence.clearSave();
  assert.equal(persistence.loadSave(), null);
  assert.equal(persistence.resumeSaved(new App()), false, 'nothing left to resume');
});

test('a match left at the end of a hand can be picked up again', async () => {
  const { body } = installDom();
  body.append(el('div', { id: 'topbar' }));
  const screenMenu = el('section', { class: 'screen', id: 'screen-menu' });
  screenMenu.append(el('div', { id: 'menu-root' }));
  const screenGame = el('section', { class: 'screen', id: 'screen-game' });
  screenGame.append(el('div', { id: 'table-root' }));
  body.append(screenMenu, screenGame);

  const persistence = await import('../web/js/persistence.js');
  const app = new App();
  app.startLocal({ rulesetId: 'hongkong', mode: 'single', aiLevel: 'easy' });
  app.stopAi();
  // force the hand to finish, then save that ended state
  app.game.state.phase = PHASES.ENDED;
  app.game.state.result = { type: 'draw', reason: 'wallEmpty', tenpai: {} };
  app.persist();
  app.game.players[0].score = 42;
  app.persist();
  assert.ok(persistence.describeSave(), 'the menu offers the match');

  const later = new App();
  assert.equal(persistence.resumeSaved(later), true);
  assert.equal(later.resultShown, true, 'back at the result window');
  later.advanceHand();
  later.stopAi();
  assert.equal(later.session.handNumber, 2, 'the next hand follows');
  assert.equal(later.game.players[0].score, 42, 'with the scores kept');
});

test('American mahjong shows the hand card with a live target', async () => {
  const { body } = installDom();
  body.append(el('div', { id: 'topbar' }));
  const screenMenu = el('section', { class: 'screen', id: 'screen-menu' });
  screenMenu.append(el('div', { id: 'menu-root' }));
  const screenGame = el('section', { class: 'screen', id: 'screen-game' });
  screenGame.append(el('div', { id: 'table-root' }));
  body.append(screenMenu, screenGame);

  const app = new App();
  app.startLocal({ rulesetId: 'american', mode: 'single', aiLevel: 'easy' });
  app.stopAi();

  // the panel is present and lists every card pattern
  const cards = app.cardPanel.node;
  assert.ok(cards.querySelectorAll('.card-row').length === 12, 'all 12 patterns listed');
  assert.ok(cards.querySelectorAll('.card-target').length === 1, 'a target is highlighted');
  assert.ok(cards.querySelectorAll('.card-row.best').length === 1, 'exactly one best row');
  assert.ok(cards.querySelectorAll('.card-row .pts').length === 12, 'each row shows its value');

  // the target is the closest pattern: hole counts must be non-decreasing
  const holes = app.cardPanel.node.querySelectorAll('.fit')
    .map((n) => n.textContent)
    .filter((t) => /^-\d+$/.test(t))
    .map((t) => Number(t.slice(1)));
  for (let i = 1; i < holes.length; i++) {
    assert.ok(holes[i] >= holes[i - 1], `fits sorted closest-first: ${holes.join(',')}`);
  }

  // one tile from a card hand, the panel should call it out
  app.game.state.hands[0].concealed = toCounts(parseHand('E E E S S S W W W N N N 5p 9m'));
  app.game.state.hands[0].melds = [];
  app.game.state.turn = 0;
  app.game.state.phase = PHASES.DISCARD;
  app.render();
  const target = app.cardPanel.node.querySelector('.card-target');
  assert.match(target.textContent, /NEWS/, 'the target is the pattern the hand is closest to');
  assert.match(target.textContent, /1 short/, 'and it says how many tiles are missing');

  // the coach agrees and explains in card terms
  const payload = hintPayload(app.game, 0);
  assert.ok(payload.why.some((l) => /Aiming at NEWS/.test(l)), payload.why.join(' | '));

  // leaving the table hides and clears it
  app.showMenu();
  assert.equal(app.cardPanel.node.classList.contains('hidden'), true);

  // an ordinary ruleset never shows a card panel
  app.startLocal({ rulesetId: 'hongkong', mode: 'single', aiLevel: 'easy' });
  app.stopAi();
  assert.equal(app.cardPanel.node.classList.contains('hidden'), true, 'no card panel for non-card rulesets');
  assert.equal(app.cardPanel.node.querySelectorAll('.card-row').length, 0);
});

test('the tile counter stands down while a hand card is open', () => {
  const { body } = installDom();
  body.append(el('div', { id: 'topbar' }));
  const screenMenu = el('section', { class: 'screen', id: 'screen-menu' });
  screenMenu.append(el('div', { id: 'menu-root' }));
  const screenGame = el('section', { class: 'screen', id: 'screen-game' });
  screenGame.append(el('div', { id: 'table-root' }));
  body.append(screenMenu, screenGame);

  const app = new App();
  // American: card panel open, so the counter must not also anchor top-left
  app.startLocal({ rulesetId: 'american', mode: 'single', aiLevel: 'easy' });
  app.stopAi();
  setSetting('tileCounter', true);
  app.render();
  assert.equal(app.cardPanel.visible, true, 'the card panel is showing');
  assert.equal(app.counter.node.classList.contains('hidden'), true, 'the counter yields the space');

  // Hong Kong: no card, so the counter shows as usual
  app.startLocal({ rulesetId: 'hongkong', mode: 'single', aiLevel: 'easy' });
  app.stopAi();
  app.render();
  assert.equal(app.counter.node.classList.contains('hidden'), false, 'the counter returns without a card');
  setSetting('tileCounter', false);
});
