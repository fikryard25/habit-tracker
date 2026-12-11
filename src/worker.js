/* ==========================================================================
   Cloudflare Worker — "petugas" Habit Tracker
   1. Menyajikan aplikasi (folder public/)
   2. Meneruskan login Google (/__/auth/*) ke Firebase, supaya login lancar di iPhone
   3. Setiap menit: cek antrean notifikasi di Firestore, kirim lewat FCM
   Rahasia yang dibutuhkan (diisi di dashboard Cloudflare, BUKAN di kode):
   - FIREBASE_SERVICE_ACCOUNT : isi file JSON service account dari Firebase
   ========================================================================== */

import { status, proxyAuth, runPush } from './push.js';

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname === '/__status') return status(env);
    if (url.pathname.startsWith('/__/')) return proxyAuth(req, env, url);
    return env.ASSETS.fetch(req);
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runPush(env).catch(e => console.error('runPush gagal:', e && e.stack || e)));
  }
};

