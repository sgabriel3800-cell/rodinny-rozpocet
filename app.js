import { configured, init, db, auth } from './store.js';

// Shown in Nastavenia; keep equal to the number in sw.js VERSION.
const BUILD = 32;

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
// Sum of an item in the period with key YYYY-MM: an amount set for that one period wins; otherwise the
// planned new amount applies from its period on, and the usual amount before it.
const perOf = it => {
  const o = it && it.per, r = {};
  if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) if (KEY.test(k) && v !== null && v !== '' && isFinite(+v) && +v >= 0) r[k] = num(v);
  return r;
};
const baseFor = (it, key) => { const n = nextOf(it); return n && key >= n.from ? num(n.amount) : num(it.amount); };
const hasPer = (it, key) => Object.hasOwn(perOf(it), key);
// Income is entered for each month on its own: from INC_FROM on, a month without its income counts 0 €.
// Earlier months keep the usual amount they were counted with.
const INC_FROM = '2027-01';
const incAsk = (it, key) => grpOf(it) === 'prijem' && key >= INC_FROM;
const amountFor = (it, key) => { const p = perOf(it); return Object.hasOwn(p, key) ? p[key] : incAsk(it, key) ? 0 : baseFor(it, key); };
const IC = {
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  del: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>'
};

let me = null, canWrite = true, noAccess = false;
// Pockets kept in cents, cash/{id}: a wallet for each of the two people (main, main2), the shared cash put aside at
// home (stash) and the bank accounts. Entries move money between them.
let pk = new Map(), pkLoaded = false;
const pkv = id => pk.get(id) || 0;
// settings/accounts: { list: [{ id, who, name, gone? }] }. Until it is saved for the first time, each person has one
// account without a name: the pocket that used to be their savings (cash/save, cash/save2).
const ACC0 = [{ id: 'save', who: 0, name: '' }, { id: 'save2', who: 1, name: '' }];
let accs = [], accLoaded = false;
const accsOf = w => accs.filter(a => a.who === w && !a.gone);
const accBy = id => accs.find(a => a.id === id);
function readAccs(d) {
  if (!d || !Array.isArray(d.list)) return ACC0;
  return d.list.filter(a => a && ID.test(a.id) && !['main', 'main2', 'stash'].includes(a.id))
    .map(a => ({ id: a.id, who: a.who === 1 ? 1 : 0, name: String(a.name || '').slice(0, 30), ...(a.gone ? { gone: true } : {}) }));
}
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
// s: change of the cash put aside per euro; the money comes from, or goes to, the chosen wallet or account.
// a: change of the chosen account alone. b: +1 adds to "Zostáva", −1 takes from it, 0 leaves it.
const MOVE = {
  stash: { t: 'Odložené bokom', s: 1, b: -1, dlg: 'Odložiť hotovosť', help: 'Peniaze dáš bokom. Odrátajú sa z toho, čo zostáva do výplaty.' },
  unstash: { t: 'Zobraté z odložených', s: -1, b: 1, dlg: 'Zobrať z odložených', help: 'Keď si odložené peniaze fyzicky zoberieš. Pribudnú k tomu, čo zostáva do výplaty.' },
  save: { t: 'Pripísané na účet', a: 1, b: 0, dlg: 'Pripísať na účet', help: 'Napríklad výplata. Zvýši sa len stav účtu, rozpočet sa nezmení.' },
  unsave: { t: 'Odpísané z účtu', a: -1, b: 0, dlg: 'Odpísať z účtu', help: 'Zníži sa len stav účtu, rozpočet sa nezmení. Výdavky a odškrtnuté platby sem nepíš, tie sa odrátajú samé.' },
};
// Entry fields for the money's other side: pay 'cash' = a wallet, acc = an account, who = whose (missing: the first
// person). An expense or income without either was entered before the accounts existed and changes no balance.
const viaWallet = t => t.pay ? t.pay === 'cash' : !!(MOVE[t.type] && MOVE[t.type].s);
const walletOf = t => t.who === 1 ? 'main2' : 'main';
// Entries from the time the accounts were savings have no acc: they belong to that person's first account.
const accOf = t => t.acc || (MOVE[t.type] && MOVE[t.type].a ? (t.who === 1 ? 'save2' : 'save') : '');
const usesWho = t => t.type === 'atm' || !!accOf(t) || viaWallet(t);
// What an entry changes: { pocket id: euros }.
function effs(t) {
  const v = num(t.amount), m = MOVE[t.type], r = {}, add = (id, x) => { if (id) r[id] = (r[id] || 0) + x; };
  if (m) {
    if (m.s) add('stash', m.s * v); else add(accOf(t), m.a * v);
    const o = -(m.s || m.a) * v;
    if (viaWallet(t)) add(walletOf(t), o); else if (m.s) add(t.acc, o);
  } else if (t.type === 'atm') { add(walletOf(t), v); add(t.acc, -v); }
  else add(t.pay === 'cash' ? walletOf(t) : t.acc, t.type === 'in' ? v : -v);
  return r;
}
const effNeg = t => Object.fromEntries(Object.entries(effs(t)).map(([id, v]) => [id, -v]));
function effDiff(n, o) { const r = effs(n); for (const [id, v] of Object.entries(effs(o))) r[id] = (r[id] || 0) - v; return r; }
function pkAdd(d) {
  for (const [id, v] of Object.entries(d)) { const c = Math.round(v * 100); if (c) W.bump('cash/' + id, 'cents', c, { by: myName(), at: Date.now() }); }
}
const accName = id => { const a = accBy(id); return (a && a.name) || ''; };
const accText = id => { const a = accBy(id); return `${accName(id) || 'účet'} – ${pname(a ? a.who : 0)}`; };
// In words, where the money of an entry came from or went to; empty when it was not said.
function srcText(t) {
  const m = MOVE[t.type], acc = accOf(t), nm = pname(t.who === 1 ? 1 : 0), n = accName(acc);
  if (t.type === 'atm') return `${acc ? `z účtu ${n}`.trim() + ' ' : ''}do peňaženky – ${nm}`;
  if (m && m.s) return viaWallet(t) ? `${m.s > 0 ? 'z peňaženky' : 'do peňaženky'} – ${nm}` : (m.s > 0 ? 'z účtu' : 'na účet') + (acc ? ' ' + accText(acc).replace(/^účet – /, '– ') : '');
  if (!m && t.pay === 'cash') return 'v hotovosti – ' + nm;
  return acc ? accText(acc) : '';
}

