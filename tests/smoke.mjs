/* SubWatch smoke test — boots the REAL app.js with minimal DOM stubs and
   exercises: dashboard math, add/edit/delete, validation, tabs, simulator,
   price flags, import sanitization, currency formatting, browser reminders,
   and worker.js validateSub. Run: node tests/smoke.mjs */
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; /* console.log('  ok', name); */ }
  else { fail++; console.error('  FAIL:', name); }
}

/* ---------- minimal DOM stubs ---------- */
function escHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
    .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
class FakeClassList extends Set {
  remove(c) { this.delete(c); }
  contains(c) { return this.has(c); }
}
class FakeEl {
  constructor(tag = 'div') {
    this.tag = tag;
    this.children = [];
    this.listeners = {};
    this.dataset = {};
    this.classList = new FakeClassList();
    this.style = {};
    this.attributes = {};
    this.value = '';
    this.checked = false;
    this.hidden = false;
    this.files = [];
    this._text = '';
    (globalThis.__els ||= []).push(this);
  }
  set textContent(v) { this._text = String(v ?? ''); }
  get textContent() { return this._text; }
  get innerHTML() { return this._html !== undefined ? this._html : escHtml(this._text); }
  set innerHTML(v) { this._html = String(v); }
  addEventListener(t, fn) { (this.listeners[t] ||= []).push(fn); }
  querySelectorAll(sel) {
    if (sel === '[data-act]') {
      return ['price', 'edit', 'del'].map(a => {
        const b = new FakeEl('button'); b.dataset.act = a; return b;
      });
    }
    if (sel === '.tab') return globalThis.__tabs;
    if (sel === '.panel') return globalThis.__panels;
    return [];
  }
  querySelector(sel) {
    if (sel === 'input') { const i = new FakeEl('input'); return i; }
    return new FakeEl();
  }
  closest(sel) { return sel === '.tab' ? this : null; }
  appendChild(c) { this.children.push(c); return c; }
  setAttribute(k, v) { this.attributes[k] = v; }
  click() {}
  focus() {}
  fire(type, ev = {}) {
    for (const fn of this.listeners[type] || []) fn({ preventDefault() {}, target: this, ...ev });
  }
}
globalThis.__tabs = ['dashboard', 'subs', 'calendar', 'sim', 'guide', 'settings'].map(t => {
  const el = new FakeEl('button'); el.dataset.tab = t; return el;
});
globalThis.__panels = ['dashboard', 'subs', 'calendar', 'sim', 'guide', 'settings'].map(t => {
  const el = new FakeEl('section'); el.id = 'panel-' + t; return el;
});
const byId = {};
globalThis.document = {
  getElementById: id => (byId[id] ||= new FakeEl()),
  querySelectorAll: sel => {
    if (sel === '.tab') return globalThis.__tabs;
    if (sel === '.panel') return globalThis.__panels;
    if (sel === '[data-open-add]') return [];
    return [];
  },
  createElement: tag => new FakeEl(tag),
  createElementNS: () => new FakeEl('path'),
};
globalThis.window = {};
const lsStore = new Map();
globalThis.localStorage = {
  getItem: k => (lsStore.has(k) ? lsStore.get(k) : null),
  setItem: (k, v) => lsStore.set(k, String(v)),
  removeItem: k => lsStore.delete(k),
};
globalThis.fetch = async () => ({ json: async () => [] });
globalThis.confirm = () => true;
globalThis.FileReader = class {};

/* ---------- boot the real app.js ---------- */
const src = readFileSync(join(root, 'app.js'), 'utf8');
eval(src + `;globalThis.__T={monthlyOf,totals,fmt,daysUntil,uid,sanitizeSub,sanitizeFlag,load,
  openModal,renderAll,renderGuide,buildGuideCats,get state(){return state},set state(v){state=v},
  get guideData(){return guideData},set guideData(v){guideData=v},simCut};`);
const T = globalThis.__T;
const el = id => byId[id];
/* Buttons created by renders accumulate in __els; clear before a fresh lookup. */
function freshRender() { globalThis.__els.length = 0; T.renderAll(); }

