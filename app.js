import { configured, init, db, auth } from './store.js';

// Shown in Nastavenia; keep equal to the number in sw.js VERSION.
const BUILD = 21;

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NF = new Intl.NumberFormat('sk-SK', { style: 'currency', currency: 'EUR' });
const num = v => { const n = +v; return isFinite(n) ? n : 0; };
const eur = v => NF.format(Math.round(num(v) * 100) / 100);
const parseAmt = s => { const n = parseFloat(String(s).replace(/[\s\u00a0\u202f€]/g, '').replace(',', '.')); return isFinite(n) ? Math.round(n * 100) / 100 : NaN; };
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const pYmd = s => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y || 2000, (m || 1) - 1, d || 1); };
const today0 = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const MG = ['januára', 'februára', 'marca', 'apríla', 'mája', 'júna', 'júla', 'augusta', 'septembra', 'októbra', 'novembra', 'decembra'];
const MK = ['jan', 'feb', 'mar', 'apr', 'máj', 'jún', 'júl', 'aug', 'sep', 'okt', 'nov', 'dec'];
const MN = ['január', 'február', 'marec', 'apríl', 'máj', 'jún', 'júl', 'august', 'september', 'október', 'november', 'december'];
const dni = n => n === 1 ? 'deň' : n >= 2 && n <= 4 ? 'dni' : 'dní';
const plat = n => n === 1 ? 'platba' : n >= 2 && n <= 4 ? 'platby' : 'platieb';
const GR = [
  { id: 'nutne', name: 'Nutné výdavky', c: 'var(--red)' },
  { id: 'predplatne', name: 'Predplatné', c: 'var(--amber)' },
  { id: 'uvery', name: 'Úvery a splátky', c: 'var(--green)' },
  { id: 'rocne', name: 'Ročné platby', c: 'var(--grey)' },
  { id: 'prijem', name: 'Príjmy', c: 'var(--blue)' }];
const grpOf = it => GR.some(g => g.id === it.group) ? it.group : 'nutne';
const KEY = /^\d{4}-\d{2}$/;
const nextOf = it => it.next && typeof it.next.from === 'string' && KEY.test(it.next.from) && isFinite(+it.next.amount) ? it.next : null;
// Sum of an item in the period with key YYYY-MM: the planned new amount applies from its period on.
const amountFor = (it, key) => { const n = nextOf(it); return n && key >= n.from ? num(n.amount) : num(it.amount); };
const IC = {
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>'
};

let me = null, canWrite = true, noAccess = false;
// Pockets kept in cents: a wallet and savings for each of the two people (who 0: cash/main, cash/save; who 1: cash/main2,
// cash/save2) and the shared cash put aside at home (cash/stash). Entries move money between them;
// "Zostáva" counts the account and the wallets, not the money put aside or saved.
const PK = ['main', 'stash', 'save', 'main2', 'save2'];
const WI = w => w ? 3 : 0, SI = w => w ? 4 : 2;
let pk = [0, 0, 0, 0, 0], pkLoaded = false;
// settings/people: names of the two people and which login is which (slots: uid → 0 or 1).
let people = { names: ['', ''], slots: {} }, peopleLoaded = false, peopleDirty = false;
const pname = i => String(people.names[i] || '').trim() || `Osoba ${i + 1}`;
function mySlot() {
  const s = people.slots || {}, u = me && me.uid;
  if (u && (s[u] === 0 || s[u] === 1)) return s[u];
  const taken = Object.entries(s).filter(([k]) => k !== u).map(([, v]) => v);
  return taken.includes(0) && !taken.includes(1) ? 1 : 0;
}
const ATM = 'Výber z bankomatu';
// p: change of [wallet, stash, savings] per euro; w: wallet change when the money goes via the wallet (pay 'cash'),
// otherwise via the account (pay 'acct'); wDef: the usual way; b: +1 adds to "Zostáva", −1 takes from it, 0 leaves it.
// Savings are just money on the side: they change only the savings (src: false hides the wallet/account choice);
// pay 'cash' on a savings entry is kept only for entries made before, when savings could come from the wallet.
const MOVE = {
  stash: { t: 'Odložené bokom', p: [0, 1, 0], w: -1, wDef: true, b: -1, dlg: 'Odložiť hotovosť', help: 'Peniaze dáš bokom. Odrátajú sa z toho, čo zostáva do výplaty.' },
  unstash: { t: 'Zobraté z odložených', p: [0, -1, 0], w: 1, wDef: true, b: 1, dlg: 'Zobrať z odložených', help: 'Keď si odložené peniaze fyzicky zoberieš. Pribudnú k tomu, čo zostáva do výplaty.' },
  save: { t: 'Do sporenia', p: [0, 0, 1], w: -1, wDef: false, b: 0, src: false, dlg: 'Vložiť do sporenia', help: 'Sporenie sú peniaze bokom: suma sa len pripočíta k sporeniu. Z rozpočtu ani z peňaženky sa nič neodráta.' },
  unsave: { t: 'Zo sporenia', p: [0, 0, -1], w: 1, wDef: false, b: 0, src: false, dlg: 'Vybrať zo sporenia', help: 'Suma sa len odpočíta zo sporenia. Rozpočet ani peňaženka sa nezmenia.' },
};
const viaWallet = t => { const m = MOVE[t.type]; return t.pay ? t.pay === 'cash' : !!(m && m.wDef); };
const hasSrc = m => m.src !== false;
// Labels of the wallet / account choice: "from" for money put aside, "to" for money taken back.
const srcText = m => m.b < 0 ? ['Odkiaľ', 'Z peňaženky', 'Z účtu'] : ['Kam', 'Do peňaženky', 'Na účet'];
function setSrc(w, a, grp, m, wallet) {
  const [q, lw, la] = srcText(m);
  $(grp).setAttribute('aria-label', q); $(`label[for=${w.slice(1)}]`).textContent = lw; $(`label[for=${a.slice(1)}]`).textContent = la;
  $(wallet ? w : a).checked = true;
}
// Whether an entry touches someone's wallet or savings (then t.who says whose; missing means the first person).
const usesWho = t => { const m = MOVE[t.type]; return t.type === 'atm' || (m ? !!m.p[2] || viaWallet(t) : t.pay === 'cash'); };
function effs(t) {
  const a = num(t.amount), m = MOVE[t.type], w = t.who === 1 ? 1 : 0, r = [0, 0, 0, 0, 0];
  if (m) { r[1] += m.p[1] * a; r[SI(w)] += m.p[2] * a; if (viaWallet(t)) r[WI(w)] += m.w * a; }
  else if (t.type === 'atm') r[WI(w)] += a;
  else if (t.pay === 'cash') r[WI(w)] += t.type === 'in' ? a : -a;
  return r;
}
// The "whose" choices: add form, entry dialog, move dialog.
const WHO = { add: ['#wh0', '#wh1', '#whow', '#whol'], t: ['#twh0', '#twh1', '#twhow', '#twhol'], m: ['#mwh0', '#mwh1', '#mwhow', '#mwhol'] };
const whoOf = g => $(WHO[g][1]).checked ? 1 : 0;
const setWho = (g, v) => { $(WHO[g][v ? 1 : 0]).checked = true; };
function showWho(g, on, savings) { $(WHO[g][2]).hidden = !on; $(WHO[g][3]).textContent = savings ? 'Čie sporenie' : 'Čia peňaženka'; }
function nameWho() {
  for (const g of Object.values(WHO)) { $(`label[for=${g[0].slice(1)}]`).textContent = pname(0); $(`label[for=${g[1].slice(1)}]`).textContent = pname(1); }
  $('#pkn0').textContent = $('#pkn2').textContent = pname(0); $('#pkn3').textContent = $('#pkn4').textContent = pname(1);
  for (const i of [0, 3]) $('#bpk' + i).setAttribute('aria-label', 'Opraviť peňaženku – ' + pname(i ? 1 : 0));
  for (const i of [2, 4]) $('#bpk' + i).setAttribute('aria-label', 'Opraviť sporenie – ' + pname(i === 4 ? 1 : 0));
}
const effNeg = t => effs(t).map(v => -v);
const effDiff = (n, o) => { const b = effs(o); return effs(n).map((v, i) => v - b[i]); };
function pkAdd(d) {
  d.forEach((v, i) => { const c = Math.round(v * 100); if (c) db.doc('cash/' + PK[i]).bump('cents', c, { by: myName(), at: Date.now() }).catch(werr); });
}
let S = { payday: 15, reserve: true }, setLoaded = false, itemsLoaded = false, itemsServer = false, txLoaded = false;
let items = new Map(), tx = new Map(), paid = new Map(), skip = new Map(), off = 0, curKey = '', unTx = null, unPaid = null, unSkip = null, subs = [], timer = 0;
// A monthly payment (not income, not yearly) can be switched off for one period: periods/{key}/skip/{itemId}.
const monthly = k => k !== 'prijem' && k !== 'rocne';