/* ---------- where the money comes from ---------- */
// The same picker in the add form (add), the entry dialog (t), the move dialog (m), when a payment is ticked for the first
// time (p) and in the payment's dialog (d): first whose, then one of that person's accounts or the wallet.
// val: what was tapped, for each person; null = nothing yet, so the usual one applies (open: none is chosen until tapped).
const ASK = {
  out: { q: 'Z čoho platíš', cash: 'Hotovosť' }, in: { q: 'Kam to prišlo', cash: 'Hotovosť' }, atm: { q: 'Z účtu' },
  stash: { q: 'Odkiaľ', cash: 'Peňaženka', first: 1 }, unstash: { q: 'Kam', cash: 'Peňaženka', first: 1 },
  save: { q: 'Na účet' }, unsave: { q: 'Z účtu' },
  bill: { q: 'Platí sa z', cash: 'Hotovosť', none: 'Neodrátať' },
};
const SRC = {
  add: { id: 'wh', type: 'out', val: [null, null] },
  t: { id: 'twh', type: 'out', val: [null, null] },
  m: { id: 'mwh', type: 'stash', val: [null, null] },
  p: { id: 'pwh', type: 'bill', val: [null, null] },
  d: { id: 'dwh', type: 'bill', val: [null, null] },
};
const whoOf = g => $(`#${SRC[g].id}1`).checked ? 1 : 0;
const setWho = (g, v) => { $(`#${SRC[g].id}${v ? 1 : 0}`).checked = true; };
// The account each person used last on this phone is the one offered next time.
const lastKey = () => 'rozpocet.acc.' + ((me && me.uid) || '');
function lastAccs() { try { const a = JSON.parse(localStorage.getItem(lastKey()) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; } }
function keepAcc(w, id) { const a = lastAccs(); a[w] = id; try { localStorage.setItem(lastKey(), JSON.stringify([a[0] || '', a[1] || ''])); } catch { /* not kept */ } }
function srcOpts(g) {
  const s = SRC[g], q = ASK[s.type], w = whoOf(g);
  // A removed account stays on offer only for the entry that used it.
  const o = accs.filter(a => a.who === w && (!a.gone || a.id === s.keep)).map(a => [a.id, a.name || 'Účet']);
  if (s.keep && s.keepWho === w && !accBy(s.keep)) o.push([s.keep, 'Zrušený účet']);
  // Nobody's account to choose (or not loaded yet): "from an account" without saying which; no balance changes.
  if (q.cash && !s.none && !q.none && !o.length) o.push(['', 'Účet']);
  if (q.cash) o[q.first ? 'unshift' : 'push'](['cash', q.cash]);
  if (q.none) o.push(['', q.none]); else if (s.none && !(MOVE[s.type] && MOVE[s.type].a)) o.push(['', 'Neurčené']);
  return o;
}
function srcOf(g) {
  const s = SRC[g], w = whoOf(g), o = srcOpts(g), has = v => o.some(([x]) => x === v), l = lastAccs()[w];
  return has(s.val[w]) ? s.val[w] : s.open ? null : ASK[s.type].first ? 'cash' : has(l) ? l : o.length ? o[0][0] : '';
}
function drawSrc(g) {
  const s = SRC[g], q = ASK[s.type], o = srcOpts(g), v = srcOf(g), box = $(`#${s.id}s`), hint = $(`#${s.id}h`);
  const h = o.map(([x, l], i) => `<input type="radio" name="${s.id}s" id="${s.id}s${i}" value="${esc(x)}"><label for="${s.id}s${i}">${esc(l)}</label>`).join('');
  if (s.html !== h) box.innerHTML = s.html = h;
  for (const r of box.querySelectorAll('input')) r.checked = r.value === v;
  box.hidden = !o.length;
  $(`#${s.id}ol`).textContent = s.type === 'atm' && !o.length ? 'Čia peňaženka' : q.q;
  hint.textContent = s.type === 'atm' ? `Peniaze pribudnú v peňaženke – ${pname(whoOf(g))}.`
    : s.type !== 'bill' ? (o.length ? '' : `${pname(whoOf(g))} zatiaľ nemá účet.`)
    : v === null ? 'Zatiaľ nevybrané – kým nevyberieš, platba sa sama neodškrtne.' : v === '' ? 'Odškrtnutie nezmení stav žiadneho účtu.'
    : s.done ? 'V tomto období je už odškrtnutá. Z účtu sa odráta až pri ďalšom odškrtnutí.' : '';
  hint.hidden = !hint.textContent;
}
for (const g of Object.keys(SRC)) {
  const s = SRC[g];
  for (const i of [0, 1]) $(`#${s.id}${i}`).addEventListener('change', () => drawSrc(g));
  $(`#${s.id}s`).addEventListener('change', e => {
    const v = e.target.value, w = whoOf(g);
    // Cash stays cash when the person is changed; an account is chosen for each person on its own.
    if (v === 'cash' || v === '') s.val = [v, v];
    else { const other = s.val[1 - w]; s.val = w ? [other, v] : [v, other]; if (other === 'cash' || other === '') s.val[1 - w] = null; }
    drawSrc(g);
  });
}
// Opens the picker of a dialog for an entry (or null for a new one).
function startSrc(g, type, t) {
  const s = SRC[g], acc = t ? accOf(t) : '', cash = t && (MOVE[t.type] && MOVE[t.type].a ? false : viaWallet(t));
  const a = acc && accBy(acc), w = !t ? mySlot() : a && !cash ? a.who : t.who === 1 ? 1 : 0;
  s.type = type; s.keep = acc; s.keepWho = w; s.none = !!t && !cash && !acc;
  setWho(g, s.none && t.type !== 'atm' ? mySlot() : w);
  s.val = !t ? [null, null] : cash ? ['cash', 'cash'] : acc ? (w ? [null, acc] : [acc, null]) : ['', ''];
  drawSrc(g);
}
// Puts the choice into an entry. old: the entry before the change.
function putSrc(d, g, old) {
  const v = srcOf(g), m = MOVE[d.type];
  delete d.pay; delete d.acc; delete d.who;
  if (v === 'cash') d.pay = 'cash'; else if (v) d.acc = v;
  if (m && m.s && v !== 'cash') d.pay = 'acct';
  // Savings that were once taken from the wallet still go back to it.
  if (m && m.a && old && old.type === d.type && old.pay === 'cash') d.pay = 'cash';
  if (v || d.type === 'atm') d.who = whoOf(g);
  return d;
}
// What a regular payment is paid from: an account, 'cash' (the wallet of it.who), '' = chosen not to count,
// null = not chosen yet, or the account is gone.
const billSrc = (it, l = accs) => it.pay === 'cash' ? 'cash' : it.acc === '' ? '' : it.acc && l.some(a => a.id === it.acc && !a.gone) ? it.acc : null;
const setBill = ({ acc, pay, who, ...it }, v, w) => ({ ...it, ...(v === 'cash' ? { pay: 'cash', who: w } : { acc: v }) });
const billText = o => o.pay === 'cash' ? 'hotovosť – ' + pname(o.who === 1 ? 1 : 0) : o.acc ? accText(o.acc) : '';
function startBill(g, it) {
  const s = SRC[g], v = billSrc(it), a = v && accBy(v);
  setWho(g, a ? a.who : v === 'cash' ? (it.who === 1 ? 1 : 0) : mySlot());
  s.val = v === null || v === '' || v === 'cash' ? [v, v] : a.who ? [null, v] : [v, null];
  drawSrc(g);
}
// periods/{key}/paid/{itemId}: a ticked payment keeps how much it took and from where, so unticking gives back
// exactly that. Without a source (ticked before the accounts, or not to be counted) it changes no balance.
const took = p => !!p && (p.pay === 'cash' || !!p.acc);
const asOut = p => ({ ...p, type: 'out' });
function paidDoc(it, key, l = accs) {
  const v = billSrc(it, l), d = { by: myName(), at: Date.now() };
  return v ? { ...d, amount: amountFor(it, key), ...(v === 'cash' ? { pay: 'cash', who: it.who === 1 ? 1 : 0 } : { acc: v }) } : d;
}
function nameWho() {
  for (const p of [...Object.values(SRC).map(s => s.id), 'awh']) for (const i of [0, 1]) $(`label[for=${p}${i}]`).textContent = pname(i);
  for (const [id, i] of [['main', 0], ['main2', 1]]) { $('#pkn-' + id).textContent = pname(i); $('#bpk-' + id).setAttribute('aria-label', 'Opraviť peňaženku – ' + pname(i)); }
}

/* ---------- undo ---------- */
// Each change made on this phone is kept as one step (the last 20, for 7 days) with what every document it
// touched held before, so "Späť" can put it back. Pocket amounts are undone by the opposite bump, so what the
// other phone did to them meanwhile stays.
let undoRec = null, lastSet = null, lastPeople = null, lastAccDoc = null;
const UNDO_MAX = 20, UNDO_DAYS = 7;
const clone = v => v == null ? null : JSON.parse(JSON.stringify(v));
function prevOf(path) {
  const s = path.split('/');
  if (s[0] === 'items' && s.length === 2) return clone(items.get(s[1]));
  if (s[0] === 'trash' && s.length === 2) return clone(trash.get(s[1]));
  if (s[0] === 'cash' && s.length === 2) return !pkLoaded ? undefined : pk.has(s[1]) ? { cents: Math.round(pk.get(s[1]) * 100) } : null;
  if (path === 'settings/main') return clone(lastSet);
  if (path === 'settings/people') return clone(lastPeople);
  if (path === 'settings/accounts') return clone(lastAccDoc);
  if (s[0] === 'periods' && s.length === 4) {
    // Only the shown period is loaded; what is written into another one is a new document there.
    if (s[1] !== curKey) return null;
    const m = s[2] === 'tx' ? tx : s[2] === 'paid' ? paid : s[2] === 'skip' ? skip : null;
    return m ? clone(m.get(s[3])) : undefined;
  }
  return undefined;
}
function rec(path) {
  if (!undoRec || undoRec.some(o => o.p === path)) return;
  const prev = prevOf(path);
  if (prev !== undefined) undoRec.push({ p: path, prev });
}
// Writes that "Späť" can undo.
const W = {
  set(path, data) { rec(path); db.doc(path).set(data).catch(werr); },
  del(path) { rec(path); db.doc(path).delete().catch(werr); },
  bump(path, field, n, extra) { if (undoRec) undoRec.push({ b: path, f: field, n }); db.doc(path).bump(field, n, extra).catch(werr); },
  batch(ops) { for (const o of ops) rec(o[1]); db.batch(ops).catch(werr); },
};
const undoKey = () => 'rozpocet.undo.' + ((me && me.uid) || '');
function undoList() {
  let a = [];
  try { a = JSON.parse(localStorage.getItem(undoKey()) || '[]'); } catch { a = []; }
  const old = Date.now() - UNDO_DAYS * 864e5;
  return Array.isArray(a) ? a.filter(x => x && Array.isArray(x.ops) && num(x.at) > old) : [];
}
function undoSave(a) {
  try { localStorage.setItem(undoKey(), JSON.stringify(a.slice(-UNDO_MAX))); } catch { /* not kept */ }
  renderUndo();
}
// Runs fn, which writes through W, and keeps what it changed as one step. Returns the step's id.
function act(label, fn) {
  undoRec = [];
  let ops;
  try { fn(); } finally { ops = undoRec; undoRec = null; }
  if (!ops.length) return '';
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6), a = undoList();
  a.push({ id, label: String(label).slice(0, 60), at: Date.now(), ops });
  undoSave(a);
  return id;
}
// Puts back what the ops changed and returns the ops that would redo them.
function revert(ops) {
  undoRec = [];
  try {
    const sets = [];
    for (const o of ops.slice().reverse()) {
      if (o.b) W.bump(o.b, o.f, -o.n, { by: myName(), at: Date.now() });
      else sets.push(o.prev === null ? ['del', o.p] : ['set', o.p, o.prev]);
    }
    if (sets.length) W.batch(sets);
    return undoRec;
  } finally { undoRec = null; }
}
// Undoes the last step, or the step with this id (the "Späť" of a toast).
function undo(id) {
  if (!me || !canWrite) return;
  const a = undoList(), i = id ? a.findIndex(x => x.id === id) : a.length - 1;
  if (i < 0) { renderUndo(); return; }
  const [step] = a.splice(i, 1);
  undoSave(a);
  const inv = revert(step.ops);
  toast('Vrátené: ' + step.label, 'Znova', () => {
    const b = undoList();
    b.push({ ...step, at: Date.now(), ops: revert(inv) });
    undoSave(b); toast('Znova: ' + step.label);
  });
}
function renderUndo() {
  const a = me && canWrite ? undoList() : [], b = $('#undo');
  b.hidden = !a.length;
  if (a.length) b.setAttribute('aria-label', 'Späť: ' + a[a.length - 1].label);
}
let S = { payday: 15, reserve: true }, setLoaded = false, itemsLoaded = false, itemsServer = false, txLoaded = false, paidLoaded = false;
let autoTo = '', autoBusy = false, autoErr = false, autoRun = false, autoT = 0;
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

