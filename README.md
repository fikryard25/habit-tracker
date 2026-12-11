# Habit Tracker

Aplikasi pelacak kebiasaan (PWA) yang ringan, cepat, dan tetap jalan offline. Kamu login dengan Google, datanya tersinkron ke semua perangkat, dan pengingat muncul sebagai notifikasi push walaupun aplikasinya ditutup, termasuk di iPhone.

**Fitur**
- ✅ Habit dengan jadwal harian atau hari tertentu, streak, dan statistik konsistensi
- ✍️ Habit "Menulis": dihitung selesai saat tulisan disimpan
- 📝 Reminders: catatan, checklist, prioritas, dan pengingat tanggal + jam
- ☁️ Login Google + sinkron realtime (Firestore) dengan cache offline
- 🔔 Notifikasi push lewat Firebase Cloud Messaging, dijadwalkan oleh Cloudflare Worker setiap menit
- 🌗 Tema terang/gelap, ekspor/impor cadangan JSON

**Arsitektur (100% paket gratis)**

```
 iPhone / Android / Laptop (PWA)
        │  login Google, baca/tulis data
        ▼
 ┌──────────────────────┐        ┌───────────────────────────────┐
 │ Cloudflare Worker    │        │ Firebase                      │
 │ • sajikan aplikasi   │──────▶ │ • Authentication (Google)     │
 │ • proxy /__/auth     │        │ • Firestore (data + antrean)  │
 │ • cron tiap menit ───┼──────▶ │ • Cloud Messaging (push)      │
 └──────────────────────┘        └───────────────────────────────┘
```

| Bagian | Teknologi |
|---|---|
| Frontend | HTML/CSS/JS murni (tanpa framework), Service Worker, Web App Manifest |
| Data | Cloud Firestore + persistent local cache, Security Rules per pengguna |
| Auth | Firebase Authentication, Google sign-in (redirect via proxy domain sendiri) |
| Push | Firebase Cloud Messaging (Web Push / VAPID) |
| Server | Cloudflare Workers (static assets + Cron Trigger), Firestore REST + FCM HTTP v1 |

**Struktur folder**

```
public/                 ← aplikasi (yang dibuka di browser)
  index.html            tampilan & gaya
  js/app.js             logika & layar aplikasi
  js/cloud.js           login, sinkron Firestore, notifikasi push
  sw.js                 service worker (offline + menerima push)
  firebase-config.js    ⚠️ SATU-SATUNYA file yang perlu kamu isi
  vendor/firebase/      library Firebase (disimpan lokal agar jalan offline)
src/worker.js           Cloudflare Worker (pintu masuk)
src/push.js             logika notifikasi & proxy login
firestore.rules         aturan keamanan database (ditempel ke Firebase Console)
wrangler.jsonc          konfigurasi Cloudflare
```

---

# 📘 Panduan setup langkah demi langkah

> Tidak perlu Terminal. Semua dilakukan lewat browser. Kerjakan berurutan, dan centang tiap langkah setelah selesai.
> Perkiraan waktu: 45–60 menit untuk pertama kali.

## Langkah 0 — Amankan data lama (WAJIB, sebelum apa pun)

Aplikasi baru akan punya alamat web yang berbeda dari Netlify, dan browser tidak mengizinkan alamat baru membaca data alamat lama. Karena itu, data harus dipindahkan lewat file cadangan.

1. Buka aplikasi lama **di iPhone** (dari ikon Home Screen kalau kamu memasangnya di sana).
2. **Pengaturan → Ekspor cadangan (JSON)** → simpan ke **Files** (iCloud Drive).
3. Ulangi di perangkat lain yang juga punya data.

## Langkah 1 — Firebase

**1a. Buat project**
1. Buka https://console.firebase.google.com → **Create a new Firebase project**.
2. Nama: `habit-tracker` → Continue.
3. Matikan Gemini dan Google Analytics (tidak dibutuhkan) → **Create project**.