/* ---------- honest empty state: no seeded demo subscriptions ---------- */
ok(T.state.subs.length === 0, 'fresh boot: zero subscriptions (no seeded samples)');
ok(JSON.parse(localStorage.getItem('subwatch_v1') || 'null') === null, 'fresh boot: nothing persisted to localStorage');

/* legacy purge: old installs that stored sample:true subs get them removed */
localStorage.setItem('subwatch_v1', JSON.stringify({
  subs: [{ id: 'sample-netflix', name: 'Netflix', cost: 199, cycle: 'monthly', renewal: '2026-11-01', category: 'Streaming', sample: true },
         { id: 'u1', name: 'Real Sub', cost: 50, cycle: 'monthly', renewal: '2026-11-02', category: 'Other' }],
  settings: {}, priceFlags: [],
}));
const legacy = T.load();
ok(legacy.subs.length === 1 && legacy.subs[0].id === 'u1', 'load() purges legacy sample:true subs, keeps real ones');
localStorage.removeItem('subwatch_v1');

/* ---------- dashboard math ---------- */
ok(Math.abs(T.monthlyOf({ cost: 100, cycle: 'monthly' }) - 100) < 1e-9, 'monthly: 100/mo');
ok(Math.abs(T.monthlyOf({ cost: 100, cycle: 'weekly' }) - 100 * 52 / 12) < 1e-9, 'weekly cycle math');
ok(Math.abs(T.monthlyOf({ cost: 300, cycle: 'quarterly' }) - 100) < 1e-9, 'quarterly cycle math');
ok(Math.abs(T.monthlyOf({ cost: 1200, cycle: 'halfyearly' }) - 200) < 1e-9, 'halfyearly cycle math');
ok(Math.abs(T.monthlyOf({ cost: 1200, cycle: 'yearly' }) - 100) < 1e-9, 'yearly cycle math');

T.state = { subs: [], settings: { currency: 'INR', remindDays: 3, browserNotif: true, email: '' }, priceFlags: [] };
const dstr = off => { const d = new Date(); d.setDate(d.getDate() + off); return d.toISOString().slice(0, 10); };
T.state.subs.push(
  { id: 'a1', name: 'Netflix', cost: 199, cycle: 'monthly', renewal: dstr(5), category: 'Streaming', cancelUrl: '', notes: '', trial: false },
  { id: 'a2', name: 'Prime', cost: 1499, cycle: 'yearly', renewal: dstr(40), category: 'Shopping', cancelUrl: '', notes: '', trial: true },
);
const t = T.totals();
ok(Math.abs(t.monthly - (199 + 1499 / 12)) < 1e-6, 'totals.monthly');
ok(Math.abs(t.yearly - t.monthly * 12) < 1e-6, 'totals.yearly = monthly*12');
ok(t.count === 2, 'totals.count');
ok(T.daysUntil(dstr(0)) === 0, 'daysUntil today = 0');
ok(T.daysUntil(dstr(5)) === 5, 'daysUntil +5 = 5');
ok(T.daysUntil(dstr(-3)) === -3, 'daysUntil past = -3');
const uids = new Set(Array.from({ length: 500 }, () => T.uid()));
ok(uids.size === 500, 'uid uniqueness');

/* ---------- currency formatting (display-only, no conversion) ---------- */
T.state.settings.currency = 'INR';
ok(T.fmt(100000).includes('₹') && T.fmt(100000).includes('1,00,000'), 'INR en-IN grouping: ' + T.fmt(100000));
T.state.settings.currency = 'USD';
ok(T.fmt(100000).includes('$') && !T.fmt(100000).includes('1,00,000'), 'USD en-US grouping: ' + T.fmt(100000));
T.state.settings.currency = 'EUR';
ok(T.fmt(100000).includes('€'), 'EUR symbol: ' + T.fmt(100000));
T.state.settings.currency = 'GBP';
ok(T.fmt(99.5).includes('£') && T.fmt(99.5).includes('99.50'), 'GBP decimals: ' + T.fmt(99.5));
T.state.settings.currency = 'INR';

