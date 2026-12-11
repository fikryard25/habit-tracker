/* ==========================================================================
   app.js — tampilan & logika Habit Tracker
   Data disimpan lewat Cloud (cloud.js): Firestore + cache offline di perangkat.
   ========================================================================== */
import { Cloud } from './cloud.js';

/* ============ Utilities ============ */
const DAY_ORDER=[1,2,3,4,5,6,0], DN=['Min','Sen','Sel','Rab','Kam','Jum','Sab'];
const CATS=['Kesehatan','Belajar','Personal','Spiritual','Produktivitas','Menulis'];
const pad=n=>String(n).padStart(2,'0');
const fmt=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
const parse=s=>{const [y,m,d]=s.split('-').map(Number);return new Date(y,m-1,d)};
const addDays=(s,n)=>{const d=parse(s);d.setDate(d.getDate()+n);return fmt(d)};
const todayStr=()=>fmt(new Date());
const dow=s=>parse(s).getDay();
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const ico={
 check:'<svg class="i" viewBox="0 0 24 24" stroke-width="3"><path d="M5 12l5 5 9-10"/></svg>',
 plus:'<svg class="i" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
 bell:'<svg class="i" viewBox="0 0 24 24"><path d="M6 17V11a6 6 0 1112 0v6l1.5 2h-15L6 17zM10 21a2 2 0 004 0"/></svg>',
 x:'<svg class="i" viewBox="0 0 24 24" width="16" height="16"><path d="M6 6l12 12M18 6L6 18"/></svg>',
 today:'<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/></svg>',
 hist:'<svg class="i" viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/></svg>',
 list:'<svg class="i" viewBox="0 0 24 24"><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/></svg>',
 set:'<svg class="i" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 00-.1-1.2l2-1.5-2-3.4-2.4 1a7 7 0 00-2-1.2L14 3h-4l-.5 2.7a7 7 0 00-2 1.2l-2.4-1-2 3.4 2 1.5a7 7 0 000 2.4l-2 1.5 2 3.4 2.4-1a7 7 0 002 1.2L10 21h4l.5-2.7a7 7 0 002-1.2l2.4 1 2-3.4-2-1.5c.1-.4.1-.8.1-1.2z"/></svg>',
 chev:'<svg class="i" viewBox="0 0 24 24" width="18" height="18"><path d="M9 6l6 6-6 6"/></svg>',
 left:'<svg class="i" viewBox="0 0 24 24" width="20" height="20"><path d="M15 6l-6 6 6 6"/></svg>',
 right:'<svg class="i" viewBox="0 0 24 24" width="20" height="20"><path d="M9 6l6 6-6 6"/></svg>',
 filter:'<svg class="i" viewBox="0 0 24 24"><path d="M4 5h16l-6 7.5V19l-4 2v-8.5L4 5z"/></svg>',
 clock:'<svg class="i" viewBox="0 0 24 24"><path d="M3 12a9 9 0 109-9 9.3 9.3 0 00-6.5 2.7L3 8"/><path d="M3 3v5h5M12 7.5V12l3 2"/></svg>',
 trash:'<svg class="i" viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
 login:'<svg class="i" viewBox="0 0 24 24"><path d="M14 4h4a2 2 0 012 2v12a2 2 0 01-2 2h-4M10 16l4-4-4-4M14 12H4"/></svg>',
 cloud:'<svg class="i" viewBox="0 0 24 24"><path d="M7 18a4.5 4.5 0 01-.6-9A6 6 0 0118 9.5 4.2 4.2 0 0117.5 18H7z"/></svg>',
 share:'<svg class="i" viewBox="0 0 24 24"><path d="M12 3v12M8 7l4-4 4 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7"/></svg>'
};

/* ============ State ============ */
const LEGACY_KEY='habit-tracker.v1.1'; // data versi lama (hanya di perangkat)
const fresh=()=>({v:2,onboarded:false,theme:'auto',habits:[],completions:{},notes:{},memos:[],notified:{},events:[]});
let S=null;
const lsGet=k=>{try{return localStorage.getItem(k)}catch(e){return null}};
const lsSet=(k,v)=>{try{v===null?localStorage.removeItem(k):localStorage.setItem(k,v)}catch(e){}};
function loadNotified(){try{return JSON.parse(lsGet('ht.notified')||'{}')}catch(e){return {}}}
const saveNotified=()=>lsSet('ht.notified',JSON.stringify(S.notified||{}));
function track(ev,props){if(!S)return;S.events.push({e:ev,t:new Date().toISOString(),...(props||{})});if(S.events.length>200)S.events.splice(0,S.events.length-200)}
function legacyData(){
  try{const raw=lsGet(LEGACY_KEY);if(!raw)return null;const s=JSON.parse(raw);
    if(!s||!Array.isArray(s.habits))return null;
    return (s.habits.length||(s.memos||[]).length)?s:null;}catch(e){return null}
}
function archiveLegacy(){ // tidak dihapus: disimpan sebagai cadangan di perangkat
  const raw=lsGet(LEGACY_KEY);if(raw){lsSet(LEGACY_KEY+'.backup',raw);lsSet(LEGACY_KEY,null)}
}

/* ============ Domain logic (BR-01..BR-07) ============ */
const comp=(id,d)=>(S.completions[id]||{})[d];
function daysFor(h,d){ // jadwal yang berlaku pada tanggal d (effective date)
  let r=null;for(const s of h.schedules){if(s.from<=d)r=s}
  return r?r.days:null;
}
function isScheduled(h,d){
  if(!h.periods.some(p=>d>=p.from&&(!p.to||d<p.to)))return false;
  const days=daysFor(h,d);
  return !!days&&days.includes(dow(d));
}
const isActive=h=>h.periods[h.periods.length-1].to===null;
function scheduledOn(d){return S.habits.filter(h=>isScheduled(h,d))}
function dayProgress(d){
  const sch=scheduledOn(d),done=sch.filter(h=>comp(h.id,d)).length;
  return {sch:sch.length,done,pct:sch.length?Math.round(done/sch.length*100):null,list:sch};
}
function habitStats(h){
  const t=todayStr();let cur=0,best=0,sched=0,done=0;
  for(let d=h.periods[0].from;d<=t;d=addDays(d,1)){
    if(!isScheduled(h,d))continue;
    if(comp(h.id,d)){cur++;best=Math.max(best,cur);sched++;done++}
    else if(d===t){/* belum jatuh tempo: streak dipertahankan */}
    else{cur=0;sched++}
  }
  return {cur,best,sched,done,rate:sched?Math.round(done/sched*100):null};
}
function overallStats(){
  const t=todayStr();let cur=0,best=0;
  if(!S.habits.length)return{cur,best};
  const start=S.habits.map(h=>h.periods[0].from).sort()[0];
  for(let d=start;d<=t;d=addDays(d,1)){
    const sch=scheduledOn(d);
    if(!sch.length)continue; // hari netral
    if(sch.every(h=>comp(h.id,d))){cur++;best=Math.max(best,cur)}
    else if(d===t){}
    else cur=0;
  }
  return{cur,best};
}
function weeklyRate(){
  const t=todayStr();let s=0,c=0;
  for(let i=0;i<7;i++){const p=dayProgress(addDays(t,-i));s+=p.sch;c+=p.done}
  return s?Math.round(c/s*100):null;
}
function scheduleText(h){
  const d=(daysFor(h,todayStr())||daysFor(h,addDays(todayStr(),1))||h.schedules[h.schedules.length-1].days);
  if(d.length===7)return 'Setiap hari';
  return DAY_ORDER.filter(x=>d.includes(x)).map(x=>DN[x]).join(', ');
}
function toggleComplete(id,d){
  const h=S.habits.find(x=>x.id===id);
  if(!h||d>todayStr()||!isScheduled(h,d))return false;
  S.completions[id]=S.completions[id]||{};
  if(S.completions[id][d]){delete S.completions[id][d];Cloud.setComp(id,d,null);track('habit_uncompleted',{id})}
  else{const v=new Date().toISOString();S.completions[id][d]=v;Cloud.setComp(id,d,v);track('habit_completed',{id})}
  return true;
}
function markOnboarded(){if(!S.onboarded){S.onboarded=true;Cloud.putSettings({onboarded:true})}}
function upsertHabit(f){
  const name=f.name.trim();
  const days=f.type==='every'?[0,1,2,3,4,5,6]:[...f.days].sort();
  if(!name)return{error:'name',msg:'Nama habit wajib diisi.'};
  if(!days.length)return{error:'days',msg:'Pilih minimal satu hari.'};
  const reminder={on:!!f.remOn,time:f.remTime||'07:00'};
  const t=todayStr(),tm=addDays(t,1);
  let h;
  if(f.id){
    h=S.habits.find(x=>x.id===f.id);
    h.name=name;h.category=f.category||'';h.reminder=reminder;
    const cur=daysFor(h,tm)||[];
    if(JSON.stringify([...cur].sort())!==JSON.stringify(days)){
      h.schedules=h.schedules.filter(s=>s.from<tm);
      h.schedules.push({from:tm,days});
    }
    h.updatedAt=new Date().toISOString();
    track('habit_updated',{id:h.id});
    delete S.notified[h.id+'|'+t];saveNotified();
  }else{
    h={id:uid(),name,category:f.category||'',reminder,createdAt:new Date().toISOString(),
      schedules:[{from:t,days}],periods:[{from:t,to:null}]};
    S.habits.push(h);track('habit_created',{id:h.id});
  }
  Cloud.putHabit(h);queueHabit(h);markOnboarded();return{ok:true};
}
function archiveHabit(id){
  const h=S.habits.find(x=>x.id===id);if(!h||!isActive(h))return;
  const p=h.periods[h.periods.length-1];
  p.to=todayStr();
  if(p.to<=p.from){ // dibuat & diarsipkan di hari yang sama
    if(h.periods.length>1)h.periods.pop();else p.to=addDays(p.from,0);
  }
  track('habit_archived',{id});Cloud.putHabit(h);queueHabit(h);
}
function restoreHabit(id){
  const h=S.habits.find(x=>x.id===id);if(!h||isActive(h))return;
  const last=h.periods[h.periods.length-1],t=todayStr();
  if(last.to===t)last.to=null;else h.periods.push({from:t,to:null});
  Cloud.putHabit(h);queueHabit(h);
}
function deleteHabit(id){
  S.habits=S.habits.filter(h=>h.id!==id);delete S.completions[id];if(S.notes)delete S.notes[id];
  Cloud.delHabit(id);
}

