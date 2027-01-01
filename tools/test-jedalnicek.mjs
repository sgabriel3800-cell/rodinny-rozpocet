// Checks the recipes and the logic of Jedálniček. Run: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FOODS } from '../jedalnicek/foods.js';
import { RECIPES } from '../jedalnicek/recipes.js';
import * as P from '../jedalnicek/plan.js';

const people = [
  { name: 'Žena', sex: 'f', kg: 70, cm: 168, age: 30, act: 1.4, goal: 1 },
  { name: 'Muž', sex: 'm', kg: 90, cm: 182, age: 35, act: 1.4, goal: 1 },
  { name: 'Dieťa', sex: 'd', age: '2' },
].map(p => ({ ...p, kcal: P.target(p) }));
const byId = new Map(RECIPES.map(r => [r.id, r]));
const seeded = s => () => { s = (s * 1664525 + 1013904223) % 4294967296; return s / 4294967296; };
const from = '2027-01-04', to = '2027-01-10';
const days = (a, n) => Array.from({ length: n }, (_, i) => P.addDays(a, i));
const gen = (o = {}) => P.plan({ from, to, batches: [], recipes: RECIPES, people, rnd: seeded(7), ...o });

test('foods: calories agree with protein, carbs and fat', () => {
  for (const o of FOODS.values()) {
    if (o.id === 'citron' || o.id === 'chia') continue; // mostly acids or fibre
    assert.ok(Math.abs(4 * o.p + 4 * o.c + 9 * o.f - o.kcal) <= Math.max(12, o.kcal * 0.1), o.id);
  }
});

test('recipes are complete', () => {
  assert.equal(byId.size, RECIPES.length);
  for (const r of RECIPES) {
    for (const [f, g] of r.ing) assert.ok(FOODS.has(f) && g > 0, `${r.id}: ${f}`);
    assert.ok(r.keep === 2 || r.keep === 3, r.id);
    assert.ok(r.steps.length >= 2 && r.store && r.kid && r.total >= r.act, r.id);
    const k = P.nutr(r.ing).kcal / 4, [lo, hi] = /[OV]/.test(r.slots) ? [420, 760] : r.slots === 'R' ? [380, 580] : [150, 270];
    assert.ok(k >= lo && k <= hi, `${r.id}: ${k}`);
    assert.ok(!(r.side === 'ryza' && r.keep === 3 && !/čerstvú/.test(r.store)), `${r.id}: rice must be cooked fresh`);
  }
});

test('no tuna or other canned fish', () => {
  for (const r of RECIPES) assert.ok(!/tuniak|sardin|makrel|ančovi|šprot/i.test(JSON.stringify(r)), r.id);
  assert.ok(![...FOODS.keys()].includes('tuniak'));
});

test('targets', () => {
  assert.equal(people[0].kcal, 2010); assert.equal(people[1].kcal, 2610); assert.equal(people[2].kcal, 1100);
  assert.ok(P.target({ sex: 'f', kg: 50, cm: 150, age: 60, act: 1.4, goal: 0.5 }) >= P.bmr({ sex: 'f', kg: 50, cm: 150, age: 60 }) - 5);
  assert.equal(P.target({ sex: 'f', custom: 1800 }), 1800);
});

test('every day has all meals, each cooked for 2 or 3 days, and fits the calories', () => {
  for (let s = 1; s <= 25; s++) {
    const { set } = gen({ rnd: seeded(s), tries: 20 });
    for (const b of set) { assert.ok(b.days === 2 || b.days === 3); assert.ok(byId.get(b.r).keep >= b.days); }
    for (const d of days(from, 7)) {
      const sum = [0, 0, 0], prot = [0, 0, 0];
      for (const { id } of P.SLOTS) {
        const b = P.batchAt(set, d, id); assert.ok(b, `${d} ${id}`);
        P.scale(byId.get(b.r), id, b.days, people).per.forEach((p, i) => { sum[i] += p.kcal; prot[i] += p.p; });
      }
      people.forEach((p, i) => assert.ok(Math.abs(sum[i] / p.kcal - 1) < 0.06, `${d} ${p.name} ${sum[i]}`));
      assert.ok(prot[0] >= 65 && prot[1] >= 85, `${d} protein ${prot}`);
    }
  }
});

test('the plan is varied', () => {
  let batches = [], start = from;
  for (let w = 0; w < 4; w++) {
    const { set } = P.plan({ from: start, to: P.addDays(start, 6), batches, recipes: RECIPES, people, rnd: seeded(w + 3) });
    const mains = set.filter(b => 'OV'.includes(b.slot)).map(b => byId.get(b.r));
    assert.ok(mains.some(r => r.main === 'ryba') || batches.some(b => byId.get(b.r).main === 'ryba' && P.endOf(b) > start), 'fish');
    assert.ok(mains.some(r => r.main === 'strukoviny') || batches.some(b => byId.get(b.r).main === 'strukoviny' && P.endOf(b) > start), 'legumes');
    assert.ok(mains.filter(r => r.main === 'maso').length <= 2, 'red meat');
    batches = [...batches, ...set]; start = P.addDays(start, 7);
  }
  const mains = batches.filter(b => 'OV'.includes(b.slot)).map(b => b.r);
  assert.ok(new Set(mains).size >= mains.length - 1, 'main dishes do not repeat in 4 weeks');
});