/* ---------- import sanitization ---------- */
const good = T.sanitizeSub({ name: '  Netflix ', cost: '199', cycle: 'monthly', renewal: dstr(9), category: 'Streaming', cancelUrl: 'https://x.com', notes: 'n', trial: 1 });
ok(good && good.name === 'Netflix' && good.cost === 199 && good.trial === true, 'sanitizeSub accepts valid');
ok(T.sanitizeSub({ name: 'x', cost: -5, cycle: 'monthly', renewal: dstr(1) }) === null, 'sanitizeSub rejects negative cost');
ok(T.sanitizeSub({ name: 'x', cost: 'abc', cycle: 'monthly', renewal: dstr(1) }) === null, 'sanitizeSub rejects NaN cost');
ok(T.sanitizeSub({ name: '', cost: 5, cycle: 'monthly', renewal: dstr(1) }) === null, 'sanitizeSub rejects empty name');
ok(T.sanitizeSub({ name: 'x', cost: 5, cycle: 'monthly', renewal: 'not-a-date' }) === null, 'sanitizeSub rejects bad date');
ok(T.sanitizeSub({ name: 'x', cost: 5, cycle: 'monthly', renewal: dstr(1), cancelUrl: 'javascript:alert(1)' }).cancelUrl === '', 'sanitizeSub strips javascript: URL');
ok(T.sanitizeSub({ name: 'x', cost: 5, cycle: 'bogus', renewal: dstr(1) }).cycle === 'monthly', 'sanitizeSub defaults bad cycle');
ok(T.sanitizeSub({ name: 'n'.repeat(200), cost: 5, cycle: 'monthly', renewal: dstr(1) }).name.length === 80, 'sanitizeSub truncates name');
ok(T.sanitizeFlag({ name: 'x', old: 0, new: 10, date: '2026-01-01' }) !== null, 'sanitizeFlag allows old=0 (no div-by-zero)');

/* ---------- render with data (no throw) ---------- */
let threw = null;
try { T.renderAll(); } catch (e) { threw = e; }
ok(!threw, 'renderAll with data does not throw' + (threw ? ': ' + threw.message : ''));

/* ---------- tab switching ---------- */
el('tabs').fire('click', { target: globalThis.__tabs[3] });
ok(globalThis.__tabs[3].classList.contains('active'), 'sim tab becomes active');
ok(el('panel-sim').classList.contains('active'), 'sim panel becomes active');
ok(!globalThis.__tabs[0].classList.contains('active'), 'dashboard tab deactivated');

/* ---------- add flow through the real form ---------- */
const before = T.state.subs.length;
T.openModal();
el('fName').value = 'Spotify';
el('fCost').value = '119';
el('fCycle').value = 'monthly';
el('fRenewal').value = dstr(12);
el('fCategory').value = 'Music';
el('fCancelUrl').value = 'https://www.spotify.com/account/subscription/';
el('fNotes').value = '';
el('fTrial').checked = false;
el('subForm').fire('submit');
ok(T.state.subs.length === before + 1, 'add via form increases subs');
ok(T.state.subs.some(s => s.name === 'Spotify' && s.cost === 119), 'added sub has right data');

/* validation: negative cost rejected */
const n1 = T.state.subs.length;
el('fId').value = ''; el('fName').value = 'Bad'; el('fCost').value = '-50';
el('fRenewal').value = dstr(3); el('fCancelUrl').value = '';
el('subForm').fire('submit');
ok(T.state.subs.length === n1, 'negative cost rejected');
ok(el('toast').textContent.includes('non-negative'), 'negative cost toast message');

/* validation: javascript: cancel URL rejected */
el('fCost').value = '50'; el('fCancelUrl').value = 'javascript:alert(1)';
el('subForm').fire('submit');
ok(T.state.subs.length === n1, 'javascript: URL rejected');

/* validation: missing name rejected */
el('fName').value = ''; el('fCancelUrl').value = '';
el('subForm').fire('submit');
ok(T.state.subs.length === n1, 'empty name rejected');

/* ---------- edit + delete via row buttons ---------- */
freshRender();
const editBtn = globalThis.__els.find(e => e.dataset.act === 'edit');
const target = T.state.subs[0];
editBtn.onclick();
ok(el('fName').value === target.name, 'edit opens modal prefilled');
el('fName').value = target.name + ' (edited)';
el('fId').value = target.id;
el('fCost').value = String(target.cost); el('fRenewal').value = target.renewal;
el('fCancelUrl').value = ''; el('fNotes').value = '';
el('subForm').fire('submit');
ok(T.state.subs.some(s => s.id === target.id && s.name.endsWith('(edited)')), 'edit updates sub');