/* ----- Habit menulis (kategori "Menulis"): selesai = tulisan tersimpan ----- */
const isJournal=h=>h.category==='Menulis';
const noteOf=(id,d)=>((S.notes||{})[id]||{})[d];
const snippet=n=>{const s=((n.body||n.title)||'').replace(/\s+/g,' ');return s.length>48?s.slice(0,47)+'…':s};
function saveNote(id,d,body){
  const h=S.habits.find(x=>x.id===id);
  if(!h||d>todayStr()||!isScheduled(h,d))return{error:'invalid',msg:'Tanggal ini tidak bisa diisi.'};
  body=(body||'').trim();
  if(!body)return{error:'empty',msg:'Tulis sesuatu dulu agar habit ini dihitung selesai.'};
  S.notes=S.notes||{};S.notes[id]=S.notes[id]||{};
  const prev=S.notes[id][d],now=new Date().toISOString();
  const n={body,createdAt:prev?prev.createdAt:now,updatedAt:now};
  S.notes[id][d]=n;Cloud.putNote(id,d,n);
  S.completions[id]=S.completions[id]||{};
  if(!S.completions[id][d]){S.completions[id][d]=now;Cloud.setComp(id,d,now)}
  track('note_saved',{id});return{ok:true};
}
function deleteNote(id,d){
  if(S.notes&&S.notes[id])delete S.notes[id][d];
  if(S.completions[id])delete S.completions[id][d];
  Cloud.delNote(id,d);Cloud.setComp(id,d,null);
  track('note_deleted',{id});
}

/* ============ Antrean notifikasi push (dibaca server tiap menit) ============ */
function nextHabitAt(h,after){ // waktu pengingat berikutnya (ms) pada hari terjadwal
  if(!h.reminder||!h.reminder.on||!isActive(h))return null;
  const [hh,mm]=h.reminder.time.split(':').map(Number),t=todayStr();
  for(let i=0;i<15;i++){
    const d=addDays(t,i),dt=parse(d);dt.setHours(hh,mm,0,0);
    if(dt.getTime()<=after)continue;
    if(isScheduled(h,d))return dt.getTime();
  }
  return null;
}
function queueHabit(h){
  const at=nextHabitAt(h,Date.now());
  if(at)Cloud.queueSet('h_'+h.id,{kind:'habit',ref:h.id,at});else Cloud.queueDel('h_'+h.id);
}
function queueMemo(m){
  const at=m.remindAt?parseLocal(m.remindAt).getTime():0;
  if(!m.done&&at&&!m.notified&&at>Date.now()-60000)Cloud.queueSet('m_'+m.id,{kind:'memo',ref:m.id,at,remindAt:m.remindAt});
  else Cloud.queueDel('m_'+m.id);
}
function reconcileQueue(force,data){ // sekali sehari per perangkat: pastikan antrean sesuai data
  const day=todayStr();
  if(!force&&lsGet('ht.qsync')===day)return;
  lsSet('ht.qsync',day);
  const D=data||S;
  (D.habits||[]).forEach(queueHabit);(D.memos||[]).forEach(queueMemo);
}

/* ============ Pengingat lokal (cadangan jika push belum aktif di perangkat ini) ============ */
function localNotify(title,body,tag){
  const fallback=()=>{try{new Notification(title,{body,tag})}catch(e){}};
  if('serviceWorker' in navigator)navigator.serviceWorker.getRegistration().then(r=>r?r.showNotification(title,{body,tag,icon:'icon-192.png'}):fallback()).catch(fallback);
  else fallback();
}
function checkReminders(){
  if(!S||ui.phase!=='app')return;
  if(!('Notification' in window)||Notification.permission!=='granted')return;
  if(Cloud.pushInfo().enabled)return; // server yang mengirim, hindari dobel
  const now=new Date(),t=fmt(now),mins=now.getHours()*60+now.getMinutes();
  (S.memos||[]).forEach(m=>{
    if(m.done||!m.remindAt||m.notified||parseLocal(m.remindAt)>now)return;
    const b=(m.body||'').replace(/\s+/g,' ');
    localNotify(memoTitle(m)||'Pengingat',b?(b.length>90?b.slice(0,89)+'…':b):'Waktunya pengingatmu.','memo|'+m.id);
    m.notified=true;Cloud.putMemo(m);
  });
  let changed=false;
  Object.keys(S.notified).forEach(k=>{if(!k.endsWith(t)){delete S.notified[k];changed=true}});
  S.habits.forEach(h=>{
    if(!isActive(h)||!h.reminder||!h.reminder.on||!isScheduled(h,t)||comp(h.id,t))return;
    const [hh,mm]=h.reminder.time.split(':').map(Number),diff=mins-(hh*60+mm);
    const key=h.id+'|'+t;
    if(diff<0||diff>30||S.notified[key])return;
    localNotify(h.name,'Waktunya habit kamu hari ini.',key);
    S.notified[key]=1;changed=true;
  });
  if(changed)saveNotified();
}

/* ============ Catatan & pengingat (menu Reminders) ============ */
const PRI=[{k:'low',l:'Rendah'},{k:'med',l:'Sedang'},{k:'high',l:'Tinggi'}];
const PRI_RANK={high:0,med:1,low:2,'':3};
const parseLocal=str=>new Date(str); // 'YYYY-MM-DDTHH:mm' dibaca sebagai waktu lokal
const memoTitle=m=>m.title||((m.body||'').split('\n')[0])||((m.checklist||[])[0]?m.checklist[0].text:'(tanpa isi)');
const doneAtOf=m=>m.doneAt||m.updatedAt||m.createdAt; // data lama tanpa doneAt tetap tampil
function filteredMemos(){ // reminder aktif (belum dicentang) + filter prioritas
  const p=ui.memoFilter.p;
  return (S.memos||[]).filter(m=>!m.done&&(p==='all'||(m.priority||'')===p))
    .sort((a,b)=>(PRI_RANK[a.priority||'']-PRI_RANK[b.priority||''])||b.createdAt.localeCompare(a.createdAt));
}
function doneMemos(){ // riwayat: yang sudah dicentang, opsional per tanggal dicentang
  const d=ui.hDate;
  return (S.memos||[]).filter(m=>m.done&&(!d||fmt(new Date(doneAtOf(m)))===d))
    .sort((a,b)=>doneAtOf(b).localeCompare(doneAtOf(a)));
}
function upsertMemo(f){
  const title=(f.title||'').trim(),body=(f.body||'').trim();
  const checklist=(f.items||[]).map(x=>({id:x.id,text:(x.text||'').trim(),done:!!x.done})).filter(x=>x.text);
  if(!title&&!body&&!checklist.length)return{error:'empty',msg:'Isi judul, catatan, atau checklist dulu.'};
  if(f.remOn&&!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(f.remAt||''))return{error:'rem',msg:'Pilih tanggal dan jam pengingat.'};
  const remindAt=f.remOn?f.remAt.slice(0,16):'',priority=f.priority||'',now=new Date().toISOString();
  S.memos=S.memos||[];
  let m;
  if(f.id){
    m=S.memos.find(x=>x.id===f.id);if(!m)return{error:'gone',msg:'Catatan tidak ditemukan.'};
    if(m.remindAt!==remindAt)m.notified=false;
    Object.assign(m,{title,body,checklist,priority,remindAt,updatedAt:now});
  }else{
    m={id:uid(),title,body,checklist,priority,remindAt,done:false,doneAt:'',notified:false,createdAt:now,updatedAt:now};
    S.memos.push(m);
  }
  Cloud.putMemo(m);queueMemo(m);
  track(f.id?'memo_updated':'memo_created');return{ok:true};
}
function toggleMemo(id){
  const m=(S.memos||[]).find(x=>x.id===id);if(!m)return null;
  m.done=!m.done;m.doneAt=m.done?new Date().toISOString():'';m.updatedAt=new Date().toISOString();
  Cloud.putMemo(m);queueMemo(m);
  track(m.done?'memo_done':'memo_undone');return m.done;
}
function toggleMemoItem(id,itemId){ // centang item checklist langsung dari daftar
  const m=(S.memos||[]).find(x=>x.id===id);if(!m)return;
  const it=(m.checklist||[]).find(x=>x.id===itemId);if(!it)return;
  it.done=!it.done;m.updatedAt=new Date().toISOString();Cloud.putMemo(m);
}
function deleteMemo(id){S.memos=(S.memos||[]).filter(m=>m.id!==id);Cloud.delMemo(id);track('memo_deleted')}

/* ============ Kutipan motivasi (berganti tiap QUOTE_HOURS jam) ============ */
const QUOTES=['Konsistensi mengalahkan kesempurnaan.','Langkah kecil, perubahan besar.','Progres lebih penting dari sempurna.','Hadir setiap hari.','Disiplin melahirkan kebebasan.','Percayai prosesnya.','Sedikit demi sedikit, setiap hari.','Tetap fokus, terus tumbuh.','Jadikan kemajuan sebagai kebiasaan.','Satu hari dalam satu waktu.'];
const QUOTE_HOURS=3;
function quoteIdx(d){
  d=d||new Date();
  const day=Math.floor(new Date(d.getFullYear(),d.getMonth(),d.getDate()).getTime()/86400000);
  const slots=Math.floor(24/QUOTE_HOURS);
  return (day*slots+Math.floor(d.getHours()/QUOTE_HOURS))%QUOTES.length;
}
const quoteNow=()=>QUOTES[quoteIdx()];