// items.day: the day of the month a payment goes out, 1–31; a shorter month uses its last day. 0 = not set.
const dayOf = it => { const d = Math.round(num(it.day)); return d >= 1 && d <= 31 ? d : 0; };
const dm = d => `${d.getDate()}.\u00a0${d.getMonth() + 1}.`;
// The date a payment goes out in period P, or null (no day set, or a yearly payment due at another time).
function dueIn(it, P) {
  const d = dayOf(it), ym = grpOf(it) === 'rocne' ? Math.round(num(it.month)) : 0;
  if (!d) return null;
  for (let i = 0; i < 2; i++) {
    const y = P.start.getFullYear(), m = P.start.getMonth() + i, x = new Date(y, m, Math.min(d, new Date(y, m + 1, 0).getDate()));
    if (x >= P.start && x < P.end && (grpOf(it) !== 'rocne' || x.getMonth() + 1 === ym)) return x;
  }
  return null;
}
function dueText(x) {
  const n = Math.round((x - today0()) / 864e5);
  return n < 0 ? `<span class="late">mala odísť ${dm(x)}</span>` : 'odchádza ' + (n === 0 ? 'dnes' : n === 1 ? 'zajtra' : dm(x));
}

// Payments that go out after day `from` up to and including day `to` (YYYY-MM-DD): [id, item, period key], oldest first.
function dueBetween(its, payday, from, to) {
  const out = [], end = pYmd(to);
  for (let P = periodOf(pYmd(from), payday); P.start <= end; P = periodOf(P.end, payday)) {
    for (const [id, it] of its) { const x = grpOf(it) === 'prijem' ? null : dueIn(it, P); if (x && ymd(x) > from && ymd(x) <= to) out.push([id, it, P.key, ymd(x)]); }
  }
  return out.sort((a, b) => a[3] < b[3] ? -1 : a[3] > b[3] ? 1 : 0);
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
  t.hidden = false; clearTimeout(tt); tt = setTimeout(() => { t.hidden = true; }, act ? 10000 : 3000);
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
  for (const p of paid.values()) if (p.pay === 'cash') cashOut += num(p.amount);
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
  for (const [, it, a] of by.prijem) row(it.name, a, hasPer(it, vk) ? 'zadané za toto obdobie' : incAsk(it, vk) ? 'za toto obdobie ešte nezadané – ráta sa 0 €' : 'bežná suma');
  for (const [, x] of txOf(x => x.type === 'in')) row(x.note || 'Príjem navyše', num(x.amount), 'príjem navyše · ' + d(x.date));
  if (c.back > 0) { grp('Zobraté z odložených', c.back, '+', 'var(--save)'); for (const [, x] of txOf(x => MOVE[x.type] && MOVE[x.type].b > 0)) row(x.note || 'Zobraté z odložených', num(x.amount), d(x.date)); }
  for (const g of GR.filter(g => monthly(g.id))) {
    if (!(c.g[g.id] > 0)) continue;
    grp(g.name, c.g[g.id], '−', g.c);
    for (const [id, it, a] of by[g.id]) row(it.name, a, [paid.has(id) ? '✓ zaplatené' : '', hasPer(it, vk) ? 'suma len pre toto obdobie' : ''].filter(Boolean).join(' · '));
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
  N.push('Stav účtov a peňaženiek sa do výpočtu nepočíta.');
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
  // Income differs every month: until this period's real income is entered, the usual amount is counted.
  const miss = off >= 0 && canWrite ? incomes().filter(([, it]) => incAsk(it, P.key) && !hasPer(it, P.key)) : [];
  const none = off >= 0 && canWrite && itemsServer && !incomes().length;
  $('#incask').hidden = !miss.length && !none;
  $('#incask').textContent = none ? 'Zatiaľ tu nie je žiadny príjem – pridaj ho →' : miss.length === incomes().length ? 'Príjem za toto obdobie ešte nie je zadaný – zadaj ho →' : `Zadaj ešte príjem: ${miss.map(([, it]) => it.name).join(', ')} →`;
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

const CASH_OFF = 'rozpocet.hidecash';
const cashOff = () => { try { return localStorage.getItem(CASH_OFF) === '1'; } catch { return false; } };
$('#showcash').addEventListener('change', e => {
  try { localStorage.setItem(CASH_OFF, e.target.checked ? '0' : '1'); } catch { /* not kept */ }
  render();
  toast(e.target.checked ? 'Hotovosť a účty sa ukazujú na Prehľade' : 'Hotovosť a účty sú na Prehľade schované');
});
function renderCash(c) {
  // Balances are as of today whatever period is shown; moves are filed by their date.
  $('#pknow').hidden = off === 0;
  for (const id of ['main', 'main2', 'stash']) { const v = pkv(id), el = $('#pk-' + id); el.textContent = pkLoaded ? eur(v) : '…'; el.classList.toggle('neg', v < 0); $('#bpk-' + id).hidden = !canWrite; }
  renderAccs();
  const live = accs.filter(a => !a.gone);
  for (const b of document.querySelectorAll('[data-move]')) b.hidden = !canWrite || (!!MOVE[b.dataset.move].a && !live.length);
  $('#accadd').hidden = !canWrite || !accLoaded;
  const hot = pkv('main') + pkv('main2') + pkv('stash');
  $('#pksum').textContent = pkLoaded ? `Hotovosť spolu ${eur(hot)} · aj s účtami ${eur(live.reduce((x, a) => x + pkv(a.id), hot))}` : '';
  // The folded bar shows no amounts, and the section can be left out of this phone altogether.
  $('#cashmini').textContent = 'Sumy sú skryté – ťukni pre zobrazenie';
  $('#cashsec').hidden = cashOff();
  $('#showcash').checked = !cashOff();
  const s = [];
  if (c.atm > 0) s.push(`Výbery z bankomatu v tomto období ${eur(c.atm)}`);
  if (c.cashOut > 0) s.push(`minuté v hotovosti ${eur(c.cashOut)}`);
  $('#cashs').textContent = s.length ? s.join(' · ') : 'Výber z bankomatu hotovosť zvýši, výdavok „v hotovosti“ ju zníži.';
}

// One card for each person with their accounts.
function renderAccs() {
  $('#acchint').hidden = !canWrite || !accs.some(a => !a.gone && !a.name);
  $('#accs').innerHTML = [0, 1].map(w => {
    const li = accsOf(w).map(a => {
      const v = pkv(a.id), e = esc(a.id), n = a.name || 'Účet';
      return `<li><span class="an">${a.name || !canWrite ? esc(n) : `<button type="button" class="lnk" data-acc="${e}">Vyber banku</button>`}</span><b${v < 0 ? ' class="neg"' : ''} id="ac-${e}">${pkLoaded ? eur(v) : '…'}</b>${canWrite ? `<button type="button" class="ic" id="ae-${e}" data-acc="${e}" aria-label="Upraviť účet ${esc(n)} – ${esc(pname(w))}">${IC.edit}</button>` : ''}</li>`;
    }).join('');
    return `<div class="pk acc"><p class="ach">Účet ${esc(pname(w))}</p>${li ? `<ul class="acl">${li}</ul>` : `<p class="empty">${accLoaded ? 'Zatiaľ žiadny účet' : 'Načítavam…'}</p>`}</div>`;
  }).join('');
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
  const src = srcText(t); if (src) meta.push(src);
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
  // With the accounts hidden on this phone, entries that change only an account are left out too; they do not touch the budget.
  const a = txSorted().filter(([, t]) => !(cashOff() && (t.type === 'save' || t.type === 'unsave'))), spent = a.reduce((s, [, t]) => s + (isSpend(t) ? num(t.amount) : 0), 0);
  $('#txmini').textContent = !txLoaded ? '' : a.length ? `${zapisy(a.length)} · bežné výdavky ${eur(spent)}` : 'V tomto období zatiaľ nič';
  $('#txl').innerHTML = a.length ? a.map(([id, t]) => {
    const d = pYmd(t.date), mv = MOVE[t.type], inc = t.type === 'in', atm = t.type === 'atm', plus = inc || (mv && mv.b > 0), bare = atm || (mv && !mv.b);
    const title = mv ? mv.t : inc ? (t.note || 'Príjem') : atm ? ATM : (t.cat || 'Iné');
    const meta = [`${d.getDate()}. ${d.getMonth() + 1}.`];
    if (!inc && t.note) meta.push(t.note);
    const src = srcText(t); if (src) meta.push(src);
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
    // In the order they go out; those without a day stay at the end as they were.
    if (monthly(g.id)) rows.sort((a, b) => (dueIn(a[1], P) || P.end) - (dueIn(b[1], P) || P.end));
    const mon = monthly(g.id), sum = rows.reduce((a, [id, it]) => a + (mon && skip.has(id) ? 0 : amountFor(it, P.key)), 0);
    const li = rows.map(([id, it]) => {
      const sk = mon && skip.has(id), chk = g.id !== 'prijem' && !sk;
      const p = chk && paid.has(id), e = esc(id), m = Math.round(num(it.month)), due = dueIn(it, P), day = dayOf(it), src = billSrc(it);
      const sub = g.id === 'rocne'
        ? (p ? 'zaplatené z tohto mesiaca' : m >= 1 && m <= 12 ? 'splatnosť: ' + (day ? `${Math.min(day, new Date(2028, m, 0).getDate())}. ${m}.` : MN[m - 1]) + ((day ? due : months.has(m - 1)) ? '<span class="tag">v tomto období</span>' : '') : 'raz ročne')
        : g.id === 'prijem' ? (hasPer(it, P.key) ? '✓ zadané za toto obdobie' : incAsk(it, P.key) ? 'za toto obdobie ešte nezadané' : 'bežná suma')
        : sk ? 'vypnuté v tomto období' : p ? (paid.get(id).auto ? 'zaplatené automaticky' : 'zaplatené') : due ? dueText(due) : 'mesačne';
      const from = !chk ? '' : p ? (took(paid.get(id)) ? billText(paid.get(id)) : '') : src ? billText(it) : due && src === null && accLoaded ? 'bez účtu' : '';
      // Until it is known what has ticked itself today, also on the other phone, the due ones cannot be ticked by hand
      // (it would be taken twice). Offline, or when the server does not answer, they can.
      const wait = !p && due && due <= today0() && (autoBusy || (!autoErr && navigator.onLine && autoTo < ymd(today0())));
      const nx = g.id === 'prijem' ? null : nextOf(it), own = hasPer(it, P.key) && g.id !== 'prijem';
      const chg = (own ? `<span class="chg">len v tomto období · bežne ${eur(baseFor(it, P.key))}</span>` : '')
        + (nx && nx.from > P.key ? `<span class="chg">od ${keyLabel(nx.from)}: ${eur(nx.amount)}</span>` : '');
      const body = `<span class="nm">${esc(it.name)}<small>${sub}${from ? ' · ' + esc(from) : ''}${chg}</small></span>`;
      const main = chk
        ? `<label class="chk"><input type="checkbox" id="p-${e}" data-paid="${e}"${p ? ' checked' : ''}${canWrite && paidLoaded && accLoaded && !wait ? '' : ' disabled'}><span class="stn"></span>${body}</label>`
        : `<div class="chk"><span class="stn"></span>${body}</div>`;
      return `<li${p ? ' class="paid"' : sk ? ' class="skip"' : ''}>${main}<span class="amt2">${eur(amountFor(it, P.key))}</span>${canWrite ? `<span class="acts"><button class="ic" id="e-${e}" data-edit="${e}" aria-label="Upraviť ${esc(it.name)}">${IC.edit}</button><button class="ic" id="x-${e}" data-delitem="${e}" aria-label="Zmazať ${esc(it.name)}">${IC.del}</button></span>` : ''}</li>`;
    }).join('');
    const foot = g.id !== 'rocne' || !(sum > 0) ? ''
      : c.yearPaid > 0 ? `<p class="mute small note">Zaplatené v tomto období ${eur(c.yearPaid)} – celé odrátané z tohto mesiaca.${S.reserve && c.reserve > 0 ? ` Na ostatné ročné platby odložiť ${eur(c.reserve)} mesačne.` : ''}</p>`
      : `<p class="mute small note">Mesačne odložiť ${eur(sum / 12)} – ${S.reserve ? 'zarátané v rozpočte' : 'nezarátané, zapneš v Nastaveniach'}. Keď ročnú platbu zaplatíš, odškrtni ju – odráta sa z toho mesiaca.</p>`;
    return `<section class="grp" style="--c:${g.c}"><h3><span>${g.name}</span><span>${eur(sum)}${g.id === 'rocne' ? ' / rok' : ''}</span></h3>${rows.length ? `<ul class="line">${li}</ul>` : `<p class="empty">${itemsLoaded ? 'Žiadne položky' : 'Načítavam…'}</p>`}${foot}${canWrite && g.id === 'prijem' && rows.length ? '<button class="addi" data-incask>Zadať príjem za mesiac</button>' : ''}${canWrite ? `<button class="addi" data-add="${g.id}">+ Pridať ${g.id === 'prijem' ? 'príjem' : 'položku'}</button>` : ''}</section>`;
  }).join('');
  $('#oopen').hidden = !canWrite || !list.some(([, it]) => monthly(grpOf(it)));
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
  renderHero(c); renderCash(c); renderEq(c); renderCats(); renderTx(); renderPlatby(c); renderSet(); renderTrash(); renderUndo();
  drawSrc('add');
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
  curKey = k; tx = new Map(); paid = new Map(); skip = new Map(); txLoaded = paidLoaded = false;
  const base = db.doc('periods/' + k);
  unTx = base.collection('tx').onSnapshot(s => { tx = new Map(s.docs.map(d => [d.id, d.data()])); txLoaded = true; render(); }, rerr);
  unPaid = base.collection('paid').onSnapshot(s => { paid = new Map(s.docs.map(d => [d.id, d.data()])); paidLoaded = true; render(); }, rerr);
  unSkip = base.collection('skip').onSnapshot(s => { skip = new Map(s.docs.map(d => [d.id, d.data()])); render(); }, rerr);
}
function stopData() {
  for (const u of subs) u(); subs = [];
  if (unTx) unTx(); if (unPaid) unPaid(); if (unSkip) unSkip(); unTx = unPaid = unSkip = null;
  curKey = ''; autoTo = ''; autoErr = false; clearTimeout(autoT); items = new Map(); tx = new Map(); paid = new Map(); skip = new Map(); pk = new Map(); pkLoaded = false; accs = []; accLoaded = false; lastAccDoc = null; SRC.add.val = [null, null];
  people = { names: ['', ''], slots: {} }; peopleLoaded = peopleDirty = false;
  itemsLoaded = itemsServer = setLoaded = txLoaded = paidLoaded = false; noAccess = false; canWrite = true;
  clearTimeout(timer); banner('');
}
function startData() {
  stopData();
  netBanner();
  timer = setTimeout(() => { if (!itemsServer && navigator.onLine && !noAccess) { banner('Server zatiaľ neodpovedá – zobrazujem údaje uložené v telefóne.'); autoErr = true; render(); } }, 10000);
  subs.push(db.collection('items').onSnapshot(s => {
    items = new Map(s.docs.map(d => [d.id, d.data()]));
    if (!s.metadata.fromCache && !itemsServer) { itemsServer = true; clearTimeout(timer); netBanner(); }
    itemsLoaded = itemsServer || items.size > 0;
    render(); autoPay();
  }, rerr));
  subs.push(db.doc('settings/main').onSnapshot(s => {
    if (s.exists) {
      const d = s.data(), p = Math.min(28, Math.max(1, Math.round(num(d.payday)) || 15)), ch = p !== S.payday;
      lastSet = d;
      S = { payday: p, reserve: d.reserve !== false };
      if (ch) subPeriod();
    }
    if (!s.metadata.fromCache || s.exists) setLoaded = true;
    render();
  }, rerr));
  subs.push(db.doc('settings/people').onSnapshot(s => {
    const d = s.exists ? s.data() : {};
    lastPeople = s.exists ? d : null;
    people = { names: Array.isArray(d.names) ? d.names : ['', ''], slots: d.slots && typeof d.slots === 'object' ? d.slots : {} };
    nameWho();
    if (!peopleLoaded) { peopleLoaded = true; setWho('add', mySlot()); }
    render();
  }, rerr));
  subs.push(db.doc('settings/accounts').onSnapshot(s => {
    lastAccDoc = s.exists ? s.data() : null;
    accs = readAccs(lastAccDoc); accLoaded = true;
    render();
  }, rerr));
  subs.push(db.doc('settings/auto').onSnapshot(s => {
    if (s.exists || !s.metadata.fromCache) { autoTo = upTo(s.exists ? s.data() : null); autoPay(); }
  }, rerr));
  subs.push(db.collection('cash').onSnapshot(s => {
    pk = new Map(s.docs.map(d => [d.id, num(d.data().cents) / 100]));
    if (!s.metadata.fromCache || s.size) pkLoaded = true;
    render();
  }, rerr));
  subs.push(db.collection('trash').onSnapshot(s => {
    const old = Date.now() - TRASH_DAYS * 864e5;
    trash = new Map();
    for (const d of s.docs) {
      const r = d.data();
      if (!r || typeof r.path !== 'string' || !r.data) continue;
      if (num(r.at) < old) { if (canWrite && !s.metadata.fromCache) db.doc('trash/' + d.id).delete().catch(() => {}); continue; }
      trash.set(d.id, r);
    }
    renderTrash();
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
  const ty = SRC.add.type = typeOf('#tIn', '#tAtm');
  $('#catw').hidden = ty !== 'out'; drawSrc('add');
  $('#addbtn').textContent = ty === 'in' ? 'Zapísať príjem' : ty === 'atm' ? 'Zapísať výber z bankomatu' : 'Zapísať výdavok';
}
for (const r of document.querySelectorAll('input[name=typ]')) r.addEventListener('change', syncType);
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
  putSrc(data, 'add');
  // Not awaited: offline, Firestore keeps the write and sends it later; the list updates at once.
  const ref = db.doc('periods/' + P.key).collection('tx').doc();
  act(`Zápis ${eur(amount)}`, () => { W.set(ref.path, data); pkAdd(effs(data)); });
  if (data.acc) keepAcc(data.who, data.acc);
  $('#amt').value = ''; $('#note').value = ''; $('#date').value = ymd(today0()); SRC.add.val = [null, null]; setWho('add', mySlot()); syncType();
  if (document.activeElement) document.activeElement.blur();
  toast((P.key === curKey ? `Zapísané: ${eur(amount)}` : `Zapísané do obdobia ${plabel(P)}`) + (data.acc ? ' · ' + accText(data.acc) : ''));
});

/* ---------- list actions ---------- */
document.addEventListener('click', e => {
  const cb = e.target.closest('[data-cat]'); if (cb) { toggleCat(cb.dataset.cat); return; }
  const b = e.target.closest('[data-del],[data-edittx],[data-move],[data-delitem],[data-edit],[data-add],[data-pocket],[data-acc]'); if (!b || !me) return;
  if (b.dataset.del) delTx(curKey, b.dataset.del);
  else if (b.dataset.move) openMove(b.dataset.move);
  else if (b.dataset.edittx) openTx(b.dataset.edittx);
  else if (b.dataset.delitem) delItem(b.dataset.delitem);
  else if (b.dataset.edit) openDlg(b.dataset.edit);
  else if (b.dataset.pocket) openPocket(b.dataset.pocket);
  else if (b.dataset.acc !== undefined) openAcc(b.dataset.acc);
  else openDlg(null, b.dataset.add);
});
/* ---------- ticking a payment ---------- */
document.addEventListener('change', e => {
  const id = e.target.dataset && e.target.dataset.paid; if (!id || !me) return;
  const it = items.get(id);
  if (!e.target.checked) unpay(id);
  // The first time, ask what it is paid from; the answer stays with the payment.
  else if (it && billSrc(it) === null && amountFor(it, curKey) > 0 && accs.some(a => !a.gone)) openPay(id);
  else if (it) pay(id, it, curKey);
});
// also: item writes that belong to the same step.
function pay(id, it, key, also = []) {
  const d = paidDoc(it, key), path = `periods/${key}/paid/${id}`;
  act('Odškrtnuté: ' + it.name, () => { W.batch([...also, ['set', path, d]]); pkAdd(effs(asOut(d))); });
  // At once, so a quick second tap knows what to give back.
  if (key === curKey) paid.set(id, d);
  if (took(d)) toast(`Odrátané ${eur(d.amount)} · ${billText(d)}`);
}
function unpay(id) {
  const p = paid.get(id), it = items.get(id);
  act('Zrušené odškrtnutie: ' + (it ? it.name : 'platba'), () => { W.del(`periods/${curKey}/paid/${id}`); if (took(p)) pkAdd(effNeg(asOut(p))); });
  paid.delete(id);
  if (took(p)) toast(`Pripísané späť ${eur(p.amount)} · ${billText(p)}`);
}
// On its day a payment with an account (or wallet, or "Neodrátať") ticks itself. There is no server to do it, so the
// first phone opened that day does, and catches up on the days nobody opened the app. settings/auto.upTo is the last
// day done: it is read and moved in the same transaction as the payments, so two phones never take the money twice,
// and a payment unticked by hand stays unticked. Days before the feature started are left to be ticked by hand.
const AUTO_START = '2026-12-31';
const upTo = d => d && YMD.test(d.upTo) ? d.upTo : AUTO_START;
async function autoPay() {
  const to = ymd(today0()), who = me;
  if (autoRun || !me || !canWrite || !itemsServer || !autoTo || autoTo >= to || !navigator.onLine) return;
  autoRun = true; autoErr = false; clearTimeout(autoT);
  let done = [];
  try {
    // Ticks made on this phone must reach the server first, also those made while waiting.
    await db.settled();
    autoBusy = true; render();
    await db.settled();
    const its = await db.fresh('items');
    if (me !== who) return;
    done = await db.transact(async t => {
      const [a, m, l] = await Promise.all([t.get('settings/auto'), t.get('settings/main'), t.get('settings/accounts')]);
      const from = upTo(a), list = readAccs(l), pd = Math.round(num(m && m.payday)), out = [], sum = {};
      if (from >= to) return [];
      const due = dueBetween(its, pd >= 1 && pd <= 28 ? pd : 15, from, to).filter(([, it, key]) => billSrc(it, list) !== null && amountFor(it, key) > 0);
      const seen = await Promise.all(due.map(([id, , key]) => Promise.all([t.get(`periods/${key}/paid/${id}`), t.get(`periods/${key}/skip/${id}`)])));
      due.forEach(([id, it, key], i) => {
        if (seen[i][0] || (seen[i][1] && monthly(grpOf(it)))) return;
        const d = { ...paidDoc(it, key, list), auto: true };
        t.set(`periods/${key}/paid/${id}`, d);
        for (const [k, v] of Object.entries(effs(asOut(d)))) sum[k] = (sum[k] || 0) + v;
        out.push([it.name, amountFor(it, key)]);
      });
      for (const [k, v] of Object.entries(sum)) { const c = Math.round(v * 100); if (c) t.bump('cash/' + k, 'cents', c, { by: myName(), at: Date.now() }); }
      t.set('settings/auto', { upTo: to, at: Date.now() });
      return out;
    });
    // What is ticked now, so the list is right before it can be tapped again.
    const k = curKey, p = await db.fresh(`periods/${k}/paid`);
    if (k === curKey) paid = p;
    autoTo = to;
  } catch (e) {
    // Offline or a slow server: nothing was changed, try again in a while.
    autoErr = true; console.warn('auto', e && e.code); autoT = setTimeout(autoPay, 60000);
  } finally { autoRun = autoBusy = false; render(); }
  if (!done.length) return;
  const n = done.length, see = ['Zobraziť', () => { location.hash = 'platby'; }];
  if (n === 1) toast(`Samo sa odškrtlo: ${done[0][0]} ${eur(done[0][1])}`, ...see);
  else toast(`${n} ${n < 5 ? 'platby sa odškrtli samé' : 'platieb sa odškrtlo samo'} · ${eur(done.reduce((a, x) => a + x[1], 0))}`, ...see);
}
let payAsk = null, payLast = null;
const unasked = id => [...items].filter(([x, it]) => x !== id && grpOf(it) !== 'prijem' && billSrc(it) === null).map(([x]) => x);
function openPay(id) {
  const it = items.get(id), n = unasked(id).length;
  payAsk = { id, key: curKey };
  $('#ptitle').textContent = 'Zaplatené: ' + it.name;
  $('#phelp').textContent = `Odkiaľ sa má odrátať ${eur(amountFor(it, curKey))}? Appka si to zapamätá a nabudúce sa už nespýta.`;
  startBill('p', it);
  // Payments mostly go from the same place: start from the last one chosen.
  if (payLast) { setWho('p', payLast.w); SRC.p.val = payLast.v === 'cash' ? ['cash', 'cash'] : payLast.w ? [null, payLast.v] : [payLast.v, null]; drawSrc('p'); }
  $('#pallw').hidden = !n; $('#pall').checked = false; $('#palln').textContent = String(n);
  $('#pdlg').showModal();
}
$('#pcancel').onclick = () => $('#pdlg').close();
// Closed without an answer: the circle goes back to unticked.
$('#pdlg').addEventListener('close', () => render());
$('#pform').addEventListener('submit', e => {
  e.preventDefault();
  const q = payAsk, it = q && items.get(q.id), v = srcOf('p'), w = whoOf('p');
  payAsk = null;
  // Ticked on the other phone while the question was open: it has already been taken from an account.
  if (q && q.key === curKey && paid.has(q.id)) toast('Platba je už odškrtnutá');
  else if (it && me && canWrite) {
    if (v) payLast = { v, w };
    const more = $('#pall').checked ? unasked(q.id) : [];
    const now = setBill(it, v, w);
    pay(q.id, now, q.key, [['set', 'items/' + q.id, now], ...more.map(x => ['set', 'items/' + x, setBill(items.get(x), v, w)])]);
  }
  $('#pdlg').close();
});

$('#prev').onclick = () => { off--; subPeriod(); render(); };
$('#next').onclick = () => { off++; subPeriod(); render(); };
$('#now').onclick = () => { off = 0; subPeriod(); render(); };

$('#copy').onclick = async () => {
  const rows = [['Dátum', 'Typ', 'Kategória', 'Poznámka', 'Suma']].concat(txSorted().map(([, t]) =>
    [t.date, (MOVE[t.type] ? MOVE[t.type].t.toLowerCase() : t.type === 'in' ? 'príjem' : t.type === 'atm' ? 'výber z bankomatu' : 'výdavok') + (t.pay === 'cash' && !MOVE[t.type] ? ' (hotovosť)' : accName(accOf(t)) ? ` (${accName(accOf(t))})` : '') + (usesWho(t) ? ' – ' + pname(t.who === 1 ? 1 : 0) : ''), t.cat || '', String(t.note || '').replace(/[;\t\r\n]+/g, ' '), String(num(t.amount)).replace('.', ',')]));
  try { await navigator.clipboard.writeText(rows.map(r => r.join('\t')).join('\n')); toast('Skopírované – vlož do tabuľky'); }
  catch { toast('Kopírovanie sa nepodarilo'); }
};

/* ---------- settings ---------- */
$('#payday').innerHTML = Array.from({ length: 28 }, (_, i) => `<option value="${i + 1}">${i + 1}. deň v mesiaci</option>`).join('');
const saveSet = () => { if (!setLoaded || !me) return; act('Zmena nastavení', () => W.set('settings/main', { payday: S.payday, reserve: S.reserve })); };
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
  for (const [id, v] of items) it[id] = { name: String(v.name || ''), amount: num(v.amount), group: grpOf(v), order: num(v.order), month: v.month ? Math.round(num(v.month)) : null, day: dayOf(v) || null, next: nextOf(v) ? { amount: num(v.next.amount), from: v.next.from } : null, per: Object.keys(perOf(v)).length ? perOf(v) : null, ...(v.pay === 'cash' ? { pay: 'cash', who: v.who === 1 ? 1 : 0 } : typeof v.acc === 'string' ? { acc: v.acc } : {}) };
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
    const per = perOf(v);
    out.push(['items/' + id, { name: v.name.trim().slice(0, 60), amount, group: GR.some(g => g.id === v.group) ? v.group : 'nutne', order: num(v.order), month: m >= 1 && m <= 12 ? m : null, day: dayOf(v) || null, next, per: Object.keys(per).length ? per : null, ...(v.pay === 'cash' ? { pay: 'cash', who: v.who === 1 ? 1 : 0 } : v.acc === '' || (typeof v.acc === 'string' && ID.test(v.acc)) ? { acc: v.acc } : {}) }]);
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
    if (MOVE[type] && MOVE[type].s) d.pay = viaWallet(t) ? 'cash' : 'acct';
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

/* ---------- income for a month ---------- */
const incomes = () => [...items].filter(([, it]) => grpOf(it) === 'prijem').sort((a, b) => num(a[1].order) - num(b[1].order) || String(a[1].name).localeCompare(String(b[1].name), 'sk'));
let incOff = 0;
const incP = () => { const c = periodOf(today0(), S.payday); return periodOf(new Date(c.start.getFullYear(), c.start.getMonth() + incOff, S.payday), S.payday); };
function fillInc() {
  const P = incP();
  $('#iper').textContent = plabel(P);
  $('#ifields').innerHTML = incomes().map(([id, it]) => {
    const own = hasPer(it, P.key), e = esc(id);
    const ask = incAsk(it, P.key);
    return `<label class="field">${esc(it.name)}<input class="in" inputmode="decimal" data-inc="${e}" value="${own ? fmtAmt(amountFor(it, P.key)) : ''}" placeholder="${ask ? 'suma v €' : 'bežne ' + eur(baseFor(it, P.key))}"><span class="hint">${own ? '✓ zadané' : ask ? 'zatiaľ nezadané – ráta sa 0 €' : 'zatiaľ sa ráta bežná suma'}</span></label>`;
  }).join('');
}
function openInc(o) {
  if (!me || !canWrite) return;
  if (!incomes().length) { openDlg(null, 'prijem'); return; }
  incOff = o; fillInc(); $('#idlg').showModal();
  const f = $('#ifields input'); if (f) f.focus();
}
// Saves what was typed for the shown month; false if an amount is not valid.
function saveInc() {
  const P = incP(), ch = [];
  for (const el of document.querySelectorAll('#ifields [data-inc]')) {
    const it = items.get(el.dataset.inc); if (!it) continue;
    const t = el.value.trim(), v = parseAmt(t);
    if (t && !(v >= 0)) { toast('Zadaj platnú sumu'); el.focus(); return false; }
    const per = perOf(it), had = Object.hasOwn(per, P.key);
    if (!t && had) delete per[P.key];
    else if (t && (!had || per[P.key] !== v)) per[P.key] = v;
    else continue;
    ch.push([el.dataset.inc, { ...it, per: Object.keys(per).length ? per : null }]);
  }
  if (ch.length) {
    act('Príjem za ' + plabel(P), () => { for (const [id, d] of ch) W.set('items/' + id, d); });
    toast('Príjem uložený: ' + plabel(P));
  }
  return true;
}
document.addEventListener('click', e => { if (e.target.closest('[data-incask]')) openInc(off); });
$('#iprev').onclick = () => { if (saveInc()) { incOff--; fillInc(); } };
$('#inext').onclick = () => { if (saveInc()) { incOff++; fillInc(); } };
$('#icancel').onclick = () => $('#idlg').close();
$('#iform').addEventListener('submit', e => { e.preventDefault(); if (saveInc()) $('#idlg').close(); });

/* ---------- days the payments go out, all at once ---------- */
const DAYS = f => Array.from({ length: 31 }, (_, i) => `<option value="${i + 1}">${f(i + 1)}</option>`).join('');
$('#oopen').onclick = () => {
  if (!me || !canWrite) return;
  const all = [...items].sort((a, b) => num(a[1].order) - num(b[1].order) || String(a[1].name).localeCompare(String(b[1].name), 'sk'));
  $('#ofields').innerHTML = GR.filter(g => monthly(g.id)).flatMap(g => all.filter(([, it]) => grpOf(it) === g.id)).map(([id, it]) =>
    `<label class="oday"><span>${esc(it.name)}<small>${eur(amountFor(it, curKey))}</small></span><select class="in" data-oday="${esc(id)}" data-was="${dayOf(it) || ''}"><option value="">–</option>${DAYS(i => i === 31 ? 'posledný' : i + '.')}</select></label>`).join('');
  for (const el of document.querySelectorAll('#ofields select')) el.value = el.dataset.was;
  $('#odlg').showModal();
};
$('#ocancel').onclick = () => $('#odlg').close();
$('#oform').addEventListener('submit', e => {
  e.preventDefault();
  // Only what was changed here, so nothing set meanwhile on the other phone is overwritten.
  const ch = [...document.querySelectorAll('#ofields select')].filter(el => el.value !== el.dataset.was && items.has(el.dataset.oday))
    .map(el => ['set', 'items/' + el.dataset.oday, { ...items.get(el.dataset.oday), day: +el.value || null }]);
  if (ch.length && me && canWrite) { act('Dni platieb', () => W.batch(ch)); toast('Dni platieb uložené'); }
  $('#odlg').close();
});

/* ---------- item dialog ---------- */
$('#dgrp').innerHTML = GR.map(g => `<option value="${g.id}">${g.name}</option>`).join('');
$('#dmonth').innerHTML = '<option value="">neurčený</option>' + MN.map((m, i) => `<option value="${i + 1}">${m}</option>`).join('');
$('#dday').innerHTML = '<option value="">neurčené</option>' + DAYS(i => i === 31 ? 'posledný deň v mesiaci' : i + '. deň v mesiaci');
let editId = null, editKey = '', perDirty = false, perHad = false;
const fmtAmt = n => String(Math.round(n * 100) / 100).replace('.', ',');
const syncMonth = () => {
  const g = $('#dgrp').value, inc = g === 'prijem';
  $('#dmw').hidden = g !== 'rocne'; $('#ddw').hidden = inc || (g === 'rocne' && !$('#dmonth').value); $('#ddl').textContent = g === 'rocne' ? 'Deň splatnosti' : 'Kedy odchádza'; $('#dcntw').hidden = !editId || !monthly(g);
  // The amount for the shown period alone: any item paid or received monthly, and only while it counts.
  // Income has no usual amount: it is only ever entered for a month.
  $('#dpw').hidden = !inc && (!editId || g === 'rocne' || (monthly(g) && !$('#dcount').checked));
  $('#damtw').hidden = $('#dchg').hidden = $('#dwhow').hidden = inc; $('#damt').required = !inc;
  $('#dphint').textContent = inc ? 'Koľko prišlo v tomto období. Ostatné mesiace sa zadávajú zvlášť.' : 'Platí len pre toto obdobie, ostatné mesiace sa nezmenia. Prázdne = bežná suma.';
  if (inc && !editId && !perDirty) $('#dpamt').value = '';
};
$('#dgrp').onchange = $('#dmonth').onchange = syncMonth;
$('#dcount').addEventListener('change', syncMonth);
// Until the period amount is typed in, it follows the usual amount (and a planned change that applies then).
function syncPer() {
  if (perDirty || perHad || $('#dgrp').value === 'prijem') return;
  const nv = $('#dnext').value.trim(), use = nv && editKey >= $('#dfrom').value, v = parseAmt(use ? nv : $('#damt').value);
  if (v >= 0) $('#dpamt').value = fmtAmt(v);
}
$('#dpamt').addEventListener('input', () => { perDirty = true; });
for (const el of ['#damt', '#dnext']) $(el).addEventListener('input', syncPer);
$('#dfrom').addEventListener('change', syncPer);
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
  $('#dday').value = it && dayOf(it) ? String(dayOf(it)) : '';
  const nx = it ? nextOf(it) : null;
  $('#dnext').value = nx ? String(num(nx.amount)).replace('.', ',') : '';
  fillFrom(nx ? nx.from : '');
  $('#dchg').open = !!nx;
  $('#ddel').hidden = !id;
  editKey = curKey; $('#dper').textContent = $('#dper2').textContent = plabel(viewP());
  $('#dcount').checked = !(id && skip.has(id));
  perDirty = false; perHad = !!(it && hasPer(it, editKey));
  $('#dpamt').value = it && (perHad || !incAsk(it, editKey)) ? fmtAmt(amountFor(it, editKey)) : '';
  SRC.d.open = billSrc(it || {}) === null; SRC.d.done = !!id && paid.has(id) && !took(paid.get(id)); startBill('d', it || {});
  syncMonth(); $('#dlg').showModal();
}
$('#dcancel').onclick = () => $('#dlg').close();
// One tap deletes; "Späť" in the toast puts the item back under the same id.
/* ---------- deleting and undo ---------- */
// A deleted item or entry goes to trash/ for 30 days, so either phone can put it back: right away with "Späť"
// in the toast, or later from "Nedávno zmazané".
const TRASH_DAYS = 30;
let trash = new Map();
function toTrash(path, data, kind, label) {
  const tid = db.collection('trash').doc().id;
  W.batch([['set', 'trash/' + tid, { path, data, kind, label: String(label).slice(0, 80), by: myName(), at: Date.now() }], ['del', path]]);
}
function restore(tid) {
  const r = trash.get(tid); if (!r || !canWrite) return;
  const label = String(r.label || '').slice(0, 40);
  act('Obnovené: ' + label, () => { W.batch([['set', r.path, r.data], ['del', 'trash/' + tid]]); if (r.kind === 'tx') pkAdd(effs(r.data)); });
  toast('Obnovené: ' + label);
}
const txLabel = t => { const mv = MOVE[t.type]; return (mv ? mv.t : t.type === 'in' ? (t.note || 'Príjem') : t.type === 'atm' ? ATM : (t.cat || 'Iné')) + (t.note && t.type !== 'in' ? ' · ' + t.note : ''); };
function delItem(id) {
  const it = items.get(id); if (!it) return;
  const name = String(it.name || 'položka');
  const sid = act('Zmazané: ' + name, () => toTrash('items/' + id, { ...it }, 'item', name));
  toast(`Zmazané: ${name.slice(0, 30)}`, 'Späť', () => undo(sid));
}
$('#ddel').onclick = () => { const id = editId; $('#dlg').close(); delItem(id); };
$('#dform').addEventListener('submit', e => {
  e.preventDefault();
  if (!me) return;
  const group = $('#dgrp').value, mv = $('#dmonth').value, inc = group === 'prijem';
  const prev0 = editId ? items.get(editId) : null;
  const name = $('#dname').value.trim().slice(0, 60), amount = inc ? (prev0 ? num(prev0.amount) : 0) : parseAmt($('#damt').value);
  if (!name) { $('#dname').focus(); return; }
  if (!(amount >= 0)) { toast('Zadaj platnú sumu'); $('#damt').focus(); return; }
  const nv = inc ? '' : $('#dnext').value.trim(), na = parseAmt(nv);
  if (nv && !(na >= 0)) { toast('Zadaj platnú novú sumu'); $('#dnext').focus(); return; }
  const next = nv ? { amount: na, from: $('#dfrom').value } : null;
  const id = editId || db.collection('items').doc().id, prev = editId ? items.get(editId) : null;
  const per = group === 'rocne' ? {} : perOf(prev);
  if ((editId || inc) && editKey && !$('#dpw').hidden && perDirty) {
    const pt = $('#dpamt').value.trim(), pv = parseAmt(pt);
    if (pt && !(pv >= 0)) { toast('Zadaj platnú sumu pre toto obdobie'); $('#dpamt').focus(); return; }
    // Empty, or (not for income) the same as the usual amount: the period goes back to the usual amount.
    if (!pt || (!inc && pv === (next && editKey >= next.from ? next.amount : amount))) delete per[editKey]; else per[editKey] = pv;
  }
  // Not chosen: the payment stays as it was and asks when it is ticked.
  const src = inc ? null : srcOf('d'), sw = whoOf('d'), srcNew = src !== null && (src !== billSrc(prev || {}) || (src === 'cash' && sw !== (prev.who === 1 ? 1 : 0)));
  const data = { ...(srcNew ? setBill(prev || {}, src, sw) : prev || {}), name, amount, group, month: group === 'rocne' && mv ? +mv : null, day: $('#ddw').hidden ? null : +$('#dday').value || null, next, per: Object.keys(per).length ? per : null, order: prev ? num(prev.order) : Date.now() };
  $('#dlg').close();
  act((editId ? 'Úprava: ' : 'Nová položka: ') + name, () => {
    W.set('items/' + id, data);
    if (editId && editKey) {
      const path = `periods/${editKey}/skip/${id}`, was = editKey === curKey && skip.has(id);
      const want = monthly(group) && !$('#dcount').checked;
      if (want && !was) W.set(path, { by: myName(), at: Date.now() });
      else if (!want && was) W.del(path);
      const p = editKey === curKey ? paid.get(id) : null, pp = `periods/${editKey}/paid/${id}`;
      // Switched off for this period (or turned into income), it is not paid: what it took goes back.
      if (p && (want || inc)) { W.del(pp); if (took(p)) pkAdd(effNeg(asOut(p))); }
      // A ticked payment that took money follows its new amount and source; one that took nothing stays that way.
      else if (took(p)) {
        const { acc, pay, who, ...rest } = p, n = { ...(srcNew ? { ...rest, ...(src === 'cash' ? { pay: 'cash', who: sw } : src ? { acc: src } : {}) } : p), amount: amountFor(data, editKey) };
        const d = effDiff(asOut(n), asOut(p));
        if (srcNew || n.amount !== p.amount) { W.set(pp, n); pkAdd(d); }
      }
    }
  });
});

/* ---------- entry dialog ---------- */
function delTx(key, id) {
  const t = key === curKey ? tx.get(id) : null; if (!t) return;
  const path = `periods/${key}/tx/${id}`, label = txLabel(t);
  const sid = act('Zmazaný zápis: ' + label, () => { toTrash(path, { ...t }, 'tx', label); pkAdd(effNeg(t)); });
  tx.delete(id); // at once, so a quick second tap does not give the money back twice
  toast('Zápis zmazaný', 'Späť', () => undo(sid));
}
function renderTrash() {
  const n = trash.size;
  for (const b of document.querySelectorAll('[data-trash]')) { b.hidden = !n; b.textContent = `Nedávno zmazané (${n})`; }
  if (!$('#rdlg').open) return;
  const a = [...trash].sort((x, y) => num(y[1].at) - num(x[1].at));
  $('#rl').innerHTML = a.length ? a.map(([tid, r]) => {
    const d = r.data || {}, w = new Date(num(r.at)), when = ymd(w) === ymd(new Date()) ? `dnes ${pad(w.getHours())}:${pad(w.getMinutes())}` : `${w.getDate()}. ${w.getMonth() + 1}.`;
    const what = r.kind === 'tx' ? `zápis ${YMD.test(d.date) ? pYmd(d.date).getDate() + '. ' + (pYmd(d.date).getMonth() + 1) + '.' : ''}` : 'pravidelná platba';
    return `<li><div class="t"><b>${esc(r.label || '')}</b><small>${esc([what, `zmazané ${when}`, r.by].filter(Boolean).join(' · '))}</small></div><span class="v">${eur(num(d.amount))}</span>${canWrite ? `<button type="button" class="ghost rbtn" data-restore="${esc(tid)}">Obnoviť</button>` : ''}</li>`;
  }).join('') : '<li class="empty">Nič nie je zmazané.</li>';
}
document.addEventListener('click', e => {
  if (e.target.closest('[data-trash]')) { renderTrash(); $('#rdlg').showModal(); renderTrash(); return; }
  const r = e.target.closest('[data-restore]'); if (r && me) restore(r.dataset.restore);
});
const CATS = [...document.querySelectorAll('input[name=cat]')].map(r => r.value);
let txEdit = null;
const TT = [['out', 'Výdavok'], ['in', 'Príjem navyše'], ['atm', 'Výber z bankomatu'], ['save', 'Pripísané na účet'], ['unsave', 'Odpísané z účtu'], ['stash', 'Odložené bokom'], ['unstash', 'Zobraté z odložených']];
$('#ttype').innerHTML = TT.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
function syncTxType() {
  const ty = SRC.t.type = $('#ttype').value;
  $('#tcatw').hidden = ty !== 'out'; drawSrc('t');
}
$('#ttype').addEventListener('change', syncTxType);
function openTx(id) {
  const t = tx.get(id); if (!t || !canWrite) return;
  txEdit = { id, key: curKey, data: { ...t } };
  const inc = t.type !== 'out' && !!t.type, cat = String(t.cat || 'Iné');
  $('#ttype').value = TT.some(([v]) => v === t.type) ? t.type : 'out';
  $('#tamt').value = String(num(t.amount)).replace('.', ',');
  $('#tcat').innerHTML = (CATS.includes(cat) || inc ? CATS : CATS.concat(cat)).map(c => `<option>${esc(c)}</option>`).join('');
  $('#tcat').value = inc ? 'Iné' : cat;
  $('#tnote').value = String(t.note || '');
  $('#tdate').value = YMD.test(t.date) ? t.date : ymd(today0());
  startSrc('t', $('#ttype').value, t); syncTxType(); $('#tdlg').showModal();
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
  putSrc(data, 't', txEdit.data);
  if (m && m.a && !data.acc) { toast('Najprv pridaj účet'); return; }
  const { id, key } = txEdit, P = periodOf(pYmd(date), S.payday), before = txEdit.data;
  $('#tdlg').close();
  // Not awaited, as when adding: works offline too. A new date in another period moves the entry there.
  act('Úprava zápisu: ' + txLabel(data), () => {
    pkAdd(effDiff(data, before));
    W.set(`periods/${P.key}/tx/${id}`, data);
    if (P.key !== key) W.del(`periods/${key}/tx/${id}`);
  });
  toast(P.key !== key ? `Presunuté do obdobia ${plabel(P)}` : 'Zápis upravený');
});

/* ---------- wallet, cash put aside ---------- */
const CM = id => id === 'stash' ? { title: 'Odložená hotovosť', help: 'Zadaj, koľko máte spolu odložené bokom. Oprava sumy nemení to, čo zostáva do výplaty.' }
  : { title: 'Peňaženka – ' + pname(id === 'main2' ? 1 : 0), wallet: 1, help: 'Zadaj, koľko je teraz v tejto peňaženke. Ďalej ju appka upravuje sama: výber z bankomatu ju zvýši, výdavok v hotovosti zníži.' };
let cmode = 'main';
const cashDiff = () => { const v = parseAmt($('#camt').value); return CM(cmode).wallet && v >= 0 ? Math.round((pkv(cmode) - v) * 100) / 100 : 0; };
function syncCashDiff() { const d = cashDiff(); $('#cdiffw').hidden = !(d > 0); $('#cdiffv').textContent = eur(d); }
function openPocket(i) {
  if (!canWrite || !pkLoaded) return;
  cmode = i; $('#ctitle').textContent = CM(i).title; $('#chelp').textContent = CM(i).help;
  $('#camt').value = pkv(i).toFixed(2).replace('.', ',');
  $('#cdiff').checked = true; syncCashDiff(); $('#cdlg').showModal();
}
$('#camt').addEventListener('input', syncCashDiff);
$('#ccancel').onclick = () => $('#cdlg').close();
$('#cform').addEventListener('submit', e => {
  e.preventDefault();
  if (!me || !canWrite) return;
  const v = parseAmt($('#camt').value);
  if (!(v >= 0)) { toast('Zadaj sumu'); $('#camt').focus(); return; }
  const d = cashDiff(), withDiff = d > 0 && $('#cdiff').checked, date = ymd(today0()), P = periodOf(today0(), S.payday);
  $('#cdlg').close();
  act('Oprava: ' + CM(cmode).title, () => {
    W.set('cash/' + cmode, { cents: Math.round(v * 100), by: myName(), at: Date.now() });
    // The wallet is already set above, so this entry must not move it again.
    if (withDiff) W.set(db.doc('periods/' + P.key).collection('tx').doc().path, { amount: d, type: 'out', pay: 'cash', who: cmode === 'main2' ? 1 : 0, cat: 'Iné', note: 'Minuté z hotovosti', date, by: myName(), at: Date.now() });
  });
  if (withDiff) {
    toast(`Hotovosť ${eur(v)} · zapísaný výdavok ${eur(d)}${P.key === curKey ? '' : ' do obdobia ' + plabel(P)}`);
  } else toast(`${CM(cmode).title}: ${eur(v)}`);
});

let mv = null;
function openMove(type, id) {
  const m = MOVE[type], t = id ? tx.get(id) : null;
  if (!m || !canWrite || (id && !t)) return;
  mv = { type, id, key: curKey, data: t ? { ...t } : null };
  $('#mtitle').textContent = m.dlg; $('#mhelp').textContent = m.help;
  startSrc('m', type, t);
  $('#mamt').value = t ? String(num(t.amount)).replace('.', ',') : '';
  $('#mnote').value = t ? String(t.note || '') : '';
  $('#mdate').value = t && YMD.test(t.date) ? t.date : ymd(today0());
  $('#mdel').hidden = !id;
  $('#mdlg').showModal();
}
$('#mcancel').onclick = () => $('#mdlg').close();
$('#hbtn').onclick = openCalc;
$('#xclose').onclick = () => $('#xdlg').close();
$('#rclose').onclick = () => $('#rdlg').close();
$('#undo').onclick = () => undo();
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
  const data = { ...(mv.data || { by: myName(), at: Date.now() }), amount, type: mv.type, cat: m.t, note: $('#mnote').value.trim().slice(0, 120), date };
  putSrc(data, 'm', mv.data);
  if (m.a && !data.acc) { toast('Najprv pridaj účet'); return; }
  $('#mdlg').close();
  const { id, key, data: before } = mv;
  if (id) {
    act('Úprava: ' + m.t, () => {
      pkAdd(effDiff(data, before));
      W.set(`periods/${P.key}/tx/${id}`, data);
      if (P.key !== key) W.del(`periods/${key}/tx/${id}`);
    });
    toast(P.key !== key ? `Presunuté do obdobia ${plabel(P)}` : 'Zápis upravený');
  } else {
    const ref = db.doc('periods/' + P.key).collection('tx').doc();
    act(`${m.t} ${eur(amount)}`, () => { W.set(ref.path, data); pkAdd(effs(data)); });
    toast(P.key === curKey ? `${m.t}: ${eur(amount)}` : `${m.t}: ${eur(amount)} · zapísané do obdobia ${plabel(P)}`);
  }
});

