// Pure logic, no screen and no database: calories, portions, the planner, shopping and reading foods from text.
import { FOODS, SPICES } from './foods.js';

export const SLOTS = [
  { id: 'R', name: 'Raňajky', share: 0.25 },
  { id: 'D', name: 'Desiata', share: 0.10 },
  { id: 'O', name: 'Obed', share: 0.30 },
  { id: 'L', name: 'Olovrant', share: 0.10 },
  { id: 'V', name: 'Večera', share: 0.25 },
];
export const slotOf = id => SLOTS.find(s => s.id === id);
// Both snacks choose from the same recipes.
export const fits = (rec, slot) => rec.slots.includes(slot === 'L' ? 'D' : slot);

/* ---------- days ---------- */
const pad = n => String(n).padStart(2, '0');
export const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const toDate = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return ymd(d); };
export const diffDays = (a, b) => Math.round((Date.UTC(...parts(b)) - Date.UTC(...parts(a))) / 864e5);
const parts = s => { const [y, m, d] = s.split('-').map(Number); return [y, m - 1, d]; };

/* ---------- calories ---------- */
export const ACT = [[1.4, 'Väčšinou sedím'], [1.6, 'Dosť chodím alebo 2–3× týždenne cvičím'], [1.8, 'Fyzická práca alebo šport skoro denne']];
export const GOAL = [[1, 'Udržať váhu'], [0.85, 'Pomaly schudnúť (−15 %)']];
// Under 3 years: average daily need, the child eats as much as it wants.
export const KID = [['1', '1 až 2 roky', 900], ['2', '2 až 3 roky', 1100]];

export const bmr = p => 10 * p.kg + 6.25 * p.cm - 5 * p.age + (p.sex === 'm' ? 5 : -161); // Mifflin–St Jeor
export const ready = p => p.custom > 0 || (p.kg > 0 && p.cm > 0 && p.age > 0);
export function target(p) {
  if (p.sex === 'd') return (KID.find(k => k[0] === String(p.age)) || KID[1])[2];
  if (p.custom > 0) return Math.round(p.custom);
  const b = bmr(p);
  return Math.round(Math.max(b, b * (p.act || 1.4) * (p.goal || 1)) / 10) * 10; // never below what the body needs at rest
}

/* ---------- portions ---------- */
export const nutr = ing => {
  const t = { kcal: 0, p: 0, c: 0, f: 0, g: 0 };
  for (const [id, g] of ing) {
    const o = FOODS.get(id); if (!o) continue;
    t.kcal += o.kcal * g / 100; t.p += o.p * g / 100; t.c += o.c * g / 100; t.f += o.f * g / 100; t.g += g * o.cook;
  }
  return t;
};
export function roundG(id, g) {
  const o = FOODS.get(id);
  if (id === 'vajcia') return Math.max(1, Math.round(g / o.piece)) * o.piece;
  if (o && o.unit && g >= o.piece * 0.75) { const half = o.piece > 60 ? 2 : 1; return Math.round(g / o.piece * half) / half * o.piece; }
  const step = g < 20 ? 1 : g < 100 ? 5 : g < 1000 ? 10 : 50;
  return Math.max(1, Math.round(g / step) * step);
}
// How much of a recipe to cook so that everyone gets the calories of that meal: on each of the days the same portion.
export function scale(rec, slot, days, people) {
  const base = nutr(rec.ing).kcal || 1, share = slotOf(slot).share;
  const want = people.map(p => p.kcal * share), sum = want.reduce((a, b) => a + b, 0) || 1;
  const ing = rec.ing.map(([id, g]) => [id, roundG(id, g * sum * days / base)]);
  const t = nutr(ing);
  return {
    ing, total: t,
    per: people.map((p, i) => {
      const s = want[i] / sum, k = s / days;
      return { ...p, share: s, kcal: t.kcal * k, p: t.p * k, c: t.c * k, f: t.f * k, g: t.g * k };
    }),
  };
}

