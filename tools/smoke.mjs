import { Game } from '../engine/game.js';
import { getRuleset } from '../engine/rulesets/index.js';
import { makeRng } from '../engine/rng.js';

const rs = getRuleset('hongkong');
let wins = 0, draws = 0, errors = 0;
for (let seed = 1; seed <= 40; seed++) {
  const rng = makeRng(seed * 7919);
  const g = new Game({ ruleset: rs, seed, players: [{name:'A',isAI:true},{name:'B',isAI:true},{name:'C',isAI:true},{name:'D',isAI:true}] });
  g.start();
  let guard = 0;
  while (g.state.phase !== 'ended' && guard++ < 2000) {
    const seats = g.currentSeats();
    const seat = seats[0];
    const actions = g.actionsFor(seat);
    if (!actions.length) { console.log('no actions', seed, g.state.phase, seat); break; }
    const prefs = actions.filter(a => ['tsumo','ron','kong','pong','chow','kan'].includes(a.type));
    let action;
    if (prefs.length && rng.next() < 0.85) action = rng.pick(prefs);
    else {
      const discards = actions.filter(a => a.type === 'discard');
      action = discards.length ? rng.pick(discards) : rng.pick(actions);
    }
    try { g.act(seat, action); }
    catch (e) { console.log('ERR seed', seed, e.message, JSON.stringify(action)); errors++; break; }
  }
  if (g.state.phase === 'ended') {
    if (g.state.result.type === 'win') wins++; else draws++;
  } else { console.log('stuck seed', seed, g.state.phase, g.state.wall.length); }
  // invariants
  const totalTiles = g.state.wall.length + g.state.deadWall.length
    + g.state.hands.reduce((n,h)=> n + h.concealed.reduce((a,b)=>a+b,0) + h.bonus.length + h.melds.reduce((n,m)=>n+(m.kind==='kong'?4:3),0), 0)
    + g.state.discards.reduce((n,d)=>n+d.filter(x=>!x.claimed).length,0);
  if (totalTiles !== 144) console.log('TILE COUNT', seed, totalTiles);
}
console.log({wins, draws, errors});