/* ---------- periods ---------- */
function periodOf(d, p) {
  let y = d.getFullYear(), m = d.getMonth();
  if (d.getDate() < p) m--;
  const start = new Date(y, m, p), end = new Date(y, m + 1, p);
  return { start, end, key: `${start.getFullYear()}-${pad(start.getMonth() + 1)}` };
}
function viewP() { const c = periodOf(today0(), S.payday); return periodOf(new Date(c.start.getFullYear(), c.start.getMonth() + off, S.payday), S.payday); }
const short = d => `${d.getDate()}. ${MK[d.getMonth()]}`;
const keyLabel = k => { const [y, m] = k.split('-').map(Number); return `${S.payday}. ${MK[m - 1]} ${y}`; };
function plabel(P) {
  const e = new Date(P.end.getFullYear(), P.end.getMonth(), P.end.getDate() - 1);
  const y = e.getFullYear() !== today0().getFullYear() ? ' ' + e.getFullYear() : '';
  return `${short(P.start)} – ${short(e)}${y}`;
}

/* ---------- messages ---------- */
function banner(m) { const b = $('#banner'); b.textContent = m; b.hidden = !m; }
function netBanner() {
  if (noAccess) return;
  banner(navigator.onLine ? '' : 'Si offline – zápisy sa uložia a odošlú, keď sa pripojíš.');
}
let tt = 0;
function toast(msg, act, fn) {
  const t = $('#toast'), b = $('#tact');
  $('#tmsg').textContent = msg; b.hidden = !act; b.textContent = act || '';
  b.onclick = () => { t.hidden = true; fn && fn(); };
  t.hidden = false; clearTimeout(tt); tt = setTimeout(() => { t.hidden = true; }, act ? 6000 : 3000);
}
function werr(e) {
  console.warn(e);
  if (e && e.code === 'permission-denied') { canWrite = false; render(); toast('Tento účet nemá oprávnenie zapisovať.'); }
  else if (e && e.code === 'resource-exhausted') toast('Prekročený limit databázy. Skús to neskôr.');
  else toast('Nepodarilo sa uložiť. Skús to znova.');
}
function rerr(e) {
  console.warn(e); clearTimeout(timer);
  if (e && e.code === 'permission-denied') {
    noAccess = true; canWrite = false;
    banner('Tento účet nemá prístup k rozpočtu. Skontroluj e-maily v pravidlách Firestore.');
    render();
  } else banner('Spojenie s databázou sa prerušilo. Zavri a znova otvor aplikáciu.');
}

/* ---------- calculation ---------- */
function calc() {
  const vk = viewP().key;
  const g = { prijem: 0, nutne: 0, predplatne: 0, uvery: 0, rocne: 0 };
  let fixed = 0, unpaid = 0, unpaidN = 0, paidSum = 0, tin = 0, tout = 0, yearPaid = 0, atm = 0, cashOut = 0, aside = 0, back = 0;
  for (const [id, it] of items) {
    const a = amountFor(it, vk), k = grpOf(it);
    if (monthly(k) && skip.has(id)) continue;
    g[k] += a;
    if (k === 'rocne') { if (paid.has(id)) yearPaid += a; }
    else if (k !== 'prijem') { fixed += a; if (paid.has(id)) paidSum += a; else if (a > 0) { unpaid += a; unpaidN++; } }
  }
  // A withdrawal only moves money from the account to the wallet: it is not spending.
  for (const t of tx.values()) {
    const a = num(t.amount);
    const m = MOVE[t.type];
    if (m) { if (m.b < 0) aside += a; else if (m.b > 0) back += a; }
    else if (t.type === 'in') tin += a; else if (t.type === 'atm') atm += a; else { tout += a; if (t.pay === 'cash') cashOut += a; }
  }
  // A yearly payment ticked in this period is paid from this period's income in full, in place of its monthly reserve share.
  const reserve = S.reserve ? (g.rocne - yearPaid) / 12 : 0, inc = g.prijem + tin;
  return { g, fixed, unpaid, unpaidN, paidSum, tin, tout, yearPaid, atm, cashOut, aside, back, reserve, inc, left: inc + back - fixed - yearPaid - reserve - tout - aside };
}

/* ---------- how "Zostáva" is worked out ---------- */
function renderCalc() {
  const c = calc(), P = viewP(), vk = P.key, t = today0();
  const list = [...items].sort((a, b) => num(a[1].order) - num(b[1].order) || String(a[1].name).localeCompare(String(b[1].name), 'sk'));
  const by = {}, offItems = [];
  for (const g of GR) by[g.id] = [];
  for (const [id, it] of list) { const k = grpOf(it); if (monthly(k) && skip.has(id)) offItems.push(it.name); else by[k].push([id, it, amountFor(it, vk)]); }
  const R = [], grp = (l, v, sign, col) => R.push(`<li class="xg"><i class="dot" style="background:${col}"></i><span>${l}</span><b>${sign} ${eur(v)}</b></li>`);
  const row = (l, v, sub, cls) => R.push(`<li class="xi${cls ? ' ' + cls : ''}"><span>${esc(l)}${sub ? `<small>${esc(sub)}</small>` : ''}</span><b>${eur(v)}</b></li>`);
  const d = s => { const x = pYmd(s); return `${x.getDate()}. ${x.getMonth() + 1}.`; };
  const txOf = f => [...tx].filter(([, x]) => f(x)).sort(txCmp);
  // Income: the regular income items and extra income entered in the period.
  grp('Príjmy', c.inc, '+', 'var(--blue)');
  for (const [, it, a] of by.prijem) row(it.name, a);
  for (const [, x] of txOf(x => x.type === 'in')) row(x.note || 'Príjem navyše', num(x.amount), 'príjem navyše · ' + d(x.date));
  if (c.back > 0) { grp('Zobraté z odložených', c.back, '+', 'var(--save)'); for (const [, x] of txOf(x => MOVE[x.type] && MOVE[x.type].b > 0)) row(x.note || 'Zobraté z odložených', num(x.amount), d(x.date)); }
  for (const g of GR.filter(g => monthly(g.id))) {
    if (!(c.g[g.id] > 0)) continue;
    grp(g.name, c.g[g.id], '−', g.c);
    for (const [id, it, a] of by[g.id]) row(it.name, a, paid.has(id) ? '✓ zaplatené' : '');
  }
  const yp = by.rocne.filter(([id]) => paid.has(id)), yu = by.rocne.filter(([id]) => !paid.has(id));
  if (c.yearPaid > 0) { grp('Ročné platby zaplatené teraz', c.yearPaid, '−', 'var(--grey)'); for (const [, it, a] of yp) row(it.name, a, 'celá suma z tohto obdobia'); }
  if (c.reserve > 0) {
    grp('Odložiť na ročné platby', c.reserve, '−', 'var(--grey)');
    for (const [, it, a] of yu) row(it.name, a / 12, `${eur(a)} ročne ÷ 12`);
  }
  const cats = new Map();
  for (const x of tx.values()) if (isSpend(x)) { const k = String(x.cat || 'Iné'), e = cats.get(k) || [0, 0]; e[0] += num(x.amount); e[1]++; cats.set(k, e); }
  grp('Bežné výdavky', c.tout, '−', 'var(--ink)');
  if (!cats.size) row('Zatiaľ nič zapísané', 0);
  for (const [k, [v, n]] of [...cats].sort((a, b) => b[1][0] - a[1][0])) row(k, v, zapisy(n));
  if (c.aside > 0) { grp('Odložené bokom', c.aside, '−', 'var(--save)'); for (const [, x] of txOf(x => MOVE[x.type] && MOVE[x.type].b < 0)) row(x.note || 'Odložené bokom', num(x.amount), d(x.date)); }
  R.push(`<li class="xt"><span>Zostáva</span><b>${eur(c.left)}</b></li>`);
  $('#xl').innerHTML = R.join('');
  $('#xper').textContent = 'Obdobie ' + plabel(P);
  const N = [];
  if (off === 0) {
    const days = Math.max(1, Math.round((P.end - t) / 864e5));
    N.push(c.left < 0 ? `Rozpočet je prečerpaný o ${eur(-c.left)}.` : `Na deň: ${eur(c.left)} ÷ ${days} ${dni(days)} do výplaty = ${eur(c.left / days)}.`);
  }
  if (!S.reserve && by.rocne.length) N.push('Odkladanie na ročné platby je vypnuté v Nastaveniach.');
  if (offItems.length) N.push('Vypnuté v tomto období, nerátajú sa: ' + offItems.join(', ') + '.');
  if (c.atm > 0) N.push(`Výbery z bankomatu (${eur(c.atm)}) sa neodrátavajú – peniaze sú stále vaše, len v peňaženke. Odráta sa až výdavok zaplatený v hotovosti.`);
  N.push('Sporenie sa do výpočtu nepočíta.');
  $('#xnote').innerHTML = N.map(x => `<p>${esc(x)}</p>`).join('');
}
function openCalc() {
  if (!me || !itemsLoaded) return;
  renderCalc(); $('#xdlg').showModal(); $('#xdlg').scrollTop = 0;
}