/* ============ UI state & rendering ============ */
const ui={phase:'loading',user:null,authErr:null,busy:false,migrate:null,sync:{pending:false},push:null,
  tab:'today',sheet:null,form:null,note:null,detailId:null,confirm:null,toast:null,habFilter:'all',lastQuote:quoteIdx(),memoForm:null,memoFilter:{p:'all'},hDate:'',hMonth:todayStr().slice(0,7),
  month:todayStr().slice(0,7),sel:todayStr(),lastDay:todayStr(),pendingOpen:null};

const $=id=>document.getElementById(id);
function applyTheme(){
  const r=document.documentElement,t=S?S.theme:'auto';
  if(!t||t==='auto')r.removeAttribute('data-theme');else r.setAttribute('data-theme',t);
}
function toast(m){ui.toast=m;renderLayer();clearTimeout(toast.t);toast.t=setTimeout(()=>{ui.toast=null;renderLayer()},2200)}

function render(){renderApp();renderLayer()}
function renderApp(){
  const app=$('app');
  const v={loading:viewLoading,nocfg:viewNoConfig,login:viewLogin,waiting:viewWaiting}[ui.phase];
  if(v){app.innerHTML=v();return}
  if(ui.migrate){app.innerHTML=viewMigrate();return}
  if(!S.onboarded&&!S.habits.length){app.innerHTML=viewWelcome();return}
  const view={today:viewToday,history:viewHistory,habits:viewHabits,memos:viewMemos,mhist:viewMemoHistory,settings:viewSettings}[ui.tab]();
  const off=!navigator.onLine?'<div class="banner w">Kamu sedang offline. Perubahan tetap tersimpan di perangkat dan akan disinkronkan saat online.</div>':'';
  app.innerHTML=off+view+nav();
}
/* Pembaruan dari perangkat lain: jangan ganggu form yang sedang diketik */
function renderRemote(){
  renderApp();
  if(ui.sheet==='detail'&&!S.habits.find(h=>h.id===ui.detailId))ui.sheet=null;
  if(!['form','memo','note'].includes(ui.sheet))renderLayer();
}
function nav(){
  const on=k=>ui.tab===k||(k==='today'&&ui.tab==='habits')||(k==='memos'&&ui.tab==='mhist'); // Habit saya dibuka dari Hari ini
  const t=(k,l,i)=>`<button class="${on(k)?'on':''}" data-act="tab" data-v="${k}">${i}<span>${l}</span></button>`;
  return `<div class="nav"><div>${t('today','Hari ini',ico.today)}${t('memos','Reminders',ico.bell)}<button class="plus" data-act="openAdd" aria-label="Tambah">${ico.plus}</button>${t('history','Konsistensi',ico.hist)}${t('settings','Pengaturan',ico.set)}</div></div>`;
}

/* ----- layar sebelum masuk aplikasi ----- */
function viewLoading(){return '<h1>Habit Tracker</h1><div style="height:20px"></div><div class="skel"></div><div class="skel"></div><div class="skel"></div>'}
function viewNoConfig(){
  return `<div class="empty"><div class="em">🔧</div><h3>Konfigurasi Firebase belum diisi</h3>
  <p>Buka file <b>public/firebase-config.js</b> lalu tempel konfigurasi dari Firebase Console. Ikuti panduan di README langkah 2.</p></div>`;
}
function viewLogin(){
  return `<div class="hero login"><div class="logo">${ico.check}</div><h1>Habit Tracker</h1>
  <p>Bangun konsistensi, satu kebiasaan kecil dalam satu waktu.</p>
  <div class="feat"><div>${ico.cloud}<span>Tersimpan di akunmu, aman jika HP hilang</span></div>
  <div>${ico.today}<span>Buka dari iPhone, HP lain, atau laptop, bahkan saat offline</span></div>
  <div>${ico.bell}<span>Pengingat muncul walau aplikasi ditutup</span></div></div>
  <button class="btn" data-act="signIn" ${ui.busy?'disabled':''}>${ico.login}<span>${ui.busy?'Membuka Google…':'Masuk dengan Google'}</span></button>
  ${ui.authErr?`<div class="err" style="margin-top:12px">${esc(ui.authErr)}</div><button class="btn ghost" data-act="signInPopup">Coba cara lain</button>`:''}
  <p class="small muted" style="margin-top:18px">Data kamu hanya bisa dibuka oleh akunmu sendiri.</p></div>`;
}
function viewWaiting(){
  return `<div class="empty"><div class="em">☁️</div><h3>Menyiapkan datamu…</h3>
  <p>Saat pertama kali masuk di perangkat ini, aplikasi butuh koneksi internet untuk mengambil data dari akunmu.</p>
  <div class="skel" style="margin-top:20px"></div></div>`;
}
function countOf(L){
  const c=Object.values(L.completions||{}).reduce((a,o)=>a+Object.keys(o||{}).length,0);
  return {h:(L.habits||[]).length,m:(L.memos||[]).length,c};
}
function viewMigrate(){
  const M=ui.migrate,n=countOf(M.L),isNew=M.mode==='new';
  return `<div class="hero"><div class="logo">${ico.cloud}</div>
  <h1 class="qh">${isNew?'Pindahkan data ke akunmu?':'Gabungkan data perangkat ini?'}</h1>
  <p>Ditemukan data tersimpan di perangkat ini:</p>
  <div class="stats" style="text-align:left"><div class="stat"><b>${n.h}</b><span>Habit</span></div><div class="stat"><b>${n.c}</b><span>Centang</span></div><div class="stat"><b>${n.m}</b><span>Catatan</span></div></div>
  <p class="small muted" style="margin:16px 0 20px">${isNew?'Unggah agar data ini muncul di semua perangkatmu.':'Akunmu sudah berisi data dari perangkat lain. Data di perangkat ini bisa ditambahkan ke akun (tidak menimpa yang sudah ada).'}</p>
  <button class="btn" data-act="migrateUp" ${ui.busy?'disabled':''}>${ui.busy?'Mengunggah…':isNew?'Unggah ke akun':'Gabungkan ke akun'}</button>
  <button class="btn ghost" data-act="migrateSkip" ${ui.busy?'disabled':''}>${isNew?'Mulai dari kosong':'Jangan gabungkan'}</button>
  <p class="small muted" style="margin-top:14px">Apa pun pilihanmu, salinan data lama tetap disimpan di perangkat ini sebagai cadangan.</p></div>`;
}

