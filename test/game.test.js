import test from 'node:test';
import assert from 'node:assert/strict';
import {deck, asIds, evaluate, equity, handName} from '../cards.js';
import {room, player, join, command, view} from '../game.js';
const ev = s => evaluate(asIds(s.split(' ')));
const go = (r,id,kind,extra={}) => {command(r,id,{kind,rev:r.rev,hand:r.hand,...extra});r.rev++;};
function table(n, opts={}) {
  const people = ['A','B','C','D','E','F','G','H','I'].slice(0,n).map(player);
  const r = room('ABC234',people[0],opts); people.slice(1).forEach(p=>join(r,p));
  return r;
}
function deal(r, hands) {
  go(r,r.host,'start');
  hands.forEach((s,i)=>go(r,r.players[i].id,'hole',{cards:s.split(' ')}));
}
const bet=(r,move,to)=>go(r,r.turn,'bet',{move,to});
const board=(r,s)=>go(r,r.host,'board',{cards:s.split(' ')});
test('ranking: wheel, kicker, best five, two trips and flush',()=>{
  assert.equal(handName(ev('Ac 2h 3s 4c 5d Ks Qs')),'strit');
  assert.ok(ev('Ac 2h 3s 4c 5d') < ev('2h 3s 4c 5d 6h'));
  assert.ok(ev('Ac Ah Kd Qh 8s 4h 2s') > ev('Ad As Ks Qc 7h 6d 2s'));
  assert.equal(ev('Ah Ac As Ks Qs 9h 7d'), ev('Ah Ac As Kd Qd 5h 4d'));
  assert.equal(handName(ev('As Ah Ac Kc Ks Kh 2s')),'full');
  assert.equal(handName(ev('As 2s 3s 4s 5s 8h Td')),'poker');
  assert.ok(ev('Ah 9h 7h 5h 4h 2h 3d') > ev('Ks Qs Js 9s 7s 3c 3d'));
});
test('HU dealer is SB, BB option, street order, privacy, result and rotation',()=>{
  const r=table(2), [a,b]=r.players;
  deal(r,['As Ad','Ks Kd']);
  assert.equal(r.dealer,a.id); assert.equal(r.turn,a.id); assert.equal(r.pot,15);
  assert.deepEqual(view(r,a.id).players[1].hole,[]); assert.equal(view(r,a.id).odds,null);
  bet(r,'call'); assert.equal(r.turn,b.id); bet(r,'call');
  assert.equal(r.phase,'board');
  for (const s of ['2c 4d 7h','9s','Jc']) {
    board(r,s);assert.equal(r.turn,b.id);bet(r,'call');bet(r,'call');
  }
  assert.equal(r.phase,'done');assert.equal(a.stack,1010);assert.equal(b.stack,990);
  assert.deepEqual(view(r,a.id).players[1].hole,['Ks','Kd']);
  go(r,a.id,'start');assert.equal(r.small,b.id);
});
test('all-ins with three stacks and folded dead money create side pots and return the uncalled excess',()=>{
  const r=table(4), [a,b,c,d]=r.players;
  a.stack=50;b.stack=100;c.stack=200;d.stack=250;
  deal(r,['As Ad','Ks Kd','Qs Qd','Js Jd']);
  bet(r,'raise',250);bet(r,'call');bet(r,'call');bet(r,'call');
  assert.equal(r.phase,'board');assert.ok(r.odds);
  for(const s of ['2c 4d 7h','9s','Tc'])board(r,s);
  assert.deepEqual(r.players.map(p=>p.stack),[200,150,200,50]);
  assert.deepEqual(r.result.pots.map(p=>p.amount),[200,150,200,50]);
  assert.equal(r.result.pots.at(-1).refund,true);
});
test('dead bets from folded player stay in the pot and early winner keeps cards secret',()=>{
  const r=table(3); deal(r,['As Ad','Ks Kd','Qs Qd']);
  bet(r,'call');bet(r,'fold');bet(r,'raise',40);bet(r,'fold');
  assert.equal(r.phase,'done');assert.equal(r.players[2].stack,1015);
  assert.deepEqual(view(r,r.host).players[2].hole,[]);
});
test('ties use best five on the table; odd chip left of dealer',()=>{
  const r=table(3,{sb:1}); deal(r,['2c 3d','4c 5d','6c 7d']);
  bet(r,'call');bet(r,'fold');bet(r,'call');
  for(const s of ['Ts Js Qs','Ks','As']){board(r,s);bet(r,'call');bet(r,'call');}
  assert.deepEqual(r.players.map(p=>p.stack),[1000,999,1001]);
});
test('short all-in does not reopen a full raise; illegal moves, conflicts and cancellation',()=>{
  const r=table(3); r.players[2].stack=35;deal(r,['As Ad','Ks Kd','Qs Qd']);
  bet(r,'raise',30);bet(r,'call');bet(r,'raise',35);
  assert.equal(view(r,r.turn).legal.raise,false);
  assert.throws(()=>bet(r,'raise',75));assert.throws(()=>go(r,r.players[1].id,'cancel'));
  assert.throws(()=>command(r,r.host,{kind:'bet',rev:-1,move:'fold'}));
  go(r,r.host,'cancel');assert.deepEqual(r.players.map(p=>p.stack),[1000,1000,35]);
});
test('board input is staged and duplicate cards are rejected',()=>{
  const r=table(2);go(r,r.host,'start');go(r,r.host,'hole',{cards:['As','Ad']});
  assert.throws(()=>go(r,r.players[1].id,'hole',{cards:['As','Ks']}));
  go(r,r.players[1].id,'hole',{cards:['Ks','Kd']});bet(r,'call');bet(r,'call');
  assert.throws(()=>board(r,'As 2h 3h'));assert.throws(()=>board(r,'2h'));
});
test('known river tie and known turn outs',()=>{
  const r=table(2,{openOdds:true});deal(r,['As Ad','Ks Kd']);assert.equal(r.odds.samples,2000);
  const turn=equity(r.players,['2c','4d','7h','9s']);
  assert.equal(turn.samples,44);assert.equal(turn.values[r.host],95.45);
});
test('500 random hands preserve every chip through underraises, all-ins and folds',()=>{
  let seed=381729;const rand=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
  for(let i=0;i<500;i++) {
    const n=2+Math.floor(rand()*7),r=table(n);
    const cards=[...deck];for(let j=51;j>0;j--){const k=Math.floor(rand()*(j+1));[cards[j],cards[k]]=[cards[k],cards[j]];}
    r.players.forEach(p=>p.stack=1+Math.floor(rand()*200));const total=r.players.reduce((sum,p)=>sum+p.stack,0);
    deal(r,r.players.map(()=>cards.splice(0,2).join(' ')));
    for(let n=0;r.phase!=='done';n++){
      assert.ok(n<150);
      if(r.phase==='board')board(r,cards.splice(0,r.board.length?1:3).join(' '));
      else {const l=view(r,r.turn).legal;const draw=rand();if(draw<.16)bet(r,'fold');else if(l.raise&&draw>.70)bet(r,'raise',rand()<.4?l.max:Math.min(l.min,l.max));else bet(r,'call');}
      assert.equal(r.players.reduce((sum,p)=>sum+p.stack,r.pot),total);
    }
    assert.ok(r.players.every(p=>Number.isSafeInteger(p.stack)&&p.stack>=0));
  }
});
test('all 2,598,960 distinct five-card hands match the category counts',()=>{
  const counts=Array(9).fill(0);
  for(let a=0;a<48;a++) for(let b=a+1;b<49;b++) for(let c=b+1;c<50;c++)
    for(let d=c+1;d<51;d++) for(let e=d+1;e<52;e++)
      counts[Math.floor(evaluate([a,b,c,d,e])/(15**5))]++;
  assert.deepEqual(counts,[1302540,1098240,123552,54912,10200,5108,3744,624,40]);
});
test('host can defer all five cards or combine scanned streets with deferred streets',()=>{
  for(const partial of [false,true]){
    const r=table(2,{openOdds:true});deal(r,['As Ad','Ks Kd']);
    bet(r,'call');bet(r,'call');
    go(r,r.host,'defer');assert.equal(r.phase,'bet');assert.equal(r.odds,null);
    bet(r,'call');bet(r,'call');
    if(partial)board(r,'9s');else go(r,r.host,'defer');
    bet(r,'call');bet(r,'call');go(r,r.host,'defer');bet(r,'call');bet(r,'call');
    assert.equal(r.phase,'reveal');assert.equal(r.pot,20);
    assert.throws(()=>go(r,r.host,'reveal',{cards:['As']}));
    go(r,r.host,'reveal',{cards:partial?['2c','4d','7h','Jc']:['2c','4d','7h','9s','Jc']});
    assert.equal(r.phase,'done');assert.deepEqual(r.board,['2c','4d','7h','9s','Jc']);assert.equal(r.players[0].stack,1010);
  }
});
