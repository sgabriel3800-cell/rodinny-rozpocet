import { configured, init, db, auth } from '../store.js';
import { FOODS, DEPTS, COMMON } from './foods.js';
import { RECIPES } from './recipes.js';
import * as P from './plan.js';

// Shown in Nastavenia; keep equal to the number in sw.js VERSION.
const BUILD = 1;

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NF = new Intl.NumberFormat('sk-SK', { maximumFractionDigits: 0 });
const n0 = v => NF.format(Math.round(v)), n10 = v => NF.format(Math.round(v / 10) * 10);
const today = () => P.ymd(new Date());
const MG = ['januára', 'februára', 'marca', 'apríla', 'mája', 'júna', 'júla', 'augusta', 'septembra', 'októbra', 'novembra', 'decembra'];
const WD = ['nedeľa', 'pondelok', 'utorok', 'streda', 'štvrtok', 'piatok', 'sobota'], WS = ['ne', 'po', 'ut', 'st', 'št', 'pi', 'so'];
const dayText = d => { const x = P.toDate(d); return `${WD[x.getDay()]} ${x.getDate()}. ${MG[x.getMonth()]}`; };
const dni = n => n === 1 ? 'deň' : n >= 2 && n <= 4 ? 'dni' : 'dní';
const KIND = { hydina: 'Hydina', maso: 'Červené mäso', ryba: 'Ryba', strukoviny: 'Strukoviny', vajcia: 'Vajcia', syr: 'Syr a zelenina', sladke: 'Sladké', slane: 'Slané', natierka: 'Nátierka', pecene: 'Pečené', mliecne: 'Mliečne', ovocne: 'Ovocie' };
const kv = m => `style="--k:var(--k-${KIND[m] ? m : 'syr'})"`;
const OK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l4.5 4.5L19 7"/></svg>';
const X = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
const PLUS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';

/* ---------- data: everything is shared by both phones ---------- */
const C = { plan: 'jedlo_plan', stock: 'jedlo_zasoby', cart: 'jedlo_kosik', own: 'jedlo_recepty' }, SET = 'jedlo_nastavenia/main';
const S = { plan: [], stock: new Map(), cart: new Map(), own: [], set: null }, got = {};
let me = null, subs = [], day = today(), last = day, wstart = day, snacks = false;
let recs = RECIPES, recBy = new Map(RECIPES.map(r => [r.id, r]));
const SID = new Set(P.SLOTS.map(s => s.id)), DAY = /^\d{4}-\d{2}-\d{2}$/;

const first = () => [
  { name: 'Žena', sex: 'f', kg: '', cm: '', age: '', act: 1.4, goal: 1 },
  { name: 'Muž', sex: 'm', kg: '', cm: '', age: '', act: 1.4, goal: 1 },
  { name: 'Dieťa', sex: 'd', age: '2' }];
const isSet = () => !!S.set && Array.isArray(S.set.people) && S.set.people.length === 3 && S.set.people.slice(0, 2).every(P.ready);
const people = () => S.set.people.map(p => ({ name: p.name, sex: p.sex, kcal: P.target(p) }));
const exclude = () => (S.set && S.set.exclude) || [], banned = () => (S.set && S.set.banned) || [];
const foodStock = () => S.stock; // other things at home have ids no recipe uses

const fail = e => { console.warn(e); toast(e && e.code === 'permission-denied' ? 'Tento účet nemá prístup k údajom' : 'Uloženie sa nepodarilo, skús to znova'); };
const put = (path, data) => db.doc(path).set(data).catch(fail);
const drop = path => db.doc(path).delete().catch(fail);
const saveSet = ch => { S.set = { exclude: [], banned: [], ...S.set, ...ch }; put(SET, S.set); render(); };

function startData() {
  stopData();
  const err = e => { console.warn(e); if (e && e.code === 'permission-denied') { $('#banner').textContent = 'Tento účet nemá prístup k údajom.'; $('#banner').hidden = false; } };
  const col = (key, fn) => subs.push(db.collection(C[key]).onSnapshot(s => { fn(s.docs); got[key] = true; render(); }, err));
  col('plan', ds => {
    S.plan = ds.map(d => ({ ...d.data(), id: d.id })).filter(b => SID.has(b.slot) && DAY.test(b.start) && b.days > 0);
  });
  col('stock', ds => { S.stock = new Map(ds.map(d => { const x = d.data(); return [d.id, { ...x, g: typeof x.g === 'number' ? x.g : null }]; }).filter(([, x]) => x.g === null || x.g > 0.5)); });
  col('cart', ds => { S.cart = new Map(ds.map(d => [d.id, d.data()])); });
  col('own', ds => {
    S.own = ds.map(d => P.ownRecipe(d.id, d.data()));
    recs = [...S.own, ...RECIPES]; recBy = new Map(recs.map(r => [r.id, r]));
  });
  subs.push(db.doc(SET).onSnapshot(s => {
    S.set = s.exists ? s.data() : null;
    // A missing document may only mean that the phone is offline and has not read it yet.
    if (s.exists || !s.metadata || !s.metadata.fromCache) got.set = true;
    if (got.set && !isSet() && location.hash !== '#nastavenia') location.hash = '#nastavenia';
    fillPeople(); render();
  }, err));
}
function stopData() { subs.forEach(f => f()); subs = []; for (const k of Object.keys(got)) delete got[k]; }

// Writes changes of the plan in one step; returns a function that takes them back.
const clean = b => { const { id, ...d } = b; for (const k of Object.keys(d)) if (d[k] === undefined) delete d[k]; return d; };
function writePlan({ set = [], del = [] }) {
  const ids = new Set([...set.map(b => b.id), ...del]), old = S.plan.filter(b => ids.has(b.id)), at = Date.now();
  const ops = (s, d) => [...d.map(id => ['del', `${C.plan}/${id}`]), ...s.map(b => ['set', `${C.plan}/${b.id}`, { ...clean(b), at }])];
  const go = (s, d) => {
    const gone = new Set([...d, ...s.map(b => b.id)]);
    S.plan = [...S.plan.filter(b => !gone.has(b.id)), ...s]; render();
    db.batch(ops(s, d)).catch(fail);
  };
  const dd = del.filter(id => !set.some(b => b.id === id));
  go(set, dd);
  return () => go(old, [...ids].filter(id => !old.some(b => b.id === id)));
}

