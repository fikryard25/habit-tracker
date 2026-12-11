/* Logika notifikasi & login proxy — dipakai oleh worker.js */
const MAX_ITEMS = 6;            // batas item per menit (paket gratis: maks 50 request keluar per eksekusi)
const MEMO_LATE_MS = 6 * 3600e3;  // reminder yang telat > 6 jam tidak dikirim lagi
const HABIT_LATE_MS = 2 * 3600e3; // pengingat habit yang telat > 2 jam dilewati

/* ---------------- konfigurasi ---------------- */
let saCache = null, pidCache = null;
export function serviceAccount(env) {
  if (saCache) return saCache;
  if (!env.FIREBASE_SERVICE_ACCOUNT) return null;
  try { saCache = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT) } catch (e) { console.error('FIREBASE_SERVICE_ACCOUNT bukan JSON yang valid'); return null }
  return saCache;
}
export async function projectId(env) {
  if (pidCache) return pidCache;
  const sa = serviceAccount(env);
  if (sa && sa.project_id) return (pidCache = sa.project_id);
  // belum ada service account: baca dari public/firebase-config.js
  try {
    const r = await env.ASSETS.fetch(new Request('https://assets.local/firebase-config.js'));
    const m = (await r.text()).match(/projectId:\s*["']([^"']+)["']/);
    if (m) return (pidCache = m[1]);
  } catch (e) {}
  return null;
}

/* Halaman cek cepat: buka https://domainmu/__status */
export async function status(env) {
  const sa = serviceAccount(env), pid = await projectId(env);
  let tokenOk = false, err = null;
  if (sa) { try { await accessToken(sa); tokenOk = true } catch (e) { err = String(e.message || e) } }
  return Response.json({
    ok: !!pid && !!sa && tokenOk,
    projectId: pid || null,
    loginProxy: !!pid,
    serviceAccount: !!sa,
    googleAccess: tokenOk,
    error: err
  }, { headers: { 'cache-control': 'no-store' } });
}

/* ---------------- login Google: teruskan ke <project>.firebaseapp.com ---------------- */
export async function proxyAuth(req, env, url) {
  const pid = await projectId(env);
  if (!pid) return new Response('projectId belum diisi di public/firebase-config.js', { status: 500 });
  const target = `https://${pid}.firebaseapp.com${url.pathname}${url.search}`;
  const headers = new Headers(req.headers);
  headers.delete('host');
  const init = { method: req.method, headers, redirect: 'manual' };
  if (!['GET', 'HEAD'].includes(req.method)) init.body = req.body;
  try { return await fetch(target, init) }
  catch (e) { return new Response('Gagal menghubungi Firebase (' + pid + '.firebaseapp.com). Coba lagi.', { status: 502 }) }
}

/* ---------------- akses Google (service account → access token) ---------------- */
let tokCache = null;
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uStr = s => b64u(new TextEncoder().encode(s));
function pemToBuf(pem) {
  const b = atob(pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''));
  const out = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out.buffer;
}
export async function accessToken(sa) {
  if (tokCache && tokCache.exp > Date.now() + 120e3) return tokCache.token;
  const now = Math.floor(Date.now() / 1000);
  const head = b64uStr(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64uStr(JSON.stringify({
    iss: sa.client_email, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
    scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/firebase.messaging'
  }));
  const key = await crypto.subtle.importKey('pkcs8', pemToBuf(sa.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head + '.' + claim));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + head + '.' + claim + '.' + b64u(sig)
  });
  const j = await r.json();
  if (!r.ok) throw new Error('Token Google ditolak: ' + (j.error_description || j.error || r.status));
  tokCache = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  return tokCache.token;
}

/* ---------------- Firestore REST ---------------- */
function dec(v) {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('mapValue' in v) return decFields(v.mapValue.fields || {});
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(dec);
  return null;
}
const decFields = f => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, dec(v)]));
const decDoc = d => ({ id: d.name.split('/').pop(), path: d.name.split('/documents/')[1], ...decFields(d.fields || {}) });
function enc(v) {
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  return { stringValue: String(v) };
}