/* ---------- rendering ---------- */
function renderHero(c) {
  const P = viewP(), t = today0();
  $('#plabel').textContent = plabel(P);
  $('#now').hidden = off === 0;
  $('#ml0').textContent = short(P.start); $('#ml1').textContent = short(P.end);
  if (!itemsLoaded) { $('#htitle').textContent = 'Načítavam…'; return; }
  const big = $('#big'); big.textContent = eur(c.left); big.classList.toggle('neg', c.left < 0);
  let f;
  if (off === 0) {
    const days = Math.max(1, Math.round((P.end - t) / 864e5));
    $('#htitle').textContent = `Do ${P.end.getDate()}. ${MG[P.end.getMonth()]} zostáva`;
    $('#hsub').textContent = c.left < 0 ? `Rozpočet je prečerpaný · ${days} ${dni(days)} do výplaty` : `${days} ${dni(days)} do výplaty · ${eur(c.left / days)} na deň`;
    f = (t - P.start) / (P.end - P.start);
  } else if (off < 0) { $('#htitle').textContent = 'V tomto období zostalo'; $('#hsub').textContent = 'Obdobie je uzavreté'; f = 1; }
  else { $('#htitle').textContent = 'V tomto období zostane'; $('#hsub').textContent = 'Plán podľa pravidelných platieb'; f = 0; }
  f = Math.min(1, Math.max(0, f));
  $('#done').style.width = (f * 100).toFixed(2) + '%';
  const sn = $('#stnow'), nl = $('#nowl');
  sn.hidden = nl.hidden = off !== 0;
  sn.style.left = (f * 100).toFixed(2) + '%'; nl.style.left = Math.min(86, Math.max(14, f * 100)) + '%';
  nl.textContent = `dnes ${t.getDate()}. ${t.getMonth() + 1}.`;
  $('#unpaid').textContent = !items.size ? 'Pridaj príjem a pravidelné platby →'
    : c.unpaid > 0 ? `Ešte treba zaplatiť ${eur(c.unpaid)} · ${c.unpaidN} ${plat(c.unpaidN)}`
    : c.fixed > 0 ? 'Všetky pravidelné platby sú zaplatené' : '';
}

function renderEq(c) {
  const rows = [
    { l: 'Príjmy', v: c.inc, c: 'var(--blue)', s: '+' },
    { l: 'Zobraté z odložených', v: c.back, c: 'var(--save)', s: '+', in: 1 },
    { l: 'Nutné výdavky', v: c.g.nutne, c: 'var(--red)', s: '−' },
    { l: 'Predplatné', v: c.g.predplatne, c: 'var(--amber)', s: '−' },
    { l: 'Úvery a splátky', v: c.g.uvery, c: 'var(--green)', s: '−' },
    { l: 'Ročné platby zaplatené teraz', v: c.yearPaid, c: 'var(--grey)', s: '−' },
    { l: 'Odložiť na ročné platby', v: c.reserve, c: 'var(--grey)', s: '−' },
    { l: 'Bežné výdavky', v: c.tout, c: 'var(--ink)', s: '−', all: 1 },
    { l: 'Odložené bokom', v: c.aside, c: 'var(--save)', s: '−' }].filter((r, i) => i === 0 || r.all || r.v > 0);
  $('#eq').innerHTML = rows.map(r => `<li><i class="dot" style="background:${r.c}"></i><span>${r.l}</span><b>${r.s} ${eur(r.v)}</b></li>`).join('')
    + `<li class="tot"><i class="dot" style="border:3px solid var(--blue)"></i><span>Zostáva</span><b>${eur(c.left)}</b></li>`;
  $('#eqmini').textContent = itemsLoaded ? `Príjmy ${eur(c.inc + c.back)} · Zostáva ${eur(c.left)}` : '';
  const out = rows.slice(1).filter(r => !r.in), tot = Math.max(c.inc + c.back, out.reduce((a, r) => a + r.v, 0)) || 1;
  $('#sbar').innerHTML = out.map(r => `<i style="width:${(r.v / tot * 100).toFixed(2)}%;background:${r.c}"></i>`).join('');
}

function renderCash(c) {
  // Balances are as of today whatever period is shown; moves are filed by their date.
  $('#pknow').hidden = off === 0;
  pk.forEach((v, i) => { const el = $('#pk' + i); el.textContent = pkLoaded ? eur(v) : '…'; el.classList.toggle('neg', v < 0); $('#bpk' + i).hidden = !canWrite; });
  for (const b of document.querySelectorAll('[data-move]')) b.hidden = !canWrite;
  const hot = pk[0] + pk[3] + pk[1];
  $('#pksum').textContent = pkLoaded ? `Hotovosť spolu ${eur(hot)} · aj so sporením ${eur(hot + pk[2] + pk[4])}` : '';
  $('#cashmini').textContent = pkLoaded ? `Hotovosť ${eur(hot)} · Sporenie ${eur(pk[2] + pk[4])}` : '';
  const s = [];
  if (c.atm > 0) s.push(`Výbery z bankomatu v tomto období ${eur(c.atm)}`);
  if (c.cashOut > 0) s.push(`minuté v hotovosti ${eur(c.cashOut)}`);
  $('#cashs').textContent = s.length ? s.join(' · ') : 'Výber z bankomatu hotovosť zvýši, výdavok „v hotovosti“ ju zníži.';
}

// A section heading that folds the section into a bar; each phone remembers its own choice.
const FOLD = 'rozpocet.fold.';
function setFold(b, open) {
  b.setAttribute('aria-expanded', String(open));
  $('#' + b.getAttribute('aria-controls')).hidden = !open;
  b.closest('.blk').classList.toggle('folded', !open);
}
for (const b of document.querySelectorAll('[data-fold]')) {
  let open = true;
  try { open = localStorage.getItem(FOLD + b.dataset.fold) !== '0'; } catch { /* storage off: start open */ }
  setFold(b, open);
  b.addEventListener('click', () => {
    const o = b.getAttribute('aria-expanded') !== 'true';
    setFold(b, o);
    try { localStorage.setItem(FOLD + b.dataset.fold, o ? '1' : '0'); } catch { /* not remembered */ }
  });
}