function viewWelcome(){
  return `<div class="hero"><div class="logo">${ico.check}</div><h1>Halo${ui.user&&ui.user.name?', '+esc(ui.user.name.split(' ')[0]):''}!</h1>
  <p>Bangun konsistensi, satu kebiasaan kecil dalam satu waktu.</p>
  <p class="small">Semua data tersimpan di akunmu dan bisa dibuka dari perangkat mana pun, termasuk saat offline.</p>
  <div class="quote">“Konsistensi bukan soal melakukan semuanya dengan sempurna. Tapi soal hadir, lagi dan lagi.”</div>
  <button class="btn" data-act="new">Buat habit pertama</button>
  <button class="btn ghost" data-act="importPick">Punya cadangan? Impor file JSON</button></div>`;
}
function itemRow(h,d,canToggle){
  const done=!!comp(h.id,d),st=habitStats(h);
  const j=isJournal(h),n=j?noteOf(h.id,d):null;
  const sub=j?(n?esc(snippet(n)):'✍️ Ketuk untuk menulis')+(st.cur?' · 🔥 '+st.cur:''):(st.cur?`🔥 ${st.cur} streak`:'Mulai streak-mu');
  return `<button class="item ${done?'done':''}" ${canToggle?`data-act="${j?'write':'toggle'}" data-v="${h.id}" data-d="${d}"`:'disabled'}>
    <span class="chk">${ico.check}</span>
    <span class="grow"><span class="nm">${esc(h.name)}</span><br>
    <span class="small muted">${h.category?`<span class="pill">${esc(h.category)}</span>`:''}${sub}</span></span></button>`;
}
function viewToday(){
  const t=todayStr(),p=dayProgress(t),o=overallStats();
  const title=new Date().toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long'});
  let body;
  if(!p.sch){
    body=`<div class="empty"><div class="em">🌿</div><h3>${S.habits.some(isActive)?'Tidak ada jadwal hari ini':'Belum ada habit'}</h3>
    <p>${S.habits.some(isActive)?'Nikmati harimu. Streak tidak terputus pada hari tanpa jadwal.':'Buat habit pertamamu untuk mulai melacak konsistensi.'}</p></div>`;
  }else{
    const pend=p.list.filter(h=>!comp(h.id,t)),dn=p.list.filter(h=>comp(h.id,t));
    body=pend.map(h=>itemRow(h,t,true)).join('')+(dn.length?`<h2>Selesai</h2>`+dn.map(h=>itemRow(h,t,true)).join(''):'');
  }
  return `<div class="row" style="align-items:flex-start"><div class="grow"><h1 class="qh">${esc(quoteNow())}</h1><p class="sub">${esc(title)}</p></div>
  <button class="hb" data-act="tab" data-v="habits" aria-label="Habit saya">${ico.list}</button></div>
  <div class="card" style="margin-top:16px"><div class="row"><div class="grow"><div class="big">${p.pct===null?'—':p.pct+'%'}</div>
  <div class="sub">${p.sch?`${p.done} dari ${p.sch} habit selesai`:'Tidak ada habit terjadwal'}</div></div></div>
  <div class="bar"><i style="width:${p.pct||0}%"></i></div></div>
  <div class="stats"><div class="stat"><b>🔥 ${o.cur}</b><span>Streak overall</span></div>
  <div class="stat"><b>🏆 ${o.best}</b><span>Streak terbaik</span></div>
  <div class="stat"><b>${weeklyRate()===null?'—':weeklyRate()+'%'}</b><span>7 hari terakhir</span></div></div>
  <h2>Checklist</h2>${body}`;
}
function viewHistory(){
  const t=todayStr(),[Y,M]=ui.month.split('-').map(Number);
  const first=new Date(Y,M-1,1),len=new Date(Y,M,0).getDate(),lead=(first.getDay()+6)%7;
  let cells=['Sen','Sel','Rab','Kam','Jum','Sab','Min'].map(x=>`<div class="h">${x}</div>`).join('');
  for(let i=0;i<lead;i++)cells+='<span></span>';
  for(let d=1;d<=len;d++){
    const ds=Y+'-'+pad(M)+'-'+pad(d),p=dayProgress(ds),future=ds>t;
    let c='';if(!future&&p.sch){c=p.done===p.sch?'full':p.done>0?'part':(ds<t?'miss':'')}
    cells+=`<button class="${c} ${ds===t?'today':''} ${ds===ui.sel?'sel':''}" ${future?'disabled':`data-act="selDate" data-v="${ds}"`}>${d}</button>`;
  }
  const mname=first.toLocaleDateString('id-ID',{month:'long',year:'numeric'});
  const sp=dayProgress(ui.sel),canEdit=ui.sel<=t;
  const selName=parse(ui.sel).toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long'});
  let wk='';
  for(let i=6;i>=0;i--){const d=addDays(t,-i),p=dayProgress(d);
    wk+=`<div><i style="height:${p.pct||0}%"></i>${DN[dow(d)]}</div>`}
  const o=overallStats();
  let mS=0,mC=0;for(let d=1;d<=len;d++){const ds=Y+'-'+pad(M)+'-'+pad(d);if(ds>t)break;const p=dayProgress(ds);mS+=p.sch;mC+=p.done}
  return `<h1>Konsistensi</h1>
  <div class="card" style="margin-top:16px"><div class="row" style="justify-content:space-between;margin-bottom:8px">
  <button class="x" data-act="monthPrev" aria-label="Bulan sebelumnya">${ico.left}</button><b style="text-transform:capitalize">${esc(mname)}</b>
  <button class="x" data-act="monthNext" aria-label="Bulan berikutnya">${ico.right}</button></div><div class="cal">${cells}</div></div>
  <h2>${esc(selName)}</h2>
  ${sp.sch?`<p class="sub" style="margin:-4px 0 10px">${sp.done}/${sp.sch} selesai · ${sp.pct}%${ui.sel<t?' · kamu bisa mencentang yang terlewat':''}</p>`+sp.list.map(h=>itemRow(h,ui.sel,canEdit)).join('')
   :'<div class="empty" style="padding:24px"><p>Tidak ada habit terjadwal pada tanggal ini.</p></div>'}
  <h2>Minggu ini</h2><div class="card"><div class="week">${wk}</div></div>
  <div class="stats"><div class="stat"><b>${weeklyRate()===null?'—':weeklyRate()+'%'}</b><span>Mingguan</span></div>
  <div class="stat"><b>${mS?Math.round(mC/mS*100)+'%':'—'}</b><span>Bulan ini</span></div>
  <div class="stat"><b>🔥 ${o.cur}/${o.best}</b><span>Streak/terbaik</span></div></div>`;
}
function memoRow(m,hist){
  const pr=PRI.find(x=>x.k===m.priority),rem=m.remindAt?parseLocal(m.remindAt):null;
  const late=rem&&!m.done&&rem<new Date();
  const created=new Date(m.createdAt).toLocaleDateString('id-ID',{day:'numeric',month:'short'});
  const remTxt=rem?rem.toLocaleDateString('id-ID',{weekday:'short',day:'numeric',month:'short'})+', '+pad(rem.getHours())+'.'+pad(rem.getMinutes()):'';
  const cl=m.checklist||[];
  const parts=[];
  if(hist){const dn=new Date(doneAtOf(m));parts.push('Dicentang '+pad(dn.getHours())+'.'+pad(dn.getMinutes()))}
  else if(rem)parts.push(`<span class="${late?'late':''}">⏰ ${esc(remTxt)}${late?' · terlewat':''}</span>`);
  if(cl.length)parts.push('☑ '+cl.filter(x=>x.done).length+'/'+cl.length);
  if(!hist)parts.push('Dibuat '+esc(created));
  const items=(!hist&&cl.length)?`<div class="mcl">${cl.slice(0,5).map(it=>`<button class="mci ${it.done?'done':''}" data-act="memoItem" data-v="${m.id}" data-i="${it.id}"><span class="chk">${ico.check}</span><span>${esc(it.text)}</span></button>`).join('')}${cl.length>5?`<div class="small muted" style="padding:4px 0 0 32px">+${cl.length-5} item lagi</div>`:''}</div>`:'';
  return `<div class="item memo ${pr?'p-'+pr.k:''} ${m.done?'done':''}"><button class="chk" data-act="memoToggle" data-v="${m.id}" aria-label="${hist?'Kembalikan ke Reminders':'Tandai selesai'}">${ico.check}</button>
  <div class="grow"><button data-act="memoEdit" data-v="${m.id}" style="text-align:left;width:100%"><span class="nm">${esc(memoTitle(m))}</span>
  ${m.title&&m.body?`<div class="small muted body">${esc(m.body)}</div>`:''}
  <div class="small muted" style="margin-top:4px">${pr?`<span class="pri ${pr.k}">${pr.l}</span>`:''}${parts.join(' · ')}</div></button>${items}</div></div>`;
}
function viewMemos(){
  const all=S.memos||[],act=all.filter(m=>!m.done),list=filteredMemos(),p=ui.memoFilter.p;
  const prL=(PRI.find(x=>x.k===p)||{}).l;
  const fchip=p!=='all'?`<div class="chips" style="margin-top:10px"><button class="chip on" data-act="memoFilterP" data-v="all">Prioritas: ${esc(prL)} ✕</button></div>`:'';
  let body;
  if(!all.length)body=`<div class="empty"><div class="em">📝</div><h3>Belum ada catatan</h3><p>Simpan hal yang perlu kamu ingat. Judul, checklist, prioritas, dan pengingat semuanya opsional.</p></div>`;
  else if(!act.length)body=`<div class="empty"><div class="em">🎉</div><h3>Semua beres</h3><p>Tidak ada reminder aktif. Yang sudah dicentang ada di Riwayat.</p></div>`;
  else if(!list.length)body=`<div class="empty" style="padding:32px"><p>Tidak ada reminder dengan prioritas ini.</p><button class="btn ghost" data-act="memoReset" style="max-width:220px;margin:0 auto">Reset filter</button></div>`;
  else body=list.map(m=>memoRow(m,false)).join('');
  const fabs=`<div class="mfab"><button class="fb" data-act="openHist" aria-label="Riwayat">${ico.clock}</button>
  <button class="fb ${p!=='all'?'on':''}" data-act="openFilter" aria-label="Filter prioritas">${ico.filter}${p!=='all'?'<b></b>':''}</button></div>`;
  return `<h1>Reminders</h1><p class="sub">${list.length} reminder aktif${list.length!==act.length?' dari '+act.length:''}</p>${fchip}<div style="height:14px"></div>${body}<div style="height:90px"></div>${fabs}`;
}
function dayLabel(ds){
  const t=todayStr();
  if(ds===t)return 'Hari ini';if(ds===addDays(t,-1))return 'Kemarin';
  return parse(ds).toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
}
function viewMemoHistory(){
  const list=doneMemos(),d=ui.hDate,total=(S.memos||[]).filter(m=>m.done).length;
  const dchip=d?`<div class="chips" style="margin:10px 0 0 54px"><button class="chip on" data-act="clearDate">📅 ${esc(dayLabel(d))} ✕</button></div>`:'';
  let body='';
  if(!total)body=`<div class="empty"><div class="em">🕘</div><h3>Belum ada riwayat</h3><p>Reminder yang kamu centang akan pindah ke sini.</p></div>`;
  else if(!list.length)body=`<div class="empty" style="padding:32px"><p>Tidak ada reminder yang dicentang pada tanggal ini.</p><button class="btn ghost" data-act="clearDate" style="max-width:220px;margin:0 auto">Lihat semua tanggal</button></div>`;
  else{
    let last='';
    list.forEach(m=>{
      const k=fmt(new Date(doneAtOf(m)));
      if(k!==last){body+=`<h2>${esc(dayLabel(k))}</h2>`;last=k}
      body+=memoRow(m,true);
    });
  }
  return `<div class="row"><button class="hb" data-act="tab" data-v="memos" aria-label="Kembali ke Reminders">${ico.left}</button>
  <div class="grow"><h1>Riwayat</h1><p class="sub">${list.length} reminder selesai</p></div>
  <button class="hb ${d?'on':''}" data-act="openDate" aria-label="Filter tanggal">${ico.hist}</button></div>${dchip}<div style="height:6px"></div>${body}`;
}
function habitRow(h){
  const st=habitStats(h);
  return `<button class="item" data-act="detail" data-v="${h.id}"><span class="grow"><span class="nm">${esc(h.name)}</span><br>
  <span class="small muted">${h.category?`<span class="pill">${esc(h.category)}</span>`:''}${esc(scheduleText(h))}${h.reminder&&h.reminder.on&&isActive(h)?' · ⏰ '+h.reminder.time:''}</span></span>
  <span class="small muted">🔥 ${st.cur}</span><span class="muted">${ico.chev}</span></button>`;
}
function viewHabits(){
  const present=CATS.filter(c=>S.habits.some(h=>h.category===c));
  const hasNone=S.habits.some(h=>!h.category);
  if(ui.habFilter!=='all'&&!(present.includes(ui.habFilter)||(ui.habFilter==='__none'&&hasNone)))ui.habFilter='all';
  const match=h=>ui.habFilter==='all'||(ui.habFilter==='__none'?!h.category:h.category===ui.habFilter);
  const count=f=>S.habits.filter(h=>f==='all'||(f==='__none'?!h.category:h.category===f)).length;
  const chip=(v,l)=>`<button class="chip ${ui.habFilter===v?'on':''}" data-act="habFilter" data-v="${v}">${l} · ${count(v)}</button>`;
  const filters=S.habits.length?`<div class="chips" style="margin:14px 0 0">${chip('all','Semua')}${present.map(c=>chip(c,c)).join('')}${hasNone?chip('__none','Tanpa kategori'):''}</div>`:'';
  const act=S.habits.filter(h=>isActive(h)&&match(h)),arc=S.habits.filter(h=>!isActive(h)&&match(h));
  return `<div class="row"><button class="hb" data-act="tab" data-v="today" aria-label="Kembali">${ico.left}</button><div class="grow"><h1>Habit saya</h1><p class="sub">${act.length} aktif · ${arc.length} diarsipkan</p></div></div>${filters}
  <h2>Aktif</h2>${act.length?act.map(habitRow).join(''):'<div class="empty" style="padding:28px"><p>'+(ui.habFilter==='all'?'Belum ada habit aktif.':'Tidak ada habit aktif di kategori ini.')+'</p></div>'}
  ${arc.length?`<h2>Diarsipkan</h2>`+arc.map(habitRow).join(''):''}`;
}
function pushCard(){
  const p=Cloud.pushInfo();
  const tz=Cloud.tz;
  if(!p.configured)return `<p class="small muted" style="margin:0">Notifikasi push belum disiapkan (kunci VAPID kosong di firebase-config.js). Sementara ini pengingat hanya muncul saat aplikasi terbuka.</p>`;
  if(p.ios&&!p.standalone)return `<p style="margin:0 0 6px"><b>Pasang ke Home Screen dulu</b></p>
    <p class="small muted" style="margin:0">Di iPhone, notifikasi hanya bisa muncul dari aplikasi yang dipasang ke Home Screen:</p>
    <ol class="small muted steps"><li>Buka halaman ini di <b>Safari</b></li><li>Ketuk ikon Bagikan ${ico.share}</li><li>Pilih <b>Add to Home Screen</b> (Tambahkan ke Layar Utama)</li><li>Buka aplikasi dari ikon di Home Screen, masuk dengan Google, lalu aktifkan notifikasi di sini</li></ol>`;
  if(!p.supported)return `<p class="small muted" style="margin:0">Browser ini belum mendukung notifikasi push. Di iPhone butuh iOS 16.4 atau lebih baru.</p>`;
  if(p.permission==='denied')return `<p style="margin:0 0 4px"><b>Status:</b> Diblokir</p><p class="small muted" style="margin:0">Notifikasi diblokir untuk aplikasi ini. ${p.ios?'Buka <b>Settings iPhone → Notifications → Habits</b>, lalu aktifkan Allow Notifications.':'Izinkan lewat pengaturan situs di browser, lalu muat ulang halaman.'}</p>`;
  if(p.enabled)return `<p style="margin:0 0 4px"><b>Status:</b> <span style="color:var(--acc)">Aktif di perangkat ini</span></p>
    <p class="small muted" style="margin:0 0 12px">Pengingat dikirim dari server tiap menit, jadi tetap muncul walau aplikasi ditutup. Zona waktu: ${esc(tz)}.</p>
    <button class="btn ghost" data-act="pushTest">Kirim notifikasi uji</button><button class="btn ghost" data-act="pushOff">Matikan di perangkat ini</button>`;
  return `<p style="margin:0 0 4px"><b>Status:</b> Belum aktif di perangkat ini</p>
    <p class="small muted" style="margin:0 0 12px">Aktifkan agar pengingat habit & reminder muncul walau aplikasi ditutup. ${p.ios?'Saat muncul pertanyaan izin, pilih <b>Allow</b>. Jika menolak, iPhone tidak akan bertanya lagi.':''}</p>
    <button class="btn" data-act="pushOn" ${ui.busy?'disabled':''}>${ui.busy?'Mengaktifkan…':'Aktifkan notifikasi'}</button>`;
}
function viewSettings(){
  const u=ui.user||{};
  const th=(k,l)=>`<button class="chip ${S.theme===k?'on':''}" data-act="theme" data-v="${k}">${l}</button>`;
  const online=navigator.onLine,pend=ui.sync.pending;
  const st=!online?['w','Offline: perubahan menunggu koneksi']:pend?['p','Menyinkronkan…']:['ok','Tersinkron'];
  const av=u.photo?`<img class="av" src="${esc(u.photo)}" alt="" referrerpolicy="no-referrer">`:`<span class="av">${esc((u.name||u.email||'?').slice(0,1).toUpperCase())}</span>`;
  return `<h1>Pengaturan</h1>
  <h2>Akun</h2><div class="card"><div class="row">${av}<div class="grow"><b>${esc(u.name||'Akun Google')}</b><div class="small muted" style="overflow:hidden;text-overflow:ellipsis">${esc(u.email||'')}</div></div></div>
  <div class="sync ${st[0]}"><i></i>${st[1]}</div>
  <button class="btn ghost" data-act="askSignOut" style="margin-top:12px">Keluar</button></div>
  <h2>Notifikasi</h2><div class="card">${pushCard()}</div>
  <h2>Tampilan</h2><div class="card"><div class="chips">${th('auto','Otomatis')}${th('light','Terang')}${th('dark','Gelap')}</div></div>
  <h2>Data</h2><div class="card"><p class="small muted" style="margin:0 0 12px">Data tersimpan di akun Google-mu (Firebase) dan disalin ke perangkat agar tetap bisa dipakai offline. Cadangan JSON tetap bisa diekspor kapan saja.</p>
  <button class="btn ghost" data-act="export">Ekspor cadangan (JSON)</button>
  <button class="btn ghost" data-act="importPick">Impor cadangan</button>
  <button class="btn danger" data-act="askReset">Hapus semua data</button></div>
  <p class="small muted" style="text-align:center;margin-top:24px">Habit Tracker v2.0 · sinkron cloud</p>`;
}

