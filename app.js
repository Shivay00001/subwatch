/* SubWatch — client-side app. Data lives in localStorage. No backend required. */
'use strict';

const LS_KEY = 'subwatch_v1';
const CYCLE_MONTHS = { weekly: 52/12, monthly: 1, quarterly: 1/3, halfyearly: 1/6, yearly: 1/12 };
const CYCLE_LABEL = { weekly:'/wk', monthly:'/mo', quarterly:'/qtr', halfyearly:'/6mo', yearly:'/yr' };
const CUR_SYM = { INR:'₹', USD:'$', EUR:'€', GBP:'£' };
const CUR_LOCALE = { INR:'en-IN', USD:'en-US', EUR:'de-DE', GBP:'en-GB' };
const OK_CYCLES = ['weekly','monthly','quarterly','halfyearly','yearly'];
const CAT_COLORS = ['#6366f1','#8b5cf6','#22c55e','#f59e0b','#ef4444','#06b6d4','#ec4899','#84cc16','#f97316','#14b8a6','#a855f7'];
const CAT_ICON = { 'Streaming':'🎬','Music':'🎵','Cloud & Storage':'☁️','Productivity':'⚡','News & Media':'📰','Gaming':'🎮','Fitness & Health':'💪','Shopping':'🛒','Finance':'💳','Education':'🎓','Other':'📦' };

let state = load();
let guideData = [];

function load(){
  try{
    const raw = localStorage.getItem(LS_KEY);
    if(raw){
      const s = JSON.parse(raw);
      // One-time purge: versions before 2026-10-20 seeded demo subscriptions
      // flagged `sample:true`. They were never user data — drop them.
      s.subs = (s.subs||[]).filter(x=>x&&!x.sample);
      s.settings = Object.assign({currency:'INR',remindDays:3,browserNotif:true,email:''}, s.settings||{});
      s.priceFlags = s.priceFlags||[];
      return s;
    }
  }catch(e){}
  // Honest empty state: no demo subscriptions, ever.
  return { subs:[], settings:{currency:'INR',remindDays:3,browserNotif:true,email:''}, priceFlags:[] };
}
function save(){ localStorage.setItem(LS_KEY, JSON.stringify(state)); }
function uid(){ return 's'+Date.now().toString(36)+Math.random().toString(36).slice(2,7); }
/* Display-only currency formatting: amounts are NOT converted between
   currencies — the setting only changes the symbol/locale used to display
   the numbers the user entered. */
function fmt(n){
  const cur = state.settings.currency || 'INR';
  const v = Number(n);
  try{
    return new Intl.NumberFormat(CUR_LOCALE[cur]||'en-IN', {
      style:'currency', currency:cur,
      maximumFractionDigits: (v % 1) ? 2 : 0
    }).format(v);
  }catch(e){ return (CUR_SYM[cur]||'₹') + v; }
}
function monthlyOf(s){ return (Number(s.cost)||0)*(CYCLE_MONTHS[s.cycle]||1); }
function esc(t){ const d=document.createElement('div'); d.textContent=t??''; return d.innerHTML; }
function daysUntil(dateStr){
  const t=new Date(); t.setHours(0,0,0,0);
  const d=new Date(dateStr+'T00:00:00'); d.setHours(0,0,0,0);
  return Math.round((d-t)/86400000);
}
function avatarColor(name){ let h=0; for(const c of name) h=(h*31+c.charCodeAt(0))%360; return `linear-gradient(135deg,hsl(${h},65%,50%),hsl(${(h+40)%360},65%,42%))`; }
function suggestedCancelUrl(name){
  const n=(name||'').toLowerCase();
  const hit=guideData.find(g=>n.includes(g.name.toLowerCase().split(' ')[0])||g.name.toLowerCase().includes(n.slice(0,6)));
  return hit?hit.url:'';
}
function toast(msg){ const t=document.getElementById('toast'); t.textContent=msg; t.hidden=false; clearTimeout(t._h); t._h=setTimeout(()=>t.hidden=true,2600); }

/* ---------- Tabs ---------- */
document.getElementById('tabs').addEventListener('click',e=>{
  const b=e.target.closest('.tab'); if(!b) return;
  document.querySelectorAll('.tab').forEach(t=>t.classList.remove('active'));
  document.querySelectorAll('.panel').forEach(p=>p.classList.remove('active'));
  b.classList.add('active');
  document.getElementById('panel-'+b.dataset.tab).classList.add('active');
});