/* ---------- plan ---------- */
// A batch is one cooking that lasts several days: { id, slot, start: 'YYYY-MM-DD', days, r: recipe id, cooked }.
export const endOf = b => addDays(b.start, b.days); // first day after it
export const batchId = (start, slot) => `${start}_${slot}`;
export const batchAt = (batches, day, slot) => batches.find(b => b.slot === slot && b.start <= day && day < endOf(b)) || null;

// Puts a batch into the plan and makes room for it: what it covers is cut from the others.
export function insertBatch(batches, nb) {
  const end = endOf(nb), set = [], del = [];
  for (const b of batches) {
    if (b.slot !== nb.slot || b.start >= end || endOf(b) <= nb.start) continue;
    if (b.start < nb.start) set.push({ ...b, days: diffDays(b.start, nb.start) });
    else {
      if (b.id !== nb.id) del.push(b.id);
      const left = diffDays(end, endOf(b));
      if (left > 0) set.push({ ...b, id: batchId(end, b.slot), start: end, days: left });
    }
  }
  set.push(nb);
  return { set, del };
}

// People count a stock of unknown amount (g: null) as enough.
export const stockHas = (stock, id) => { const s = stock.get(id); return !!s && (s.g === null || s.g > 0.5); };
// How much of a recipe is at home, and what is missing.
export function cover(ing, stock) {
  const list = ing.filter(([id]) => id !== 'voda'); let sum = 0; const missing = [], have = [];
  for (const [id, g] of list) {
    const s = stock.get(id), q = !s ? 0 : s.g === null ? 1 : Math.min(1, Math.max(0, s.g) / g);
    sum += q; if (q < 0.9) missing.push([id, g - (s && s.g > 0 ? s.g : 0)]); if (q > 0) have.push(id);
  }
  return { part: list.length ? sum / list.length : 0, missing, have };
}

const MAINS = ['O', 'V'];
const RARE = ['tuniak', 'cicer', 'tekvica', 'cvikla']; // not twice within a few days, not even at different meals
const eggs = r => r.ing.some(([f, g]) => f === 'vajcia' && g >= 200);
const gapDays = (b, start, days) => { // full days between two cookings; 0 = they touch or overlap
  const e = endOf(b), e2 = addDays(start, days);
  return b.start >= e2 ? diffDays(e2, b.start) : e <= start ? diffDays(e, start) : 0;
};

// Cost of cooking rec at this place of the plan; lower is better. placed: what is around it (history and plan).
function cost(rec, slot, start, days, placed, ctx) {
  let c = 0, busy = 0; // busy: minutes of work already planned for that day
  for (const { b, rec: o } of placed) {
    if (!o) continue;
    if (b.start === start && b.slot !== slot) busy += o.act;
    const gap = gapDays(b, start, days);
    if (o.id === rec.id) c += gap < 7 ? 150 : gap < 14 ? 60 : gap < 21 ? 25 : gap < 30 ? 8 : 0;
    if (gap < 5 && RARE.some(f => o.ing.some(x => x[0] === f) && rec.ing.some(x => x[0] === f))) c += 30;
    if (gap > 0) continue;
    if (eggs(rec) && eggs(o)) c += 16;
    const main = MAINS.includes(slot) && MAINS.includes(b.slot), snack = 'DL'.includes(slot) && 'DL'.includes(b.slot);
    if (main || snack || b.slot === slot) {
      if (o.main === rec.main) c += main ? 28 : 14;
      if (main && o.side === rec.side) c += 12;
    }
    if (main && b.slot !== slot && b.start === start) c += 10; // two big cookings in one day
  }
  c += Math.max(0, busy + rec.act - 40) * 0.7;
  const wd = toDate(start).getDay(), work = wd >= 1 && wd <= 5;
  if (work) c += Math.max(0, rec.total - 50) / 4 + Math.max(0, rec.act - 20) / 2;
  const cv = ctx.cover(rec, slot, days);
  c -= cv.part * 30;
  for (const id of cv.have) if (ctx.soon.has(id)) c -= 22;
  return c;
}