/* ----- sheets / dialogs ----- */
function remHint(){
  const p=Cloud.pushInfo();
  return p.configured&&!p.enabled?'<p class="small muted" style="margin:8px 0 0">Notifikasi belum aktif di perangkat ini. Aktifkan di <b>Pengaturan → Notifikasi</b> agar pengingat muncul walau aplikasi ditutup.</p>':'';
}
function formHTML(){
  const f=ui.form;
  return `<div class="sheet" id="sheetBox"><header><h3>${f.id?'Edit habit':'Habit baru'}</h3><button class="x" data-act="closeSheet" aria-label="Tutup">${ico.x}</button></header>
  <label class="f" style="margin-top:0">Nama habit</label>
  <input class="in" id="fName" data-field="name" value="${esc(f.name)}" placeholder="mis. Baca 10 halaman" maxlength="60" autocomplete="off">
  ${f.err&&f.err.error==='name'?`<div class="err">${esc(f.err.msg)}</div>`:''}
  <label class="f">Kategori (opsional)</label>
  <div class="chips">${CATS.map(c=>`<button class="chip ${f.category===c?'on':''}" data-act="setCat" data-v="${c}">${c}</button>`).join('')}</div>
  ${f.category==='Menulis'?'<p class="small muted" style="margin:8px 0 0">Habit menulis: di hari terjadwal kamu menulis catatan dengan nama habit ini sebagai judulnya. Habit dihitung selesai saat catatan disimpan.</p>':''}
  <label class="f">Jadwal</label>
  <div class="seg"><button class="${f.type==='every'?'on':''}" data-act="setType" data-v="every">Setiap hari</button><button class="${f.type==='days'?'on':''}" data-act="setType" data-v="days">Hari tertentu</button></div>
  ${f.type==='days'?`<div class="days" style="margin-top:10px">${DAY_ORDER.map(d=>`<button class="chip ${f.days.includes(d)?'on':''}" data-act="toggleDay" data-v="${d}">${DN[d]}</button>`).join('')}</div>`:''}
  ${f.err&&f.err.error==='days'?`<div class="err">${esc(f.err.msg)}</div>`:''}
  ${f.id?'<p class="small muted" style="margin:8px 0 0">Perubahan jadwal berlaku mulai besok dan tidak mengubah riwayat sebelumnya.</p>':''}
  <label class="f">Pengingat</label>
  <div class="card row" data-act="toggleRem" style="cursor:pointer"><div class="grow"><b>Aktifkan pengingat</b><div class="small muted">Hanya pada hari terjadwal, dan hanya jika belum dicentang</div></div><div class="sw ${f.remOn?'on':''}"><i></i></div></div>
  ${f.remOn?`<input class="in" type="time" data-field="remTime" value="${esc(f.remTime)}" style="margin-top:8px">${remHint()}`:''}
  <div style="height:20px"></div><button class="btn" data-act="saveHabit">Simpan habit</button></div>`;
}
function detailHTML(){
  const h=S.habits.find(x=>x.id===ui.detailId);if(!h)return '';
  const st=habitStats(h),t=todayStr(),active=isActive(h);
  let hist='';const arr=[];
  for(let d=t,n=0;d>=h.periods[0].from&&arr.length<14&&n<400;d=addDays(d,-1),n++){
    if(!isScheduled(h,d))continue;
    const done=!!comp(h.id,d);
    if(d===t&&!done)continue;
    arr.push(`<div class="row small" style="padding:6px 0;border-bottom:1px solid var(--line)"><span class="grow">${parse(d).toLocaleDateString('id-ID',{weekday:'short',day:'numeric',month:'short'})}</span><span style="color:${done?'var(--acc)':'var(--warn)'}">${done?'Selesai':'Terlewat'}</span></div>`);
  }
  hist=arr.join('')||'<p class="small muted">Belum ada riwayat.</p>';
  let jr='';
  if(isJournal(h)){
    const ns=Object.entries((S.notes||{})[h.id]||{}).sort((a,b)=>b[0].localeCompare(a[0])).slice(0,20);
    jr='<h2>Tulisan</h2>'+(ns.length?ns.map(([d,n])=>`<button class="item" data-act="openNote" data-v="${h.id}" data-d="${d}"><span class="grow"><span class="small muted">${parse(d).toLocaleDateString('id-ID',{weekday:'short',day:'numeric',month:'short',year:'numeric'})}</span><br><span class="nm">${esc(snippet(n))}</span></span><span class="muted">${ico.chev}</span></button>`).join(''):'<div class="card small muted">Belum ada tulisan.</div>');
  }
  return `<div class="sheet"><header><h3>${esc(h.name)}</h3><button class="x" data-act="closeSheet" aria-label="Tutup">${ico.x}</button></header>
  <p class="sub" style="margin:-6px 0 12px">${h.category?`<span class="pill">${esc(h.category)}</span>`:''}${esc(scheduleText(h))}${active?'':' · Diarsipkan'}${h.reminder&&h.reminder.on?' · ⏰ '+h.reminder.time:''}</p>
  <div class="stats"><div class="stat"><b>🔥 ${st.cur}</b><span>Streak saat ini</span></div><div class="stat"><b>🏆 ${st.best}</b><span>Streak terbaik</span></div>
  <div class="stat"><b>${st.rate===null?'—':st.rate+'%'}</b><span>Completion rate</span></div></div>
  ${jr}
  <h2>Riwayat terakhir</h2><div class="card">${hist}</div>
  <div style="height:16px"></div>
  <button class="btn ghost" data-act="edit" data-v="${h.id}">Edit</button>
  ${active?`<button class="btn ghost" data-act="askArchive" data-v="${h.id}">Arsipkan</button>`:`<button class="btn" data-act="restore" data-v="${h.id}">Pulihkan</button>`}
  <button class="btn danger" data-act="askDelete" data-v="${h.id}">Hapus permanen</button></div>`;
}
function addHTML(){
  return `<div class="sheet"><header><h3>Tambah</h3><button class="x" data-act="closeSheet" aria-label="Tutup">${ico.x}</button></header>
  <button class="item" data-act="addHabit"><span class="ico-c">${ico.today}</span><span class="grow"><span class="nm">Habit baru</span><br><span class="small muted">Kebiasaan yang dicentang sesuai jadwal</span></span><span class="muted">${ico.chev}</span></button>
  <button class="item" data-act="addMemo"><span class="ico-c">${ico.bell}</span><span class="grow"><span class="nm">Reminders</span><br><span class="small muted">Catatan, checklist, atau pengingat</span></span><span class="muted">${ico.chev}</span></button></div>`;
}
function priChip(k,l,on,act,extra){
  return `<button class="chip pc pc-${k} ${on?'on':''}" data-act="${act}" data-v="${k}"><i></i>${l}${extra||''}</button>`;
}
function memoFormHTML(){
  const f=ui.memoForm;
  const items=f.items.map(it=>`<div class="ck ${it.done?'done':''}"><button class="chk" data-act="ckToggle" data-v="${it.id}" aria-label="Centang item">${ico.check}</button>
    <input class="ckin" data-citem="${it.id}" value="${esc(it.text)}" placeholder="Item checklist" maxlength="120" autocomplete="off" enterkeyhint="next">
    <button class="x" data-act="ckDel" data-v="${it.id}" aria-label="Hapus item">${ico.x}</button></div>`).join('');
  return `<div class="page"><div class="pagewrap">
  <div class="pagebar"><button class="hb" data-act="closeSheet" aria-label="Kembali">${ico.left}</button><h3>${f.id?'Edit catatan':'Catatan baru'}</h3>
  ${f.id?`<button class="hb" data-act="askDelMemo" aria-label="Hapus catatan">${ico.trash}</button>`:'<span class="hb" style="visibility:hidden"></span>'}</div>
  <div class="pagebody" id="sheetBox">
  <label class="f" style="margin-top:8px">Judul (opsional)</label>
  <input class="in" data-mfield="title" value="${esc(f.title)}" placeholder="mis. Belanja bulanan" maxlength="100" autocomplete="off">
  <label class="f">Catatan</label>
  <textarea class="in" data-mfield="body" style="min-height:130px" placeholder="Tulis catatan atau hal yang perlu diingat…">${esc(f.body)}</textarea>
  <label class="f">Checklist (opsional)</label>
  <div class="card" style="padding:4px 14px">${items}<button class="ckadd" data-act="ckAdd">${ico.plus}Tambah item</button></div>
  <label class="f">Prioritas (opsional)</label>
  <div class="chips">${PRI.map(x=>priChip(x.k,x.l,f.priority===x.k,'memoPri')).join('')}</div>
  <p class="small muted" style="margin:8px 0 0">Ketuk lagi untuk membatalkan. Tanpa pilihan berarti tanpa prioritas.</p>
  <label class="f">Pengingat (opsional)</label>
  <div class="card row" data-act="memoRem" style="cursor:pointer"><div class="grow"><b>Ingatkan saya</b><div class="small muted">Notifikasi pada tanggal dan jam yang dipilih</div></div><div class="sw ${f.remOn?'on':''}"><i></i></div></div>
  ${f.remOn?`<input class="in" type="datetime-local" data-mfield="remAt" value="${esc(f.remAt)}" style="margin-top:8px">${remHint()}`:''}
  ${f.err?`<div class="err">${esc(f.err)}</div>`:''}
  </div>
  <div class="pagefoot"><button class="btn" data-act="saveMemo">Simpan catatan</button></div></div></div>`;
}
function openMemoForm(m){
  const d=new Date();d.setHours(d.getHours()+1,0,0,0);
  const def=fmt(d)+'T'+pad(d.getHours())+':'+pad(d.getMinutes());
  ui.memoForm=m?{id:m.id,title:m.title||'',body:m.body||'',items:(m.checklist||[]).map(x=>({...x})),priority:m.priority||'',remOn:!!m.remindAt,remAt:m.remindAt||def,err:null}
               :{id:null,title:'',body:'',items:[],priority:'',remOn:false,remAt:def,err:null};
  ui.sheet='memo';renderLayer();
}
function filterSheetHTML(){
  const act=(S.memos||[]).filter(m=>!m.done),p=ui.memoFilter.p;
  const cnt=k=>act.filter(m=>(m.priority||'')===k).length;
  return `<div class="sheet"><header><h3>Filter</h3><button class="x" data-act="closeSheet" aria-label="Tutup">${ico.x}</button></header>
  <div class="fl" style="margin-top:0">Prioritas</div>
  <div class="chips"><button class="chip ${p==='all'?'on':''}" data-act="memoFilterP" data-v="all">Semua · ${act.length}</button>
  ${PRI.map(x=>priChip(x.k,x.l,p===x.k,'memoFilterP',' · '+cnt(x.k))).join('')}</div>
  <div style="height:20px"></div><button class="btn" data-act="closeSheet">Selesai</button>
  ${p!=='all'?'<button class="btn ghost" data-act="memoReset">Reset filter</button>':''}</div>`;
}
function dateSheetHTML(){
  const t=todayStr(),[Y,M]=ui.hMonth.split('-').map(Number);
  const first=new Date(Y,M-1,1),len=new Date(Y,M,0).getDate(),lead=(first.getDay()+6)%7;
  const has={};(S.memos||[]).filter(m=>m.done).forEach(m=>{const k=fmt(new Date(doneAtOf(m)));has[k]=(has[k]||0)+1});
  let cells=['Sen','Sel','Rab','Kam','Jum','Sab','Min'].map(x=>`<div class="h">${x}</div>`).join('');
  for(let i=0;i<lead;i++)cells+='<span></span>';
  for(let d=1;d<=len;d++){
    const ds=Y+'-'+pad(M)+'-'+pad(d),h=has[ds];
    cells+=`<button class="${h?'part':''} ${ds===t?'today':''} ${ds===ui.hDate?'full':''}" ${h?`data-act="pickDate" data-v="${ds}"`:'disabled'}>${d}</button>`;
  }
  const mname=first.toLocaleDateString('id-ID',{month:'long',year:'numeric'});
  return `<div class="sheet"><header><h3>Filter tanggal</h3><button class="x" data-act="closeSheet" aria-label="Tutup">${ico.x}</button></header>
  <p class="sub" style="margin:-6px 0 12px">Pilih tanggal saat reminder dicentang. Tanggal berwarna punya riwayat.</p>
  <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:8px">
  <button class="x" data-act="hMonthPrev" aria-label="Bulan sebelumnya">${ico.left}</button><b style="text-transform:capitalize">${esc(mname)}</b>
  <button class="x" data-act="hMonthNext" aria-label="Bulan berikutnya">${ico.right}</button></div><div class="cal">${cells}</div></div>
  <div style="height:16px"></div><button class="btn ghost" data-act="clearDate">Semua tanggal</button></div>`;
}
function noteHTML(){
  const n=ui.note,h=S.habits.find(x=>x.id===n.id);if(!h)return '';
  const dl=parse(n.date).toLocaleDateString('id-ID',{weekday:'long',day:'numeric',month:'long'});
  const exists=!!noteOf(n.id,n.date);
  return `<div class="sheet" id="sheetBox"><header><div class="grow"><h3>${esc(h.name)}</h3><div class="small muted">${esc(dl)}</div></div><button class="x" data-act="closeSheet" aria-label="Tutup">${ico.x}</button></header>
  <label class="f" style="margin-top:0">Catatan</label>
  <textarea class="in" data-nfield="body" placeholder="Tulis di sini…">${esc(n.body)}</textarea>
  ${n.err?`<div class="err">${esc(n.err)}</div>`:''}
  <p class="small muted" style="margin:8px 0 0">Habit ini dihitung selesai saat tulisan disimpan.</p>
  <div style="height:16px"></div><button class="btn" data-act="saveNote">Simpan tulisan</button>
  ${exists?'<button class="btn danger" data-act="askDelNote">Hapus tulisan</button>':''}</div>`;
}
function openNoteSheet(id,d,back){
  const n=noteOf(id,d)||{};
  ui.note={id,date:d,body:[n.title,n.body].filter(Boolean).join('\n\n'),err:null,back:!!back};
  ui.sheet='note';renderLayer();
}
function renderLayer(){
  let h='';
  const box=document.getElementById('sheetBox');const sc=box?box.scrollTop:0;
  if(S&&ui.phase==='app'){
    if(ui.sheet==='form')h+=`<div class="scrim" data-act="scrim">${formHTML()}</div>`;
    if(ui.sheet==='detail')h+=`<div class="scrim" data-act="scrim">${detailHTML()}</div>`;
    if(ui.sheet==='note'&&ui.note)h+=`<div class="scrim" data-act="scrim">${noteHTML()}</div>`;
    if(ui.sheet==='memo'&&ui.memoForm)h+=memoFormHTML();
    if(ui.sheet==='filter')h+=`<div class="scrim" data-act="scrim">${filterSheetHTML()}</div>`;
    if(ui.sheet==='date')h+=`<div class="scrim" data-act="scrim">${dateSheetHTML()}</div>`;
    if(ui.sheet==='add')h+=`<div class="scrim" data-act="scrim">${addHTML()}</div>`;
  }
  if(ui.confirm)h+=`<div class="scrim" style="align-items:center;z-index:20;padding:20px"><div class="card" style="max-width:360px;width:100%"><h3 style="margin:0 0 6px">${esc(ui.confirm.title)}</h3><p class="muted" style="margin:0 0 16px">${esc(ui.confirm.msg)}</p>
  <button class="btn ${ui.confirm.danger?'danger':''}" data-act="confirmOk">${esc(ui.confirm.ok)}</button><button class="btn ghost" data-act="confirmNo">Batal</button></div></div>`;
  if(ui.toast)h+=`<div class="toast">${esc(ui.toast)}</div>`;
  $('layer').innerHTML=h;
  const nb=document.getElementById('sheetBox');if(nb)nb.scrollTop=sc;
}
function openForm(h){
  const d=h?(daysFor(h,addDays(todayStr(),1))||[1,2,3,4,5]):[1,2,3,4,5];
  ui.form=h?{id:h.id,name:h.name,category:h.category||'',type:d.length===7?'every':'days',days:[...d],remOn:!!(h.reminder&&h.reminder.on),remTime:(h.reminder&&h.reminder.time)||'07:00'}
    :{id:null,name:'',category:'',type:'every',days:[1,2,3,4,5],remOn:false,remTime:'07:00'};
  ui.sheet='form';renderLayer();
}
const focusLastCk=()=>setTimeout(()=>{const a=document.querySelectorAll('[data-citem]');if(a.length)a[a.length-1].focus()},30);
const ask=(title,msg,ok,fn,danger)=>{ui.confirm={title,msg,ok,fn,danger};renderLayer()};
const settingsOf=()=>({theme:S.theme||'auto',onboarded:!!S.onboarded});
const authMsg=e=>{
  const c=(e&&e.code)||'';
  if(c.includes('popup-closed')||c.includes('cancelled'))return null;
  if(c.includes('unauthorized-domain'))return 'Domain ini belum diizinkan di Firebase (Authentication → Settings → Authorized domains).';
  if(c.includes('network'))return 'Tidak ada koneksi internet. Coba lagi saat online.';
  if(c.includes('popup-blocked'))return 'Popup diblokir browser. Izinkan popup lalu coba lagi.';
  return 'Gagal masuk ('+(c||(e&&e.message)||'tidak diketahui')+'). Coba lagi.';
};