/* ---------- Render: hero + dashboard ---------- */
function renderAll(){ renderHero(); renderDashboard(); renderSubs(); renderCalendar(); renderSim(); renderSettings(); checkReminders(); }

function totals(){
  const m = state.subs.reduce((a,s)=>a+monthlyOf(s),0);
  return { monthly:m, yearly:m*12, count:state.subs.length };
}
function renderHero(){
  const t=totals();
  document.getElementById('burnMonthly').textContent=fmt(Math.round(t.monthly));
  document.getElementById('burnYearly').textContent=fmt(Math.round(t.yearly))+' / year';
  document.getElementById('subCount').textContent=t.count+' active';
  const soon=state.subs.map(s=>({...s,d:daysUntil(s.renewal)})).filter(s=>s.d>=0&&s.d<=7).sort((a,b)=>a.d-b.d);
  const w=document.getElementById('renewSoon');
  if(soon.length){ w.hidden=false; w.textContent=`⚠️ ${soon.length} renewal${soon.length>1?'s':''} in the next 7 days: `+soon.slice(0,3).map(s=>`${s.name} (${s.d===0?'today':s.d+'d'})`).join(', ')+(soon.length>3?'…':''); }
  else w.hidden=true;
}

function renderDashboard(){
  const t=totals();
  // donut
  const cats={};
  state.subs.forEach(s=>{ cats[s.category]=(cats[s.category]||0)+monthlyOf(s); });
  const entries=Object.entries(cats).sort((a,b)=>b[1]-a[1]);
  const bars=document.getElementById('catBars'); bars.innerHTML='';
  if(!entries.length){ bars.innerHTML='<span class="pa-none">Add subscriptions to see the breakdown.</span>'; }
  else{
    const max=entries[0][1];
    entries.forEach(([cat,val],i)=>{
      const row=document.createElement('div'); row.className='bar-row';
      row.innerHTML=`<span class="bar-label">${esc((CAT_ICON[cat]||'📦')+' '+cat)}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.max(3,Math.round(val/max*100))}%;background:${CAT_COLORS[i%CAT_COLORS.length]}"></div></div><span class="bar-val">${fmt(Math.round(val))}</span>`;
      bars.appendChild(row);
    });
  }
  // upcoming
  const up=state.subs.map(s=>({...s,d:daysUntil(s.renewal)})).filter(s=>s.d>=0).sort((a,b)=>a.d-b.d).slice(0,5);
  const ul=document.getElementById('upcomingList'); ul.innerHTML='';
  if(!up.length) ul.innerHTML='<span class="pa-none">Nothing scheduled. Add a subscription to track renewals.</span>';
  up.forEach(s=>ul.appendChild(upRow(s)));
  // price flags
  const pa=document.getElementById('priceAlerts'); pa.innerHTML='';
  if(!state.priceFlags.length) pa.innerHTML='<span class="pa-none">No price changes flagged. Tap 📈 on any subscription when a service raises its price.</span>';
  state.priceFlags.slice().reverse().slice(0,8).forEach(f=>{
    const r=document.createElement('div'); r.className='pa-row';
    const pct=f.old>0?` (+${Math.round((f.new-f.old)/f.old*100)}%)`:'';
    r.innerHTML=`<strong>${esc(f.name)}</strong><span class="pa-up">${fmt(f.old)} → ${fmt(f.new)}${pct}</span><span class="muted">${esc(f.date)}</span>`;
    pa.appendChild(r);
  });
}
function upRow(s){
  const d=document.createElement('div'); d.className='up-row';
  const cd=s.d<=3?'cd-red':s.d<=10?'cd-amber':'cd-green';
  d.innerHTML=`<div class="up-ico" style="background:${avatarColor(s.name)}">${esc((s.name||'?')[0].toUpperCase())}</div>
    <div class="up-info"><strong>${esc(s.name)}</strong><span class="countdown ${cd}">${s.d===0?'renews today':s.d+'d left'}</span>${s.trial?'<span class="trial-badge" style="margin-left:6px">trial</span>':''}</div>
    <div class="up-cost">${fmt(s.cost)}<small>${CYCLE_LABEL[s.cycle]||''}</small></div>`;
  return d;
}