/* ---------- small parts ---------- */
let tt, tAt = 0;
function toast(text, btn, fn) {
  clearTimeout(tt); tAt = Date.now(); $('#ttext').textContent = text; const b = $('#tbtn');
  b.hidden = !btn; b.textContent = btn || ''; b.onclick = () => { $('#toast').hidden = true; fn(); };
  $('#toast').hidden = false; tt = setTimeout(() => { $('#toast').hidden = true; }, btn ? 7000 : 3500);
}
const dots = (b, d) => { const k = P.diffDays(b.start, d); return `<span class="dots" aria-hidden="true">${Array.from({ length: b.days }, (_, i) => `<i class="${i <= k ? 'on' : ''}"></i>`).join('')}</span>`; };
const perLine = sc => sc.per.map(p => `${esc(p.name)} ${n10(p.kcal)}`).join(' · ') + ' kcal';
const scaleOf = b => P.scale(recBy.get(b.r), b.slot, b.days, people());
const minutes = r => r.total > r.act ? `${r.act} min práce, spolu ${r.total} min` : `${r.total} min`;
const foodName = id => { const o = FOODS.get(id), s = S.stock.get(id); return o ? o.name : (s && s.name) || id; };
const listText = (ids, max = 4) => { const n = ids.map(foodName).map(s => s.replace(/ \(.*/, '')).map((s, i) => i ? s.toLowerCase() : s); return n.length > max + 1 ? `${n.slice(0, max).join(', ')} a ďalšie ${n.length - max}` : n.join(', '); };
const needSetup = () => `<div class="empty"><b>Najprv doplňte výšku, váhu a vek</b><p>Podľa nich vyrátam, koľko má kto zjesť.</p><a class="lnk" href="#nastavenia">Otvoriť nastavenia</a></div>`;
const loading = () => '<p class="mute" style="padding:24px 0">Načítavam…</p>';

/* ---------- Dnes ---------- */
function renderDay() {
  $('#dlabel').textContent = (day === today() ? 'Dnes, ' : day === P.addDays(today(), 1) ? 'Zajtra, ' : '') + dayText(day);
  $('#dnow').hidden = day === today();
  const box = $('#day'), pl = $('#plates');
  if (!isSet()) { pl.innerHTML = ''; box.innerHTML = got.set ? needSetup() : loading(); return; }
  const pp = people(), meals = P.SLOTS.map(s => ({ s, b: P.batchAt(S.plan, day, s.id) })).filter(x => !x.b || recBy.has(x.b.r));
  const sum = pp.map(() => 0), prot = pp.map(() => 0); let any = false;
  for (const m of meals) if (m.b) { any = true; m.sc = scaleOf(m.b); m.sc.per.forEach((p, i) => { sum[i] += p.kcal; prot[i] += p.p; }); }
  const top = Math.max(...pp.map(p => p.kcal));
  pl.innerHTML = pp.map((p, i) => `<div><div class="plate" style="--w:${Math.round(Math.max(74, 122 * Math.sqrt(p.kcal / top)))}px"><b>${any ? n10(sum[i]) : n10(p.kcal)}</b><small>kcal</small></div>
    <span>${esc(p.name)}</span><em>${any ? `z ${n10(p.kcal)}, ${n0(prot[i])} g bielkovín`.replace(', ', '<br>') : 'denný cieľ'}</em></div>`).join('');
  if (!got.plan) { box.innerHTML = loading(); return; }
  if (!any) {
    box.innerHTML = `<div class="empty"><b>Na tento deň ešte nie je jedálniček</b><p>Navrhnem raňajky, obed, večeru aj desiaty. Každé jedlo sa varí raz na 2 až 3 dni.</p><button class="pri" data-act="gen">Navrhnúť jedálniček</button></div>`;
    return;
  }
  const t = today(), late = day === t ? S.plan.filter(b => !b.cooked && b.start < t && b.start >= P.addDays(t, -5) && recBy.has(b.r)) : [];
  const eve = day === t ? S.plan.find(b => b.slot === 'R' && b.start === P.addDays(t, 1) && !b.cooked && recBy.has(b.r)) : null;
  box.innerHTML = (late.length ? `<div class="note"><p><b>Uvarili ste to?</b> ${late.map(b => esc(recBy.get(b.r).name)).join(', ')}</p><div class="drow"><button class="sec" data-act="lateno">Nevarili sme</button><button class="pri sm" data-act="lateyes">Áno, uvarené</button></div></div>` : '') +
    `<ul class="meals">${meals.map(({ s, b, sc }) => {
      if (!b) return `<li class="meal"><button class="mopen" data-act="fill" data-slot="${s.id}" data-day="${day}"><span class="mslot">${s.name}</span><b class="mute">Vybrať jedlo</b></button></li>`;
      const r = recBy.get(b.r), k = P.diffDays(b.start, day), now = k === 0;
      const st = now ? (b.cooked ? `Hotové na ${b.days} ${dni(b.days)}` : `${r.total > 15 ? 'Variť' : 'Pripraviť'} na ${b.days} ${dni(b.days)}`) : `${k + 1}. deň z ${b.days}, stačí ${r.side === 'pecivo' || 'DL'.includes(s.id) ? 'vybrať z chladničky' : 'zohriať'}`;
      return `<li class="meal"><button class="mopen" data-act="open" data-id="${b.id}"><span class="mslot">${s.name}</span><b>${esc(r.name)}</b><span class="mst ${now && !b.cooked ? 'now' : ''}">${dots(b, day)}${st}</span><span class="mk">${perLine(sc)}</span></button>
        ${now && day <= t ? `<button class="cook ${b.cooked ? 'on' : ''}" data-act="cook" data-id="${b.id}" aria-pressed="${!!b.cooked}">${b.cooked ? OK + 'Hotovo' : 'Hotovo'}</button>` : ''}</li>`;
    }).join('')}</ul>` +
    (eve ? `<div class="note"><p><b>Dnes večer priprav raňajky na zajtra:</b> ${esc(recBy.get(eve.r).name)}</p><button class="lnk" data-act="open" data-id="${eve.id}">Otvoriť recept</button></div>` : '');
}

// Cooked: what was used disappears from the food at home; taking it back returns it.
function cook(b, on) {
  const r = recBy.get(b.r); if (!r || !isSet()) return;
  const nb = { ...b, cooked: on };
  if (on) {
    nb.used = {};
    for (const [id, g] of scaleOf(b).ing) { const s = S.stock.get(id); if (s && s.g > 0) nb.used[id] = Math.round(Math.min(g, s.g)); }
    for (const [id, g] of Object.entries(nb.used)) moveStock(id, -g);
  } else { for (const [id, g] of Object.entries(b.used || {})) moveStock(id, g); delete nb.used; }
  writePlan({ set: [nb] });
}
// Added on the server, so two phones changing the same food both count.
function moveStock(id, g) {
  const s = S.stock.get(id);
  if (s && s.g === null) return;
  if (s) { s.g += g; db.doc(`${C.stock}/${id}`).bump('g', g, g > 0 ? { at: Date.now() } : undefined).catch(fail); if (s.g <= 0.5) S.stock.delete(id); }
  else if (g > 0) { const x = { g, at: Date.now() }; S.stock.set(id, x); put(`${C.stock}/${id}`, x); }
}

/* ---------- Plán ---------- */
function renderPlan() {
  const end = P.addDays(wstart, 6), a = P.toDate(wstart), z = P.toDate(end);
  $('#wlabel').textContent = `${a.getDate()}. ${a.getMonth() === z.getMonth() ? '' : MG[a.getMonth()] + ' '}– ${z.getDate()}. ${MG[z.getMonth()]}`;
  if (!isSet()) { $('#week').innerHTML = ''; $('#legend').innerHTML = got.set ? needSetup() : ''; return; }
  const cols = P.SLOTS.filter(s => snacks === 'DL'.includes(s.id)), kinds = new Set();
  let h = '<span></span>' + cols.map(s => `<span class="wh">${s.name}</span>`).join('');
  for (let i = 0; i < 7; i++) {
    const d = P.addDays(wstart, i), x = P.toDate(d);
    h += `<button class="wd ${d === today() ? 'now' : ''}" style="grid-area:${i + 2}/1" data-act="goday" data-day="${d}" aria-label="${dayText(d)}">${WS[x.getDay()]}<b>${x.getDate()}</b></button>`;
    cols.forEach((s, c) => {
      const b = P.batchAt(S.plan, d, s.id), r = b && recBy.get(b.r);
      if (!r) { h += `<button class="bt add" style="grid-area:${i + 2}/${c + 2}" data-act="fill" data-slot="${s.id}" data-day="${d}" aria-label="Vybrať: ${s.name}, ${dayText(d)}">+</button>`; return; }
      if (b.start !== d && i > 0) return; // continues from the day above
      const n = Math.min(P.diffDays(d, P.endOf(b)), 7 - i);
      kinds.add(r.main);
      h += `<button class="bt" style="grid-area:${i + 2}/${c + 2}/span ${n};--k:var(--k-${r.main})" data-act="open" data-id="${b.id}"><span>${esc(r.name)}</span>${b.cooked ? `<span class="ok" aria-label="Uvarené">${OK.replace('<svg', '<svg class="ok"')}</span>` : ''}</button>`;
    });
  }
  $('#week').style.setProperty('--n', cols.length); $('#week').innerHTML = h;
  $('#legend').innerHTML = [...kinds].map(k => `<span><i ${kv(k)}></i>${KIND[k] || ''}</span>`).join('');
}
function askPlan() {
  if (!isSet()) { location.hash = '#nastavenia'; return; }
  genNote(); $('#gdlg').showModal();
}
function genRange() {
  const from = P.addDays(today(), $('#gf1').checked ? 1 : 0);
  return { from, to: P.addDays(from, ($('#gn14').checked ? 14 : 7) - 1) };
}
function genNote() {
  const { from, to } = genRange(), n = S.plan.filter(b => !b.cooked && b.start >= from && b.start <= to).length;
  $('#gnote').textContent = [n ? 'Jedlá, ktoré ešte nie sú uvarené, sa v týchto dňoch nahradia novými.' : 'Každé jedlo sa varí raz a vydrží 2 až 3 dni.',
    S.stock.size ? 'Prednostne použijem to, čo máte doma.' : ''].filter(Boolean).join(' ');
}
$('#gform').addEventListener('change', genNote);
$('#gform').addEventListener('submit', e => {
  e.preventDefault(); $('#gdlg').close();
  const { from, to } = genRange();
  const res = P.plan({ from, to, batches: S.plan, recipes: recs, people: people(), stock: foodStock(), exclude: exclude(), banned: banned() });
  if (!res.set.length) { toast('V týchto dňoch už je všetko naplánované alebo uvarené'); return; }
  const old = P.addDays(today(), -60);
  const undo = writePlan({ set: res.set, del: [...res.del, ...S.plan.filter(b => b.start < old).map(b => b.id)] });
  wstart = from === P.addDays(today(), 1) && P.SLOTS.some(s => P.batchAt(S.plan, today(), s.id)) ? today() : from;
  location.hash = '#plan'; render(); scrollTo(0, 0);
  toast('Jedálniček je pripravený', 'Vrátiť', undo);
});

/* ---------- recipe ---------- */
let cur = null, lock = null; // cur: { rid, bid, slot, days, one }
function openRecipe(x) {
  if (!isSet()) { location.hash = '#nastavenia'; return; }
  cur = { one: false, ...x }; renderRecipe();
  if (!$('#rdlg').open) $('#rdlg').showModal();
  $('#rdlg').scrollTop = 0;
  if (navigator.wakeLock) navigator.wakeLock.request('screen').then(l => { lock = l; if (!$('#rdlg').open) l.release(); }).catch(() => {}); // the screen stays on while cooking
}
$('#rdlg').addEventListener('close', () => { cur = null; if (lock) { lock.release().catch(() => {}); lock = null; } });
function renderRecipe() {
  if (!cur) return;
  const b = cur.bid && S.plan.find(x => x.id === cur.bid), r = recBy.get(b ? b.r : cur.rid);
  if (!r || (cur.bid && !b)) { if ($('#rdlg').open) $('#rdlg').close(); return; }
  const slot = b ? b.slot : cur.slot || r.slots[0], days = b ? b.days : cur.days || 2, sc = P.scale(r, slot, days, people());
  const ing = cur.one ? sc.ing.map(([id, g]) => [id, P.roundG(id, g / days)]) : sc.ing, cv = P.cover(ing, foodStock()), miss = new Set(cv.missing.map(x => x[0]));
  const rice = sc.ing.find(([id]) => id === 'ryza');
  $('#rbody').innerHTML = `<div class="shead"><h2 id="rname">${esc(r.name)}</h2><button class="x" data-act="close" aria-label="Zavrieť">${X}</button></div>
    <p class="meta">${minutes(r)}, vydrží ${r.keep} dni${b ? `<br>${P.slotOf(slot).name}, ${dayText(b.start)}${b.days > 1 ? ` a ešte ${b.days - 1} ${dni(b.days - 1)}` : ''}` : ''}</p>
    <table class="port"><thead><tr><th>Porcia na deň</th><th>kcal</th><th>bielk.</th><th>váha</th><th>podiel</th></tr></thead><tbody>${sc.per.map(p => `<tr><th scope="row">${esc(p.name)}</th><td>${n10(p.kcal)}</td><td>${n0(p.p)} g</td><td>asi ${n10(p.g)} g</td><td>${n0(p.share * 100)} %</td></tr>`).join('')}</tbody></table>
    <h3 class="sub">Suroviny</h3>
    <div class="seg" role="radiogroup" aria-label="Množstvo surovín"><input type="radio" name="one" id="one0" ${cur.one ? '' : 'checked'}><label for="one0">Na ${days} ${dni(days)}</label><input type="radio" name="one" id="one1" ${cur.one ? 'checked' : ''}><label for="one1">Na 1 deň</label></div>
    <ul class="ings">${ing.map(([id, g]) => `<li>${S.stock.size ? OK.replace('<svg', `<svg class="${id === 'voda' || miss.has(id) ? 'no' : ''}"`) : ''}<span class="t">${esc(foodName(id))}</span><span class="v">${P.amount(id, g)}</span></li>`).join('')}</ul>
    ${r.spice ? `<p class="mute" style="padding-top:10px">Na dochutenie: ${esc(r.spice)}</p>` : ''}
    ${S.stock.size ? '<p class="hint" style="padding-top:6px">Fajka znamená, že je toho doma dosť.</p>' : ''}
    ${rice && r.keep === 3 && days > 1 && !cur.one ? `<p class="hint" style="padding-top:6px">Ryžu var každý deň čerstvú, na jeden deň ${P.weight(P.roundG('ryza', rice[1] / days))} suchej.</p>` : ''}
    ${r.steps.length ? `<h3 class="sub">Postup</h3><ol class="stepl">${r.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>` : ''}
    <div class="kid"><b>Pre dieťa</b>${esc(r.kid || 'Porciu odober pred solením a nakrájaj nadrobno. Celé orechy a iné tvrdé alebo okrúhle kúsky vynechaj.')}</div>
    <h3 class="sub">Uskladnenie</h3><p>${esc(r.store || `V uzavretej nádobe v chladničke ${r.keep} dni.`)}</p>
    <div class="ract">${b ? `<button class="pri" data-act="cook" data-id="${b.id}">${b.cooked ? 'Zrušiť „hotovo“ a vrátiť suroviny' : 'Hotovo, odrátať suroviny zo zásob'}</button>
      ${b.cooked ? '' : `<button class="sec" data-act="swap" data-id="${b.id}">Vymeniť za iné jedlo</button><button class="lnk" data-act="unplan" data-id="${b.id}">Vynechať z plánu</button>`}`
      : `<button class="pri" data-act="place" data-r="${r.id}">Zaradiť do plánu</button>`}
      ${r.own ? `<button class="lnk" data-act="own" data-r="${r.id}">Upraviť recept</button>` : ''}
      <button class="lnk" data-act="ban" data-r="${r.id}">${banned().includes(r.id) ? 'Znova navrhovať' : 'Tento recept nenavrhovať'}</button></div>`;
}
$('#rbody').addEventListener('change', e => { if (e.target.name === 'one') { cur.one = e.target.id === 'one1'; const y = $('#rdlg').scrollTop; renderRecipe(); $('#rdlg').scrollTop = y; } });

/* ---------- choosing another meal ---------- */
let sw = null; // the batch whose recipe is being chosen
function openSwap(b, title) {
  sw = { b, list: P.others(b, { batches: S.plan, recipes: recs, people: people(), stock: foodStock(), exclude: exclude(), banned: banned() }) };
  $('#sname').textContent = title; $('#sq').value = ''; renderSwap(); $('#sdlg').showModal(); $('#sdlg').scrollTop = 0;
}
function missText(cv) { return !S.stock.size ? '' : cv.missing.length ? `chýba ${listText(cv.missing.map(x => x[0]), 3).toLowerCase()}` : 'všetko je doma'; }
function renderSwap() {
  const q = P.norm($('#sq').value.trim()), l = sw.list.filter(x => !q || P.norm(x.rec.name).includes(q) || x.rec.ing.some(([id]) => P.norm(foodName(id)).includes(q)));
  $('#slist').innerHTML = l.length ? `<ul class="rows">${l.slice(0, q ? 60 : 12).map(x => `<li><button class="row" data-act="pick" data-r="${x.rec.id}"><span class="sw2" ${kv(x.rec.main)}></span><span class="t">${esc(x.rec.name)}<small>${[KIND[x.rec.main], `${x.rec.total} min`, missText(x.cover)].filter(Boolean).join(', ')}</small></span></button></li>`).join('')}</ul>` : '<p class="mute" style="padding:16px 0">Nič také tu nie je.</p>';
}
$('#sq').addEventListener('input', renderSwap);
function fillSlot(slot, d) {
  if (!isSet()) { location.hash = '#nastavenia'; return; }
  const free = P.batchAt(S.plan, P.addDays(d, 1), slot) ? 1 : 2;
  openSwap({ id: P.batchId(d, slot), slot, start: d, days: free, r: '', cooked: false }, `${P.slotOf(slot).name}, ${dayText(d)}`);
}

/* ---------- placing a recipe into the plan ---------- */
let pl = null;
function openPlace(r) {
  pl = r; $('#arec').textContent = r.name;
  $('#aday').innerHTML = Array.from({ length: 14 }, (_, i) => { const d = P.addDays(today(), i); return `<option value="${d}">${i === 0 ? 'dnes, ' : i === 1 ? 'zajtra, ' : ''}${dayText(d)}</option>`; }).join('');
  $('#aslot').innerHTML = P.SLOTS.filter(s => P.fits(r, s.id)).map(s => `<option value="${s.id}">${s.name}</option>`).join('');
  $('#adays').innerHTML = [2, 3, 1].filter(n => n <= r.keep).map(n => `<option value="${n}">${n} ${dni(n)}</option>`).join('');
  placeNote(); $('#adlg').showModal();
}
function placeBatch() { const start = $('#aday').value, slot = $('#aslot').value; return { id: P.batchId(start, slot), slot, start, days: +$('#adays').value, r: pl.id, cooked: false }; }
function placeNote() {
  const nb = placeBatch(), hit = S.plan.filter(b => b.slot === nb.slot && b.start < P.endOf(nb) && P.endOf(b) > nb.start && recBy.has(b.r));
  $('#anote').textContent = hit.length ? `V tých dňoch nahradí: ${hit.map(b => recBy.get(b.r).name).join(', ')}.` : '';
}
$('#aform').addEventListener('change', placeNote);
$('#aform').addEventListener('submit', e => {
  e.preventDefault(); const nb = placeBatch(), undo = writePlan(P.insertBatch(S.plan, nb));
  $('#adlg').close(); if ($('#rdlg').open) $('#rdlg').close();
  day = nb.start; location.hash = '#dnes'; render(); scrollTo(0, 0); toast('Zaradené do plánu', 'Vrátiť', undo);
});

/* ---------- Zásoby ---------- */
let zk = 'OV', zmore = false, zed = null;
const isFood = id => FOODS.has(id);
function renderStock() {
  $('#zquick').className = 'chipsb scroll';
  $('#zquick').innerHTML = COMMON.filter(id => !S.stock.has(id)).map(id => `<button data-act="zquick" data-id="${id}">${PLUS}${esc(FOODS.get(id).name)}</button>`).join('');
  const items = [...S.stock].filter(([, s]) => s.g === null || s.g > 0.5), known = items.filter(([id]) => isFood(id));
  let h = '';
  if (known.length && isSet()) {
    const all = P.fromStock({ recipes: recs, people: people(), stock: foodStock(), exclude: exclude(), banned: banned() }).filter(x => [...zk].some(k => x.rec.slots.includes(k)));
    const l = all.slice(0, zmore ? 20 : 5);
    h = `<h2 class="sub">Čo z toho uvariť</h2><div class="seg seg3" role="radiogroup" aria-label="Druh jedla">${[['OV', 'Hlavné'], ['R', 'Raňajky'], ['D', 'Desiata']].map(([v, t]) => `<input type="radio" name="zk" id="zk${v}" value="${v}" ${zk === v ? 'checked' : ''}><label for="zk${v}">${t}</label>`).join('')}</div>
      ${l.length ? `<ul class="rows">${l.map(x => `<li><button class="row" data-act="rec" data-r="${x.rec.id}"><span class="sw2" ${kv(x.rec.main)}></span><span class="t">${esc(x.rec.name)}<small>${x.missing.length ? `Dokúpiť: ${listText(x.missing.map(m => m[0])).toLowerCase()}` : 'Všetko je doma'}</small></span><span class="v">${n0(x.part * 100)} %</span></button></li>`).join('')}</ul>${all.length > 5 && !zmore ? '<button class="lnk" data-act="zmore">Ukázať ďalšie</button>' : ''}`
        : '<p class="mute" style="padding:14px 0">Z týchto potravín zatiaľ nič nevychádza, pridaj ešte niečo.</p>'}`;
  }
  $('#zcook').innerHTML = h;
  const li = ([id, s]) => {
    const old = s.at ? P.diffDays(P.ymd(new Date(s.at)), today()) : 0, o = FOODS.get(id), fresh = o && ['zel', 'mas', 'mli', 'pec'].includes(o.dept);
    return `<li><button class="row" data-act="zed" data-id="${id}"><span class="t">${esc(foodName(id))}${s.soon ? ' <span class="tag">minúť</span>' : ''}${fresh && old > 6 ? `<small>pridané pred ${old} ${old === 1 ? 'dňom' : 'dňami'}, ešte to máme?</small>` : ''}</span><span class="v ${s.g === null ? 'mute' : ''}">${!o ? '' : s.g === null ? 'dosť' : P.amount(id, s.g)}</span></button></li>`;
  };
  const byName = (a, b) => foodName(a[0]).localeCompare(foodName(b[0]), 'sk');
  const groups = [...DEPTS.map(([d, n]) => [n, known.filter(([id]) => FOODS.get(id).dept === d)]), ['Ostatné', items.filter(([id]) => !isFood(id))]].filter(g => g[1].length);
  $('#zlist').innerHTML = !got.stock ? loading() : groups.length ? groups.map(([n, l]) => `<h2 class="sub">${n}</h2><ul class="rows">${l.sort(byName).map(li).join('')}</ul>`).join('')
    : '<p class="mute" style="padding:18px 0">Zatiaľ tu nič nie je. Zapíš, čo je v chladničke a v komore, a ukážem, čo sa z toho dá uvariť.</p>';
}
$('#zcook').addEventListener('change', e => { if (e.target.name === 'zk') { zk = e.target.value; zmore = false; renderStock(); } });
function addStock(id, g) {
  const s = S.stock.get(id);
  if (s && s.g !== null && g !== null) moveStock(id, g);
  else { const x = { ...s, g, at: Date.now() }; S.stock.set(id, x); put(`${C.stock}/${id}`, x); }
}
$('#zadd').addEventListener('submit', e => {
  e.preventDefault();
  const t = $('#ztext').value.trim(); if (!t) { $('#ztext').focus(); return; }
  const p = P.parseFoods(t);
  for (const [id, g] of p.foods) addStock(id, g === null ? null : Math.round(g));
  for (const u of p.unknown) { const id = 'x_' + Math.random().toString(36).slice(2, 10), x = { name: u.slice(0, 60), g: null, at: Date.now() }; S.stock.set(id, x); put(`${C.stock}/${id}`, x); }
  $('#ztext').value = ''; $('#ztext').blur(); renderStock();
  const n = p.foods.length;
  toast([n ? `Pridané: ${listText(p.foods.map(f => f[0]), 3)}` : '', p.unknown.length ? `Recepty nepoznajú: ${p.unknown.join(', ')}` : '', !n && !p.unknown.length ? 'Korenie netreba zapisovať, rátam s tým, že ho máte' : ''].filter(Boolean).join('. '));
});
$('#ztext').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey && !matchMedia('(pointer:coarse)').matches) { e.preventDefault(); $('#zadd').requestSubmit(); } });
function openStock(id) {
  const s = S.stock.get(id); if (!s) return;
  zed = id; $('#zname').textContent = foodName(id); $('#zg').value = s.g === null ? '' : P.amount(id, s.g).replace(/ \(.*/, '');
  $('#zg').closest('.field').hidden = !isFood(id); $('#zsoon').checked = !!s.soon; $('#zsoon').closest('label').hidden = !isFood(id); $('#zdlg').showModal();
}
$('#zform').addEventListener('submit', e => {
  e.preventDefault(); const s = S.stock.get(zed), t = $('#zg').value.trim(), g = t && isFood(zed) ? P.readAmount(zed, t) : null;
  if (t && isFood(zed) && g === null) { toast('Napíš množstvo, napríklad 500 g'); return; }
  const same = s && t && s.g !== null && t === P.amount(zed, s.g).replace(/ \(.*/, '');
  const x = { ...s, g: same ? s.g : g, soon: $('#zsoon').checked, at: Date.now() };
  S.stock.set(zed, x); put(`${C.stock}/${zed}`, x); $('#zdlg').close(); render();
});
$('#zdel').onclick = () => {
  const id = zed, s = S.stock.get(id); S.stock.delete(id); drop(`${C.stock}/${id}`); $('#zdlg').close(); render();
  toast(`Odstránené: ${s && s.name ? s.name : foodName(id)}`, 'Vrátiť', () => { S.stock.set(id, s); put(`${C.stock}/${id}`, s); render(); });
};

/* ---------- Nákup ---------- */
let buyNow = new Map();
const freshCart = x => x && Date.now() - (x.at || 0) < 3 * 864e5;
function renderShop() {
  const box = $('#nlist');
  if (!isSet()) { box.innerHTML = got.set ? needSetup() : loading(); return; }
  if (!got.plan || !got.stock || !got.cart) { box.innerHTML = loading(); return; }
  const t = today(), sh = P.shopping({ batches: S.plan, recipes: recs, people: people(), stock: foodStock(), from: t, to: $('#nk3').checked ? P.addDays(t, 2) : '' });
  buyNow = new Map(sh.buy.map(x => [x.id, x.g]));
  const own = [...S.cart].filter(([, x]) => x.name && !x.done).sort((a, b) => (a[1].at || 0) - (b[1].at || 0));
  const done = [...S.cart].filter(([id, x]) => x.name ? x.done : isFood(id) && x.g > 0 && freshCart(x));
  const row = (act, id, name, v, small, on) => `<li><button class="row ${on ? 'on' : ''}" role="checkbox" aria-checked="${!!on}" data-act="${act}" data-id="${id}"><span class="ck">${OK}</span><span class="t">${esc(name)}${small ? `<small>${esc(small)}</small>` : ''}</span><span class="v">${v}</span></button></li>`;
  const use = u => u.length > 1 ? `${u[0]} a ešte ${u.length - 1} ${u.length === 2 ? 'jedlo' : u.length < 6 ? 'jedlá' : 'jedál'}` : u[0];
  let h = DEPTS.map(([d, n]) => {
    const l = sh.buy.filter(x => FOODS.get(x.id).dept === d).sort((a, b) => foodName(a.id).localeCompare(foodName(b.id), 'sk'));
    return l.length ? `<h2 class="sub">${n}</h2><ul class="rows">${l.map(x => row('buy', x.id, foodName(x.id), P.packText(x.id, x.g), use(x.use))).join('')}</ul>` : '';
  }).join('');
  if (own.length) h += `<h2 class="sub">Ostatné</h2><ul class="rows">${own.map(([id, x]) => row('xbuy', id, x.name, '', '')).join('')}</ul>`;
  if (!sh.buy.length) h = `<div class="empty"><b>${S.plan.some(b => !b.cooked && b.start >= t) ? 'Na tieto jedlá máte všetko doma' : 'Zatiaľ nie je čo nakúpiť'}</b>${S.plan.some(b => !b.cooked && b.start >= t) ? '' : '<p>Nákup sa vytvorí sám z jedálnička.</p><button class="pri" data-act="gen">Navrhnúť jedálniček</button>'}</div>` + h;
  if (sh.assumed.length) h += `<details><summary>Rátam, že toho máte dosť (${sh.assumed.length})</summary><p>${esc(listText(sh.assumed, 99))}</p></details>`;
  if (sh.spice.length) h += `<details><summary>Korenie a dochutenie</summary><p>Skontroluj, či máte: ${esc(sh.spice.join(', '))}.</p></details>`;
  if (done.length) h += `<h2 class="sub">Kúpené</h2><ul class="rows">${done.map(([id, x]) => row(x.name ? 'xback' : 'back', id, x.name || foodName(id), x.name ? '' : P.packText(id, x.g), '', true)).join('')}</ul><button class="lnk" data-act="sweep">Vyčistiť kúpené</button>`;
  const open = [...box.querySelectorAll('details')].map(d => d.open && d.querySelector('summary').textContent.slice(0, 6));
  box.innerHTML = h;
  for (const d of box.querySelectorAll('details')) if (open.includes(d.querySelector('summary').textContent.slice(0, 6))) d.open = true;
}
// Bought food goes straight to the food at home.
function buy(id) {
  const g = buyNow.get(id); if (!g) return;
  moveStock(id, g);
  const x = S.cart.get(id), at = Date.now();
  if (freshCart(x) && x.g > 0) { x.g += g; db.doc(`${C.cart}/${id}`).bump('g', g, { at }).catch(fail); } else { S.cart.set(id, { g, at }); put(`${C.cart}/${id}`, { g, at }); }
  render();
}
function unbuy(id) { const x = S.cart.get(id); if (!x) return; moveStock(id, -x.g); S.cart.delete(id); drop(`${C.cart}/${id}`); render(); }
$('#nadd').addEventListener('submit', e => {
  e.preventDefault(); const t = $('#ntext').value.trim(); if (!t) return;
  const id = 'x_' + Math.random().toString(36).slice(2, 10), x = { name: t, done: false, at: Date.now() };
  S.cart.set(id, x); put(`${C.cart}/${id}`, x); $('#ntext').value = ''; render();
});

/* ---------- Recepty ---------- */
function renderRecipes() {
  const k = $('input[name=rk]:checked').value, q = P.norm($('#rq').value.trim());
  const l = recs.filter(r => q ? P.norm(r.name).includes(q) || r.ing.some(([id]) => P.norm(FOODS.get(id).name).includes(q)) : [...k].some(s => r.slots.includes(s)))
    .sort((a, b) => !!b.own - !!a.own || a.name.localeCompare(b.name, 'sk'));
  $('#rlist').innerHTML = l.length ? `<ul class="rows">${l.map(r => `<li><button class="row" data-act="rec" data-r="${r.id}"><span class="sw2" ${kv(r.main)}></span><span class="t">${esc(r.name)}<small>${[r.own ? 'váš recept' : '', minutes(r), `vydrží ${r.keep} dni`, banned().includes(r.id) ? 'nenavrhuje sa' : ''].filter(Boolean).join(', ')}</small></span></button></li>`).join('')}</ul>` : '<p class="mute" style="padding:18px 0">Taký recept tu nie je. Môžeš si ho pridať ako vlastný.</p>';
}
$('#rq').addEventListener('input', renderRecipes);

let oid = null;
function openOwn(r) {
  oid = r ? r.id : null; $('#oform').reset(); $('#oname').textContent = r ? 'Upraviť recept' : 'Vlastný recept'; $('#odel').hidden = !r;
  for (const s of 'RDOV') $(`#os${s}`).checked = r ? r.slots.includes(s) : 'OV'.includes(s);
  if (r) { $('#ot').value = r.name; $('#op').value = r.portions; $('#om').value = r.total; $('#ok').value = r.keep; $('#oi').value = r.text; $('#os').value = r.steps.join('\n'); }
  ownPreview(); $('#odlg').showModal(); $('#odlg').scrollTop = 0;
}
function readOwn() { const p = P.parseFoods($('#oi').value), n = Math.max(1, +$('#op').value || 4); return { ...p, n, good: p.foods.filter(f => f[1] > 0), bare: p.foods.filter(f => !(f[1] > 0)).map(f => f[0]) }; }
function ownPreview() {
  const o = readOwn(), t = P.nutr(o.good);
  $('#oprev').innerHTML = o.good.length || o.unknown.length || o.bare.length ? `${o.good.length ? `<p><b>1 porcia má asi ${n10(t.kcal / o.n)} kcal a ${n0(t.p / o.n)} g bielkovín.</b></p><p>${o.good.map(([id, g]) => `${esc(FOODS.get(id).name)} ${P.amount(id, g)}`).join(', ')}</p>` : ''}
    ${o.bare.length ? `<p class="bad">Doplň množstvo: ${esc(listText(o.bare, 99))}</p>` : ''}${o.unknown.length ? `<p class="bad">Nepoznám, do kalórií sa neráta: ${esc(o.unknown.join(', '))}</p>` : ''}` : '';
}
$('#oi').addEventListener('input', ownPreview); $('#op').addEventListener('input', ownPreview);
$('#oform').addEventListener('submit', e => {
  e.preventDefault(); const o = readOwn(), slots = [...'RDOV'].filter(s => $(`#os${s}`).checked).join('');
  if (!slots) { toast('Vyber, na čo sa recept hodí'); return; }
  if (!o.good.length || P.nutr(o.good).kcal < 50) { toast('Zapíš aspoň hlavné suroviny aj s množstvom'); $('#oi').focus(); return; }
  const min = +$('#om').value || 30, id = oid || 'v_' + Math.random().toString(36).slice(2, 10);
  const d = { name: $('#ot').value.trim(), slots, keep: +$('#ok').value, act: Math.min(min, 30), total: min, portions: o.n, text: $('#oi').value.trim(), steps: $('#os').value.trim(),
    ing: o.good.map(([f, g]) => ({ f, g: Math.round(g * 40 / o.n) / 10 })), spice: [...o.spices, ...o.unknown].join(', '), at: Date.now() };
  put(`${C.own}/${id}`, d); $('#odlg').close(); if ($('#rdlg').open) $('#rdlg').close();
  location.hash = '#recepty'; toast('Recept je uložený');
});
$('#odel').onclick = () => {
  const r = recBy.get(oid), id = oid; if (!r) return;
  const d = { name: r.name, slots: r.slots, keep: r.keep, act: r.act, total: r.total, portions: r.portions, text: r.text, steps: r.steps.join('\n'), ing: r.ing.map(([f, g]) => ({ f, g })), spice: r.spice, at: Date.now() };
  drop(`${C.own}/${id}`); $('#odlg').close(); if ($('#rdlg').open) $('#rdlg').close();
  toast('Recept je zmazaný', 'Vrátiť', () => put(`${C.own}/${id}`, d));
};

/* ---------- Nastavenia ---------- */
function fillPeople() {
  if ($('#pform').contains(document.activeElement) && /^(INPUT|SELECT)$/.test(document.activeElement.tagName)) return; // someone is typing
  const pp = S.set && Array.isArray(S.set.people) && S.set.people.length === 3 ? S.set.people : first();
  const opt = (l, v) => l.map(([x, t]) => `<option value="${x}" ${String(x) === String(v) ? 'selected' : ''}>${t}</option>`).join('');
  const num = (i, k, t, v, min, max) => `<label class="field">${t}<input class="in" type="number" inputmode="decimal" step="any" min="${min}" max="${max}" data-i="${i}" data-k="${k}" value="${esc(v ?? '')}"></label>`;
  $('#pfields').innerHTML = pp.map((p, i) => `<div class="per"><label class="field">Meno<input class="in" maxlength="20" data-i="${i}" data-k="name" value="${esc(p.name)}"></label>${p.sex === 'd'
    ? `<label class="field">Vek<select class="in" data-i="${i}" data-k="age">${opt(P.KID, p.age)}</select></label>`
    : `<div class="three">${num(i, 'kg', 'Váha (kg)', p.kg, 35, 250)}${num(i, 'cm', 'Výška (cm)', p.cm, 120, 220)}${num(i, 'age', 'Vek', p.age, 18, 100)}</div>
      <label class="field">Pohyb<select class="in" data-i="${i}" data-k="act">${opt(P.ACT, p.act)}</select></label>
      <label class="field">Cieľ<select class="in" data-i="${i}" data-k="goal">${opt(P.GOAL, p.goal)}</select></label>
      ${num(i, 'custom', 'Vlastný denný cieľ v kcal (nepovinné)', p.custom || '', 1000, 6000)}`}<p class="kc" data-kc="${i}"></p></div>`).join('');
  showKcal();
}
function readPeople() {
  const pp = [{ sex: 'f' }, { sex: 'm' }, { sex: 'd' }];
  for (const el of $$('#pfields [data-k]')) { const k = el.dataset.k, v = el.value.trim(); pp[el.dataset.i][k] = k === 'name' || (k === 'age' && el.tagName === 'SELECT') ? v : v === '' ? '' : +v; }
  return pp.map((p, i) => { const r = { ...p, name: p.name || first()[i].name }; if (!r.custom) delete r.custom; return r; });
}
function showKcal() { readPeople().forEach((p, i) => { $(`[data-kc="${i}"]`).textContent = p.sex === 'd' || P.ready(p) ? `${n0(P.target(p))} kcal denne` : 'Doplň váhu, výšku a vek'; }); }
$('#pform').addEventListener('input', showKcal);
$('#pform').addEventListener('submit', e => {
  e.preventDefault(); const pp = readPeople(), bad = pp.slice(0, 2).findIndex(p => !P.ready(p));
  if (bad >= 0) { const el = $$(`#pfields [data-i="${bad}"]`).find(x => ['kg', 'cm', 'age'].includes(x.dataset.k) && !x.value); toast('Doplň váhu, výšku a vek'); if (el) el.focus(); return; }
  if (document.activeElement) document.activeElement.blur();
  const was = isSet(); saveSet({ people: pp });
  $('#toast').hidden = true;
  if (!was) { location.hash = '#dnes'; scrollTo(0, 0); } else toast('Uložené, porcie sú prepočítané');
});
// Words that mean a whole group of foods.
const MILK = ['mlieko', 'smotana', 'kyslasmotana', 'jogurt', 'greckyjogurt', 'kefir', 'tvaroh', 'cottage', 'syr', 'mozzarella', 'feta', 'parmezan', 'bryndza', 'cerstvysyr', 'maslo'];
const WIDE = [[/^(ryb|morsk)/, ['losos', 'treska', 'tuniak']], [/^(orech|arasid)/, ['orechy', 'arasidove']], [/^(mliec|lakt)/, MILK], [/^(lepok|lepk|glut)/, ['chlieb', 'rozok', 'tortilla', 'knacke', 'gnocchi', 'cestoviny', 'bulgur', 'kuskus', 'krupy', 'krupica', 'muka', 'struhanka', 'vlocky']],
  [/^huby?$|^hub[ya]/, ['sampinony']], [/^(strukovin)/, ['cervenasosovica', 'sosovica', 'cicer', 'fazula', 'hrasok', 'tofu', 'fazulky']], [/^(maso|mäso)$/, ['kurprsia', 'kurstehna', 'mletemorka', 'morka', 'hovadzie', 'mlete', 'bravcove', 'sunka']], [/^sezam/, ['tahini']], [/^hovadz/, ['hovadzie', 'mlete']], [/^kur(a|c|aci)/, ['kurprsia', 'kurstehna']], [/^morc/, ['morka', 'mletemorka']], [/^sosovic/, ['sosovica', 'cervenasosovica']]];
$('#xadd').addEventListener('submit', e => {
  e.preventDefault(); const add = [], bad = [];
  for (const w of $('#xtext').value.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean)) {
    const g = WIDE.find(([re]) => re.test(P.norm(w))), ids = g ? g[1] : P.parseFoods(w).foods.map(f => f[0]);
    if (ids.length) add.push(...ids); else bad.push(w);
  }
  if (add.length) { saveSet({ exclude: [...new Set([...exclude(), ...add])] }); $('#xtext').value = bad.join(', '); }
  const hit = S.plan.filter(b => !b.cooked && b.start >= today() && recBy.has(b.r) && recBy.get(b.r).ing.some(([id]) => add.includes(id))).length;
  toast(bad.length ? `Nepoznám: ${bad.join(', ')}` : hit ? 'Uložené. V pláne to ešte je, navrhni nový jedálniček.' : 'Uložené');
});
function renderSettings() {
  $('#xlist').innerHTML = exclude().map(id => `<button data-act="unx" data-id="${id}" aria-label="Znova používať: ${esc(foodName(id))}">${esc(foodName(id))}${X}</button>`).join('');
  const b = banned().filter(id => recBy.has(id));
  $('#blist').innerHTML = b.length ? `<h3 class="sub">Recepty, ktoré sa nenavrhujú</h3><div class="chipsb">${b.map(id => `<button data-act="ban" data-r="${id}" aria-label="Znova navrhovať: ${esc(recBy.get(id).name)}">${esc(recBy.get(id).name)}${X}</button>`).join('')}</div>` : '';
  $('#who').textContent = me ? me.email || '' : '';
}

/* ---------- clicks ---------- */
const batchBy = id => S.plan.find(b => b.id === id);
const ACTS = {
  close: el => el.closest('dialog').close(),
  gen: askPlan,
  open: el => { const b = batchBy(el.dataset.id); if (b) openRecipe({ bid: b.id }); },
  rec: el => openRecipe({ rid: el.dataset.r }),
  cook: el => { const b = batchBy(el.dataset.id); if (!b) return; const on = !b.cooked; cook(b, on); if ($('#rdlg').open) $('#rdlg').close(); toast(on ? 'Hotovo, suroviny sú odrátané' : 'Vrátené, suroviny sú späť v zásobách'); },
  lateyes: () => { const t = today(); for (const b of S.plan.filter(x => !x.cooked && x.start < t && x.start >= P.addDays(t, -5))) cook(b, true); },
  lateno: () => { const t = today(), l = S.plan.filter(x => !x.cooked && x.start < t && x.start >= P.addDays(t, -5)); toast('Odstránené z plánu', 'Vrátiť', writePlan({ del: l.map(b => b.id) })); },
  swap: el => { const b = batchBy(el.dataset.id); if (b) openSwap(b, 'Vymeniť za iné'); },
  pick: el => {
    const b = { ...sw.b, r: el.dataset.r, cooked: false }; delete b.used; const isNew = !batchBy(b.id) || batchBy(b.id).r !== sw.b.r;
    $('#sdlg').close(); const undo = writePlan(isNew ? P.insertBatch(S.plan, b) : { set: [b] });
    if ($('#rdlg').open) { renderRecipe(); $('#rdlg').scrollTop = 0; } toast(`${P.slotOf(b.slot).name}: ${recBy.get(b.r).name}`, 'Vrátiť', undo);
  },
  fill: el => fillSlot(el.dataset.slot, el.dataset.day),
  unplan: el => { $('#rdlg').close(); toast('Vynechané z plánu', 'Vrátiť', writePlan({ del: [el.dataset.id] })); },
  place: el => openPlace(recBy.get(el.dataset.r)),
  ban: el => { const id = el.dataset.r, on = banned().includes(id); saveSet({ banned: on ? banned().filter(x => x !== id) : [...banned(), id] }); toast(on ? 'Recept sa bude znova navrhovať' : 'Recept sa už nebude navrhovať'); },
  own: el => openOwn(el.dataset.r ? recBy.get(el.dataset.r) : null),
  goday: el => { day = el.dataset.day; location.hash = '#dnes'; },
  zquick: el => { addStock(el.dataset.id, null); const x = $('#zquick').scrollLeft; render(); $('#zquick').scrollLeft = x; },
  zmore: () => { zmore = true; renderStock(); },
  zed: el => openStock(el.dataset.id),
  buy: el => buy(el.dataset.id), back: el => unbuy(el.dataset.id),
  xbuy: el => { const x = { ...S.cart.get(el.dataset.id), done: true }; S.cart.set(el.dataset.id, x); put(`${C.cart}/${el.dataset.id}`, x); render(); },
  xback: el => { const x = { ...S.cart.get(el.dataset.id), done: false }; S.cart.set(el.dataset.id, x); put(`${C.cart}/${el.dataset.id}`, x); render(); },
  sweep: () => { for (const [id, x] of [...S.cart]) if (!x.name || x.done) { S.cart.delete(id); drop(`${C.cart}/${id}`); } render(); },
  unx: el => saveSet({ exclude: exclude().filter(x => x !== el.dataset.id) }),
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (el) { ACTS[el.dataset.act](el); return; }
  if (e.target.tagName === 'DIALOG' && e.target.id !== 'odlg') { // a tap beside the sheet closes it
    const r = e.target.getBoundingClientRect(); if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) e.target.close();
  }
});
$('#dprev').onclick = () => { day = P.addDays(day, -1); renderDay(); };
$('#dnext').onclick = () => { day = P.addDays(day, 1); renderDay(); };
$('#dnow').onclick = () => { day = today(); renderDay(); };
$('#wprev').onclick = () => { wstart = P.addDays(wstart, -7); renderPlan(); };
$('#wnext').onclick = () => { wstart = P.addDays(wstart, 7); renderPlan(); };
for (const id of ['wkM', 'wkS']) $('#' + id).onchange = () => { snacks = $('#wkS').checked; renderPlan(); };
for (const id of ['nk3', 'nkA']) $('#' + id).onchange = renderShop;
for (const el of $$('input[name=rk]')) el.onchange = () => { $('#rq').value = ''; renderRecipes(); };

