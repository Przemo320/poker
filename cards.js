export const ranks = '23456789TJQKA';
export const suits = 'cdhs';
export const deck = [...suits].flatMap(s => [...ranks].map(r => r + s));
const ids = new Map(deck.map((c, i) => [c, i]));
export const asIds = cards => cards.map(c => ids.get(c));
export const categories = ['wysoka karta', 'para', 'dwie pary', 'trójka', 'strit', 'kolor', 'full', 'kareta', 'poker'];
const scale = 15 ** 5;

function straight(mask) {
  for (let top = 14; top >= 6; top--) {
    const run = 31 << (top - 4);
    if ((mask & run) === run) return top;
  }
  return (mask & 16444) === 16444 ? 5 : 0;
}
function encode(group, values) {
  let score = group;
  for (let i = 0; i < 5; i++) score = score * 15 + (values[i] || 0);
  return score;
}
// Rank the best five directly from 5–7 cards. Base-15 digits preserve kicker order.
export function evaluate(cards) {
  const count = new Uint8Array(15), suitMask = [0, 0, 0, 0], suited = [0, 0, 0, 0];
  let mask = 0;
  for (const id of cards) {
    const s = Math.floor(id / 13), rank = id % 13 + 2;
    count[rank]++; suited[s]++; suitMask[s] |= 1 << rank; mask |= 1 << rank;
  }
  const flush = suited.findIndex(n => n >= 5);
  const run = straight(flush >= 0 ? suitMask[flush] : mask);
  if (flush >= 0 && run) return encode(8, [run]);
  const all = [], pairs = [], triples = [], flushRanks = [];
  let quad = 0;
  for (let r = 14; r >= 2; r--) {
    if (!count[r]) continue;
    all.push(r);
    if (count[r] === 4) quad = r;
    if (count[r] >= 3) triples.push(r);
    if (count[r] >= 2) pairs.push(r);
    if (flush >= 0 && (suitMask[flush] & (1 << r))) flushRanks.push(r);
  }
  if (quad) return encode(7, [quad, all.find(x => x !== quad)]);
  const pair = pairs.find(x => x !== triples[0]);
  if (triples.length && pair) return encode(6, [triples[0], pair]);
  if (flush >= 0) return encode(5, flushRanks);
  if (run) return encode(4, [run]);
  if (triples.length) return encode(3, [triples[0], ...all.filter(x => x !== triples[0]).slice(0, 2)]);
  if (pairs.length >= 2) return encode(2, [pairs[0], pairs[1], all.find(x => x !== pairs[0] && x !== pairs[1])]);
  if (pairs.length) return encode(1, [pairs[0], ...all.filter(x => x !== pairs[0]).slice(0, 3)]);
  return encode(0, all);
}
export const handName = score => categories[Math.floor(score / scale)];

// Expected share of a single equal pot. Folded cards are dead cards.
// Enumerate every remaining turn/river from the flop onwards.
export function equity(players, board, random = Math.random) {
  if (board.includes(null)) return null;
  const active = players.filter(p => p.inHand && !p.fold);
  if (!active.length || active.some(p => p.hole.length !== 2)) return null;
  const known = new Set([...board, ...players.filter(p => p.inHand).flatMap(p => p.hole)]);
  const unseen = asIds(deck.filter(c => !known.has(c)));
  const hands = active.map(p => asIds([...p.hole, ...board]));
  const shares = active.map(() => 0);
  const missing = 5 - board.length;
  let samples = 0;
  function tally(draw) {
    const scores = hands.map(hand => evaluate([...hand, ...draw]));
    const best = Math.max(...scores), ties = scores.filter(n => n === best).length;
    scores.forEach((s, i) => { if (s === best) shares[i] += 1 / ties; });
    samples++;
  }
  if (missing === 0) tally([]);
  else if (missing === 1) for (const c of unseen) tally([c]);
  else if (missing === 2) {
    for (let i = 0; i < unseen.length; i++) {
      for (let j = i + 1; j < unseen.length; j++) tally([unseen[i], unseen[j]]);
    }
  } else {
    for (let t = 0; t < 2000; t++) {
      for (let i = 0; i < missing; i++) {
        const j = i + Math.floor(random() * (unseen.length - i));
        [unseen[i], unseen[j]] = [unseen[j], unseen[i]];
      }
      tally(unseen.slice(0, missing));
    }
  }
  return { exact: missing <= 2, samples, values: Object.fromEntries(active.map((p, i) => [p.id, +(shares[i] * 100 / samples).toFixed(2)])) };
}
