/* ==========================================================================
   cloud.js — lapisan sinkronisasi Firebase
   - Login Google (wajib)
   - Database Firestore per pengguna, tetap jalan offline (cache di perangkat)
   - Notifikasi push (Firebase Cloud Messaging)
   app.js tidak tahu apa-apa tentang Firebase; ia hanya memanggil Cloud.*
   ========================================================================== */
const V = '../vendor/firebase/13.2.0/';
import { initializeApp } from '../vendor/firebase/13.2.0/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithRedirect,
  signInWithPopup, getRedirectResult, signOut as fbSignOut
} from '../vendor/firebase/13.2.0/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  doc, collection, onSnapshot, setDoc, deleteDoc, updateDoc, writeBatch,
  deleteField, FieldPath, terminate, clearIndexedDbPersistence
} from '../vendor/firebase/13.2.0/firebase-firestore.js';

const cfg = window.FIREBASE_CONFIG || {};
const VAPID = (window.FIREBASE_VAPID_KEY || '').trim();
const configured = !!(cfg.apiKey && cfg.projectId && cfg.appId);

/* Di localhost login memakai popup + domain bawaan Firebase.
   Di domain asli, login lewat domain sendiri (diteruskan oleh Cloudflare Worker ke Firebase). */
const isLocal = location.protocol === 'file:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch (e) { return 'Asia/Jakarta' } })();

let app, auth, db, user = null, unsubs = [], handlers = {};
const maps = { habits: new Map(), comps: new Map(), notes: new Map(), memos: new Map() };
let userDoc = null, userMeta = { exists: false, fromCache: true };
let ready = {}, pend = {}, emitT = null;

function resetMaps() {
  Object.values(maps).forEach(m => m.clear());
  userDoc = null; userMeta = { exists: false, fromCache: true }; ready = {}; pend = {};
}
const fail = (e) => { console.error(e); handlers.onError && handlers.onError(e) };
const iso = () => new Date().toISOString();

/* ---------- state dari snapshot → bentuk yang dipakai app.js ---------- */
function build() {
  const habits = [...maps.habits.values()].sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  const completions = {};
  for (const c of maps.comps.values()) { if (c.h) Object.assign(completions[c.h] || (completions[c.h] = {}), c.days || {}) }
  const notes = {};
  for (const n of maps.notes.values()) { if (n.h && n.d) (notes[n.h] || (notes[n.h] = {}))[n.d] = { body: n.body || '', createdAt: n.createdAt, updatedAt: n.updatedAt } }
  const memos = [...maps.memos.values()];
  return {
    habits, completions, notes, memos, settings: userDoc || {},
    user: { exists: userMeta.exists, confirmed: userMeta.exists || !userMeta.fromCache }
  };
}
function emit() {
  clearTimeout(emitT);
  emitT = setTimeout(() => {
    if (!['u', 'h', 'c', 'n', 'm'].every(k => ready[k])) return;
    handlers.onData && handlers.onData(build());
    handlers.onSync && handlers.onSync({ pending: Object.values(pend).some(Boolean) });
  }, 25);
}

function listen(uid) {
  const opt = { includeMetadataChanges: true };
  unsubs.push(onSnapshot(doc(db, 'users', uid), opt, s => {
    userDoc = s.exists() ? s.data() : null;
    userMeta = { exists: s.exists(), fromCache: s.metadata.fromCache };
    pend.u = s.metadata.hasPendingWrites; ready.u = true; emit();
  }, fail));
  const coll = (name, key, map) => unsubs.push(onSnapshot(collection(db, 'users', uid, name), opt, s => {
    s.docChanges().forEach(ch => { if (ch.type === 'removed') map.delete(ch.doc.id); else map.set(ch.doc.id, ch.doc.data()) });
    pend[key] = s.metadata.hasPendingWrites; ready[key] = true; emit();
  }, fail));
  coll('habits', 'h', maps.habits);
  coll('completions', 'c', maps.comps);
  coll('notes', 'n', maps.notes);
  coll('memos', 'm', maps.memos);
}
function unlisten() { unsubs.forEach(u => { try { u() } catch (e) {} }); unsubs = []; resetMaps() }

