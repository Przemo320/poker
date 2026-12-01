import { randomUUID } from 'node:crypto';
import { deck, asIds, evaluate, handName, equity } from './cards.js';

export function check(value, msg, status = 400) {
  if (!value) throw Object.assign(new Error(msg), { status });
}
const between = r => ['lobby', 'done'].includes(r.phase);
const active = r => r.players.filter(p => p.inHand && !p.fold);
const pos = (r, id) => r.players.findIndex(p => p.id === id);
function clockwise(r, after) {
  const i = pos(r, after);
  return [...r.players.slice(i + 1), ...r.players.slice(0, i + 1)];
}
function log(r, text) {
  r.log.unshift(text);
  r.log.length = Math.min(r.log.length, 45);
}
export function player(name) {
  check(typeof name === 'string' && name.trim().length >= 1 && name.trim().length <= 18, 'Nick musi mieć od 1 do 18 znaków.');
  return { id: randomUUID(), name: name.trim(), stack: 0, inHand: false, fold: false, hole: [], round: 0, total: 0, faced: null, acted: false };
}
export function room(code, p, opts = {}) {
  const stack = opts.stack ?? 1000, sb = opts.sb ?? 5;
  check(Number.isSafeInteger(stack) && stack >= 20 && stack <= 1000000, 'Wybierz stack od 20 do 1 000 000.');
  check(Number.isSafeInteger(sb) && sb > 0 && sb * 2 <= stack, 'Duży blind musi mieścić się w stacku.');
  p.stack = stack;
  return { code, stack, sb, openOdds: opts.openOdds === true, players: [p], host: p.id, phase: 'lobby', rev: 1, hand: 0,
    dealer: null, small: null, big: null, turn: null, board: [], target: 0, lastRaise: sb * 2, pot: 0, result: null, odds: null, log: [] };
}
export function join(r, p) {
  check(between(r), 'Trwa rozdanie. Dołącz po jego zakończeniu.');
  check(r.players.length < 9, 'Stół jest pełny.');
  check(!r.players.some(x => x.name.toLowerCase() === p.name.toLowerCase()), 'Ten nick jest już przy stole.');
  p.stack = r.stack; r.players.push(p); log(r, p.name + ' dołącza do stołu.');
}
function pay(r, p, n) {
  check(Number.isSafeInteger(n) && n >= 0 && n <= p.stack, 'Nieprawidłowa wpłata.');
  p.round += n; p.total += n; p.stack -= n; r.pot += n;
}
function checkCards(r, cards, n, exclude) {
  check(Array.isArray(cards) && cards.length === n && cards.every(c => deck.includes(c)), 'Wybierz dokładnie ' + n + ' poprawne karty.');
  const known = [...r.board.filter(Boolean), ...r.players.filter(p => p.inHand && p.id !== exclude).flatMap(p => p.hole), ...cards];
  check(new Set(known).size === known.length, 'Karta się powtarza. Porównaj wpis z fizyczną talią.');
}
function start(r) {
  check(between(r), 'Rozdanie już trwa.');
  check(r.players.filter(p => p.stack > 0).length >= 2, 'Potrzeba co najmniej dwóch graczy z żetonami.');
  for (const p of r.players) Object.assign(p, { inHand: p.stack > 0, fold: false, hole: [], round: 0, total: 0, faced: null, acted: false });
  r.dealer = clockwise(r, r.dealer).find(p => p.inHand).id;
  r.small = active(r).length === 2 ? r.dealer : clockwise(r, r.dealer).find(p => p.inHand).id;
  r.big = clockwise(r, r.small).find(p => p.inHand).id;
  Object.assign(r, { phase: 'deal', hand: r.hand + 1, board: [], pot: 0, target: 0, turn: null, lastRaise: 2 * r.sb, result: null, odds: null });
  log(r, 'Rozdanie ' + r.hand + ' · rozdaj po dwie karty.');
}
function updateOdds(r) {
  r.odds = (r.openOdds || active(r).filter(p => p.stack > 0).length <= 1) && active(r).every(p => p.hole.length === 2) && r.phase !== 'deal' &&
    (r.openOdds || r.phase !== 'bet') ? equity(r.players, r.board) : null;
}
function settle(r, showdown) {
  const living = active(r);
  const ordered = clockwise(r, r.dealer);
  const score = Object.fromEntries(living.map(p => [p.id, showdown ? evaluate(asIds([...p.hole, ...r.board])) : 0]));
  const levels = [...new Set(r.players.map(p => p.total).filter(Boolean))].sort((a,b) => a-b);
  const pots = [], payouts = {};
  let prev = 0;
  for (const level of levels) {
    const contributors = r.players.filter(p => p.total >= level);
    const amount = (level - prev) * contributors.length; prev = level;
    const eligible = contributors.filter(p => p.inHand && !p.fold);
    const refund = contributors.length === 1;
    let winners;
    if (refund) winners = contributors;
    else if (!showdown) winners = living;
    else {
      const best = Math.max(...eligible.map(p => score[p.id]));
      winners = ordered.filter(p => eligible.includes(p) && score[p.id] === best);
    }
    check(winners.length, 'Brak uprawnionego gracza do puli.');
    winners.forEach((p, i) => {
      const gain = Math.floor(amount / winners.length) + (i < amount % winners.length ? 1 : 0);
      p.stack += gain; payouts[p.id] = (payouts[p.id] || 0) + gain;
    });
    pots.push({ amount, winners: winners.map(p => p.name), refund });
  }
  r.result = { showdown, pots, payouts, total: r.pot, hands: showdown ? Object.fromEntries(living.map(p => [p.id, handName(score[p.id])])) : {} };
  r.phase = 'done'; r.turn = null; r.pot = 0;
  r.odds = showdown ? equity(r.players, r.board) : null;
  log(r, showdown ? 'Odkrycie kart i rozliczenie puli.' : living[0].name + ' wygrywa po pasach.');
}
function legal(r, p) {
  const others = active(r).filter(x => x !== p);
  const withChips = others.some(x => x.stack > 0);
  const target = withChips ? r.target : Math.min(r.target, Math.max(0, ...others.map(x => x.round)));
  const owe = Math.max(0, target - p.round), max = p.round + p.stack;
  const min = r.target === 0 ? 2 * r.sb : r.target + r.lastRaise;
  const reopened = p.faced === null || r.target - p.faced >= r.lastRaise;
  return { owe: Math.min(owe, p.stack), max, min, raise: withChips && reopened && max > r.target, target };
}
function advance(r, after) {
  const living = active(r);
  if (living.length === 1) return settle(r, false);
  const funded = living.filter(p => p.stack > 0);
  const next = clockwise(r, after).find(p => funded.includes(p) && (p.round < legal(r, p).target || (funded.length > 1 && !p.acted)));
  if (next) { r.phase = 'bet'; r.turn = next.id; return; }
  r.turn = null;
  if (r.board.length < 5) r.phase = 'board';
  else if (r.board.includes(null)) { r.phase = 'reveal'; r.odds = null; }
  else settle(r, true);
}
function hole(r, p, cards) {
  check(r.phase === 'deal' && p.inHand, 'Karty własne wpisuje się przed licytacją.');
  checkCards(r, cards, 2, p.id);
  p.hole = [...cards];
  if (!active(r).every(x => x.hole.length === 2)) return;
  for (const [id, n] of [[r.small, r.sb], [r.big, 2*r.sb]]) {
    const blind = r.players[pos(r, id)]; pay(r, blind, Math.min(n, blind.stack));
  }
  r.target = 2 * r.sb;
  advance(r, r.big); updateOdds(r);
}
function board(r, cards, deferred = false) {
  check(r.phase === 'board', 'Najpierw zakończ licytację.');
  const count = r.board.length === 0 ? 3 : 1;
  if (deferred) cards = Array(count).fill(null);
  else checkCards(r, cards, count);
  r.board.push(...cards); r.target = 0; r.lastRaise = 2*r.sb;
  for (const p of r.players) Object.assign(p, { round: 0, acted: false, faced: null });
  log(r, ({3:'Flop',4:'Turn',5:'River'})[r.board.length] + ' · ' + (deferred ? 'wpis na koniec' : cards.join(' ')));
  advance(r, r.dealer); if (r.phase !== 'done') updateOdds(r);
}
function bet(r, p, cmd) {
  check(r.phase === 'bet' && r.turn === p.id, 'Teraz ruch ma inny gracz.');
  const l = legal(r, p);
  let caption;
  if (cmd.move === 'fold') { p.fold = true; caption = 'pasuje'; }
  else if (cmd.move === 'call') { pay(r, p, l.owe); caption = l.owe ? 'sprawdza za ' + l.owe : 'czeka'; }
  else {
    check(cmd.move === 'raise' && l.raise, 'Przebicie jest niedostępne.');
    const n = cmd.to;
    check(Number.isSafeInteger(n) && n > r.target && n <= l.max && (n >= l.min || n === l.max), 'Wybierz legalną stawkę lub all-in.');
    const delta = n-r.target;
    if (delta >= r.lastRaise) r.lastRaise = delta;
    pay(r, p, n-p.round); r.target = n; caption = 'podbija do ' + n;
  }
  p.acted = true; p.faced = r.target;
  log(r, p.name + ' ' + caption + '.');
  advance(r, p.id);
  if (r.phase !== 'done' && (cmd.move === 'fold' || r.phase === 'board' && !r.odds)) updateOdds(r);
}
export function command(r, id, cmd) {
  const p = r.players.find(x => x.id === id);
  check(p, 'Sesja gracza wygasła.', 401);
  if (cmd.kind === 'hole') check(cmd.hand === r.hand, 'Rozpoczęło się inne rozdanie.', 409);
  else check(cmd.rev === r.rev, 'Stół się zmienił. Spróbuj ponownie.', 409);
  if (['start','board','defer','reveal','cancel','refill','remove'].includes(cmd.kind)) check(r.host === id, 'Tę akcję wykonuje host.', 403);
  switch (cmd.kind) {
    case 'start': start(r); break;
    case 'hole': hole(r, p, cmd.cards); break;
    case 'board': board(r, cmd.cards); break;
    case 'defer': board(r, [], true); break;
    case 'reveal': {
      check(r.phase === 'reveal', 'Stół można uzupełnić po ostatniej licytacji.');
      checkCards(r, cmd.cards, r.board.filter(c => c === null).length);
      let i = 0; r.board = r.board.map(c => c ?? cmd.cards[i++]);
      settle(r, true); break;
    }
    case 'bet': bet(r, p, cmd); break;
    case 'cancel':
      check(!between(r), 'Brak trwającego rozdania.');
      for (const x of r.players) { x.stack += x.total; Object.assign(x, { round:0, total:0, hole:[], inHand:false, fold:false }); }
      Object.assign(r, { pot:0, turn:null, phase:'lobby', board:[], odds:null, result:null });
      log(r, 'Host anulował rozdanie. Żetony wróciły do graczy.'); break;
    case 'refill': {
      const x = r.players.find(x => x.id === cmd.player);
      check(between(r) && x && x.stack === 0, 'Doładowanie jest dostępne między rozdaniami dla gracza bez żetonów.');
      x.stack = r.stack; log(r, x.name + ' otrzymuje ' + r.stack + ' żetonów.'); break;
    }
    case 'leave':
    case 'remove': {
      const leaving = cmd.kind === 'leave' ? p : r.players.find(x => x.id === cmd.player && x.id !== id);
      check(between(r) && leaving, 'Miejsca można zwalniać między rozdaniami.');
      if (leaving.id === r.dealer) {
        const seats = clockwise(r, leaving.id).filter(x => x !== leaving);
        r.dealer = seats.at(-1)?.id ?? null;
      }
      r.players = r.players.filter(x => x !== leaving);
      if (r.host === leaving.id) r.host = r.players[0]?.id ?? null;
      log(r, leaving.name + ' opuszcza stół.'); break;
    }
    default: check(false, 'Nieznana akcja.');
  }
}
export function view(r, id) {
  return { ...r, me:id, legal:r.turn === id ? legal(r, r.players[pos(r,id)]) : null,
    players:r.players.map(({hole, faced, acted, ...p}) => ({...p, ready:hole.length === 2,
      hole:p.id === id || (r.phase === 'done' && r.result?.showdown && p.inHand && !p.fold) ? hole : []})) };
}