/* ---------- Subscriptions list ---------- */
function renderSubs(){
  const q=(document.getElementById('searchSubs').value||'').toLowerCase();
  const fc=document.getElementById('filterCat').value;
  const list=document.getElementById('subsList'); list.innerHTML='';
  const items=state.subs.filter(s=>(!q||s.name.toLowerCase().includes(q))&&(!fc||s.category===fc))
    .sort((a,b)=>monthlyOf(b)-monthlyOf(a));
  document.getElementById('subsEmpty').hidden=state.subs.length>0;
  items.forEach(s=>{
    const d=daysUntil(s.renewal);
    const row=document.createElement('div'); row.className='sub-row';
    row.innerHTML=`
      <div class="up-ico" style="background:${avatarColor(s.name)}">${esc(s.name[0].toUpperCase())}</div>
      <div class="sub-main"><strong>${esc(s.name)}${s.trial?'<span class="trial-badge">trial</span>':''}</strong>
        <div class="sub-meta">${esc(s.category)} · renews ${esc(s.renewal)} (${d<0?Math.abs(d)+'d overdue':d===0?'today':'in '+d+'d'})${s.notes?' · '+esc(s.notes):''}</div></div>
      <div class="sub-cost">${fmt(s.cost)}<small>${fmt(Math.round(monthlyOf(s)))}/mo equiv</small></div>
      <div class="sub-actions">
        ${s.cancelUrl?`<a class="mini-btn" style="display:grid;place-items:center;text-decoration:none" href="${esc(s.cancelUrl)}" target="_blank" rel="noopener" title="Open cancel page">🚪</a>`:''}
        <button class="mini-btn" data-act="price" title="Flag price change">📈</button>
        <button class="mini-btn" data-act="edit" title="Edit">✏️</button>
        <button class="mini-btn" data-act="del" title="Delete">🗑</button>
      </div>`;
    row.querySelectorAll('[data-act]').forEach(b=>b.onclick=()=>{
      const act=b.dataset.act;
      if(act==='edit') openModal(s);
      else if(act==='del'){ if(confirm(`Delete "${s.name}"?`)){ state.subs=state.subs.filter(x=>x.id!==s.id); save(); renderAll(); toast('Deleted'); } }
      else if(act==='price') openPrice(s);
    });
    list.appendChild(row);
  });
  // category filter options
  const sel=document.getElementById('filterCat'); const cur=sel.value;
  sel.innerHTML='<option value="">All categories</option>'+[...new Set(state.subs.map(s=>s.category))].map(c=>`<option ${c===cur?'selected':''}>${esc(c)}</option>`).join('');
}
document.getElementById('searchSubs').addEventListener('input',renderSubs);
document.getElementById('filterCat').addEventListener('change',renderSubs);

/* ---------- Calendar ---------- */
function renderCalendar(){
  const list=document.getElementById('calList'); list.innerHTML='';
  const items=state.subs.map(s=>({...s,d:daysUntil(s.renewal)})).sort((a,b)=>a.d-b.d);
  if(!items.length){ list.innerHTML='<span class="pa-none">No renewals scheduled yet.</span>'; return; }
  items.forEach(s=>{
    const dt=new Date(s.renewal+'T00:00:00');
    const a=document.createElement(s.cancelUrl?'a':'div'); a.className='cal-row';
    if(s.cancelUrl){ a.href=s.cancelUrl; a.target='_blank'; a.rel='noopener'; }
    const cd=s.d<0?'cd-red':s.d<=3?'cd-red':s.d<=10?'cd-amber':'cd-green';
    a.innerHTML=`<div class="cal-day"><strong>${dt.getDate()}</strong><span>${dt.toLocaleString('en',{month:'short'})}</span></div>
      <div class="up-info"><strong>${esc(s.name)}</strong><span class="countdown ${cd}">${s.d<0?'overdue by '+Math.abs(s.d)+'d':s.d===0?'today':'in '+s.d+' days'}</span></div>
      <div class="up-cost">${fmt(s.cost)}<small>${s.cancelUrl?'tap → cancel page':CYCLE_LABEL[s.cycle]||''}</small></div>`;
    list.appendChild(a);
  });
}