**1b. Daftarkan aplikasi web**
1. Di halaman project, klik ikon **`</>`** (Web).
2. Nickname: `Habit Tracker Web`. **Jangan** centang Firebase Hosting → **Register app**.
3. Akan muncul kode `const firebaseConfig = { ... }`. **Salin bagian di dalam kurung kurawal** dan simpan sementara di Notes.

**1c. Aktifkan login Google**
1. Menu kiri **Security → Authentication** (atau **Build → Authentication**) → **Get started**.
2. Tab **Sign-in method** → **Google** → Enable → pilih email support → **Save**.

**1d. Buat database**
1. Menu kiri **Databases → Firestore** (atau **Build → Firestore Database**) → **Create database**.
2. Edition: **Standard**. Location: **asia-southeast2 (Jakarta)**. Lokasi ini tidak bisa diganti nanti.
3. Pilih **Start in production mode** → **Create**.
4. Buka tab **Rules**, hapus semua isinya, lalu tempel isi file `firestore.rules` dari proyek ini → **Publish**.

**1e. Kunci notifikasi (VAPID)**
1. ⚙️ **Project settings** → tab **Cloud Messaging**.
2. Bagian **Web configuration → Web Push certificates** → **Generate key pair**.
3. Salin kunci panjang yang muncul (diawali huruf B) dan simpan di Notes.

**1f. Kunci server (service account)** 🔒
1. ⚙️ **Project settings** → tab **Service accounts** → **Generate new private key** → **Generate key**.
2. Sebuah file `.json` akan terunduh. **File ini RAHASIA**: jangan di-upload ke GitHub, dan jangan dikirim ke siapa pun.

## Langkah 2 — GitHub (tempat menyimpan kode)

1. Buka https://github.com/new → Repository name: `habit-tracker`.
2. Pilih **Public** (bisa jadi portofolio; konfigurasi Firebase memang aman untuk publik) → **Create repository**.
3. Klik link **uploading an existing file**.
4. Buka folder `habit-tracker` hasil unzip di Mac. Tekan **⌘ + Shift + .** supaya file tersembunyi (`.gitignore`) ikut terlihat.
5. Pilih **semua isi folder** (bukan foldernya), lalu seret ke halaman GitHub. Tunggu sampai semua file selesai terunggah → **Commit changes**.
6. Isi konfigurasi: di GitHub, buka `public/firebase-config.js` → klik ikon ✏️ (Edit).
   - Isi tiap baris dengan nilai dari Langkah 1b (apiKey, authDomain, projectId, dst.) **di antara tanda kutip**.
   - Isi `FIREBASE_VAPID_KEY` dengan kunci dari Langkah 1e.
   - **Commit changes**.

> 💡 Edit file di GitHub, jangan di TextEdit. TextEdit bisa mengubah tanda kutip `"` menjadi kutip miring `“`, dan kode jadi rusak.

## Langkah 3 — Cloudflare (aplikasi online + petugas notifikasi)

1. Buka https://dash.cloudflare.com → **Workers & Pages** (di menu **Compute**) → **Create**.
2. Pilih **Import a repository** → **Connect GitHub** → izinkan akses ke repo `habit-tracker`.
3. Pilih repo `habit-tracker`. Isi:
   - **Project name**: `habit-tracker` (harus persis sama)
   - **Build command**: kosongkan
   - **Deploy command**: `npx wrangler deploy`
4. **Create and deploy**. Tunggu sekitar 1–2 menit.
5. Catat alamatnya, misalnya `https://habit-tracker.NAMAMU.workers.dev`.
6. Cek: buka `https://habit-tracker.NAMAMU.workers.dev/__status`. Harus terlihat `"projectId": "habit-tracker-xxxx"` dan `"loginProxy": true`.

## Langkah 4 — Izinkan login dari alamat baru