const txCmp = (x, y) => String(y[1].date).localeCompare(String(x[1].date)) || num(y[1].at) - num(x[1].at);
// Expenses by category; a tapped category opens the list of its entries right below it.
const openCats = new Set();
const isSpend = t => t.type !== 'in' && t.type !== 'atm' && !MOVE[t.type];
const zapisy = n => `${n} ${n === 1 ? 'zápis' : n >= 2 && n <= 4 ? 'zápisy' : 'zápisov'}`;
function renderCats() {
  const m = new Map();
  for (const [id, t] of tx) if (isSpend(t)) {
    const k = String(t.cat || 'Iné'), g = m.get(k) || { v: 0, l: [] };
    g.v += num(t.amount); g.l.push([id, t]); m.set(k, g);
  }
  for (const k of openCats) if (!m.has(k)) openCats.delete(k);
  const a = [...m].sort((x, y) => y[1].v - x[1].v), mx = a.length ? a[0][1].v || 1 : 1;
  $('#catsec').hidden = !a.length;
  const kn = a.length, kat = kn === 1 ? 'kategória' : kn >= 2 && kn <= 4 ? 'kategórie' : 'kategórií';
  $('#catmini').textContent = kn ? `Najviac ${a[0][0]} ${eur(a[0][1].v)} · ${kn} ${kat}` : '';
  $('#cats').innerHTML = a.map(([k, g], i) => {
    const o = openCats.has(k), ek = esc(k);
    return `<button type="button" class="cb" id="cat-${i}" data-cat="${ek}" aria-expanded="${o}" aria-controls="catl-${i}"><span class="cn">${ek}</span><span class="bar"><i style="width:${Math.max(1, g.v / mx * 100).toFixed(1)}%"></i></span><b>${eur(g.v)}</b><span class="chv">${IC.chev}</span></button>`
      + (o ? `<ul class="txl catl" id="catl-${i}" aria-label="Výdavky ${ek}">${g.l.sort(txCmp).map(catRow).join('')}<li class="cft">${zapisy(g.l.length)}</li></ul>` : '');
  }).join('');
}
function catRow([id, t]) {
  const d = pYmd(t.date), meta = [`${d.getDate()}. ${d.getMonth() + 1}.`];
  if (t.pay === 'cash') meta.push('v hotovosti – ' + pname(t.who === 1 ? 1 : 0));
  if (t.by) meta.push(t.by);
  const e = esc(id), title = t.note || t.cat || 'Iné';
  return `<li><div class="t"${canWrite ? ` data-edittx="${e}"` : ''}><b>${esc(title)}</b><small>${meta.map(esc).join(' · ')}</small></div><span class="v">− ${eur(t.amount)}</span>${canWrite ? `<span class="acts"><button class="ic" data-edittx="${e}" aria-label="Upraviť zápis ${esc(title)}">${IC.edit}</button></span>` : ''}</li>`;
}
function toggleCat(k) {
  if (!openCats.delete(k)) openCats.add(k);
  renderCats();
  const b = [...document.querySelectorAll('#cats [data-cat]')].find(x => x.dataset.cat === k);
  if (b) b.focus({ preventScroll: true });
}

const txSorted = () => [...tx].sort(txCmp);
function renderTx() {
  const a = txSorted(), spent = a.reduce((s, [, t]) => s + (isSpend(t) ? num(t.amount) : 0), 0);
  $('#txmini').textContent = !txLoaded ? '' : a.length ? `${zapisy(a.length)} · bežné výdavky ${eur(spent)}` : 'V tomto období zatiaľ nič';
  $('#txl').innerHTML = a.length ? a.map(([id, t]) => {
    const d = pYmd(t.date), mv = MOVE[t.type], inc = t.type === 'in', atm = t.type === 'atm', plus = inc || (mv && mv.b > 0), bare = atm || (mv && !mv.b);
    const title = mv ? mv.t : inc ? (t.note || 'Príjem') : atm ? ATM : (t.cat || 'Iné');
    const meta = [`${d.getDate()}. ${d.getMonth() + 1}.`];
    if (!inc && t.note) meta.push(t.note);
    const nm = pname(t.who === 1 ? 1 : 0);
    if (atm) meta.push('do peňaženky – ' + nm);
    else if (mv && !hasSrc(mv)) meta.push(`sporenie ${nm}`);
    else if (mv) { const w = viaWallet(t), s = srcText(mv)[w ? 1 : 2].toLowerCase(); meta.push(w ? `${s} – ${nm}` : s); }
    else if (t.pay === 'cash') meta.push('v hotovosti – ' + nm);
    if (t.by) meta.push(t.by);
    const e = esc(id);
    return `<li><div class="t"${canWrite ? ` data-edittx="${e}"` : ''}><b>${esc(title)}</b><small>${meta.map(esc).join(' · ')}</small></div><span class="v${inc ? ' in' : atm || mv ? ' atm' : ''}">${plus ? '+ ' : bare ? '' : '− '}${eur(t.amount)}</span>${canWrite ? `<span class="acts"><button class="ic" id="te-${e}" data-edittx="${e}" aria-label="Upraviť zápis ${esc(title)}">${IC.edit}</button><button class="ic" id="d-${e}" data-del="${e}" aria-label="Zmazať zápis ${esc(title)}">${IC.del}</button></span>` : ''}</li>`;
  }).join('') : `<li class="empty">${txLoaded ? 'V tomto období zatiaľ nič. Prvý výdavok zapíšeš hore.' : 'Načítavam…'}</li>`;
}

function renderPlatby(c) {
  const P = viewP();
  $('#pper').textContent = 'Obdobie ' + plabel(P);
  const pSum = c.paidSum + c.yearPaid, pAll = c.fixed + c.yearPaid;
  $('#pbar').style.width = (pAll ? pSum / pAll * 100 : 0).toFixed(1) + '%';
  $('#ptxt').innerHTML = `Zaplatené <b>${eur(pSum)}</b> z ${eur(pAll)}`;
  const months = new Set([P.start.getMonth(), new Date(P.end.getFullYear(), P.end.getMonth(), P.end.getDate() - 1).getMonth()]);
  const list = [...items].sort((a, b) => num(a[1].order) - num(b[1].order) || String(a[1].name).localeCompare(String(b[1].name), 'sk'));
  $('#groups').innerHTML = GR.map(g => {
    const rows = list.filter(([, it]) => grpOf(it) === g.id);
    const mon = monthly(g.id), sum = rows.reduce((a, [id, it]) => a + (mon && skip.has(id) ? 0 : amountFor(it, P.key)), 0);
    const li = rows.map(([id, it]) => {
      const sk = mon && skip.has(id), chk = g.id !== 'prijem' && !sk;
      const p = chk && paid.has(id), e = esc(id), m = Math.round(num(it.month));
      const sub = g.id === 'rocne'
        ? (p ? 'zaplatené z tohto mesiaca' : m >= 1 && m <= 12 ? 'splatnosť: ' + MN[m - 1] + (months.has(m - 1) ? '<span class="tag">v tomto období</span>' : '') : 'raz ročne')
        : sk ? 'vypnuté v tomto období' : p ? 'zaplatené' : 'mesačne';
      const nx = nextOf(it), chg = nx && nx.from > P.key ? `<span class="chg">od ${keyLabel(nx.from)}: ${eur(nx.amount)}</span>` : '';
      const body = `<span class="nm">${esc(it.name)}<small>${sub}${chg}</small></span>`;
      const main = chk
        ? `<label class="chk"><input type="checkbox" id="p-${e}" data-paid="${e}"${p ? ' checked' : ''}${canWrite ? '' : ' disabled'}><span class="stn"></span>${body}</label>`
        : `<div class="chk"><span class="stn"></span>${body}</div>`;
      return `<li${p ? ' class="paid"' : sk ? ' class="skip"' : ''}>${main}<span class="amt2">${eur(amountFor(it, P.key))}</span>${canWrite ? `<span class="acts"><button class="ic" id="e-${e}" data-edit="${e}" aria-label="Upraviť ${esc(it.name)}">${IC.edit}</button><button class="ic" id="x-${e}" data-delitem="${e}" aria-label="Zmazať ${esc(it.name)}">${IC.del}</button></span>` : ''}</li>`;
    }).join('');
    const foot = g.id !== 'rocne' || !(sum > 0) ? ''
      : c.yearPaid > 0 ? `<p class="mute small note">Zaplatené v tomto období ${eur(c.yearPaid)} – celé odrátané z tohto mesiaca.${S.reserve && c.reserve > 0 ? ` Na ostatné ročné platby odložiť ${eur(c.reserve)} mesačne.` : ''}</p>`
      : `<p class="mute small note">Mesačne odložiť ${eur(sum / 12)} – ${S.reserve ? 'zarátané v rozpočte' : 'nezarátané, zapneš v Nastaveniach'}. Keď ročnú platbu zaplatíš, odškrtni ju – odráta sa z toho mesiaca.</p>`;
    return `<section class="grp" style="--c:${g.c}"><h3><span>${g.name}</span><span>${eur(sum)}${g.id === 'rocne' ? ' / rok' : ''}</span></h3>${rows.length ? `<ul class="line">${li}</ul>` : `<p class="empty">${itemsLoaded ? 'Žiadne položky' : 'Načítavam…'}</p>`}${foot}${canWrite ? `<button class="addi" data-add="${g.id}">+ Pridať ${g.id === 'prijem' ? 'príjem' : 'položku'}</button>` : ''}</section>`;
  }).join('');
}