T.renderAll();
const delBtn = globalThis.__els.filter(e => e.dataset.act === 'del').pop();
const delTarget = T.state.subs[T.state.subs.length - 1];
const dn = T.state.subs.length;
delBtn.onclick();
ok(T.state.subs.length === dn - 1 && !T.state.subs.some(s => s.id === delTarget.id), 'delete removes sub');

/* ---------- price flag ---------- */
freshRender();
const priceBtn = globalThis.__els.find(e => e.dataset.act === 'price');
priceBtn.onclick();
const ps = T.state.subs[0];
const origCost = ps.cost;
el('pNew').value = String(origCost + 50);
el('priceForm').fire('submit');
ok(T.state.priceFlags.length === 1 && T.state.subs[0].cost === origCost + 50, 'price flag recorded + cost updated');
el('pNew').value = 'notanumber';
el('priceForm').fire('submit');
ok(T.state.priceFlags.length === 1, 'price flag rejects NaN');
try { T.renderAll(); ok(true, 'renderAll with old=0-ish flags does not throw'); }
catch (e) { ok(false, 'renderAll threw: ' + e.message); }

/* ---------- simulator math ---------- */
T.renderAll();
T.simCut.add(T.state.subs[0].id);
T.renderAll();
const saveTxt = el('simSave').textContent;
ok(saveTxt.includes(T.fmt(Math.round(T.monthlyOf(T.state.subs[0]))).replace(/[^0-9]/g, '').slice(-3)), 'sim save shows cut amount: ' + saveTxt);
T.simCut.clear();

/* ---------- browser reminders (Notification API) ---------- */
globalThis.__notifs = [];
class FakeNotif {
  constructor(title, opts) { globalThis.__notifs.push([title, opts]); }
  static get permission() { return 'granted'; }
}
globalThis.Notification = FakeNotif;
globalThis.window.Notification = FakeNotif;
T.state.settings.browserNotif = true;
T.state.settings.remindDays = 3;
T.state.subs.push({ id: 'rem1', name: 'SoonSub', cost: 10, cycle: 'monthly', renewal: dstr(2), category: 'Other', cancelUrl: '', notes: '', trial: false });
T.renderAll();
ok(globalThis.__notifs.length >= 1 && globalThis.__notifs.some(n => n[1].body.includes('SoonSub')), 'reminder notification fired for due sub');
const c1 = globalThis.__notifs.length;
T.renderAll();
ok(globalThis.__notifs.length === c1, 'no duplicate reminder same day');
delete globalThis.Notification;
delete globalThis.window.Notification;

/* ---------- cancel guide renders with categories ---------- */
T.guideData = JSON.parse(readFileSync(join(root, 'data', 'cancel-links.json'), 'utf8'));
T.buildGuideCats();
T.renderGuide();
ok(el('guideList').children.length === 33, 'guide renders all 33 entries, got ' + el('guideList').children.length);
ok(el('guideCat').innerHTML.includes('Streaming'), 'guide category filter has real categories');

/* ---------- worker validateSub ---------- */
const w = await import(join(root, 'worker', 'worker.js'));
const V = w.validateSub;
ok(typeof V === 'function', 'validateSub exported');
const valid = { name: 'Netflix', cost: 199, cycle: 'monthly', currency: 'INR', renewal_date: '2026-11-01' };
ok(V(valid) === null, 'worker accepts valid sub');
ok(V({ ...valid, name: '' }), 'worker rejects empty name');
ok(V({ ...valid, name: 'x'.repeat(81) }), 'worker rejects long name');
ok(V({ ...valid, cost: -1 }), 'worker rejects negative cost');
ok(V({ ...valid, cost: 'abc' }), 'worker rejects NaN cost');
ok(V({ ...valid, cycle: 'fortnightly' }), 'worker rejects bad cycle');
ok(V({ ...valid, currency: 'JPY' }), 'worker rejects bad currency');
ok(V({ ...valid, renewal_date: '11/01/2026' }), 'worker rejects bad date');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