test('planning again keeps cooked and running meals', () => {
  const { set } = gen();
  const cooked = set.find(b => b.slot === 'V' && b.start > from); cooked.cooked = true;
  const again = P.plan({ from: P.addDays(from, 1), to, batches: set, recipes: RECIPES, people, rnd: seeded(99) });
  const all = [...set.filter(b => !again.del.includes(b.id) && !again.set.some(n => n.id === b.id)), ...again.set];
  assert.ok(all.includes(cooked));
  for (const { id } of P.SLOTS) for (const d of days(from, 7)) assert.equal(all.filter(b => b.slot === id && b.start <= d && d < P.endOf(b)).length, 1, `${d} ${id}`);
});

test('foods to avoid never appear', () => {
  const { set } = gen({ exclude: ['arasidove', 'orechy', 'losos', 'treska'], banned: ['gulas'] });
  for (const b of set) for (const [f] of byId.get(b.r).ing) assert.ok(!['arasidove', 'orechy', 'losos', 'treska'].includes(f));
});

test('food at home is used', () => {
  const stock = new Map([['tekvica', { g: 1500, soon: true }], ['cervenasosovica', { g: 1000 }], ['kokosmlieko', { g: 400 }], ['cibula', { g: null }]]);
  let hits = 0;
  for (let s = 1; s <= 10; s++) if (gen({ stock, rnd: seeded(s) }).set.some(b => byId.get(b.r).ing.some(([f]) => f === 'tekvica'))) hits++;
  assert.ok(hits >= 9, `pumpkin used ${hits}× of 10`);
  assert.equal(P.fromStock({ recipes: RECIPES, people, stock })[0].rec.id, 'tekvicova-sosovica');
});

test('inserting a meal makes room', () => {
  const B = (start, days, r) => ({ id: P.batchId(start, 'O'), slot: 'O', start, days, r });
  const all = [B('2027-01-04', 3, 'a'), B('2027-01-07', 3, 'b')];
  const { set, del } = P.insertBatch(all, B('2027-01-06', 2, 'x'));
  const left = new Map(all.map(b => [b.id, b])); del.forEach(d => left.delete(d)); set.forEach(b => left.set(b.id, b));
  const line = days('2027-01-04', 6).map(d => P.batchAt([...left.values()], d, 'O').r).join('');
  assert.equal(line, 'aaxxbb');
});

test('shopping: needs less what is at home, in packs', () => {
  const batches = [{ id: 'x', slot: 'V', start: from, days: 3, r: 'dal' }, { id: 'y', slot: 'O', start: from, days: 3, r: 'gulas', cooked: true }];
  const s = P.shopping({ batches, recipes: RECIPES, people, from, stock: new Map([['ryza', { g: 5000 }], ['olej', { g: null }]]) });
  const ids = s.buy.map(x => x.id);
  assert.ok(ids.includes('cervenasosovica') && !ids.includes('ryza') && !ids.includes('olej') && !ids.includes('voda') && !ids.includes('hovadzie'));
  assert.deepEqual(s.assumed, ['olej']);
  for (const x of s.buy) assert.ok(x.g >= x.need * 0.97, x.id);
});

test('reading foods from text', () => {
  const f = t => Object.fromEntries(P.parseFoods(t).foods);
  assert.deepEqual(f('2 cibule, mlieko 1 l, 500 g kuracích pŕs, 6 vajec'), { cibula: 200, mlieko: 1000, kurprsia: 500, vajcia: 330 });
  assert.deepEqual(f('mlieko vajcia kuracie prsia'), { mlieko: null, vajcia: null, kurprsia: null });
  assert.deepEqual(f('mlieko 1 l vajcia 10 ks maslo'), { mlieko: 1000, vajcia: 550, maslo: null });
  assert.deepEqual(f('pol kg mletého mäsa\n1,5 kg zemiakov\n2 konzervy cícera'), { mlete: 500, zemiaky: 1500, cicer: 480 });
  assert.deepEqual(f('kyslá smotana, smotana na varenie 200 ml, červená šošovica 20 dkg'), { kyslasmotana: null, smotana: 200, cervenasosovica: 200 });
  assert.deepEqual(f('3 PL oleja, 2 strúčiky cesnaku, 1/2 brokolice'), { olej: 36, cesnak: 10, brokolica: 200 });
  assert.deepEqual(f('krájané paradajky, paradajkový pretlak, paradajky 4 ks'), { paradajkykonz: null, pretlak: null, paradajky: 400 });
  assert.deepEqual(f('mleté morčacie 400 g, kuracie stehná 1 kg, kukuričná krupica'), { mletemorka: 400, kurstehna: 1000, polenta: null });
  assert.deepEqual(f('1 cibuľa a 2 mrkvy'), { cibula: 100, mrkva: 160 });
  const p = P.parseFoods('mletá paprika, soľ, plienky, syr 200 g');
  assert.deepEqual(p.foods, [['syr', 200]]); assert.deepEqual(p.unknown, ['plienky']); assert.equal(p.spices.length, 2);
  for (const o of FOODS.values()) { if (o.id === 'voda') continue; const g = P.parseFoods(o.name.replace(/\(.*?\)/g, '')).foods; assert.ok(g.some(([id]) => id === o.id) || /file|morcacie|hovadzie|petrzlen|bravcove|feta|polotucn/.test(P.norm(o.name)), `${o.name} → ${JSON.stringify(g)}`); }
});

test('amounts in words', () => {
  const n = s => s.replace(/\u00a0/g, ' ');
  assert.equal(n(P.amount('vajcia', 330)), '6 ks');
  assert.equal(n(P.amount('cicer', 480)), '2 konzervy (480 g)');
  assert.equal(n(P.packText('mlieko', 2000)), '2× 1 l');
  assert.equal(n(P.amount('cesnak', 25)), '5 strúčikov (25 g)');
});