function renderSet() {
  const pd = $('#payday'), rs = $('#reserve');
  pd.disabled = rs.disabled = !setLoaded || !canWrite;
  if (document.activeElement !== pd) pd.value = String(S.payday);
  rs.checked = S.reserve;
  $('#semail').textContent = me ? me.email || '' : '';
  $('#who').textContent = myName();
  if (document.activeElement !== $('#sname')) $('#sname').value = (me && me.displayName) || '';
  if (!peopleDirty) { $('#pn0').value = people.names[0] || ''; $('#pn1').value = people.names[1] || ''; $(mySlot() ? '#ms1' : '#ms0').checked = true; }
  $('#bpeople').disabled = !canWrite;
}

function render() {
  if (!me) return;
  const a = document.activeElement && document.activeElement.id;
  const c = calc();
  renderHero(c); renderCash(c); renderEq(c); renderCats(); renderTx(); renderPlatby(c); renderSet();
  if ($('#xdlg').open) renderCalc();
  $('#addfs').disabled = !canWrite;
  $('#ro').hidden = canWrite;
  if (a && (!document.activeElement || document.activeElement.id !== a)) { const el = document.getElementById(a); if (el) el.focus({ preventScroll: true }); }
}

/* ---------- data subscriptions ---------- */
function subPeriod() {
  if (!me) return;
  const k = viewP().key; if (k === curKey) return;
  if (unTx) unTx(); if (unPaid) unPaid(); if (unSkip) unSkip();
  curKey = k; tx = new Map(); paid = new Map(); skip = new Map(); txLoaded = false;
  const base = db.doc('periods/' + k);
  unTx = base.collection('tx').onSnapshot(s => { tx = new Map(s.docs.map(d => [d.id, d.data()])); txLoaded = true; render(); }, rerr);
  unPaid = base.collection('paid').onSnapshot(s => { paid = new Map(s.docs.map(d => [d.id, d.data()])); render(); }, rerr);
  unSkip = base.collection('skip').onSnapshot(s => { skip = new Map(s.docs.map(d => [d.id, d.data()])); render(); }, rerr);
}
function stopData() {
  for (const u of subs) u(); subs = [];
  if (unTx) unTx(); if (unPaid) unPaid(); if (unSkip) unSkip(); unTx = unPaid = unSkip = null;
  curKey = ''; items = new Map(); tx = new Map(); paid = new Map(); skip = new Map(); pk = [0, 0, 0, 0, 0]; pkLoaded = false;
  people = { names: ['', ''], slots: {} }; peopleLoaded = peopleDirty = false;
  itemsLoaded = itemsServer = setLoaded = txLoaded = false; noAccess = false; canWrite = true;
  clearTimeout(timer); banner('');
}
function startData() {
  stopData();
  netBanner();
  timer = setTimeout(() => { if (!itemsServer && navigator.onLine && !noAccess) banner('Server zatiaľ neodpovedá – zobrazujem údaje uložené v telefóne.'); }, 10000);
  subs.push(db.collection('items').onSnapshot(s => {
    items = new Map(s.docs.map(d => [d.id, d.data()]));
    if (!s.metadata.fromCache && !itemsServer) { itemsServer = true; clearTimeout(timer); netBanner(); }
    itemsLoaded = itemsServer || items.size > 0;
    render();
  }, rerr));
  subs.push(db.doc('settings/main').onSnapshot(s => {
    if (s.exists) {
      const d = s.data(), p = Math.min(28, Math.max(1, Math.round(num(d.payday)) || 15)), ch = p !== S.payday;
      S = { payday: p, reserve: d.reserve !== false };
      if (ch) subPeriod();
    }
    if (!s.metadata.fromCache || s.exists) setLoaded = true;
    render();
  }, rerr));
  subs.push(db.doc('settings/people').onSnapshot(s => {
    const d = s.exists ? s.data() : {};
    people = { names: Array.isArray(d.names) ? d.names : ['', ''], slots: d.slots && typeof d.slots === 'object' ? d.slots : {} };
    nameWho();
    if (!peopleLoaded) { peopleLoaded = true; setWho('add', mySlot()); syncType(); }
    render();
  }, rerr));
  subs.push(db.collection('cash').onSnapshot(s => {
    const m = new Map(s.docs.map(d => [d.id, d.data()]));
    pk = PK.map(k => m.has(k) ? num(m.get(k).cents) / 100 : 0);
    if (!s.metadata.fromCache || s.size) pkLoaded = true;
    render();
  }, rerr));
  subPeriod();
}

const myName = () => ((me && me.displayName) || '').trim() || ((me && me.email) || '').split('@')[0];

/* ---------- routing ---------- */
const VIEWS = ['prehlad', 'platby', 'nastavenia'];
function route() {
  const h = location.hash.slice(1), v = VIEWS.includes(h) ? h : 'prehlad';
  for (const x of VIEWS) {
    $('#v-' + x).hidden = x !== v;
    const a = $(`.tabs a[href="#${x}"]`);
    if (x === v) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}
function show(screen) { for (const s of ['boot', 'setup', 'login', 'app']) $('#s-' + s).hidden = s !== screen; }

/* ---------- add entry ---------- */
const typeOf = (i, a) => $(i).checked ? 'in' : $(a).checked ? 'atm' : 'out';
function syncType() {
  const ty = typeOf('#tIn', '#tAtm');
  $('#catw').hidden = ty !== 'out'; $('#cashw').hidden = ty === 'atm';
  $('#cashl').textContent = ty === 'in' ? 'Prijaté v hotovosti' : 'Platené v hotovosti';
  showWho('add', ty === 'atm' || $('#cash').checked, false);
  $('#addbtn').textContent = ty === 'in' ? 'Zapísať príjem' : ty === 'atm' ? 'Zapísať výber z bankomatu' : 'Zapísať výdavok';
}
for (const r of document.querySelectorAll('input[name=typ]')) r.addEventListener('change', syncType);
$('#cash').addEventListener('change', syncType);
$('#add').addEventListener('submit', e => {
  e.preventDefault();
  if (!me || !canWrite) return;
  const amount = parseAmt($('#amt').value);
  if (!(amount > 0)) { toast('Zadaj sumu'); $('#amt').focus(); return; }
  const type = typeOf('#tIn', '#tAtm');
  const ck = document.querySelector('input[name=cat]:checked');
  const date = $('#date').value || ymd(today0());
  const P = periodOf(pYmd(date), S.payday);
  const data = { amount, type, cat: type === 'in' ? 'Príjem' : type === 'atm' ? ATM : (ck ? ck.value : 'Iné'), note: $('#note').value.trim().slice(0, 120), date, by: myName(), at: Date.now() };
  if (type !== 'atm' && $('#cash').checked) data.pay = 'cash';
  if (usesWho(data)) data.who = whoOf('add');
  // Not awaited: offline, Firestore keeps the write and sends it later; the list updates at once.
  db.doc('periods/' + P.key).collection('tx').doc().set(data).catch(werr);
  pkAdd(effs(data));
  $('#amt').value = ''; $('#note').value = ''; $('#date').value = ymd(today0()); $('#cash').checked = false; setWho('add', mySlot()); syncType();
  if (document.activeElement) document.activeElement.blur();
  toast(P.key === curKey ? `Zapísané: ${eur(amount)}` : `Zapísané do obdobia ${plabel(P)}`);
});

/* ---------- list actions ---------- */
document.addEventListener('click', e => {
  const cb = e.target.closest('[data-cat]'); if (cb) { toggleCat(cb.dataset.cat); return; }
  const b = e.target.closest('[data-del],[data-edittx],[data-move],[data-delitem],[data-edit],[data-add]'); if (!b || !me) return;
  if (b.dataset.del) delTx(curKey, b.dataset.del);
  else if (b.dataset.move) openMove(b.dataset.move);
  else if (b.dataset.edittx) openTx(b.dataset.edittx);
  else if (b.dataset.delitem) delItem(b.dataset.delitem);
  else if (b.dataset.edit) openDlg(b.dataset.edit);
  else openDlg(null, b.dataset.add);
});
document.addEventListener('change', e => {
  const id = e.target.dataset && e.target.dataset.paid; if (!id || !me) return;
  const ref = db.doc(`periods/${curKey}/paid/${id}`);
  (e.target.checked ? ref.set({ by: myName(), at: Date.now() }) : ref.delete()).catch(werr);
});

$('#prev').onclick = () => { off--; subPeriod(); render(); };
$('#next').onclick = () => { off++; subPeriod(); render(); };
$('#now').onclick = () => { off = 0; subPeriod(); render(); };

$('#copy').onclick = async () => {
  const rows = [['Dátum', 'Typ', 'Kategória', 'Poznámka', 'Suma']].concat(txSorted().map(([, t]) =>
    [t.date, (MOVE[t.type] ? MOVE[t.type].t.toLowerCase() : t.type === 'in' ? 'príjem' : t.type === 'atm' ? 'výber z bankomatu' : 'výdavok') + (t.pay === 'cash' && !MOVE[t.type] ? ' (hotovosť)' : '') + (usesWho(t) ? ' – ' + pname(t.who === 1 ? 1 : 0) : ''), t.cat || '', String(t.note || '').replace(/[;\t\r\n]+/g, ' '), String(num(t.amount)).replace('.', ',')]));
  try { await navigator.clipboard.writeText(rows.map(r => r.join('\t')).join('\n')); toast('Skopírované – vlož do tabuľky'); }
  catch { toast('Kopírovanie sa nepodarilo'); }
};

/* ---------- settings ---------- */
$('#payday').innerHTML = Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}">${i + 1}. deň v mesiaci</option>`).join('');
const saveSet = () => { if (!setLoaded || !me) return; db.doc('settings/main').set({ payday: S.payday, reserve: S.reserve }).catch(werr); };
$('#payday').onchange = e => { S = { ...S, payday: +e.target.value }; off = 0; subPeriod(); render(); saveSet(); };
$('#reserve').onchange = e => { S = { ...S, reserve: e.target.checked }; render(); saveSet(); };

