'use strict';
const $=id=>document.getElementById(id);
const paths={
 cards:'M8 5 5 4 1 17l3 1M9 3h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM14 8l3 4-3 4-3-4Z',
 chips:'M2 6a7 3 0 1 0 14 0 7 3 0 1 0-14 0M2 6v5c0 1.7 3 3 7 3m-7-3v5c0 1.6 3.2 3 7 3M16 6v2m6 7a5.5 5.5 0 1 1-11 0 5.5 5.5 0 1 1 11 0M16.5 13v4',
 people:'M16 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 3.5a4 4 0 0 1 0 7.5m5 10v-2a5 5 0 0 0-3.5-4.8',
 user:'M20 21v-2a5 5 0 0 0-5-5H9a5 5 0 0 0-5 5v2M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 help:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M9 9a3 3 0 1 1 4.7 2.5c-1.6 1-1.7 1.5-1.7 2.3M12 17v.1',
 download:'M4 16v3q0 2 2 2h12q2 0 2-2v-3M12 3v12m-5-5 5 5 5-5',
 sliders:'M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0',
 down:'m6 9 6 6 6-6',arrow:'M3 12h18m-7-7 7 7-7 7',close:'M5 5l14 14m0-14L5 19',hash:'M10 3 6 21M18 3l-4 18M3 9h18M2 15h18',
 copy:'M9 9h12v12H9zM15 5V3H3v12h2'
};
const svg=name=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[name]+'"/></svg>';
document.querySelectorAll('[data-icon]').forEach(i=>i.innerHTML=svg(i.dataset.icon));
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let noticeTimer;
function notify(text){
 clearTimeout(noticeTimer);
 $('notice').textContent=text;
 $('notice').hidden=!text;
 if(text)noticeTimer=setTimeout(()=>notify(''),5500);
}
$('help').onclick=()=>$('guide').showModal();
fetch('/updates/latest.json',{cache:'no-store'}).then(r=>r.json()).then(m=>{
 if(Number.isSafeInteger(m.versionCode)&&m.versionCode>0){
   $('download').href='/updates/river-'+m.versionCode+'.apk';
   $('download').hidden=false;
   $('download').title='Android · '+m.versionName+' · '+Math.ceil(m.size/1048576)+' MB';
 }
}).catch(()=>{});
let join=false, seat=null, room=null, busy=false, loading=false, offline=false;
function mode(next){
 join=next;
 $('join').setAttribute('aria-pressed',String(join));
 $('create').setAttribute('aria-pressed',String(!join));
 $('joining').hidden=$('joining').disabled=!join;
 $('creating').hidden=$('creating').disabled=join;
 $('submit').firstChild.textContent=join?'Dołącz do stołu':'Otwórz stół';
 notify('');
}
$('join').onclick=()=>mode(true);
$('create').onclick=()=>mode(false);
$('code').onpaste=e=>{
 const invite=e.clipboardData.getData('text').match(/Kod stołu:\s*([A-HJ-NP-Z2-9]{6})/i);
 if(invite){e.preventDefault();$('code').value=invite[1].toUpperCase();}
};
for(const id of ['sb','stack']) $(id).oninput=()=>{
 $('config').textContent=$('stack').value+' żetonów · blindy '+$('sb').value+' / '+2*Number($('sb').value);
};
const storageKey='river.v1.seat';
function read(key){
 try{return JSON.parse(localStorage.getItem(key))}catch{return null}
}
function save(key,value){
 try{if(value) localStorage.setItem(key,JSON.stringify(value));else localStorage.removeItem(key);}
 catch {notify('Przeglądarka nie zapisała sesji. Zachowaj otwartą kartę.');}
}
function makeToken(){
 const bytes=crypto.getRandomValues(new Uint8Array(32));
 return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').slice(0,43);
}
async function request(path,token,body){
 let res;
 try{
  res=await fetch('/rooms'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(75000)});
 }catch{throw Error('Brak połączenia. Sprawdź sieć i spróbuj ponownie.');}
 const data=await res.json().catch(()=>({error:'Serwer jeszcze nie odpowiada.'}));
 if(!res.ok||data.error)throw Object.assign(Error(data.error||'Błąd połączenia.'),{status:res.status});
 return data;
}
function forget(){
 if(read(storageKey)?.token===seat?.token)save(storageKey,null);
 seat=room=null;offline=false;
 $('home').hidden=false;$('game').hidden=true;$('game').replaceChildren();$('picker').close();
}
function accept(data){
 if(data.left){forget();notify('Miejsce zostało zwolnione.');return;}
 if(offline){notify('Połączenie przywrócone.');offline=false;}
 if(room&&room.rev>=data.rev)return;
 if(room&&room.hand!==data.hand)visible=false;
 room=data;$('home').hidden=true;$('game').hidden=false;
 if($('picker').open&&($('picker').dataset.phase!==room.phase||+$('picker').dataset.hand!==room.hand))$('picker').close();
 render();
}
$('seat').addEventListener('invalid',e=>{if(e.target.closest('details'))e.target.closest('details').open=true;},true);
$('seat').onsubmit=async e=>{
 e.preventDefault();if(busy||seat)return;
 const name=$('nick').value.trim(),code=join?$('code').value.trim().toUpperCase():'';
 if(!name)return notify('Wpisz swój nick.');
 if(join&&!/^[A-HJ-NP-Z2-9]{6}$/.test(code))return notify('Sprawdź sześć znaków kodu stołu.');
 const data={name,stack:Number($('stack').value),sb:Number($('sb').value),openOdds:$('odds').checked};
 if(!join&&2*data.sb>data.stack)return notify('Duży blind nie może przekraczać liczby żetonów.');
 const key=JSON.stringify([name,code]),pending=read('river.pending');
 const token=pending?.key===key?pending.token:makeToken();
 save('river.pending',{key,token});busy=true;
 $('submit').disabled=$('create').disabled=$('join').disabled=true;
 $('submit').firstChild.textContent='Łączenie…';
 try{
  const result=await request(join?'/'+code+'/join':'',token,data);
  seat={token,code:result.code,name};save(storageKey,seat);save('river.pending',null);
  accept(result);notify('');window.scrollTo(0,0);
 }catch(e){notify(e.message);}
 finally{
   busy=false;$('submit').disabled=$('create').disabled=$('join').disabled=false;
   $('submit').firstChild.textContent=join?'Dołącz do stołu':'Otwórz stół';
 }
};
async function refresh(){
 if(!seat||loading||busy||document.hidden)return;
 const active=seat;
 loading=true;
 try{
  const next=await request('/'+active.code,active.token);
  if(seat===active&&!busy)accept(next);
 }catch(e){
  if(seat!==active||busy)return;
  if([401,404].includes(e.status)){forget();notify(e.message);}
  else if(!offline){offline=true;notify('Trwa ponowne łączenie ze stołem…');}
 }finally{loading=false;}
}
async function send(kind,data={}){
 if(!room||busy)return;
 busy=true;
 $('game').inert=true;
 try{
  accept(await request('/'+seat.code+'/actions',seat.token,{kind,rev:room.rev,hand:room.hand,...data}));
  $('picker').close();
 }catch(e){
  if($('picker').open)$('pickError').textContent=e.message;else notify(e.message);
 }finally{busy=false;$('game').inert=false;refresh();}
}
const suits={s:'♠',h:'♥',d:'♦',c:'♣'};
const rank=c=>c==='T'?'10':c;
function face(c){return c?rank(c[0])+suits[c[1]]:'◇';}
function cards(list,n){
 return `<div class="cards">${Array.from({length:n},(_,i)=>{
 const c=list[i];return `<span class="card ${c?'filled':''} ${c&&'hd'.includes(c[1])?'red':''}">${face(c)}</span>`;
 }).join('')}</div>`;
}
function btn(action,label,style='soft',attrs=''){
 return `<button type="button" class="${style}" data-action="${action}" ${attrs}>${label}</button>`;
}
let visible=false;
function render(){
 const r=room,host=r.me===r.host,me=r.players.find(p=>p.id===r.me);
 const between=['lobby','done'].includes(r.phase);
 const title={lobby:'Czekamy na graczy',deal:'Rozdanie kart',bet:'Licytacja',board:'Karty wspólne',reveal:'Uzupełnij stół',done:'Wynik rozdania'}[r.phase];
 const turn=r.players.find(p=>p.id===r.turn);
 let play='';
 if(r.result){
   play=r.result.pots.map(p=>`<p>${p.refund?'Zwrot':'Pula'} · ${p.amount} &nbsp; <b class="gain">${esc(p.winners.join(', '))}</b></p>`).join('');
 }
 if(between){
   const ready=r.players.filter(p=>p.stack>0).length>=2;
   if(host)play+=`<div class="action">${btn('start',r.phase==='lobby'?'Rozpocznij rozdanie':'Następne rozdanie','primary',ready?'':'disabled')}</div>`;
   play+=`<p>${!ready?'Potrzeba co najmniej dwóch graczy z żetonami.':host?'Przygotuj talię i rozdaj po dwie karty.':'Gospodarz rozpocznie rozdanie.'}</p>`;
 }else if(r.phase==='deal'){
   play+=`<p>Gotowe karty · ${r.players.filter(p=>p.ready).length} / ${r.players.filter(p=>p.inHand).length}</p>`;
   if(me.inHand)play+=btn('pick',me.ready?'Zmień karty':'Wybierz swoje karty','primary');
 }else if(r.phase==='bet'){
   const l=r.legal;
   if(l){
    play+=`<p class="turn">Twój ruch · masz ${me.stack} żetonów</p><div class="action">${btn('fold','Pas','soft danger')}${btn('call',l.owe?'Sprawdź za '+l.owe:'Czekaj','primary')}</div>`;
    if(l.raise)play+=`<div class="action"><input type="number" aria-label="Kwota podbicia" id="amount" min="${Math.min(l.min,l.max)}" max="${l.max}" value="${Math.min(l.min,l.max)}">${btn('raise','Podbij do')}${btn('all','All-in')}</div>`;
   }else play+=`<p>Ruch gracza <b>${esc(turn?.name)}</b></p>`;
 }else if(host){
   const stage=r.phase==='reveal'?'brakujące karty':({0:'flop',3:'turn',4:'river'})[r.board.length];
   play+=`<div class="action">${btn('pick','Wpisz '+stage,'primary')}${r.phase==='board'?btn('defer','Wpisz później'):''}</div>`;
 }else play+='<p>Gospodarz uzupełnia karty wspólne.</p>';
 if(me.ready&&!between)play+=`<div class="action">${btn('show',visible?'Ukryj karty':'Pokaż moje karty')}</div>${visible?cards(me.hole,2):''}`;
 const rows=r.players.map(p=>{
   const info=[p.id===r.host?'Gospodarz':'',p.id===r.dealer?'D':'',p.id===r.small?'SB':'',p.id===r.big?'BB':'',
     r.phase==='deal'&&p.ready?'Karty gotowe':'',p.fold?'Pas':'',p.inHand&&!p.fold&&!between&&!p.stack?'All-in':'',
     r.phase==='bet'&&p.round?'Zakład '+p.round:'',p.id===r.turn?'Ruch':'',r.odds?.values?.[p.id]!=null?r.odds.values[p.id]+'%':''].filter(Boolean).join(' · ');
   const result=r.result?.hands?.[p.id]?esc(p.hole.map(face).join(' ')+' · '+r.result.hands[p.id]):'';
   return `<div class="line"><span class="tag">${esc([...p.name][0].toUpperCase())}</span><div><b class="${p.id===r.turn?'turn':''}">${esc(p.name)}${p.id===r.me?' · Ty':''}</b><small>${info}</small>${result?'<small class="gain">'+result+'</small>':''}</div><b>${p.stack}</b>
   ${host&&between&&!p.stack?btn('refill','+','soft',`data-player="${p.id}" aria-label="Doładuj żetony"`):''}
   ${host&&between&&p.id!==r.me?btn('remove','×','danger',`data-player="${p.id}" aria-label="Zwolnij miejsce"`):''}</div>`;
 }).join('');
 const opened=$('history')?.open;
 $('game').innerHTML=`
  <div class="head"><div><div class="eyebrow">Kod stołu</div><div class="code" id="roomCode">${r.code}</div></div>
  ${btn('copy','<i>'+svg('copy')+'</i>Kopiuj zaproszenie')}</div>
  <div class="box">
  <div class="felt"><div class="eyebrow">${r.result?'Pula rozdania':'Pula'}</div><strong>${r.result?.total??r.pot}</strong>
  ${cards(r.board,5)}<small>Rozdanie ${r.hand} &nbsp; · &nbsp; Blindy ${r.sb} / ${2*r.sb}</small></div>
  <h3>${title}</h3>${play}
  </div>
  <div class="box"><h2>Gracze · ${r.players.length}/9</h2>${rows}
  ${r.odds?'<small>Szanse uwzględniają podział remisów. '+(r.odds.exact?'Wynik dla znanych kart.':'Symulacja '+r.odds.samples+' rozdań.')+'</small>':''}
  ${r.log.length?`<details id="history" ${opened?'open':''}><summary>Historia stołu</summary>${r.log.map(s=>'<small>'+esc(s)+'</small>').join('')}</details>`:''}
  <div class="action">${between?btn('leave','Opuść stół','soft danger'):host?btn('cancel','Anuluj rozdanie','soft danger'):'<small>Możesz opuścić stół po rozdaniu.</small>'}</div></div>`;
}
$('game').onclick=async e=>{
 const button=e.target.closest('button[data-action]');
 if(!button||busy)return;
 const action=button.dataset.action;
 if(action==='copy'){
  const text=`River Poker\nSerwer: ${location.origin}\nKod stołu: ${room.code}`;
  try{await navigator.clipboard.writeText(text);notify('Skopiowano zaproszenie.');}
  catch{prompt('Skopiuj zaproszenie',text);}
 }else if(action==='show'){visible=!visible;render();}
 else if(action==='pick')pick();
 else if(['call','fold','raise','all'].includes(action)){
   if(action==='raise'&&!$('amount').reportValidity())return;
   const to=action==='all'?room.legal.max:Number($('amount')?.value);
   if(action==='all'&&!confirm('Wpłacić wszystkie pozostałe żetony?'))return;
   send('bet',{move:action==='all'?'raise':action,to});
 }else{
   const questions={leave:'Opuścić stół?',remove:'Zwolnić miejsce gracza?',cancel:'Anulować rozdanie i zwrócić żetony?'};
   if(!questions[action]||confirm(questions[action]))send(action,{player:button.dataset.player});
 }
};
function pick(){
 const r=room,me=r.players.find(p=>p.id===r.me),own=r.phase==='deal',kind=own?'hole':r.phase;
 const count=own?2:kind==='reveal'?r.board.filter(c=>!c).length:r.board.length?1:3;
 const used=[...r.board,...(own?[]:me.hole)],chosen=[];
 let suit='s';
 const dlg=$('picker');dlg.dataset.phase=r.phase;dlg.dataset.hand=r.hand;
 dlg.innerHTML=`<button class="close" id="dismiss" aria-label="Zamknij"><i>${svg('close')}</i></button><h2>${own?'Twoje karty':'Karty wspólne'}</h2><p id="pickError" role="status">Wybierz kolor, a potem wartość karty.</p><div id="picked"></div><div id="suits"></div><div class="ranks" id="ranks"></div><div class="action"><button id="undo" class="soft">Cofnij</button><button class="primary" id="apply">Zatwierdź karty</button></div>`;
 function draw(){
  $('picked').innerHTML=cards(chosen,count);
  $('suits').innerHTML=Object.entries(suits).map(([s,c])=>`<button class="soft ${'hd'.includes(s)?'red':''}" aria-pressed="${s===suit}" data-suit="${s}">${c}</button>`).join('');
  $('ranks').innerHTML=[...'AKQJT98765432'].map(v=>`<button class="soft" ${used.includes(v+suit)||chosen.includes(v+suit)||chosen.length===count?'disabled':''} data-rank="${v}">${rank(v)}</button>`).join('');
  $('undo').disabled=!chosen.length;$('apply').disabled=chosen.length!==count;
 }
 $('dismiss').onclick=()=>dlg.close();
 $('suits').onclick=e=>{if(e.target.dataset.suit){suit=e.target.dataset.suit;draw();}};
 $('ranks').onclick=e=>{if(e.target.dataset.rank){chosen.push(e.target.dataset.rank+suit);draw();}};
 $('undo').onclick=()=>{chosen.pop();draw();};
 $('apply').onclick=()=>send(kind,{cards:chosen});
 draw();dlg.showModal();
}
const saved=read(storageKey);
if(saved&&/^[A-HJ-NP-Z2-9]{6}$/.test(saved.code)&&/^[A-Za-z0-9_-]{43}$/.test(saved.token)){
 seat=saved;$('nick').value=seat.name;$('home').hidden=true;$('game').hidden=false;
 $('game').innerHTML='<p>Wracasz do stołu…</p><button id="reset" class="soft">Zapomnij miejsce</button>';
 $('reset').onclick=()=>{if(confirm('Usunąć zapisane miejsce? Stracisz do niego dostęp.'))forget();};
 refresh();
}
setInterval(refresh,1500);
document.addEventListener('visibilitychange',refresh);