/* ---------- Simulator ---------- */
const simCut=new Set();
function renderSim(){
  const list=document.getElementById('simList'); list.innerHTML='';
  if(!state.subs.length){ list.innerHTML='<span class="pa-none">Add subscriptions first, then simulate cancelling them.</span>'; }
  state.subs.slice().sort((a,b)=>monthlyOf(b)-monthlyOf(a)).forEach(s=>{
    const row=document.createElement('label'); row.className='sim-row'+(simCut.has(s.id)?' cut':'');
    row.innerHTML=`<input type="checkbox" ${simCut.has(s.id)?'checked':''}><span class="sim-name">${esc(s.name)}</span><span class="sim-cost">${fmt(Math.round(monthlyOf(s)))}/mo</span>`;
    row.querySelector('input').onchange=e=>{ e.target.checked?simCut.add(s.id):simCut.delete(s.id); renderSim(); renderHero(); };
    list.appendChild(row);
  });
  const t=totals();
  const saveM=[...simCut].reduce((a,id)=>{ const s=state.subs.find(x=>x.id===id); return a+(s?monthlyOf(s):0); },0);
  document.getElementById('simSave').textContent=fmt(Math.round(saveM))+'/mo';
  document.getElementById('simNew').textContent=fmt(Math.round(t.monthly-saveM))+'/mo';
  document.getElementById('simYear').textContent=fmt(Math.round(saveM*12))+' / year';
}

/* ---------- Cancel guide ---------- */
function buildGuideCats(){
  const sel=document.getElementById('guideCat');
  const cats=[...new Set(guideData.map(g=>g.category||'Other'))].sort();
  sel.innerHTML='<option value="">All categories</option>'+cats.map(c=>`<option>${esc(c)}</option>`).join('');
}
function renderGuide(){
  const q=(document.getElementById('searchGuide').value||'').toLowerCase();
  const fc=document.getElementById('guideCat').value;
  const list=document.getElementById('guideList'); list.innerHTML='';
  guideData.filter(g=>(!q||g.name.toLowerCase().includes(q)||(g.note||'').toLowerCase().includes(q))&&(!fc||(g.category||'Other')===fc)).forEach(g=>{
    const r=document.createElement('div'); r.className='guide-row';
    r.innerHTML=`<strong>${esc(g.name)}<span>${esc(g.note||'')}${g.category?' · '+esc(g.category):''}</span></strong><a class="guide-link" href="${esc(g.url)}" target="_blank" rel="noopener">Cancel →</a>`;
    list.appendChild(r);
  });
}
document.getElementById('searchGuide').addEventListener('input',renderGuide);
document.getElementById('guideCat').addEventListener('change',renderGuide);