$('#bname').onclick = async () => {
  const n = $('#sname').value.trim().slice(0, 30);
  try { await auth.setName(n); me = auth.current(); render(); toast('Meno uložené'); }
  catch { toast('Meno sa nepodarilo uložiť – skús to s internetom.'); }
};
let outArm = false;
$('#blogout').onclick = () => {
  if (!outArm) { outArm = true; $('#blogout').textContent = 'Naozaj odhlásiť?'; setTimeout(() => { outArm = false; $('#blogout').textContent = 'Odhlásiť sa'; }, 4000); return; }
  outArm = false; $('#blogout').textContent = 'Odhlásiť sa';
  auth.signOut().catch(() => toast('Odhlásenie sa nepodarilo'));
};

function exportData() {
  const it = {};
  for (const [id, v] of items) it[id] = { name: String(v.name || ''), amount: num(v.amount), group: grpOf(v), order: num(v.order), month: v.month ? Math.round(num(v.month)) : null, next: nextOf(v) ? { amount: num(v.next.amount), from: v.next.from } : null };
  return JSON.stringify({ rozpocet: 1, settings: { payday: S.payday, reserve: S.reserve }, items: it });
}
$('#bexp').onclick = async () => {
  const txt = exportData();
  try { await navigator.clipboard.writeText(txt); toast('Záloha skopírovaná'); }
  catch { $('#imp').value = txt; toast('Záloha je v poli nižšie – skopíruj ju'); }
};
const ID = /^[A-Za-z0-9_-]{1,60}$/, YMD = /^\d{4}-\d{2}-\d{2}$/;
function parseImport(o) {
  if (!o || typeof o !== 'object') return null;
  const hasItems = o.items && typeof o.items === 'object', hasTx = Array.isArray(o.tx);
  if (!hasItems && !hasTx) return null;
  const out = [];
  for (const [id, v] of Object.entries(hasItems ? o.items : {})) {
    if (!ID.test(id) || !v || typeof v.name !== 'string') return null;
    const amount = parseAmt(v.amount); if (!(amount >= 0)) return null;
    const m = Math.round(num(v.month));
    const na = v.next ? parseAmt(v.next.amount) : NaN;
    const next = v.next && typeof v.next.from === 'string' && KEY.test(v.next.from) && na >= 0 ? { amount: na, from: v.next.from } : null;
    out.push(['items/' + id, { name: v.name.trim().slice(0, 60), amount, group: GR.some(g => g.id === v.group) ? v.group : 'nutne', order: num(v.order), month: m >= 1 && m <= 12 ? m : null, next }]);
  }
  if (o.settings && typeof o.settings === 'object') {
    const p = Math.round(num(o.settings.payday));
    out.push(['settings/main', { payday: p >= 1 && p <= 28 ? p : 15, reserve: o.settings.reserve !== false }]);
  }
  // Entries (výdavky/príjmy): each goes into the period of its date; the code keeps a repeated import from doubling them.
  const now = Date.now();
  for (const [i, t] of (hasTx ? o.tx : []).entries()) {
    if (!t || typeof t !== 'object' || !ID.test(t.id) || !YMD.test(t.date)) return null;
    const amount = parseAmt(t.amount); if (!(amount > 0)) return null;
    // Imported entries do not change the cash in the wallet (a repeated import would count it twice).
    const type = t.type === 'in' || t.type === 'atm' || MOVE[t.type] ? t.type : 'out', P = periodOf(pYmd(t.date), S.payday);
    const d = { amount, type, cat: type === 'in' ? 'Príjem' : type === 'atm' ? ATM : MOVE[type] ? MOVE[type].t : String(t.cat || 'Iné').slice(0, 30), note: String(t.note || '').trim().slice(0, 120), date: t.date, by: myName(), at: now + i };
    if ((type === 'in' || type === 'out') && t.pay === 'cash') d.pay = 'cash';
    if (MOVE[type] && hasSrc(MOVE[type])) d.pay = viaWallet(t) ? 'cash' : 'acct';
    if (t.who === 1 && usesWho(d)) d.who = 1;
    out.push([`periods/${P.key}/tx/${t.id}`, d]);
  }
  return out.length ? out : null;
}
let impArm = false;
$('#imp').addEventListener('input', () => { impArm = false; $('#bimp').textContent = 'Importovať'; });
$('#bimp').onclick = () => {
  if (!me || !canWrite) return;
  let list = null;
  try { list = parseImport(JSON.parse($('#imp').value)); } catch { list = null; }
  if (!list) { toast('Text nie je platná záloha'); return; }
  const n = list.filter(([p]) => p.startsWith('items/')).length, nt = list.filter(([p]) => p.startsWith('periods/')).length;
  const what = [n ? `${n} položiek` : '', nt ? `${nt} zápisov` : ''].filter(Boolean).join(' a ') || 'nastavenia';
  if (!impArm) { impArm = true; $('#bimp').textContent = `Naozaj vložiť ${what}?`; return; }
  impArm = false; $('#bimp').textContent = 'Importovať';
  db.batchSet(list).catch(werr);
  $('#imp').value = '';
  toast(`Vložené: ${what}`);
};