/* ----- actions ----- */
const actions={
  tab(v){ui.tab=v;ui.sheet=null;render();window.scrollTo(0,0)},
  signIn(){ui.busy=true;ui.authErr=null;render();Cloud.signIn().catch(e=>{ui.busy=false;ui.authErr=authMsg(e);render()})},
  signInPopup(){ui.busy=true;ui.authErr=null;render();Cloud.signIn('popup').catch(e=>{ui.busy=false;ui.authErr=authMsg(e);render()})},
  askSignOut(){ask('Keluar dari akun?','Data tetap aman di akunmu. Salinan di perangkat ini dihapus, dan notifikasi di perangkat ini dimatikan.','Keluar',()=>{ui.phase='loading';render();Cloud.signOut()})},
  async migrateUp(){
    const M=ui.migrate;ui.busy=true;render();
    try{
      const L=M.L,set=M.mode==='new'?{theme:L.theme||'auto',onboarded:true}:{onboarded:true};
      await Cloud.uploadAll(L,set);archiveLegacy();ui.migrate=null;ui.busy=false;
      ui.phase='app';reconcileQueue(true,L);render();toast('Data berhasil diunggah');
    }catch(e){ui.busy=false;render();toast('Gagal mengunggah. Periksa koneksi lalu coba lagi.')}
  },
  migrateSkip(){
    const M=ui.migrate;archiveLegacy();
    if(M.mode==='new')Cloud.createUser({theme:'auto',onboarded:false});
    ui.migrate=null;render();
  },
  new(){openForm(null)},
  edit(v){openForm(S.habits.find(h=>h.id===v))},
  detail(v){ui.detailId=v;ui.sheet='detail';renderLayer()},
  closeSheet(){
    if(ui.sheet==='note'&&ui.note&&ui.note.back){ui.sheet='detail';ui.note=null;renderLayer();return}
    const typing=['form','memo','note'].includes(ui.sheet);
    ui.sheet=null;ui.form=null;ui.note=null;ui.memoForm=null;
    if(typing)render();else renderLayer(); // render ulang: ambil perubahan dari perangkat lain
  },
  scrim(v,el,e){if(e.target===el&&ui.sheet!=='note'&&ui.sheet!=='memo')actions.closeSheet()},
  write(v,el){openNoteSheet(v,el.dataset.d,false)},
  openNote(v,el){openNoteSheet(v,el.dataset.d,true)},
  saveNote(){
    const n=ui.note,r=saveNote(n.id,n.date,n.body);
    if(r.error){n.err=r.msg;renderLayer();return}
    ui.sheet=n.back?'detail':null;ui.note=null;render();toast('Tulisan disimpan');
  },
  askDelNote(){
    const n=ui.note;
    ask('Hapus tulisan?','Tulisan ini akan dihapus dan habit kembali belum selesai untuk tanggal tersebut.','Hapus tulisan',()=>{deleteNote(n.id,n.date);ui.sheet=n.back?'detail':null;ui.note=null;render();toast('Tulisan dihapus')},true);
  },
  toggle(v,el){if(toggleComplete(v,el.dataset.d))render()},
  setCat(v){ui.form.category=ui.form.category===v?'':v;renderLayer()},
  setType(v){ui.form.type=v;ui.form.err=null;renderLayer()},
  toggleDay(v){const n=+v,a=ui.form.days;const i=a.indexOf(n);if(i>=0)a.splice(i,1);else a.push(n);ui.form.err=null;renderLayer()},
  toggleRem(){ui.form.remOn=!ui.form.remOn;renderLayer()},
  saveHabit(){
    const wasNew=!ui.form.id;
    const r=upsertHabit(ui.form);
    if(r.error){ui.form.err=r;renderLayer();return}
    ui.sheet=null;ui.form=null;if(wasNew&&ui.tab!=='today'&&ui.tab!=='habits')ui.tab='today';render();toast(wasNew?'Habit disimpan':'Perubahan disimpan');
  },
  askArchive(v){ask('Arsipkan habit?','Habit tidak muncul lagi mulai sekarang, tetapi histori dan statistik tetap tersimpan. Kamu bisa memulihkannya kapan saja.','Arsipkan',()=>{archiveHabit(v);ui.sheet=null;render();toast('Habit diarsipkan')})},
  restore(v){restoreHabit(v);ui.sheet=null;render();toast('Habit dipulihkan')},
  askDelete(v){const h=S.habits.find(x=>x.id===v);ask('Hapus permanen?',`“${h.name}” beserta seluruh historinya akan dihapus dari semua perangkat dan tidak bisa dikembalikan.`,'Hapus permanen',()=>{deleteHabit(v);ui.sheet=null;render();toast('Habit dihapus')},true)},
  confirmOk(){const f=ui.confirm.fn;ui.confirm=null;f();renderLayer()},
  confirmNo(){ui.confirm=null;renderLayer()},
  selDate(v){ui.sel=v;render()},
  habFilter(v){ui.habFilter=v;render()},
  openAdd(){ui.sheet='add';renderLayer()},
  addHabit(){ui.sheet=null;openForm(null)},
  addMemo(){ui.sheet=null;openMemoForm(null)},
  memoNew(){openMemoForm(null)},
  memoEdit(v){openMemoForm((S.memos||[]).find(m=>m.id===v))},
  memoToggle(v){const r=toggleMemo(v);render();if(r!==null)toast(r?'Dipindah ke Riwayat':'Dikembalikan ke Reminders')},
  memoItem(v,el){toggleMemoItem(v,el.dataset.i);render()},
  memoFilterP(v){ui.memoFilter.p=(v!=='all'&&ui.memoFilter.p===v)?'all':v;render()},
  memoReset(){ui.memoFilter={p:'all'};ui.sheet=null;render()},
  openFilter(){ui.sheet='filter';renderLayer()},
  openHist(){ui.tab='mhist';ui.sheet=null;render();window.scrollTo(0,0)},
  openDate(){ui.hMonth=(ui.hDate||todayStr()).slice(0,7);ui.sheet='date';renderLayer()},
  pickDate(v){ui.hDate=v;ui.sheet=null;render()},
  clearDate(){ui.hDate='';ui.sheet=null;render()},
  hMonthPrev(){const [y,m]=ui.hMonth.split('-').map(Number);const d=new Date(y,m-2,1);ui.hMonth=d.getFullYear()+'-'+pad(d.getMonth()+1);renderLayer()},
  hMonthNext(){const [y,m]=ui.hMonth.split('-').map(Number);const d=new Date(y,m,1);ui.hMonth=d.getFullYear()+'-'+pad(d.getMonth()+1);renderLayer()},
  memoPri(v){ui.memoForm.priority=ui.memoForm.priority===v?'':v;renderLayer()},
  ckAdd(){ui.memoForm.items.push({id:uid(),text:'',done:false});ui.memoForm.err=null;renderLayer();focusLastCk()},
  ckToggle(v){const it=ui.memoForm.items.find(x=>x.id===v);if(it){it.done=!it.done;renderLayer()}},
  ckDel(v){ui.memoForm.items=ui.memoForm.items.filter(x=>x.id!==v);renderLayer()},
  memoRem(){ui.memoForm.remOn=!ui.memoForm.remOn;ui.memoForm.err=null;renderLayer()},
  saveMemo(){
    const wasNew=!ui.memoForm.id,r=upsertMemo(ui.memoForm);
    if(r.error){ui.memoForm.err=r.msg;renderLayer();return}
    ui.sheet=null;ui.memoForm=null;if(wasNew)ui.tab='memos';render();checkReminders();toast(wasNew?'Catatan disimpan':'Perubahan disimpan');
  },
  askDelMemo(){
    const id=ui.memoForm.id;
    ask('Hapus catatan?','Catatan ini akan dihapus permanen dari semua perangkat.','Hapus catatan',()=>{deleteMemo(id);ui.sheet=null;ui.memoForm=null;render();toast('Catatan dihapus')},true);
  },
  monthPrev(){const [y,m]=ui.month.split('-').map(Number);const d=new Date(y,m-2,1);ui.month=d.getFullYear()+'-'+pad(d.getMonth()+1);render()},
  monthNext(){const [y,m]=ui.month.split('-').map(Number);const d=new Date(y,m,1);ui.month=d.getFullYear()+'-'+pad(d.getMonth()+1);render()},
  theme(v){S.theme=v;Cloud.putSettings({theme:v});applyTheme();render()},
  pushOn(){
    ui.busy=true;
    const p=Cloud.pushEnable(); // dipanggil langsung dari ketukan (syarat iPhone)
    render();
    p.then(()=>{ui.busy=false;render();toast('Notifikasi aktif di perangkat ini');reconcileQueue(true)})
     .catch(e=>{ui.busy=false;render();toast(e&&e.message==='denied'?'Izin notifikasi ditolak':'Gagal mengaktifkan notifikasi. Coba lagi.');console.error(e)});
  },
  pushOff(){Cloud.pushDisable().then(()=>{render();toast('Notifikasi dimatikan di perangkat ini')})},
  pushTest(){Cloud.pushTest();toast('Notifikasi uji dikirim. Tunggu ±1 menit, boleh sambil menutup aplikasi.')},
  export(){
    const {notified,events,...data}=S;
    const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='habit-tracker-backup-'+todayStr()+'.json';
    document.body.appendChild(a);a.click();a.remove();toast('Cadangan diekspor');
  },
  importPick(){$('file').click()},
  askReset(){ask('Hapus semua data?','Semua habit, histori, dan catatan di akunmu akan dihapus permanen dari SEMUA perangkat. Ekspor cadangan dulu jika perlu.','Hapus semua',()=>{
    Cloud.wipeAll({theme:S.theme||'auto',onboarded:false}).then(()=>toast('Data dihapus')).catch(()=>toast('Gagal menghapus. Periksa koneksi.'));
    ui.tab='today';},true)}
};
document.addEventListener('click',e=>{
  const el=e.target.closest('[data-act]');if(!el)return;
  const fn=actions[el.dataset.act];if(fn)fn(el.dataset.v,el,e);
});
document.addEventListener('input',e=>{
  const nk=e.target.dataset&&e.target.dataset.nfield;
  if(nk&&ui.note){ui.note[nk]=e.target.value;ui.note.err=null}
  const ck=e.target.dataset&&e.target.dataset.citem;
  if(ck&&ui.memoForm){const it=ui.memoForm.items.find(x=>x.id===ck);if(it){it.text=e.target.value;ui.memoForm.err=null}}
  const mk=e.target.dataset&&e.target.dataset.mfield;
  if(mk&&ui.memoForm){ui.memoForm[mk]=e.target.value;ui.memoForm.err=null}
  const k=e.target.dataset&&e.target.dataset.field;
  if(k&&ui.form){ui.form[k]=e.target.value;if(k==='name'&&ui.form.err&&ui.form.err.error==='name')ui.form.err=null}
});
document.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&e.target.dataset&&e.target.dataset.citem&&ui.memoForm){e.preventDefault();if(e.target.value.trim())actions.ckAdd()}
});
$('file').addEventListener('change',e=>{
  const f=e.target.files[0];if(!f)return;
  const r=new FileReader();
  r.onload=()=>{
    try{
      const d=JSON.parse(r.result);
      if(!d||!Array.isArray(d.habits)||typeof d.completions!=='object')throw 0;
      ask('Impor cadangan?',`Data di akunmu akan diganti dengan ${d.habits.length} habit dari file cadangan (berlaku di semua perangkat).`,'Impor',()=>{
        toast('Mengimpor…');
        Cloud.replaceAll(d,{theme:d.theme||'auto',onboarded:true}).then(()=>{reconcileQueue(true,d);toast('Cadangan diimpor')}).catch(()=>toast('Gagal mengimpor. Periksa koneksi.'));
      });
    }catch(err){toast('File cadangan tidak valid')}
    e.target.value='';
  };
  r.readAsText(f);
});

