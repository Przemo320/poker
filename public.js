import { open } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

const resources=new Map([
  ['/', 'text/html; charset=utf-8'],['/style.css','text/css; charset=utf-8'],
  ['/river.js','text/javascript; charset=utf-8'],['/river.png','image/png'],
  ['/DMSans.ttf','font/ttf'],['/OFL-DMSans.txt','text/plain; charset=utf-8'],
  ['/updates/latest.json','application/json; charset=utf-8']
]);
export async function serve(req,res,path){
  if (!['GET','HEAD'].includes(req.method)) return false;
  const apk=/^\/updates\/river-[1-9]\d{0,9}\.apk$/.test(path);
  const type=apk?'application/vnd.android.package-archive':resources.get(path);
  if(!type) return false;
  let file;
  try {
    file=await open(new URL('./public'+(path==='/'?'/index.html':path),import.meta.url));
    const {size}=await file.stat();
    res.writeHead(200,{
      'Content-Type':type, 'Content-Length':size, 'X-Content-Type-Options':'nosniff',
      'Cache-Control':apk?'public, max-age=86400, immutable':'no-store',
      'Referrer-Policy':'no-referrer',
      'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
      ...(apk?{'Content-Disposition':'attachment; filename="'+path.split('/').pop()+'"'}:{})
    });
    if(req.method==='HEAD') res.end();
    else await pipeline(file.createReadStream(),res);
  } catch(e) {
    if(res.headersSent) res.destroy();
    else if(e.code==='ENOENT') res.writeHead(404,{'Cache-Control':'no-store'}).end();
    else throw e;
  } finally { await file?.close(); }
  return true;
}

export function startPing(env=process.env) {
  if ((env.SELF_PING ?? (env.RENDER ? 'true':'false'))!=='true') return;
  const ping=async()=>{
    try {
      const result=await fetch('https://poker.passionateprogrammers.pl/health',{redirect:'error',signal:AbortSignal.timeout(25000)});
      await result.body?.cancel();
      if(!result.ok) console.warn('Ping HTTP',result.status);
    } catch {console.warn('Nie udało się sprawdzić /health.');}
  };
  setTimeout(ping,30000).unref();
  setInterval(ping,300000).unref();
}