/* ---------- item dialog ---------- */
$('#dgrp').innerHTML = GR.map(g => `<option value="${g.id}">${g.name}</option>`).join('');
$('#dmonth').innerHTML = '<option value="">neurčený</option>' + MN.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
let editId = null, editKey = '';
const syncMonth = () => { $('#dmw').hidden = $('#dgrp').value !== 'rocne'; $('#dcntw').hidden = !editId || !monthly($('#dgrp').value); };
$('#dgrp').onchange = syncMonth;
function fillFrom(sel) {
  const c = periodOf(today0(), S.payday), opts = [];
  for (let i = 0; i < 25; i++) { const P = periodOf(new Date(c.start.getFullYear(), c.start.getMonth() + i, S.payday), S.payday); opts.push(P.key); }
  if (sel && !opts.includes(sel)) opts.unshift(sel);
  $('#dfrom').innerHTML = opts.map(k => `<option value="${k}">${keyLabel(k)}</option>`).join('');
  $('#dfrom').value = sel || opts[1];
}
function openDlg(id, grp) {
  const it = id ? items.get(id) : null; if (id && !it) return;
  editId = id;
  $('#dtitle').textContent = id ? 'Upraviť položku' : 'Nová položka';
  $('#dname').value = it ? String(it.name || '') : '';
  $('#damt').value = it ? String(num(it.amount)).replace('.', ',') : '';
  $('#dgrp').value = it ? grpOf(it) : (grp || 'nutne');
  $('#dmonth').value = it && it.month ? String(Math.round(num(it.month))) : '';
  const nx = it ? nextOf(it) : null;
  $('#dnext').value = nx ? String(num(nx.amount)).replace('.', ',') : '';
  fillFrom(nx ? nx.from : '');
  $('#dchg').open = !!nx;
  $('#ddel').hidden = !id;
  editKey = curKey; $('#dper').textContent = plabel(viewP());
  $('#dcount').checked = !(id && skip.has(id));
  syncMonth(); $('#dlg').showModal();
}
$('#dcancel').onclick = () => $('#dlg').close();
// One tap deletes; "Späť" in the toast puts the item back under the same id.
function delItem(id) {
  const it = items.get(id); if (!it) return;
  const ref = db.doc('items/' + id), data = { ...it };
  ref.delete().catch(werr);
  toast(`Zmazané: ${String(it.name || 'položka').slice(0, 30)}`, 'Späť', () => ref.set(data).catch(werr));
}
$('#ddel').onclick = () => { const id = editId; $('#dlg').close(); delItem(id); };
$('#dform').addEventListener('submit', e => {
  e.preventDefault();
  if (!me) return;
  const name = $('#dname').value.trim().slice(0, 60), amount = parseAmt($('#damt').value);
  if (!name) { $('#dname').focus(); return; }
  if (!(amount >= 0)) { toast('Zadaj platnú sumu'); $('#damt').focus(); return; }
  const group = $('#dgrp').value, mv = $('#dmonth').value;
  const nv = $('#dnext').value.trim(), na = parseAmt(nv);
  if (nv && !(na >= 0)) { toast('Zadaj platnú novú sumu'); $('#dnext').focus(); return; }
  const next = nv ? { amount: na, from: $('#dfrom').value } : null;
  const id = editId || db.collection('items').doc().id, prev = editId ? items.get(editId) : null;
  const data = { ...(prev || {}), name, amount, group, month: group === 'rocne' && mv ? +mv : null, next, order: prev ? num(prev.order) : Date.now() };
  $('#dlg').close();
  db.doc('items/' + id).set(data).catch(werr);
  if (editId && editKey) {
    const ref = db.doc(`periods/${editKey}/skip/${id}`), was = editKey === curKey && skip.has(id);
    const want = monthly(group) && !$('#dcount').checked;
    if (want && !was) ref.set({ by: myName(), at: Date.now() }).catch(werr);
    else if (!want && was) ref.delete().catch(werr);
  }
});

/* ---------- entry dialog ---------- */
function delTx(key, id) {
  const t = key === curKey ? tx.get(id) : null; if (!t) return;
  const ref = db.doc(`periods/${key}/tx/${id}`), data = { ...t };
  ref.delete().catch(werr); pkAdd(effNeg(data));
  toast('Zápis zmazaný', 'Späť', () => { ref.set(data).catch(werr); pkAdd(effs(data)); });
}
const CATS = [...document.querySelectorAll('input[name=cat]')].map(r => r.value);
let txEdit = null;
const TT = [['out', 'Výdavok'], ['in', 'Príjem navyše'], ['atm', 'Výber z bankomatu'], ['save', 'Do sporenia'], ['unsave', 'Zo sporenia'], ['stash', 'Odložené bokom'], ['unstash', 'Zobraté z odložených']];
$('#ttype').innerHTML = TT.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
function syncTxType(e) {
  const ty = $('#ttype').value, m = MOVE[ty];
  $('#tcatw').hidden = ty !== 'out'; $('#tcashw').hidden = ty !== 'out' && ty !== 'in';
  $('#tcashl').textContent = ty === 'in' ? 'Prijaté v hotovosti' : 'Platené v hotovosti';
  $('#tsrcw').hidden = !m || !hasSrc(m);
  // A new type starts with its usual way; opening the dialog shows what the entry has.
  if (m && hasSrc(m)) setSrc('#tW', '#tA', '#tsrcw', m, e ? m.wDef : viaWallet(txEdit.data));
  syncWhoT();
}
function syncWhoT() {
  const ty = $('#ttype').value, m = MOVE[ty];
  showWho('t', ty === 'atm' || (m ? !!m.p[2] || (hasSrc(m) && $('#tW').checked) : $('#tcash').checked && (ty === 'out' || ty === 'in')), !!(m && m.p[2]));
}
$('#ttype').addEventListener('change', syncTxType);
for (const el of ['#tcash', '#tW', '#tA']) $(el).addEventListener('change', syncWhoT);
function openTx(id) {
  const t = tx.get(id); if (!t || !canWrite) return;
  txEdit = { id, key: curKey, data: { ...t } };
  const inc = t.type !== 'out' && !!t.type, cat = String(t.cat || 'Iné');
  $('#ttype').value = TT.some(([v]) => v === t.type) ? t.type : 'out';
  $('#tcash').checked = t.pay === 'cash';
  setWho('t', t.who === 1 ? 1 : 0);
  $('#tamt').value = String(num(t.amount)).replace('.', ',');
  $('#tcat').innerHTML = (CATS.includes(cat) || inc ? CATS : CATS.concat(cat)).map(c => `<option>${esc(c)}</option>`).join('');
  $('#tcat').value = inc ? 'Iné' : cat;
  $('#tnote').value = String(t.note || '');
  $('#tdate').value = YMD.test(t.date) ? t.date : ymd(today0());
  syncTxType(null); $('#tdlg').showModal();
}
$('#tcancel').onclick = () => $('#tdlg').close();
$('#tdel').onclick = () => { $('#tdlg').close(); if (txEdit) delTx(txEdit.key, txEdit.id); };
$('#tform').addEventListener('submit', e => {
  e.preventDefault();
  if (!me || !canWrite || !txEdit) return;
  const amount = parseAmt($('#tamt').value);
  if (!(amount > 0)) { toast('Zadaj sumu'); $('#tamt').focus(); return; }
  const date = $('#tdate').value;
  if (!YMD.test(date)) { toast('Zadaj dátum'); $('#tdate').focus(); return; }
  const type = $('#ttype').value, m = MOVE[type];
  const data = { ...txEdit.data, amount, type, cat: type === 'in' ? 'Príjem' : type === 'atm' ? ATM : m ? m.t : $('#tcat').value || 'Iné', note: $('#tnote').value.trim().slice(0, 120), date };
  if (m && hasSrc(m)) data.pay = $('#tW').checked ? 'cash' : 'acct';
  else if (m) { if (!(m === MOVE[txEdit.data.type] && txEdit.data.pay === 'cash')) delete data.pay; }
  else if (type !== 'atm' && $('#tcash').checked) data.pay = 'cash'; else delete data.pay;
  if (usesWho(data)) data.who = whoOf('t'); else delete data.who;
  pkAdd(effDiff(data, txEdit.data));
  const { id, key } = txEdit, P = periodOf(pYmd(date), S.payday);
  $('#tdlg').close();
  // Not awaited, as when adding: works offline too. A new date in another period moves the entry there.
  db.doc(`periods/${P.key}/tx/${id}`).set(data).catch(werr);
  if (P.key !== key) { db.doc(`periods/${key}/tx/${id}`).delete().catch(werr); toast(`Presunuté do obdobia ${plabel(P)}`); }
  else toast('Zápis upravený');
});

/* ---------- wallet, cash put aside, savings ---------- */
const CM = i => i === 1 ? { title: 'Odložená hotovosť', help: 'Zadaj, koľko máte spolu odložené bokom. Oprava sumy nemení to, čo zostáva do výplaty.' }
  : i === 0 || i === 3 ? { title: 'Peňaženka – ' + pname(i ? 1 : 0), wallet: 1, help: 'Zadaj, koľko je teraz v tejto peňaženke. Ďalej ju appka upravuje sama: výber z bankomatu ju zvýši, výdavok „v hotovosti“ zníži.' }
  : { title: 'Sporenie – ' + pname(i === 4 ? 1 : 0), help: 'Zadaj, koľko je v tomto sporení. Oprava sumy nemení to, čo zostáva do výplaty.' };
