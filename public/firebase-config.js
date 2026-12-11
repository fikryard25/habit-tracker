/* ==========================================================================
   KONFIGURASI FIREBASE — satu-satunya file yang perlu kamu isi.
   Ambil dari: Firebase Console → ⚙️ Project settings → General → Your apps → Web app
   Nilai ini memang publik (aman dilihat orang). Yang menjaga data adalah Security Rules.
   ========================================================================== */
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyCFRxlwY6AU5xDpHA7x-NWoTraZw_nL1d4",
  authDomain: "habit-tracker-ffe5f.firebaseapp.com",
  projectId: "habit-tracker-ffe5f",
  storageBucket: "habit-tracker-ffe5f.firebasestorage.app",
  messagingSenderId: "203036273050",
  appId: "1:203036273050:web:929719cc1f726af88db223"
};

/* Kunci notifikasi push (Web Push certificate / VAPID).
   Ambil dari: Project settings → Cloud Messaging → Web configuration → Generate key pair.
   Boleh dikosongkan dulu; notifikasi push akan aktif setelah diisi. */
window.FIREBASE_VAPID_KEY = "BBlT3S-WhbrRIs1xV59dEd2rZB2sY-Lgb_voyxaxCt9JAcig9JPM00FkApCkB258v6mLzps4xrSaoy7fC2m7BNI";