/* ---------- helper tulis ---------- */
const uref = (...p) => doc(db, 'users', user.uid, ...p);
const qref = key => doc(db, 'pushQueue', user.uid + '_' + key);
const w = p => { p && p.catch && p.catch(fail) }; // tulis tanpa menunggu server (offline tetap jalan)
const monthId = (hid, d) => hid + '_' + d.slice(0, 7);

async function commitInChunks(ops) { // ops: [fn(batch)] — Firestore membatasi 500 operasi per batch
  for (let i = 0; i < ops.length; i += 400) {
    const b = writeBatch(db);
    ops.slice(i, i + 400).forEach(f => f(b));
    await b.commit();
  }
}
function docsFromState(S) {
  const ops = [];
  (S.habits || []).forEach(h => ops.push(b => b.set(uref('habits', h.id), h)));
  const comps = {};
  Object.entries(S.completions || {}).forEach(([hid, days]) => Object.entries(days || {}).forEach(([d, v]) => {
    const id = monthId(hid, d); (comps[id] || (comps[id] = { h: hid, m: d.slice(0, 7), days: {} })).days[d] = v;
  }));
  Object.entries(comps).forEach(([id, c]) => ops.push(b => b.set(uref('completions', id), c, { merge: true })));
  Object.entries(S.notes || {}).forEach(([hid, byDate]) => Object.entries(byDate || {}).forEach(([d, n]) =>
    ops.push(b => b.set(uref('notes', hid + '_' + d), { h: hid, d, body: [n.title, n.body].filter(Boolean).join('\n\n'), createdAt: n.createdAt || iso(), updatedAt: n.updatedAt || iso() }))));
  (S.memos || []).forEach(m => ops.push(b => b.set(uref('memos', m.id), m)));
  return ops;
}
function wipeOps() {
  const ops = [];
  maps.habits.forEach((h, id) => { ops.push(b => b.delete(uref('habits', id))); ops.push(b => b.delete(qref('h_' + id))) });
  maps.comps.forEach((c, id) => ops.push(b => b.delete(uref('completions', id))));
  maps.notes.forEach((n, id) => ops.push(b => b.delete(uref('notes', id))));
  maps.memos.forEach((m, id) => { ops.push(b => b.delete(uref('memos', id))); ops.push(b => b.delete(qref('m_' + id))) });
  return ops;
}

/* ---------- notifikasi push ---------- */
const LS = { token: 'ht.pushToken', device: 'ht.deviceId', tokDay: 'ht.pushTokenDay' };
const lsGet = k => { try { return localStorage.getItem(k) } catch (e) { return null } };
const lsSet = (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch (e) {} };
function deviceId() {
  let id = lsGet(LS.device);
  if (!id) { id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8); lsSet(LS.device, id) }
  return id;
}
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
function deviceLabel() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone'; if (/iPad/.test(ua) || isIOS) return 'iPad';
  if (/Android/.test(ua)) return 'Android'; if (/Mac/.test(ua)) return 'Mac'; if (/Windows/.test(ua)) return 'Windows';
  return 'Perangkat';
}
async function messaging() {
  const m = await import(V + 'firebase-messaging.js');
  if (!(await m.isSupported())) throw new Error('unsupported');
  return { m, msg: m.getMessaging(app) };
}
async function fetchToken() {
  const { m, msg } = await messaging();
  const reg = await navigator.serviceWorker.ready;
  return m.getToken(msg, { vapidKey: VAPID, serviceWorkerRegistration: reg });
}
async function saveDevice(token) {
  await setDoc(uref('devices', deviceId()), { token, label: deviceLabel(), ua: navigator.userAgent.slice(0, 180), tz, updatedAt: iso() });
  lsSet(LS.token, token); lsSet(LS.tokDay, new Date().toDateString());
}

