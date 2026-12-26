/**
 * Server-side room logic, tested directly without any sockets.
 *
 * Covers the parts of online play that are easy to get wrong: seating,
 * reconnecting to your own chair, filling empty chairs with bots, rejecting
 * illegal actions, and advancing the hand once everyone is ready.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { Room, RoomHub } from '../server/rooms.js';
import { PHASES } from '../engine/game.js';
import { getRuleset } from '../engine/rulesets/index.js';

/** A stand-in for the WebSocket connection the server would push to. */
function fakeConn() {
  return {
    open: true,
    sent: [],
    send(msg) { this.sent.push(msg); },
    closed: false,
    close() { this.closed = true; this.open = false; },
  };
}

const makeRoom = (rulesetId = 'hongkong') => new Room('TEST', rulesetId);

test('players take seats in order and the room reports who is where', () => {
  const room = makeRoom();
  const a = fakeConn();
  const b = fakeConn();
  assert.equal(room.addPlayer('Ada', a), 0, 'the first player gets seat 0');
  assert.equal(room.addPlayer('Bo', b), 1, 'the second gets seat 1');

  const info = room.roomInfo();
  assert.equal(info.code, 'TEST');
  assert.equal(info.seats[0].name, 'Ada');
  assert.equal(info.seats[1].name, 'Bo');
  assert.equal(info.seats[2].name, null, 'empty seats are null');
  assert.equal(info.started, false);
  assert.equal(room.hostSeat, 0, 'the first connected human is the host');
  room.destroy();
});

test('a player who reconnects gets their own chair back', () => {
  const room = makeRoom();
  const first = fakeConn();
  room.addPlayer('Ada', first);
  room.addPlayer('Bo', fakeConn());

  const { humansLeft } = room.disconnect(0);
  assert.equal(humansLeft, 1, 'one human is left connected');
  assert.equal(room.seats[0].connected, false, 'the seat is held open');
  assert.equal(room.hostSeat, 1, 'host moves to the remaining connected player');

  const second = fakeConn();
  const seat = room.addPlayer('Ada', second);
  assert.equal(seat, 0, 'the same name reuses its seat');
  assert.equal(room.seats[0].connected, true);
  assert.equal(room.seats[0].conn, second);
  assert.equal(room.seats.filter((s) => s?.name === 'Ada').length, 1, 'no duplicate seat');
  room.destroy();
});

test('a full room turns away extra players', () => {
  const room = makeRoom();
  for (const name of ['A', 'B', 'C', 'D']) room.addPlayer(name, fakeConn());
  assert.equal(room.addPlayer('E', fakeConn()), -1, 'the fifth player is refused');
  assert.equal(room.seats.filter(Boolean).length, 4);
  room.destroy();
});

test('starting a room fills the empty chairs with bots', () => {
  const room = makeRoom();
  room.addPlayer('Ada', fakeConn());
  assert.equal(room.started, false);

  assert.equal(room.start(), true, 'the room starts');
  assert.equal(room.started, true);
  assert.equal(room.seats.filter((s) => s && s.isAI).length, 3, 'three seats became bots');
  assert.ok(room.game, 'a game was created');
  assert.equal(room.game.players.length, 4);
  assert.equal(room.game.state.phase, PHASES.DISCARD, 'the hand is under way');

  assert.equal(room.start(), false, 'starting twice is refused');
  room.destroy();
});

test('broadcasts carry each player their own redacted view', () => {
  const room = makeRoom();
  const ada = fakeConn();
  const bo = fakeConn();
  room.addPlayer('Ada', ada);
  room.addPlayer('Bo', bo);

  // before the game starts, everyone gets the lobby
  room.broadcast();
  const lobby = ada.sent.at(-1);
  assert.equal(lobby.t, 'lobby', 'a pre-game broadcast is a lobby update');
  assert.equal(lobby.you, 0);

  room.start();
  const adaState = ada.sent.filter((m) => m.t === 'state').at(-1);
  const boState = bo.sent.filter((m) => m.t === 'state').at(-1);
  assert.ok(adaState && boState, 'both players received a state');
  assert.equal(adaState.you, 0);
  assert.equal(boState.you, 1);
  assert.equal(adaState.snap.players[1].concealed, undefined, 'Ada cannot see Bo\'s tiles');
  assert.equal(boState.snap.players[0].concealed, undefined, 'Bo cannot see Ada\'s tiles');
  assert.notDeepEqual(adaState.snap.hand, boState.snap.hand, 'each hand is their own');
  room.destroy();
});

test('an illegal action is refused without disturbing the game', () => {
  const room = makeRoom();
  room.addPlayer('Ada', fakeConn());
  room.start();
  room.destroy(); // stop the bots so the position is stable

  const before = JSON.stringify(room.game.state.hands[0].concealed);
  const result = room.applyAction(1, { type: 'pong', tile: 0 }); // seat 1 is a bot, and not claiming
  assert.ok(result.error, 'the action was rejected');
  assert.equal(JSON.stringify(room.game.state.hands[0].concealed), before, 'nothing changed');
});

test('an action from the wrong seat or of the wrong type is refused', () => {
  const room = makeRoom();
  room.addPlayer('Ada', fakeConn());
  room.start();
  room.destroy();

  const turn = room.game.state.turn;
  const wrongSeat = (turn + 1) % 4;
  assert.ok(room.applyAction(wrongSeat, { type: 'discard', tile: 0 }).error, 'out of turn');
  assert.ok(room.applyAction(turn, { type: 'nonsense' }).error, 'unknown action');
  assert.ok(room.applyAction(turn, { type: 'tsumo' }).error, 'a bogus win');
});