export function fsClient(pid, token) {
  const base = `https://firestore.googleapis.com/v1/projects/${pid}/databases/(default)/documents`;
  const h = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
  const enc_ = p => p.split('/').map(encodeURIComponent).join('/');
  return {
    async due(now) {
      const r = await fetch(base + ':runQuery', {
        method: 'POST', headers: h, body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'pushQueue' }],
            where: { fieldFilter: { field: { fieldPath: 'at' }, op: 'LESS_THAN_OR_EQUAL', value: { integerValue: String(now) } } },
            limit: MAX_ITEMS
          }
        })
      });
      if (!r.ok) throw new Error('Query antrean gagal: ' + r.status + ' ' + await r.text());
      return (await r.json()).filter(x => x.document).map(x => decDoc(x.document));
    },
    async get(path) {
      const r = await fetch(base + '/' + enc_(path), { headers: h });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('GET ' + path + ' gagal: ' + r.status);
      return decDoc(await r.json());
    },
    async list(path) {
      const r = await fetch(base + '/' + enc_(path) + '?pageSize=50', { headers: h });
      if (!r.ok) return [];
      return ((await r.json()).documents || []).map(decDoc);
    },
    async patch(path, obj) {
      const mask = Object.keys(obj).map(k => 'updateMask.fieldPaths=' + encodeURIComponent(k)).join('&');
      const fields = Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, enc(v)]));
      const r = await fetch(base + '/' + enc_(path) + '?' + mask + '&currentDocument.exists=true', { method: 'PATCH', headers: h, body: JSON.stringify({ fields }) });
      return r.ok;
    },
    async del(path) { await fetch(base + '/' + enc_(path), { method: 'DELETE', headers: h }) }
  };
}