/* ============ Buka dari notifikasi (?open=today / ?open=memo:ID) ============ */
function handleOpen(target){
  if(!target)return;
  if(ui.phase!=='app'||!S){ui.pendingOpen=target;return}
  ui.pendingOpen=null;
  if(target==='today'){ui.tab='today';ui.sheet=null;render();return}
  if(target.startsWith('memo:')){
    const m=(S.memos||[]).find(x=>x.id===target.slice(5));
    ui.tab='memos';ui.sheet=null;render();if(m)openMemoForm(m);
  }
}
(function readOpenParam(){
  const q=new URLSearchParams(location.search).get('open');
  if(q){ui.pendingOpen=q;history.replaceState(null,'',location.pathname)}
})();
if('serviceWorker' in navigator)navigator.serviceWorker.addEventListener('message',e=>{
  if(e.data&&e.data.type==='open')handleOpen(e.data.target);
});

/* ============ Boot ============ */
function onData(d){
  const prevLocal=S?{notified:S.notified,events:S.events}:{notified:loadNotified(),events:[]};
  S=Object.assign(fresh(),{theme:d.settings.theme||'auto',onboarded:!!d.settings.onboarded},
    {habits:d.habits,completions:d.completions,notes:d.notes,memos:d.memos},prevLocal);
  applyTheme();
  if(!d.user.confirmed){ui.phase='waiting';render();return}
  if(!d.user.exists){ // akun baru: belum pernah masuk di perangkat mana pun
    if(!ui.migrate&&!ui.creating){
      ui.creating=true;const L=legacyData();
      if(L)ui.migrate={mode:'new',L};else Cloud.createUser({theme:'auto',onboarded:false});
    }
    ui.phase='app';render();return;
  }
  if(ui.phase!=='app'){
    ui.phase='app';
    const L=legacyData();
    if(L&&!ui.migrate)ui.migrate={mode:'merge',L};
    render();reconcileQueue(false);checkReminders();
    Cloud.pushRefresh().catch(()=>{});
    if(ui.pendingOpen)handleOpen(ui.pendingOpen);
    return;
  }
  renderRemote();
}
function tick(){
  if(ui.phase!=='app'||!S)return;
  const t=todayStr();
  if(t!==ui.lastDay){ui.lastDay=t;ui.sel=t;ui.month=t.slice(0,7);reconcileQueue(false);if(!ui.sheet)render()}
  const qi=quoteIdx();
  if(qi!==ui.lastQuote){ui.lastQuote=qi;if(ui.tab==='today'&&!ui.sheet&&!ui.confirm&&!ui.migrate)render()}
  checkReminders();
}
function boot(){
  render();
  Cloud.init({
    onAuth(u,info){
      ui.user=u;ui.busy=false;
      if(info&&info.noConfig){ui.phase='nocfg';render();return}
      if(!u){S=null;ui.phase='login';ui.migrate=null;ui.creating=false;applyTheme();render();return}
      ui.phase='loading';render();
    },
    onAuthError(e){ui.busy=false;ui.authErr=authMsg(e);if(ui.phase==='login')render()},
    onData,
    onSync(s){ui.sync=s;if(ui.phase==='app'&&ui.tab==='settings'&&!ui.sheet&&!ui.confirm)renderApp()},
    onError(e){
      const c=(e&&e.code)||'';
      toast(c==='permission-denied'?'Akses ditolak server. Cek Security Rules Firestore.':'Gagal sinkron: '+(c||'kesalahan jaringan'));
    }
  });
  setInterval(tick,20000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick()});
  addEventListener('online',()=>{if(ui.phase==='app')render()});
  addEventListener('offline',()=>{if(ui.phase==='app')render()});
}
boot();
if('serviceWorker' in navigator&&/^https?:$/.test(location.protocol)){
  navigator.serviceWorker.register('sw.js').catch(()=>{});
}