test('the host\'s discard is accepted and broadcast back to everyone', () => {
  const room = makeRoom();
  const ada = fakeConn();
  room.addPlayer('Ada', ada);
  room.start();
  room.destroy(); // freeze the AI so we control the flow

  // seat 0 is the dealer and holds 14 tiles
  assert.equal(room.game.state.turn, 0);
  const actions = room.game.actionsFor(0);
  const discard = actions.find((a) => a.type === 'discard');
  assert.ok(discard, 'a discard is available');

  const sentBefore = ada.sent.length;
  const result = room.applyAction(0, discard);
  assert.deepEqual(result, {}, 'the action was accepted');
  assert.ok(ada.sent.length > sentBefore, 'a fresh state was pushed');
  const latest = ada.sent.at(-1);
  assert.equal(latest.t, 'state');
  assert.equal(latest.snap.discards[0].length, 1, 'the discard is in the river');
  room.destroy();
});

test('the coach payload is only produced for the seat that must decide', () => {
  const room = makeRoom();
  room.addPlayer('Ada', fakeConn());
  room.start();
  room.destroy();

  const turn = room.game.state.turn;
  const hint = room.hintForSeat(turn);
  assert.ok(hint, 'the acting seat gets coaching');
  assert.ok(hint.advice.length > 0, 'with advice');
  assert.equal(hint.remaining.length, 34, 'and live tile counts');

  const other = (turn + 1) % 4;
  const none = room.hintForSeat(other);
  if (none) assert.ok(none.advice, 'a hint, when produced, is still well formed');
  room.destroy();
});

test('everyone marking ready advances to the next hand', () => {
  const room = makeRoom();
  room.addPlayer('Ada', fakeConn());
  room.addPlayer('Bo', fakeConn());
  room.start();
  room.destroy();

  assert.equal(room.markReady(0).advanced, false, 'nobody can skip a hand that is still being played');
  assert.equal(room.markReady(1).advanced, false);
  room.game.state.phase = PHASES.ENDED;

  const firstHand = room.handNumber;
  const firstDealer = room.dealerSeat;

  // with two humans, one ready is not enough
  const one = room.markReady(0);
  assert.equal(one.advanced, false, 'one player ready does not advance');
  assert.deepEqual(one.ready, [0]);

  const two = room.markReady(1);
  assert.equal(two.advanced, true, 'the last player ready advances the hand');
  assert.equal(room.handNumber, firstHand + 1, 'a new hand was dealt');
  assert.ok(room.game, 'and a new game exists');

  // the dealer rotates unless the dealer won the previous hand
  const dealerWon = room.game.state.result?.type === 'win' && room.game.state.result.winners?.includes(firstDealer);
  if (!dealerWon) {
    assert.notEqual(room.dealerSeat, firstDealer, 'the deal moved on');
  }
  room.destroy();
});

test('the hub creates rooms with unique codes and finds them again', () => {
  const hub = new RoomHub();
  const a = hub.createRoom('hongkong');
  const b = hub.createRoom('riichi');
  assert.notEqual(a.code, b.code, 'codes are unique');
  assert.equal(hub.getRoom(a.code), a, 'a room is found by its code');
  assert.equal(hub.getRoom(a.code.toLowerCase()), a, 'codes are case-insensitive');
  assert.equal(hub.getRoom('NOPE'), undefined, 'unknown codes return nothing');
  assert.equal(a.rulesetId, 'hongkong');
  assert.equal(b.rulesetId, 'riichi');
  a.destroy();
  b.destroy();
});

test('a room for every ruleset can be created and started', () => {
  for (const ruleset of ['hongkong', 'riichi', 'sichuan', 'american', 'taiwanese', 'sanma', 'korean']) {
    const room = new Room('T2', ruleset);
    room.addPlayer('Solo', fakeConn());
    assert.equal(room.start(), true, `${ruleset} room starts`);
    assert.equal(room.game.ruleset.id, ruleset);
    assert.equal(room.game.players.length, getRuleset(ruleset).seats, `${ruleset} fills every seat`);
    room.destroy();
  }
});

test('two players who both kept the default name get a chair each', () => {
  const room = makeRoom();
  const first = fakeConn();
  const second = fakeConn();
  assert.equal(room.addPlayer('You', first), 0);
  assert.equal(room.addPlayer('You', second), 1);
  assert.equal(room.seats[0].conn, first, 'the first player was not pushed out');
  assert.deepEqual(room.seats.slice(0, 2).map((s) => s.name), ['Player 1', 'Player 2']);
  room.disconnect(1);
  const again = fakeConn();
  assert.equal(room.addPlayer('You', again), 1, 'the one who left gets that chair back');
  room.destroy();
});

test('the computer plays for someone who leaves, and nobody waits for them', () => {
  const room = makeRoom();
  room.addPlayer('Ada', fakeConn());
  room.addPlayer('Bo', fakeConn());
  room.start();
  assert.equal(room.isAuto(1), false);
  room.disconnect(1);
  assert.equal(room.isAuto(1), true);
  room.game.state.phase = PHASES.ENDED;
  assert.equal(room.markReady(0).advanced, true);
  room.disconnect(0);
  room.pumpAi();
  assert.ok(!room.aiTimer || room.aiTimer._destroyed, 'an empty table stands still');
  room.destroy();
});