/* ---------- Modal: add/edit ---------- */
const backdrop=document.getElementById('modalBackdrop');
function openModal(s){
  document.getElementById('modalTitle').textContent=s?'Edit subscription':'Add subscription';
  document.getElementById('fId').value=s?.id||'';
  document.getElementById('fName').value=s?.name||'';
  document.getElementById('fCost').value=s?.cost??'';
  document.getElementById('fCycle').value=s?.cycle||'monthly';
  document.getElementById('fRenewal').value=s?.renewal||'';
  document.getElementById('fCategory').value=s?.category||'Streaming';
  document.getElementById('fCancelUrl').value=s?.cancelUrl||'';
  document.getElementById('fNotes').value=s?.notes||'';
  document.getElementById('fTrial').checked=!!s?.trial;
  backdrop.hidden=false; document.getElementById('fName').focus();
}
document.getElementById('addBtnTop').onclick=()=>openModal();
document.querySelectorAll('[data-open-add]').forEach(b=>b.onclick=()=>openModal());
document.getElementById('cancelModal').onclick=()=>backdrop.hidden=true;
backdrop.addEventListener('click',e=>{ if(e.target===backdrop) backdrop.hidden=true; });
document.getElementById('fName').addEventListener('blur',e=>{
  if(!document.getElementById('fCancelUrl').value && e.target.value) document.getElementById('fCancelUrl').value=suggestedCancelUrl(e.target.value);
});
document.getElementById('subForm').addEventListener('submit',e=>{
  e.preventDefault();
  const id=document.getElementById('fId').value;
  const cost=parseFloat(document.getElementById('fCost').value);
  const renewal=document.getElementById('fRenewal').value;
  const name=document.getElementById('fName').value.trim();
  const cancelUrl=document.getElementById('fCancelUrl').value.trim();
  const notes=document.getElementById('fNotes').value.trim();
  if(!name||!renewal){ toast('Name and renewal date are required'); return; }
  if(name.length>80){ toast('Name is too long (max 80 characters)'); return; }
  if(!Number.isFinite(cost)||cost<0){ toast('Cost must be a non-negative number'); return; }
  if(!/^\d{4}-\d{2}-\d{2}$/.test(renewal)||Number.isNaN(new Date(renewal+'T00:00:00').getTime())){ toast('Renewal date is invalid'); return; }
  if(cancelUrl&&!/^https?:\/\//i.test(cancelUrl)){ toast('Cancel URL must start with http:// or https://'); return; }
  if(notes.length>140){ toast('Notes too long (max 140 characters)'); return; }
  const rec={ id:id||uid(),
    name, cost, renewal,
    cycle:document.getElementById('fCycle').value,
    category:document.getElementById('fCategory').value,
    cancelUrl, notes,
    trial:document.getElementById('fTrial').checked };
  if(id) state.subs=state.subs.map(x=>x.id===id?rec:x); else state.subs.push(rec);
  save(); backdrop.hidden=true; renderAll(); toast(id?'Updated ✓':'Added ✓');
});

/* ---------- Price flag ---------- */
const pBack=document.getElementById('priceBackdrop');
function openPrice(s){
  document.getElementById('pId').value=s.id;
  document.getElementById('pName').textContent=`${s.name} — current ${fmt(s.cost)}`;
  document.getElementById('pOld').value=s.cost;
  document.getElementById('pNew').value='';
  pBack.hidden=false;
}
document.getElementById('cancelPrice').onclick=()=>pBack.hidden=true;
pBack.addEventListener('click',e=>{ if(e.target===pBack) pBack.hidden=true; });
document.getElementById('priceForm').addEventListener('submit',e=>{
  e.preventDefault();
  const id=document.getElementById('pId').value;
  const s=state.subs.find(x=>x.id===id); if(!s) return;
  const oldV=Number(document.getElementById('pOld').value);
  const newV=parseFloat(document.getElementById('pNew').value);
  if(!Number.isFinite(newV)||newV<0){ toast('Enter a valid new price (0 or more)'); return; }
  if(newV===(Number.isFinite(oldV)?oldV:s.cost)){ toast('Enter a different new price'); return; }
  state.priceFlags.push({name:s.name, old:Number.isFinite(oldV)?oldV:s.cost, new:newV, date:new Date().toISOString().slice(0,10)});
  s.cost=newV; save(); pBack.hidden=true; renderAll(); toast('Price change flagged 📈');
});

/* ---------- Settings ---------- */
function renderSettings(){
  document.getElementById('setCurrency').value=state.settings.currency;
  document.getElementById('setRemindDays').value=String(state.settings.remindDays);
  document.getElementById('setBrowserNotif').checked=state.settings.browserNotif;
  document.getElementById('setEmail').value=state.settings.email||'';
  renderReminders();
}
function renderReminders(){
  const list=document.getElementById('remindList'); list.innerHTML='';
  const days=state.settings.remindDays;
  document.getElementById('remindLead').textContent=days;
  const items=state.subs.map(s=>({...s,d:daysUntil(s.renewal)})).filter(s=>s.d>=0).sort((a,b)=>a.d-b.d);
  if(!items.length){ list.innerHTML='<span class="pa-none">No upcoming renewals — nothing to schedule yet.</span>'; return; }
  items.forEach(s=>{
    const rd=new Date(s.renewal+'T00:00:00'); rd.setDate(rd.getDate()-days);
    const row=document.createElement('div'); row.className='rem-row';
    row.innerHTML=`<span class="rem-dot ${s.d<=days?'hot':''}"></span><strong>${esc(s.name)}</strong><span class="muted rem-meta">renews ${esc(s.renewal)} (${s.d===0?'today':'in '+s.d+'d'})</span><span class="rem-when">📧 ${rd.toLocaleDateString('en',{month:'short',day:'numeric'})}</span>`;
    list.appendChild(row);
  });
}
document.getElementById('setCurrency').onchange=e=>{ state.settings.currency=e.target.value; save(); renderAll(); };
document.getElementById('setRemindDays').onchange=e=>{ state.settings.remindDays=parseInt(e.target.value,10); save(); renderReminders(); };
document.getElementById('setBrowserNotif').onchange=e=>{ state.settings.browserNotif=e.target.checked; save(); if(e.target.checked) requestNotifPerm(); };
document.getElementById('setEmail').onchange=e=>{ state.settings.email=e.target.value.trim(); save(); toast('Saved — connect the backend (README) to activate email reminders'); };
document.getElementById('exportBtn').onclick=()=>{
  const blob=new Blob([JSON.stringify(state,null,2)],{type:'application/json'});
  const a=document.createElement('a'); a.href=URL.createObjectURL(blob); a.download='subwatch-backup.json'; a.click();
  toast('Exported ✓');
};
document.getElementById('importBtn').onclick=()=>document.getElementById('importFile').click();
/* Validate + sanitize one imported subscription. Returns null if unusable. */
function sanitizeSub(x){
  if(!x||typeof x!=='object') return null;
  const name=String(x.name??'').trim().slice(0,80); if(!name) return null;
  const cost=Number(x.cost); if(!Number.isFinite(cost)||cost<0) return null;
  const cycle=OK_CYCLES.includes(x.cycle)?x.cycle:'monthly';
  const renewal=/^\d{4}-\d{2}-\d{2}$/.test(x.renewal||'')&&!Number.isNaN(new Date(x.renewal+'T00:00:00').getTime())?x.renewal:null;
  if(!renewal) return null;
  let cancelUrl=String(x.cancelUrl??'').trim();
  if(cancelUrl&&!/^https?:\/\//i.test(cancelUrl)) cancelUrl='';
  return { id:String(x.id||uid()), name, cost, cycle, renewal,
    category:String(x.category??'Other').slice(0,40), cancelUrl,
    notes:String(x.notes??'').slice(0,140), trial:!!x.trial };
}
function sanitizeFlag(f){
  if(!f||typeof f!=='object') return null;
  const name=String(f.name??'').trim().slice(0,80); if(!name) return null;
  const old=Number(f.old), nw=Number(f.new);
  if(!Number.isFinite(old)||old<0||!Number.isFinite(nw)||nw<0) return null;
  const date=/^\d{4}-\d{2}-\d{2}$/.test(f.date||'')?f.date:new Date().toISOString().slice(0,10);
  return { name, old, new:nw, date };
}
document.getElementById('importFile').onchange=e=>{
  const f=e.target.files[0]; if(!f) return;
  const r=new FileReader();
  r.onload=()=>{ try{
      const s=JSON.parse(r.result);
      if(!s||!Array.isArray(s.subs)) throw 0;
      const subs=s.subs.map(sanitizeSub).filter(Boolean);
      if(s.subs.length&&!subs.length) throw 0;
      state.subs=subs;
      if(s.settings&&typeof s.settings==='object')
        state.settings=Object.assign({currency:'INR',remindDays:3,browserNotif:true,email:''},s.settings);
      state.priceFlags=Array.isArray(s.priceFlags)?s.priceFlags.map(sanitizeFlag).filter(Boolean).slice(0,500):[];
      save(); simCut.clear(); renderAll(); toast(`Imported ✓ (${subs.length} subscriptions)`);
    }catch(_){ toast('Invalid backup file'); } };
  r.readAsText(f); e.target.value='';
};
document.getElementById('wipeBtn').onclick=()=>{ if(confirm('Delete ALL SubWatch data on this device?')){ state={subs:[],settings:state.settings,priceFlags:[]}; simCut.clear(); save(); renderAll(); toast('All data deleted'); } };

/* ---------- Reminders (browser) ---------- */
function requestNotifPerm(){ if('Notification' in window && Notification.permission==='default') Notification.requestPermission(); }
document.getElementById('notifBtn').onclick=()=>{ requestNotifPerm(); state.settings.browserNotif=true; save(); renderSettings(); toast('Reminders enabled 🔔'); };
function checkReminders(){
  if(!state.settings.browserNotif || !('Notification' in window) || Notification.permission!=='granted') return;
  const days=state.settings.remindDays;
  const key='sw_notified_'+new Date().toISOString().slice(0,10);
  let seen; try{ seen=JSON.parse(localStorage.getItem(key)||'[]'); }catch(e){ seen=[]; }
  state.subs.forEach(s=>{
    const d=daysUntil(s.renewal);
    if(d>=0&&d<=days&&!seen.includes(s.id)){
      try{ new Notification('SubWatch: renewal soon', {body:`${s.name} renews ${d===0?'today':'in '+d+' day(s)'} — ${fmt(s.cost)}`}); }catch(e){}
      seen.push(s.id);
    }
  });
  localStorage.setItem(key,JSON.stringify(seen));
}

/* ---------- Boot ---------- */
fetch('data/cancel-links.json').then(r=>r.json()).then(d=>{ guideData=d; buildGuideCats(); renderGuide(); }).catch(()=>{});
renderAll();
requestNotifPerm();
