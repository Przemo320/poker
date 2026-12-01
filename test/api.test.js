import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createStore } from '../store.js';
import { application } from '../server.js';

test('two phone sessions, retries, concurrent actions, hidden cards and a server restart', async()=>{
  const dir=await mkdtemp(join(tmpdir(),'river-test-'));
  const env=process.env.TEST_PG_URL?{DATABASE_URL:process.env.TEST_PG_URL}:{SQLITE_PATH:join(dir,'rooms.sqlite')};
  let store,server,base;
  async function boot(){
    store=await createStore(env);server=application(store);server.listen(0,'127.0.0.1');await once(server,'listening');
    base='http://127.0.0.1:'+server.address().port;
  }
  async function stop(){await new Promise(r=>server.close(r));await store.close();}
  async function api(token,path,body){
    const res=await fetch(base+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
    return {status:res.status,data:await res.json()};
  }
  const [a,b,x]=Array.from({length:3},()=>randomBytes(32).toString('base64url'));
  await boot();
  try{
    let res=await api(a,'/rooms',{name:'Ania',stack:1000,sb:5});assert.equal(res.status,201);
    const path='/rooms/'+res.data.code;
    assert.equal((await api(a,'/rooms',{name:'Ania'})).data.code,res.data.code);
    assert.equal((await api(x,path)).status,401);
    const joined=await api(b,path+'/join',{name:'Olek'});
    assert.equal((await api(b,path+'/join',{name:'Olek'})).data.players.length,2);
    const post=(token,cmd)=>api(token,path+'/actions',cmd);
    assert.equal((await post(b,{kind:'start',rev:joined.data.rev})).status,403);
    res=await post(a,{kind:'start',rev:joined.data.rev});
    const hands=await Promise.all([post(a,{kind:'hole',hand:1,cards:['Ah','Ad']}),post(b,{kind:'hole',hand:1,cards:['Ks','Kd']})]);
    assert.ok(hands.every(r=>r.status===200));
    const s=(await api(a,path)).data;
    assert.equal(s.phase,'bet');assert.equal(s.players[1].hole.length,0);
    const calls=await Promise.all([post(a,{kind:'bet',rev:s.rev,move:'raise',to:100}),post(a,{kind:'bet',rev:s.rev,move:'raise',to:100})]);
    assert.deepEqual(calls.map(r=>r.status).sort(),[200,409]);
    await stop();await boot();
    const seen=(await api(b,path)).data;
    assert.equal(seen.pot,110);assert.equal(seen.players[0].hole.length,0);assert.deepEqual(seen.players[1].hole,['Ks','Kd']);
    res=await post(b,{kind:'bet',rev:seen.rev,move:'fold'});
    assert.equal(res.data.phase,'done');
    res=await post(a,{kind:'leave',rev:res.data.rev});assert.equal(res.data.left,true);
    assert.equal((await api(a,path)).status,401);
    const last=(await api(b,path)).data;assert.equal(last.host,last.me);
  }finally{await stop();await rm(dir,{recursive:true,force:true});}
});
