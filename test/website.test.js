import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { application } from '../server.js';

test('Publiczna strona, kontrola stanu i podpisane wydanie Android',async t=>{
  const server=application({});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const get=(path,method='GET')=>fetch('http://127.0.0.1:'+server.address().port+path,{method, redirect:'error'});
  const index=await get('/');
  assert.match(index.headers.get('content-type'),/^text\/html/);
  assert.match(await index.text(),/Twoje miejsce/);
  for(const file of ['river.png','style.css','river.js','DMSans.ttf'])
    assert.equal((await get('/'+file,'HEAD')).status,200);
  assert.equal((await (await get('/health')).json()).ok,true);
  const info=await get('/updates/latest.json?t=123');
  assert.equal(info.headers.get('cache-control'),'no-store');
  const release=await info.json();
  assert.ok(release.versionCode>0);
  const url='/updates/river-'+release.versionCode+'.apk';
  const head=await get(url,'HEAD');
  assert.equal(Number(head.headers.get('content-length')),release.size);
  assert.equal(head.headers.get('content-type'),'application/vnd.android.package-archive');
  const apk=await get(url);
  const bytes=Buffer.from(await apk.arrayBuffer());
  assert.equal(bytes.length,release.size);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),release.sha256);
  assert.equal((await get('/updates/river-9999999999.apk')).status,404);
  for(const path of ['/publish.py','/pass.txt','/updates/river.p12','/server.js','/rooms/ZZZZZZ'])
    assert.equal((await get(path)).status,401);
});