// A week should have fish and legumes, not too much red meat and some days without meat.
function weekCost(mains, days) {
  const w = Math.max(1, days / 7), n = k => mains.filter(r => r && r.main === k).length;
  let c = 0;
  if (n('ryba') < 1) c += 45; if (n('ryba') > 2 * w) c += 25;
  if (n('strukoviny') < 1) c += 35;
  c += Math.max(0, n('maso') - 2 * w) * 30 + Math.max(0, n('hydina') - 2 * w) * 15;
  if (mains.filter(r => r && !['maso', 'hydina', 'ryba'].includes(r.main)).length < 2) c += 20;
  return c;
}

export const allowed = (rec, exclude, banned) => !banned.includes(rec.id) && !rec.ing.some(([id]) => exclude.includes(id));

// Fills the days from..to (both included). Cooked meals and those started before `from` stay, the rest is planned anew.
// Returns { set: [batches], del: [ids] }.
export function plan({ from, to, batches, recipes, people, stock = new Map(), exclude = [], banned = [], rnd = Math.random, tries = 60 }) {
  const pool = recipes.filter(r => allowed(r, exclude, banned)), byId = new Map(recipes.map(r => [r.id, r]));
  const keep = batches.filter(b => b.cooked || b.start < from || b.start > to);
  const gone = batches.filter(b => !keep.includes(b));
  const memo = new Map(), soon = new Set([...stock].filter(([id, s]) => s.soon && stockHas(stock, id)).map(([id]) => id));
  const ctx = {
    soon,
    cover: (rec, slot, days) => {
      const k = rec.id + slot + days; let v = memo.get(k);
      if (!v) memo.set(k, v = cover(scale(rec, slot, days, people).ing, stock));
      return v;
    },
  };
  // Empty places: each meal is cooked for 3 or 2 days. Lunch starts with 3 and dinner with 2, so they are not cooked on the same day.
  const gaps = [];
  for (const { id: slot } of SLOTS) {
    let day = from, long = slot === 'O' || slot === 'R' || slot === 'L';
    while (day <= to) {
      const b = batchAt(keep, day, slot);
      if (b) { day = endOf(b); continue; }
      const next = keep.filter(k => k.slot === slot && k.start > day).map(k => k.start).sort()[0];
      const room = Math.min(next ? diffDays(day, next) : 99, diffDays(day, to) + 1);
      let n = room <= 3 ? room : room === 4 ? 2 : long ? 3 : 2;
      if (n === 1 && !(next && diffDays(day, next) < 2)) n = 2; // the last cooking may reach one day past the end
      gaps.push({ slot, start: day, days: n });
      long = !long; day = addDays(day, n);
    }
  }
  gaps.sort((a, b) => MAINS.includes(b.slot) - MAINS.includes(a.slot) || (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  const near = addDays(from, -30), past = keep.filter(b => endOf(b) > near).map(b => ({ b, rec: byId.get(b.r) }));
  let best = null;
  for (let t = 0; t < (gaps.length ? tries : 0); t++) {
    const placed = [...past], picks = []; let sum = 0;
    const used = new Set(); // food at home that should be used first counts once
    for (const g of gaps) {
      let top = null, topC = Infinity, real = 0;
      for (const rec of pool) {
        if (!fits(rec, g.slot) || rec.keep < g.days) continue;
        let c = cost(rec, g.slot, g.start, g.days, placed, ctx);
        for (const id of ctx.cover(rec, g.slot, g.days).have) if (used.has(id)) c += 22;
        const j = c + rnd() * 18;
        if (j < topC) { topC = j; top = rec; real = c; }
      }
      if (!top) continue;
      const b = { id: batchId(g.start, g.slot), slot: g.slot, start: g.start, days: g.days, r: top.id, cooked: false };
      for (const id of ctx.cover(top, g.slot, g.days).have) if (soon.has(id)) used.add(id);
      placed.push({ b, rec: top }); picks.push(b); sum += real;
    }
    const mains = placed.filter(({ b }) => MAINS.includes(b.slot) && endOf(b) > from && b.start <= to).map(x => x.rec);
    sum += weekCost(mains, diffDays(from, to) + 1);
    if (!best || sum < best.sum) best = { sum, picks };
  }
  const set = best ? best.picks : [], ids = new Set(set.map(b => b.id));
  return { set, del: gone.map(b => b.id).filter(id => !ids.has(id)) };
}

// Other recipes for the place of batch b, the best ones first.
export function others(b, { batches, recipes, people, stock = new Map(), exclude = [], banned = [] }) {
  const byId = new Map(recipes.map(r => [r.id, r])), placed = batches.filter(x => x.id !== b.id).map(x => ({ b: x, rec: byId.get(x.r) }));
  const soon = new Set([...stock].filter(([, s]) => s.soon).map(([id]) => id));
  const ctx = { soon, cover: (rec, slot, days) => cover(scale(rec, slot, days, people).ing, stock) };
  return recipes.filter(r => r.id !== b.r && fits(r, b.slot) && r.keep >= b.days && allowed(r, exclude, banned))
    .map(rec => ({ rec, c: cost(rec, b.slot, b.start, b.days, placed, ctx), cover: ctx.cover(rec, b.slot, b.days) }))
    .sort((x, y) => x.c - y.c)
    // The same kind of food is spread out, so the first few offer a real choice.
    .map((x, i, l) => ({ ...x, c: x.c + 12 * l.slice(0, i).filter(y => y.rec.main === x.rec.main).length }))
    .sort((x, y) => x.c - y.c);
}

// What can be cooked from the food at home, for 2 days: the least shopping first.
export function fromStock({ recipes, people, stock, exclude = [], banned = [] }) {
  return recipes.filter(r => allowed(r, exclude, banned)).map(rec => {
    const slot = rec.slots[0], cv = cover(scale(rec, slot, 2, people).ing, stock);
    const soon = cv.have.filter(id => stock.get(id).soon).length;
    return { rec, slot, ...cv, rank: cv.part + soon * 0.25 - cv.missing.length * 0.02 };
  }).filter(x => x.have.some(id => id !== 'olej') && x.part >= 0.2).sort((a, b) => b.rank - a.rank);
}

/* ---------- shopping ---------- */
// Everything needed for the meals that are still to be cooked from day `from` on (to `to`), less what is at home.
export function shopping({ batches, recipes, people, stock, from, to }) {
  const byId = new Map(recipes.map(r => [r.id, r])), need = new Map(), spice = new Set(), use = new Map();
  for (const b of batches) {
    const rec = byId.get(b.r);
    if (!rec || b.cooked || b.start < from || (to && b.start > to)) continue;
    for (const [id, g] of scale(rec, b.slot, b.days, people).ing) {
      if (id === 'voda') continue;
      need.set(id, (need.get(id) || 0) + g);
      if (!use.has(id)) use.set(id, []); if (!use.get(id).includes(rec.name)) use.get(id).push(rec.name);
    }
    for (const s of rec.spice.split(',').map(x => x.trim()).filter(Boolean)) spice.add(s);
  }
  const buy = [], assumed = [];
  for (const [id, g] of need) {
    const s = stock.get(id);
    if (s && s.g === null) { assumed.push(id); continue; }
    const miss = g - (s && s.g > 0 ? s.g : 0);
    if (miss > g * 0.03 && miss > 2) buy.push({ id, need: miss, g: packed(id, miss), use: use.get(id) });
  }
  return { buy, assumed, spice: [...spice].sort((a, b) => a.localeCompare(b, 'sk')) };
}
// Rounded up to what can be bought.
export function packed(id, g) {
  const o = FOODS.get(id), up = n => Math.ceil(g / n - 0.02) * n;
  return o.pack ? up(o.pack) : o.piece ? up(o.piece) : up(g > 250 ? 50 : 25);
}

/* ---------- amounts in words ---------- */
const NF = new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 2 });
const UNIT = { ks: ['ks', 'ks', 'ks', 'ks'], konzerva: ['konzerva', 'konzervy', 'konzervy', 'konzerv'], strucik: ['strúčik', 'strúčiky', 'strúčika', 'strúčikov'], krajec: ['krajec', 'krajce', 'krajca', 'krajcov'] };
const unitW = (u, n) => UNIT[u][n === 1 ? 0 : n % 1 ? 2 : n >= 2 && n <= 4 ? 1 : 3];
export const weight = (g, ml) => g >= 1000 ? `${NF.format(Math.round(g / 10) / 100)} ${ml ? 'l' : 'kg'}` : `${NF.format(Math.round(g))} ${ml ? 'ml' : 'g'}`;
export function amount(id, g) {
  const o = FOODS.get(id);
  if (!o) return weight(g);
  if (o.unit && g >= o.piece * 0.45) {
    const n = Math.round(g / o.piece * 2) / 2, t = `${NF.format(n)} ${unitW(o.unit, n)}`;
    return id === 'vajcia' ? t : `${t} (${weight(g)})`;
  }
  if (id === 'olej' && g < 200) { const n = Math.max(0.5, Math.round(g / 10 * 2) / 2); return `${weight(g, true)} (${NF.format(n)} PL)`; }
  return weight(g, o.ml);
}
// For the shopping list: "2× 500 g", "3 ks".
export function packText(id, g) {
  const o = FOODS.get(id);
  if (id === 'cesnak') return g > 50 ? `${Math.round(g / 50)} hlavičky` : '1 hlavička';
  if (id === 'vajcia') return `${Math.round(g / o.piece)} ks`;
  if (o.unit === 'konzerva') { const n = Math.round(g / o.piece); return `${n} ${unitW('konzerva', n)}`; }
  if (o.piece && !o.pack && g / o.piece > 10) return `${weight(g)} (asi ${Math.round(g / o.piece)} ks)`;
  if (o.pack) { const n = Math.round(g / o.pack); return n === 1 ? weight(o.pack, o.ml) : `${n}× ${weight(o.pack, o.ml)}`; }
  return amount(id, g);
}