let cmode = 0;
const cashDiff = () => { const v = parseAmt($('#camt').value); return CM(cmode).wallet && v >= 0 ? Math.round((pk[cmode] - v) * 100) / 100 : 0; };
function syncCashDiff() { const d = cashDiff(); $('#cdiffw').hidden = !(d > 0); $('#cdiffv').textContent = eur(d); }
function openPocket(i) {
  if (!canWrite) return;
  cmode = i; $('#ctitle').textContent = CM(i).title; $('#chelp').textContent = CM(i).help;
  $('#camt').value = (Math.round(pk[i] * 100) / 100).toFixed(2).replace('.', ',');
  $('#cdiff').checked = true; syncCashDiff(); $('#cdlg').showModal();
}
PK.forEach((_, i) => { $('#bpk' + i).onclick = () => openPocket(i); });
$('#camt').addEventListener('input', syncCashDiff);
$('#ccancel').onclick = () => $('#cdlg').close();
$('#cform').addEventListener('submit', e => {
  e.preventDefault();
  if (!me || !canWrite) return;
  const v = parseAmt($('#camt').value);
  if (!(v >= 0)) { toast('Zadaj sumu'); $('#camt').focus(); return; }
  const d = cashDiff();
  $('#cdlg').close();
  db.doc('cash/' + PK[cmode]).set({ cents: Math.round(v * 100), by: myName(), at: Date.now() }).catch(werr);
  if (d > 0 && $('#cdiff').checked) {
    // The wallet is already set above, so this entry must not move it again.
    const date = ymd(today0()), P = periodOf(today0(), S.payday);
    db.doc('periods/' + P.key).collection('tx').doc().set({ amount: d, type: 'out', pay: 'cash', who: cmode === 3 ? 1 : 0, cat: 'Iné', note: 'Minuté z hotovosti', date, by: myName(), at: Date.now() }).catch(werr);
    toast(`Hotovosť ${eur(v)} · zapísaný výdavok ${eur(d)}${P.key === curKey ? '' : ' do obdobia ' + plabel(P)}`);
  } else toast(`${CM(cmode).title}: ${eur(v)}`);
});

let mv = null;
function openMove(type, id) {
  const m = MOVE[type], t = id ? tx.get(id) : null;
  if (!m || !canWrite || (id && !t)) return;
  mv = { type, id, key: curKey, data: t ? { ...t } : null };
  $('#mtitle').textContent = m.dlg; $('#mhelp').textContent = m.help;
  $('#msrcw').hidden = !hasSrc(m);
  if (hasSrc(m)) setSrc('#mW', '#mA', '#msrcw', m, t ? viaWallet(t) : m.wDef);
  setWho('m', t ? (t.who === 1 ? 1 : 0) : mySlot()); syncWhoM();
  $('#mamt').value = t ? String(num(t.amount)).replace('.', ',') : '';
  $('#mnote').value = t ? String(t.note || '') : '';
  $('#mdate').value = t && YMD.test(t.date) ? t.date : ymd(today0());
  $('#mdel').hidden = !id;
  $('#mdlg').showModal();
}
function syncWhoM() { const m = mv && MOVE[mv.type]; if (m) showWho('m', !!m.p[2] || (hasSrc(m) && $('#mW').checked), !!m.p[2]); }
for (const el of ['#mW', '#mA']) $(el).addEventListener('change', syncWhoM);
$('#mcancel').onclick = () => $('#mdlg').close();
$('#hbtn').onclick = openCalc;
$('#xclose').onclick = () => $('#xdlg').close();
$('#xdlg').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });
$('#mdel').onclick = () => { $('#mdlg').close(); if (mv && mv.id) delTx(mv.key, mv.id); };
$('#mform').addEventListener('submit', e => {
  e.preventDefault();
  if (!me || !canWrite || !mv) return;
  const amount = parseAmt($('#mamt').value);
  if (!(amount > 0)) { toast('Zadaj sumu'); $('#mamt').focus(); return; }
  const date = $('#mdate').value;
  if (!YMD.test(date)) { toast('Zadaj dátum'); $('#mdate').focus(); return; }
  const m = MOVE[mv.type], P = periodOf(pYmd(date), S.payday);
  const data = { ...(mv.data || { by: myName(), at: Date.now() }), amount, type: mv.type, cat: m.t, note: $('#mnote').value.trim().slice(0, 120), date, pay: $('#mW').checked ? 'cash' : 'acct' };
  if (!hasSrc(m)) { if (mv.data && mv.data.pay === 'cash') data.pay = 'cash'; else delete data.pay; }
  if (usesWho(data)) data.who = whoOf('m'); else delete data.who;
  $('#mdlg').close();
  if (mv.id) {
    pkAdd(effDiff(data, mv.data));
    db.doc(`periods/${P.key}/tx/${mv.id}`).set(data).catch(werr);
    if (P.key !== mv.key) { db.doc(`periods/${mv.key}/tx/${mv.id}`).delete().catch(werr); toast(`Presunuté do obdobia ${plabel(P)}`); }
    else toast('Zápis upravený');
  } else {
    db.doc('periods/' + P.key).collection('tx').doc().set(data).catch(werr);
    pkAdd(effs(data));
    toast(P.key === curKey ? `${m.t}: ${eur(amount)}` : `${m.t}: ${eur(amount)} · zapísané do obdobia ${plabel(P)}`);
  }
});

/* ---------- people ---------- */
for (const el of ['#pn0', '#pn1', '#ms0', '#ms1']) $(el).addEventListener('input', () => { peopleDirty = true; });
for (const el of ['#ms0', '#ms1']) $(el).addEventListener('change', () => { peopleDirty = true; });
$('#bpeople').onclick = () => {
  if (!me || !canWrite) return;
  const names = [$('#pn0').value.trim().slice(0, 20), $('#pn1').value.trim().slice(0, 20)];
  const slots = { ...people.slots };
  if (me.uid) slots[me.uid] = $('#ms1').checked ? 1 : 0;
  peopleDirty = false;
  db.doc('settings/people').set({ names, slots }).catch(werr);
  toast('Uložené');
};

/* ---------- login ---------- */
function authMsg(err) {
  const c = err && err.code || '';
  if (/invalid-credential|wrong-password|user-not-found|invalid-email|missing-password/.test(c)) return 'Nesprávny e-mail alebo heslo.';
  if (/too-many-requests/.test(c)) return 'Príliš veľa pokusov. Skús to o chvíľu.';
  if (/network-request-failed/.test(c)) return 'Nie si pripojený na internet.';
  if (/user-disabled/.test(c)) return 'Tento účet je zablokovaný.';
  return 'Prihlásenie sa nepodarilo.';
}
$('#login').addEventListener('submit', async e => {
  e.preventDefault();
  const em = $('#lemail').value.trim(), pw = $('#lpass').value, b = $('#lbtn');
  if (!em || !pw) return;
  b.disabled = true; $('#lerr').textContent = '';
  try { await auth.signIn(em, pw); $('#lpass').value = ''; }
  catch (err) { $('#lerr').textContent = authMsg(err); }
  finally { b.disabled = false; }
});
$('#forgot').onclick = async () => {
  const em = $('#lemail').value.trim();
  if (!em) { $('#lerr').textContent = 'Najprv napíš svoj e-mail.'; $('#lemail').focus(); return; }
  try { await auth.reset(em); $('#lerr').textContent = 'Ak účet existuje, prišiel ti e-mail s odkazom na nové heslo.'; }
  catch (err) { $('#lerr').textContent = authMsg(err); }
};

/* ---------- start ---------- */
addEventListener('hashchange', () => { route(); scrollTo(0, 0); });
addEventListener('online', netBanner);
addEventListener('offline', netBanner);
document.addEventListener('visibilitychange', () => { if (!document.hidden && me) { subPeriod(); render(); } });

$('#date').value = ymd(today0());
syncType(); route();

/* ---------- updates ---------- */
$('#ver').textContent = String(BUILD);
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const sw = navigator.serviceWorker, hadCtl = !!sw.controller;
  let reloading = false;
  // A new version took over: load it now, unless something is being typed.
  sw.addEventListener('controllerchange', () => {
    if (!hadCtl || reloading) return;
    const a = document.activeElement, busy = $('#dlg').open || $('#tdlg').open || $('#cdlg').open || $('#mdlg').open || $('#amt').value || $('#imp').value || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
    if (busy) toast('Je pripravená nová verzia appky', 'Načítať', () => location.reload());
    else { reloading = true; location.reload(); }
  });
  sw.register('./sw.js').then(reg => {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
}
$('#bupd').onclick = async () => {
  if (!navigator.onLine) { toast('Najprv sa pripoj na internet'); return; }
  $('#bupd').disabled = true;
  try {
    if ('serviceWorker' in navigator) for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    if (self.caches) for (const k of await caches.keys()) await caches.delete(k);
  } catch (e) { console.warn(e); }
  location.reload();
};

if (!configured) show('setup');
else {
  init();
  auth.onChange(u => {
    if (u) { me = u; show('app'); startData(); render(); }
    else { stopData(); me = null; show('login'); }
  });
}