**4a. Firebase**
Authentication → tab **Settings** → **Authorized domains** → **Add domain** → isi `habit-tracker.NAMAMU.workers.dev` (tanpa https://) → Add.

**4b. Google Cloud** (agar login Google lancar di iPhone)
1. Buka https://console.cloud.google.com/apis/credentials. Pastikan project yang terpilih di atas adalah `habit-tracker`.
2. Di **OAuth 2.0 Client IDs**, klik **Web client (auto created by Google Service)**.
3. **Authorized JavaScript origins** → Add URI → `https://habit-tracker.NAMAMU.workers.dev`
4. **Authorized redirect URIs** → Add URI → `https://habit-tracker.NAMAMU.workers.dev/__/auth/handler`
5. **Save**. Perubahan ini bisa butuh 5 menit sampai beberapa jam untuk aktif.

**4c. Coba**
Buka alamat aplikasi di laptop → **Masuk dengan Google** → di layar sambutan pilih **Punya cadangan? Impor file JSON** → pilih file dari Langkah 0. 🎉

## Langkah 5 — Notifikasi push

**5a. Simpan kunci server di Cloudflare**
1. Buka file `.json` dari Langkah 1f dengan cara menyeretnya ke jendela Chrome. Isinya akan tampil sebagai teks. Tekan ⌘A lalu ⌘C.
2. Cloudflare → Workers & Pages → `habit-tracker` → **Settings** → **Variables and Secrets** → **Add**.
3. Type: **Secret**. Name: `FIREBASE_SERVICE_ACCOUNT`. Value: tempel (⌘V) → **Deploy**.
4. Cek `/__status`: sekarang harus `"ok": true`.

**5b. Pasang di iPhone**
1. Buka alamat aplikasi di **Safari** → ikon **Bagikan** → **Add to Home Screen** → Add.
2. Buka aplikasi **dari ikon di Home Screen** → masuk dengan Google. Aplikasi di Home Screen terpisah dari Safari, jadi perlu login sekali lagi di sini.
3. **Pengaturan → Notifikasi → Aktifkan notifikasi** → pilih **Allow**. ⚠️ Kalau memilih "Don't Allow", iPhone tidak akan bertanya lagi.
4. Tekan **Kirim notifikasi uji**, kunci HP, lalu tunggu sekitar 1 menit. Notifikasi akan muncul. 🎉

---

## 🔄 Cara update aplikasi di kemudian hari

1. Di GitHub, buka repo → **Add file → Upload files** → seret file yang berubah, dengan nama dan folder yang sama → **Commit changes**.
2. Cloudflare otomatis memasang versi baru dalam sekitar 1 menit.
3. Di iPhone, tutup lalu buka lagi aplikasinya. Versi baru langsung terpakai.

## 🧯 Kalau ada masalah

| Gejala | Penyebab & solusi |
|---|---|
| Muncul "Konfigurasi Firebase belum diisi" | `public/firebase-config.js` belum diisi atau ada salah ketik. Cek tanda kutip dan koma. |
| "Domain ini belum diizinkan" saat login | Langkah 4a belum dilakukan. |
| Login kembali ke halaman login tanpa error | Langkah 4b belum aktif. Tunggu beberapa menit, atau tekan **Coba cara lain**. |
| "Akses ditolak server" | Rules di Langkah 1d belum di-Publish. |
| `/__status` → `serviceAccount: false` | Secret di Langkah 5a belum disimpan, atau namanya salah ketik. |
| `/__status` → `googleAccess: false` | Isi secret tidak lengkap. Salin ulang seluruh isi file JSON, dari `{` sampai `}`. |
| Tombol notifikasi tidak muncul di iPhone | Aplikasi dibuka dari Safari, bukan dari ikon Home Screen. |
| Notifikasi uji tidak datang | Cloudflare → `habit-tracker` → **Logs**: lihat pesan error dari "petugas". |

## Batas paket gratis (cukup untuk pemakaian pribadi)

- **Firestore**: 50.000 baca & 20.000 tulis per hari. Aplikasi ini memakai sekitar 2.000 per hari.
- **Cloudflare Workers**: 100.000 request per hari. Petugas notifikasi memakai sekitar 1.440 per hari.
- **FCM & Authentication**: gratis.