/* ---------- reading foods from text ---------- */
export const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const STEMS = [];
for (const o of FOODS.values()) for (const st of o.stems) STEMS.push({ id: o.id, st });
for (const st of SPICES) STEMS.push({ id: null, st });
const stemHit = (stem, w) => stem[0] === '=' ? w === stem.slice(1) : w.startsWith(stem);
const NUMW = { pol: 0.5, polovica: 0.5, polovicu: 0.5, stvrt: 0.25, jeden: 1, jedna: 1, jedno: 1, jednu: 1, dva: 2, dve: 2, tri: 3, styri: 4, pat: 5, sest: 6, sedem: 7, osem: 8, devat: 9, desat: 10 };
const FRAC = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
// Grams of one unit; 'p' = one piece, 'b' = one pack.
const UNITS = [
  [/^(g|gr|gram\w*)$/, 1], [/^(dkg|dag|deka\w*|deko)$/, 10], [/^(kg|kilo\w*|kil)$/, 1000],
  [/^(ml|mililit\w*)$/, 1], [/^(dl|deci\w*)$/, 100], [/^(l|lit\w*)$/, 1000],
  [/^(pl|lyzic\w*)$/, 12], [/^(cl|lyzick\w*)$/, 4], [/^(hrnc\w*|salk\w*|hrnk\w*)$/, 200], [/^hrst\w*$/, 30],
  [/^(ks|kus\w*|kusk\w*|strucik\w*|krajec\w*|krajc\w*|platok|platk\w*)$/, 'p'],
  [/^(bal|balen\w*|balik\w*|balic\w*|konzerv\w*|plechov\w*|tehlick\w*|kock\w*|flas\w*|teglik\w*|krabic\w*|vrec\w*|hlavick\w*|bochnik\w*|konz)$/, 'b'],
];
const unitOf = w => { const u = UNITS.find(([re]) => re.test(w)); return u ? u[1] : null; };
// Words that may stand between the amount and the food, or after it, and mean nothing here.
const FILL = /^(a|aj|este|mam|mame|doma|cerstv\w*|mal\w*|velk\w*|stredn\w*|zrel\w*|varen\w*|nakrajan\w*|najemno|nadrobno|nastruhan\w*|strúhan\w*|struhan\w*|mlet\w*|z|zo|s|so|na|v|vo|asi|cca|trochu|podla|chuti|x|kvalitn\w*|domac\w*|svetl\w*|tmav\w*|cervenej|bielej|hladk\w*|polotucn\w*|plnotucn\w*|mrazen\w*|such\w*|celozrnn\w*)$/;