/* ---------- screens ---------- */
const VIEWS = { dnes: renderDay, plan: renderPlan, zasoby: renderStock, nakup: renderShop, recepty: renderRecipes, nastavenia: renderSettings };
const view = () => { const v = location.hash.slice(1); return VIEWS[v] ? v : 'dnes'; };
function render() { if (!me) return; VIEWS[view()](); if ($('#rdlg').open) { const y = $('#rdlg').scrollTop; renderRecipe(); $('#rdlg').scrollTop = y; } }
function route() {
  const v = view();
  for (const k of Object.keys(VIEWS)) $('#v-' + k).hidden = k !== v;
  for (const a of $$('.tabs a')) { if (a.hash === '#' + v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  render();
}
const show = k => { for (const s of ['boot', 'login', 'app']) $('#s-' + s).hidden = s !== k; };
addEventListener('hashchange', () => { for (const d of $$('dialog[open]')) d.close(); if (Date.now() - tAt > 400) $('#toast').hidden = true; route(); scrollTo(0, 0); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (today() !== last) { if (day === last) day = today(); if (wstart === last) wstart = today(); last = today(); }
  render();
});

/* ---------- login ---------- */
const authMsg = e => ({ 'auth/invalid-credential': 'Nesprávny e-mail alebo heslo.', 'auth/wrong-password': 'Nesprávny e-mail alebo heslo.', 'auth/user-not-found': 'Nesprávny e-mail alebo heslo.', 'auth/invalid-email': 'E-mail nie je napísaný správne.', 'auth/too-many-requests': 'Príliš veľa pokusov, skús to o chvíľu.', 'auth/network-request-failed': 'Nie je pripojenie na internet.' }[e && e.code] || 'Prihlásenie sa nepodarilo, skús to znova.');
$('#login').addEventListener('submit', async e => {
  e.preventDefault(); const em = $('#lemail').value.trim(), pw = $('#lpass').value, b = $('#lbtn'); if (!em || !pw) return;
  b.disabled = true; $('#lerr').textContent = '';
  try { await auth.signIn(em, pw); $('#lpass').value = ''; } catch (err) { $('#lerr').textContent = authMsg(err); } finally { b.disabled = false; }
});
$('#forgot').onclick = async () => {
  const em = $('#lemail').value.trim(); if (!em) { $('#lerr').textContent = 'Najprv napíš svoj e-mail.'; $('#lemail').focus(); return; }
  try { await auth.reset(em); $('#lerr').textContent = 'Ak účet existuje, prišiel ti e-mail s odkazom na nové heslo.'; } catch (err) { $('#lerr').textContent = authMsg(err); }
};
$('#out').onclick = () => auth.signOut();

/* ---------- start ---------- */
$('#ver').textContent = String(BUILD);
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const w = navigator.serviceWorker, had = !!w.controller; let again = false;
  // A new version took over: load it now, unless something is open or being typed.
  w.addEventListener('controllerchange', () => {
    if (!had || again) return;
    const a = document.activeElement;
    if (document.querySelector('dialog[open]') || $('#ztext').value || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) toast('Je pripravená nová verzia', 'Načítať', () => location.reload());
    else { again = true; location.reload(); }
  });
  w.register('./sw.js').then(reg => document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); })).catch(() => {});
}
if (!configured) $('#s-boot').innerHTML = '<p>Aplikácia nie je prepojená s databázou, postup je v README.</p>';
else {
  init();
  auth.onChange(u => { if (u) { me = u; show('app'); route(); startData(); } else { stopData(); me = null; show('login'); } });
}
