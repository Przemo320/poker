import { serve, startPing } from './public.js';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createStore } from './store.js';
import { room, player, join, command, view, check } from './game.js';

const hash = text => createHash('sha256').update(text).digest('hex');
const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function codeFor(token, attempt) {
  const b = createHash('sha256').update(token + '/' + attempt).digest();
  return [...b.subarray(0,6)].map(x => alphabet[x % alphabet.length]).join('');
}
async function body(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length; check(size <= 8192, 'Zbyt duże żądanie.', 413); chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    check(data && typeof data === 'object' && !Array.isArray(data), 'Oczekiwano obiektu JSON.');
    return data;
  } catch { throw Object.assign(new Error('Niepoprawny JSON.'), {status:400}); }
}
export function application(store) {
  return http.createServer(async (req, res) => {
    const send = (status, value) => {
      res.writeHead(status, {'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
      res.end(JSON.stringify(value));
    };
    try {
      const url = new URL(req.url, 'http://localhost'), path = url.pathname;
      if (req.method === 'GET' && path === '/health') return send(200, {ok:true, name:'River · Poker przy stole'});
      if (await serve(req,res,path)) return;
      const token = (req.headers.authorization || '').replace(/^Bearer /, '');
      check(/^[A-Za-z0-9_-]{43}$/.test(token), 'Brak ważnego klucza sesji.', 401);
      const key = hash(token);
      const data = req.method === 'POST' ? await body(req) : {};
      if (req.method === 'POST' && path === '/rooms') {
        for (let i=0; i<10; i++) {
          const code = codeFor(key, i);
          const p = player(data.name), r = room(code, p, data);
          if (await store.create(code, {r, keys:{[key]:p.id}})) return send(201, view(r,p.id));
          const old = await store.get(code);
          if (old?.keys[key]) return send(200, view(old.r,old.keys[key]));
        }
        check(false, 'Spróbuj utworzyć inny pokój.', 409);
      }
      const match = /^\/rooms\/([A-HJ-NP-Z2-9]{6})(?:\/(join|actions))?$/.exec(path);
      check(match, 'Nie znaleziono pokoju.', 404);
      const [, code, endpoint] = match;
      for (let i = 0; i < 6; i++) {
        const doc = await store.get(code); check(doc, 'Pokój nie istnieje lub wygasł.', 404);
        const {r, keys} = doc; let id = keys[key];
        const rev = r.rev;
        if (endpoint === 'join' && req.method === 'POST') {
          if (id) return send(200, view(r,id));
          const p = player(data.name); join(r,p); keys[key] = id = p.id;
        } else {
          check(id, 'Twoje miejsce przy tym stole zostało zwolnione.', 401);
          if (!endpoint && req.method === 'GET') return send(200, view(r,id));
          check(endpoint === 'actions' && req.method === 'POST', 'Nieznana ścieżka.', 404);
          command(r,id,data);
          for (const [k,v] of Object.entries(keys)) if (!r.players.some(p => p.id === v)) delete keys[k];
        }
        r.rev++;
        if (await store.update(code, rev, doc)) return send(200, keys[key] ? view(r,id) : {left:true});
      }
      check(false,'Ktoś zmienił stół w tej samej chwili. Ponów ruch.',409);
    } catch (e) {
      if (!e.status) console.error('Błąd serwera:', e.message);
      send(e.status || 500, {error:e.status ? e.message : 'Błąd zapisu stanu stołu.'});
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const store = await createStore();
  const clean = () => Promise.resolve(store.clean(Date.now() - 7*86400000)).catch(() => console.error('Błąd porządkowania pokojów.'));
  await clean(); setInterval(clean, 3600000).unref();
  const server = application(store);
  startPing();
  server.listen(Number(process.env.PORT || 3000),'0.0.0.0', () => console.log('River gotowy na porcie', server.address().port));
  process.on('SIGTERM', () => server.close(async () => { await store.close(); process.exit(0); }));
}