function tokens(seg) {
  const words = norm(seg.replace(/[½¼¾⅓⅔]/g, c => ` ${FRAC[c]} `)).replace(/(\d)\s*[–-]\s*(\d)/g, '$1 - $2')
    .replace(/(\d)([a-z×])/g, '$1 $2').replace(/[()×*:!?"„“]/g, ' ').split(/\s+/).filter(Boolean);
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i].replace(/\.$/, '');
    if (!w || w === '-' ) continue;
    const fr = w.match(/^(\d+)\/(\d+)$/), n = fr ? fr[1] / fr[2] : /^\d+([.,]\d+)?$/.test(w) ? +w.replace(',', '.') : NUMW[w];
    if (n !== undefined && isFinite(n)) {
      const last = out[out.length - 1];
      if (last && last.n !== undefined && words[i - 1] === '-') { last.n = n; continue; }          // "2 - 3 ks": the higher one
      if (last && last.n !== undefined && n < 1 && last.n >= 1) { last.n += n; continue; }          // "1 1/2"
      out.push({ n }); continue;
    }
    if (out.length && out[out.length - 1].n !== undefined && out[out.length - 1].u === undefined) {
      const u = unitOf(w); if (u !== null) { out[out.length - 1].u = u; continue; }
    }
    let hit = null, len = 0;
    for (const s of STEMS) {
      if (s.st.length + i > words.length || !s.st.every((t, k) => stemHit(t, words[i + k].replace(/\.$/, '')))) continue;
      const l = s.st.length * 100 + s.st.join('').length;
      if (l > len) { len = l; hit = s; }
    }
    if (hit) { out.push({ id: hit.id }); i += hit.st.length - 1; } else if (!FILL.test(w)) {
      const u = unitOf(w); out.push(u !== null ? { n: 1, u } : { w });
    }
  }
  return out;
}
const grams = (id, q) => {
  if (!q) return null;
  const o = FOODS.get(id), piece = o.piece || o.pack || 100;
  if (q.u === 'p') return q.n * piece;
  if (q.u === 'b') return q.n * (o.pack || o.piece || 250);
  if (q.u) return q.n * q.u;
  return q.n * (q.n >= 20 && !(id === 'vajcia' && q.n <= 60) ? 1 : piece); // "500 kuracie prsia" are grams, "2 cibule" are pieces
};
// An amount typed for one food: "500 g", "3 ks", "1 l"; null when it is empty or not understood.
export function readAmount(id, text) {
  const q = tokens(String(text).replace(/(\d),(\d)/g, '$1.$2')).find(t => t.n !== undefined);
  return q && q.n > 0 ? Math.round(grams(id, q)) : null;
}
// "2 cibule, mlieko 1 l, 500 g kuracích pŕs" → foods: [[id, grams or null]], spices, and words it does not know.
export function parseFoods(text) {
  const foods = [], spices = [], unknown = [];
  const segs = String(text).replace(/(\d),(\d)/g, '$1.$2').split(/[,;\n•]+/).map(s => s.trim()).filter(Boolean);
  for (const seg of segs) {
    const tk = tokens(seg), names = tk.filter(t => t.id !== undefined);
    if (!names.length) { const t = seg.replace(/^[-–\s]+/, '').trim(); if (/\p{L}/u.test(t)) unknown.push(t); continue; }
    // The amount stands before the food unless the text begins with a food.
    const first = tk.find(t => t.id !== undefined || t.n !== undefined), after = first.id !== undefined;
    let q = null;
    for (let i = 0; i < tk.length; i++) {
      const t = tk[i];
      if (t.n !== undefined && !after) q = t;
      if (t.id === undefined) continue;
      if (after) { q = null; for (let j = i + 1; j < tk.length && tk[j].id === undefined; j++) if (tk[j].n !== undefined) { q = tk[j]; break; } }
      if (t.id === null) spices.push(seg); else foods.push([t.id, grams(t.id, q)]);
      q = null;
    }
  }
  const sum = new Map();
  for (const [id, g] of foods) sum.set(id, sum.has(id) && sum.get(id) !== null && g !== null ? sum.get(id) + g : g ?? sum.get(id) ?? null);
  return { foods: [...sum], spices, unknown };
}