/* ---------------- FCM ---------------- */
export async function fcmSend(pid, token, deviceToken, data) {
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${pid}/messages:send`, {
    method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
    body: JSON.stringify({ message: { token: deviceToken, data, webpush: { headers: { Urgency: 'high', TTL: '3600' } } } })
  });
  if (r.ok) return 'ok';
  const t = await r.text();
  if (r.status === 404 || /UNREGISTERED|not a valid FCM registration token|registration-token-not-registered/i.test(t)) return 'gone';
  console.error('FCM gagal', r.status, t.slice(0, 300));
  return 'error';
}

/* ---------------- waktu & jadwal (zona waktu pengguna) ---------------- */
const pad = n => String(n).padStart(2, '0');
export function partsIn(ms, tz) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, y: +p.year, mo: +p.month, d: +p.day, hh: +p.hour, mm: +p.minute };
}
function offsetMin(ms, tz) { // selisih zona waktu terhadap UTC (menit) pada saat ms
  const p = partsIn(ms, tz);
  return Math.round((Date.UTC(p.y, p.mo - 1, p.d, p.hh, p.mm) - Math.floor(ms / 60000) * 60000) / 60000);
}
export function localToMs(date, time, tz) { // "2026-12-11" + "07:00" di zona tz → milidetik UTC
  const [y, m, d] = date.split('-').map(Number), [hh, mm] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const c1 = guess - offsetMin(guess, tz) * 60000;
  const c2 = guess - offsetMin(c1, tz) * 60000;
  const ok = c => { const p = partsIn(c, tz); return p.date === date && p.hh === hh && p.mm === mm };
  if (ok(c2)) return c2;
  if (ok(c1)) return c1;
  return Math.max(c1, c2); // jam yang "hilang" saat pergantian DST → pakai jam sesudahnya
}
const addDays = (s, n) => { const [y, m, d] = s.split('-').map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}` };
const dowOf = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay() };
function daysFor(h, d) { let r = null; for (const s of h.schedules || []) { if (s.from <= d) r = s } return r ? r.days : null }
export function isScheduled(h, d) {
  if (!(h.periods || []).some(p => d >= p.from && (!p.to || d < p.to))) return false;
  const days = daysFor(h, d);
  return !!days && days.includes(dowOf(d));
}
const isActive = h => { const p = h.periods || []; return p.length > 0 && !p[p.length - 1].to };
export function nextHabitAt(h, after, tz) {
  if (!h.reminder || !h.reminder.on || !isActive(h)) return null;
  const start = partsIn(after, tz).date;
  for (let i = 0; i < 15; i++) {
    const d = addDays(start, i), at = localToMs(d, h.reminder.time, tz);
    if (at <= after) continue;
    if (isScheduled(h, d)) return at;
  }
  return null;
}
const memoTitle = m => m.title || ((m.body || '').split('\n')[0]) || ((m.checklist || [])[0] ? m.checklist[0].text : 'Pengingat');
const short = (s, n) => { s = (s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s };

/* ---------------- tugas tiap menit ---------------- */
export async function runPush(env) {
  const sa = serviceAccount(env);
  if (!sa) { console.log('Lewati: FIREBASE_SERVICE_ACCOUNT belum diisi'); return }
  const pid = sa.project_id, token = await accessToken(sa), fs = fsClient(pid, token);
  const now = Date.now();
  const items = await fs.due(now);
  if (!items.length) return;
  const devCache = {};
  const devicesOf = async uid => devCache[uid] || (devCache[uid] = await fs.list(`users/${uid}/devices`));
  const sendTo = async (uid, data) => {
    const devs = await devicesOf(uid);
    let sent = 0;
    for (const d of devs) {
      if (!d.token) continue;
      const r = await fcmSend(pid, token, d.token, data);
      if (r === 'ok') sent++;
      else if (r === 'gone') await fs.del(d.path);
    }
    return sent;
  };

  for (const q of items) {
    const tz = q.tz || 'Asia/Jakarta', uid = q.uid;
    try {
      if (!uid) { await fs.del(q.path); continue }
      if (q.kind === 'test') {
        await sendTo(uid, { title: 'Notifikasi aktif 🎉', body: 'Pengingat akan muncul di perangkat ini meskipun aplikasi ditutup.', tag: 'test', open: 'today' });
        await fs.del(q.path);
      } else if (q.kind === 'memo') {
        const m = await fs.get(`users/${uid}/memos/${q.ref}`);
        if (m && !m.done && !m.notified && m.remindAt === q.remindAt && now - q.at < MEMO_LATE_MS) {
          const n = await sendTo(uid, { title: short(memoTitle(m), 60), body: short(m.title ? m.body : '', 110) || 'Waktunya pengingatmu.', tag: 'm-' + q.ref, open: 'memo:' + q.ref });
          if (n) await fs.patch(`users/${uid}/memos/${q.ref}`, { notified: true });
        }
        await fs.del(q.path);
      } else if (q.kind === 'habit') {
        const h = await fs.get(`users/${uid}/habits/${q.ref}`);
        if (!h) { await fs.del(q.path); continue }
        const day = partsIn(q.at, tz).date;
        if (now - q.at < HABIT_LATE_MS && isScheduled(h, day) && h.reminder && h.reminder.on) {
          const c = await fs.get(`users/${uid}/completions/${q.ref}_${day.slice(0, 7)}`);
          const done = c && c.days && c.days[day];
          if (!done) await sendTo(uid, { title: short(h.name, 60), body: 'Waktunya habit kamu hari ini 💪', tag: 'h-' + q.ref, open: 'today' });
        }
        const next = nextHabitAt(h, Math.max(now, q.at), tz);
        if (next) await fs.patch(q.path, { at: next }); else await fs.del(q.path);
      } else {
        await fs.del(q.path);
      }
    } catch (e) {
      console.error('Item gagal', q.path, e && e.message);
    }
  }
}