/* ---------- accounts ---------- */
const BANKS = ['365.bank', 'ČSOB', 'Fio banka', 'mBank', 'Prima banka', 'Revolut', 'Slovenská sporiteľňa', 'Tatra banka', 'UniCredit Bank', 'VÚB banka'];
$('#abank').innerHTML = '<option value="">Vyber banku</option>' + BANKS.map(b => `<option>${b}</option>`).join('') + '<option value="*">Iný názov…</option>';
let accEdit = '';
function syncBank() { $('#anamew').hidden = $('#abank').value !== '*'; }
$('#abank').addEventListener('change', () => { syncBank(); if (!$('#anamew').hidden) $('#aname').focus(); });
// id '' = a new account.
function openAcc(id) {
  const a = id ? accBy(id) : null;
  if (!canWrite || !accLoaded || !pkLoaded || (id && !a)) return;
  accEdit = id;
  $('#atitle').textContent = a ? 'Upraviť účet' : 'Nový účet';
  $(`#awh${a ? a.who : mySlot()}`).checked = true;
  const n = a ? a.name : '';
  $('#abank').value = !n || BANKS.includes(n) ? n : '*'; $('#aname').value = BANKS.includes(n) ? '' : n; syncBank();
  $('#abal').value = a ? pkv(id).toFixed(2).replace('.', ',') : '';
  $('#adel').hidden = !a;
  $('#adlg').showModal();
}
$('#acancel').onclick = () => $('#adlg').close();
const saveAccs = list => W.set('settings/accounts', { list });
$('#adel').onclick = () => {
  const a = accBy(accEdit); $('#adlg').close();
  if (!a || !canWrite) return;
  // The account stays in the list as removed, so the entries that used it keep its name.
  const sid = act('Zmazaný účet: ' + accText(a.id), () => saveAccs(accs.map(x => x.id === a.id ? { ...x, gone: true } : x)));
  toast('Účet zmazaný: ' + accText(a.id), 'Späť', () => undo(sid));
};
$('#aform').addEventListener('submit', e => {
  e.preventDefault();
  if (!me || !canWrite) return;
  const b = $('#abank').value, name = (b === '*' ? $('#aname').value : b).trim().slice(0, 30), who = $('#awh1').checked ? 1 : 0;
  if (!name) { toast(b === '*' ? 'Napíš názov účtu' : 'Vyber banku'); $(b === '*' ? '#aname' : '#abank').focus(); return; }
  const t = $('#abal').value.trim(), v = !t && !accEdit ? 0 : parseAmt(t);
  if (!isFinite(v)) { toast('Zadaj, koľko je na účte'); $('#abal').focus(); return; }
  const id = accEdit || db.collection('cash').doc().id, cents = Math.round(v * 100), a = { id, who, name };
  $('#adlg').close();
  act((accEdit ? 'Úprava účtu: ' : 'Nový účet: ') + `${name} – ${pname(who)}`, () => {
    saveAccs(accEdit ? accs.map(x => x.id === id ? { ...x, ...a } : x) : [...accs, a]);
    if (!accEdit || cents !== Math.round(pkv(id) * 100)) W.set('cash/' + id, { cents, by: myName(), at: Date.now() });
  });
  toast(`${name} – ${pname(who)}: ${eur(v)}`);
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
  act('Zmena mien', () => W.set('settings/people', { names, slots }));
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
addEventListener('online', netBanner); addEventListener('online', () => autoPay());
addEventListener('offline', netBanner);
document.addEventListener('visibilitychange', () => { if (!document.hidden && me) { subPeriod(); render(); autoPay(); } });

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
    const a = document.activeElement, busy = document.querySelector('dialog[open]') || $('#amt').value || $('#imp').value || (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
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