/* ---------- own recipes ---------- */
// Own recipes are kept with amounts for 4 portions like the built-in ones; what they are made of is guessed from the foods.
const MAIN_OF = { kurprsia: 'hydina', kurstehna: 'hydina', mletemorka: 'hydina', morka: 'hydina', hovadzie: 'maso', mlete: 'maso', bravcove: 'maso', sunka: 'maso', losos: 'ryba', treska: 'ryba', tuniak: 'ryba',
  cervenasosovica: 'strukoviny', sosovica: 'strukoviny', cicer: 'strukoviny', fazula: 'strukoviny', tofu: 'strukoviny', vajcia: 'vajcia' };
const SIDE_OF = { ryza: 'ryza', cestoviny: 'cestoviny', zemiaky: 'zemiaky', bataty: 'zemiaky', gnocchi: 'zemiaky', kuskus: 'kuskus', bulgur: 'obilniny', pohanka: 'obilniny', krupy: 'obilniny', pseno: 'obilniny', polenta: 'obilniny', chlieb: 'pecivo', rozok: 'pecivo', tortilla: 'pecivo' };
const topOf = (ing, map) => { let b = '', k = 0; for (const [id, g] of ing) if (map[id]) { const v = g * FOODS.get(id).kcal; if (v > k) { k = v; b = map[id]; } } return b; };
export function ownRecipe(id, d) {
  const ing = (Array.isArray(d.ing) ? d.ing : []).map(x => [x.f, +x.g]).filter(([f, g]) => FOODS.has(f) && g > 0);
  const slots = String(d.slots || 'OV').replace(/[^RDOV]/g, '') || 'OV', big = /[OV]/.test(slots);
  return {
    id, own: true, name: String(d.name || 'Recept'), slots, ing, act: +d.act || 20, total: +d.total || +d.act || 30, keep: +d.keep === 3 ? 3 : 2,
    main: topOf(ing, MAIN_OF) || (big ? 'syr' : 'sladke'), side: topOf(ing, SIDE_OF) || 'ine',
    spice: String(d.spice || ''), steps: String(d.steps || '').split('\n').map(s => s.trim()).filter(Boolean), store: '', kid: String(d.kid || ''), text: String(d.text || ''), portions: +d.portions || 4,
  };
}