/* ========================================================================== */
export const Cloud = {
  configured, isLocal, tz,

  init(h) {
    handlers = h;
    if (!configured) { h.onAuth && h.onAuth(null, { noConfig: true }); return }
    app = initializeApp({ ...cfg, authDomain: isLocal ? cfg.authDomain : location.host });
    auth = getAuth(app);
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      ignoreUndefinedProperties: true
    });
    getRedirectResult(auth).catch(e => h.onAuthError && h.onAuthError(e));
    onAuthStateChanged(auth, u => {
      unlisten();
      user = u ? { uid: u.uid, name: u.displayName || '', email: u.email || '', photo: u.photoURL || '' } : null;
      h.onAuth && h.onAuth(user);
      if (user) listen(user.uid);
    });
  },

  signIn(mode) {
    const p = new GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    const fn = (mode === 'popup' || isLocal) ? signInWithPopup : signInWithRedirect;
    return fn(auth, p);
  },
  async signOut() {
    try { await Cloud.pushDisable() } catch (e) {}
    unlisten();
    await fbSignOut(auth);
    try { await terminate(db); await clearIndexedDbPersistence(db) } catch (e) {}
    location.reload();
  },

  /* ----- data ----- */
  createUser(settings) { w(setDoc(uref(), { ...settings, tz, createdAt: iso() }, { merge: true })) },
  putSettings(o) { w(setDoc(uref(), { ...o, tz }, { merge: true })) },
  putHabit(h) { w(setDoc(uref('habits', h.id), h)) },
  delHabit(id) {
    const ops = [b => b.delete(uref('habits', id)), b => b.delete(qref('h_' + id))];
    maps.comps.forEach((c, cid) => { if (c.h === id) ops.push(b => b.delete(uref('completions', cid))) });
    maps.notes.forEach((n, nid) => { if (n.h === id) ops.push(b => b.delete(uref('notes', nid))) });
    w(commitInChunks(ops));
  },
  setComp(hid, d, val) {
    const ref = uref('completions', monthId(hid, d));
    if (val) w(setDoc(ref, { h: hid, m: d.slice(0, 7), days: { [d]: val } }, { merge: true }));
    else w(updateDoc(ref, new FieldPath('days', d), deleteField()));
  },
  putNote(hid, d, n) { w(setDoc(uref('notes', hid + '_' + d), { h: hid, d, body: n.body, createdAt: n.createdAt, updatedAt: n.updatedAt })) },
  delNote(hid, d) { w(deleteDoc(uref('notes', hid + '_' + d))) },
  putMemo(m) { w(setDoc(uref('memos', m.id), m)) },
  delMemo(id) { w(deleteDoc(uref('memos', id))); Cloud.queueDel('m_' + id) },

  /* Antrean notifikasi: dibaca Cloudflare Worker setiap menit */
  queueSet(key, data) { w(setDoc(qref(key), { ...data, uid: user.uid, tz })) },
  queueDel(key) { w(deleteDoc(qref(key))) },

  /* Unggah data lama dari perangkat (migrasi) */
  async uploadAll(S, settings) {
    const ops = docsFromState(S);
    ops.push(b => b.set(uref(), { ...settings, tz, createdAt: iso() }, { merge: true }));
    await commitInChunks(ops);
  },
  async wipeAll(settings) {
    const ops = wipeOps();
    ops.push(b => b.delete(qref('test')));
    ops.push(b => b.set(uref(), { ...settings, tz }, { merge: true }));
    await commitInChunks(ops);
  },
  async replaceAll(S, settings) {
    await commitInChunks(wipeOps());
    await Cloud.uploadAll(S, settings);
  },

  /* ----- notifikasi push ----- */
  pushInfo() {
    const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    return {
      configured: !!VAPID, supported, ios: isIOS, standalone: isStandalone(),
      permission: 'Notification' in window ? Notification.permission : 'unsupported',
      enabled: !!lsGet(LS.token) && 'Notification' in window && Notification.permission === 'granted'
    };
  },
  async pushEnable() {
    const perm = await Notification.requestPermission(); // harus langsung dari ketukan pengguna (aturan iPhone)
    if (perm !== 'granted') throw new Error('denied');
    await saveDevice(await fetchToken());
  },
  async pushRefresh() { // sekali sehari: pastikan token perangkat masih sama
    const info = Cloud.pushInfo();
    if (!info.enabled || lsGet(LS.tokDay) === new Date().toDateString()) return;
    const t = await fetchToken();
    await saveDevice(t);
  },
  async pushDisable() {
    if (!lsGet(LS.token)) return;
    try { const { m, msg } = await messaging(); await m.deleteToken(msg) } catch (e) {}
    try { await deleteDoc(uref('devices', deviceId())) } catch (e) {}
    lsSet(LS.token, null); lsSet(LS.tokDay, null);
  },
  pushTest() { Cloud.queueSet('test', { kind: 'test', at: Date.now() }) }
};
