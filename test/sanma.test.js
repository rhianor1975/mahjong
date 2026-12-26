import test from 'node:test';
import assert from 'node:assert/strict';
import { installDom } from './helpers/minidom.js';

installDom();

const { Game, PHASES } = await import('../engine/game.js');
const { getRuleset, listRulesets } = await import('../engine/rulesets/index.js');
const { chooseAction } = await import('../engine/ai.js');
const { makeRng } = await import('../engine/rng.js');
const { el } = await import('../web/js/ui.js');
const { TableView } = await import('../web/js/table.js');

const sanma = getRuleset('sanma');

test('sanma: three seats, 108 tiles, no 2m-8m', () => {
  assert.equal(sanma.seats, 3);
  assert.equal(sanma.handSize, 13);

  const game = new Game({ ruleset: sanma, seed: 1, players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] });
  const pool = game.buildTilePool();
  assert.equal(pool.length, 108, 'three suits minus the seven removed characters, plus honours');
  for (let t = 1; t <= 7; t++) {
    assert.equal(pool.filter((x) => x === t).length, 0, `${t} should not be in the wall`);
  }
  // 1m and 9m survive, as does every other suit
  assert.equal(pool.filter((x) => x === 0).length, 4);
  assert.equal(pool.filter((x) => x === 8).length, 4);
  assert.equal(pool.filter((x) => x === 9).length, 4);
  assert.equal(pool.length, 4 * 27, '27 usable types × 4 copies');
});

test('sanma: deals correctly for three players and conserves tiles', () => {
  for (let seed = 1; seed <= 8; seed++) {
    const game = new Game({
      ruleset: sanma,
      seed,
      players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }],
    });
    game.start();
    const st = game.state;
    assert.equal(st.hands.length, 3);
    assert.equal(game.players.length, 3);
    for (let s = 0; s < 3; s++) {
      const concealed = st.hands[s].concealed.reduce((a, b) => a + b, 0);
      assert.equal(concealed, s === game.dealerSeat ? 14 : 13, `seed ${seed} seat ${s}`);
    }
    const total = st.wall.length + st.deadWall.length
      + st.hands.reduce((n, h) => n + h.concealed.reduce((a, b) => a + b, 0), 0);
    assert.equal(total, 108, `seed ${seed} tile conservation`);
    assert.equal(st.deadWall.length, 14, 'sanma keeps the riichi dead wall');
  }
});

test('sanma: full games complete with zero-sum scoring', () => {
  let finished = 0;
  for (let seed = 1; seed <= 12; seed++) {
    const game = new Game({
      ruleset: sanma,
      seed: seed * 17,
      players: [{ name: 'A', isAI: true }, { name: 'B', isAI: true }, { name: 'C', isAI: true }],
    });
    game.start();
    const rng = makeRng(seed);
    let guard = 0;
    while (game.state.phase !== PHASES.ENDED && guard++ < 3000) {
      const seat = game.currentSeats()[0];
      const action = chooseAction(game, seat, { level: 'normal', rng }) ?? game.actionsFor(seat)[0];
      assert.ok(action, `seed ${seed} stalled in ${game.state.phase}`);
      game.act(seat, action);
    }
    assert.equal(game.state.phase, PHASES.ENDED, `seed ${seed} finished`);
    assert.equal(game.players.reduce((n, p) => n + p.score, 0), 0, `seed ${seed} zero-sum`);
    finished++;
  }
  assert.equal(finished, 12);
});

test('sanma: the table renders three seats and 108-tile ruleset appears in the registry', () => {
  const ids = listRulesets().map((r) => r.id);
  assert.ok(ids.includes('sanma'));
  assert.ok(ids.includes('riichi'), 'the parent ruleset is still there');

  const root = el('div');
  const table = new TableView(root, { onAction: () => {}, getSettings: () => ({ autoSort: true }) });
  const game = new Game({
    ruleset: sanma,
    seed: 4,
    players: [{ name: 'A' }, { name: 'B' }, { name: 'C' }],
  });
  game.start();
  const snap = game.snapshot(0);
  assert.equal(snap.seatCount, 3);
  table.render(snap);
  assert.equal(table.table.querySelectorAll('.seat').length, 3, 'three seats, no empty fourth');
  assert.equal(table.table.querySelectorAll('.profile').length, 3);
  assert.equal(table.table.querySelectorAll('.seat-top').length, 0, 'no seat at the top in sanma');
});
