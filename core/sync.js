/* Sincronización con Firebase (autenticación, Firestore). Se arranca como módulo y espera a que la app local esté lista. */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, setDoc, onSnapshot } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';

const firebaseConfig = {
  apiKey: "AIzaSyDI3BoH-rAVqzzXr0RsLBt8zUO8TaouCZA",
  authDomain: "aurea-c2822.firebaseapp.com",
  projectId: "aurea-c2822",
  storageBucket: "aurea-c2822.firebasestorage.app",
  messagingSenderId: "292218690982",
  appId: "1:292218690982:web:c70b0f7fd760d11ed98367"
};

await (window.__aureaReady || 0);   /* la app local termina de cargar (y deja sus enganches) antes de abrir la sesión */
const fbApp = initializeApp(firebaseConfig);
const auth = getAuth(fbApp);
getRedirectResult(auth).catch(() => {});   /* completa un inicio de sesión por redirección, si lo hubo */
let db;
try { db = initializeFirestore(fbApp, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
catch (_) { db = getFirestore(fbApp); }

const PKEY = 'aurea.purged.v1';          /* ids eliminados para siempre, pendientes de «lápida» en la nube */
const MAX_DOC = 900000;                  /* Firestore limita cada documento a 1 MiB */
const readPurged = () => { try { const a = JSON.parse(localStorage.getItem(PKEY)); return Array.isArray(a) ? a : []; } catch (_) { return []; } };
const writePurged = a => { try { localStorage.setItem(PKEY, JSON.stringify(a)); } catch (_) {} };
const stampOf = n => Math.max(+n?.updated || 0, +n?.deleted || 0);

const cloud = window.__aureaCloud = {
  user: null,
  status: 'Sin conectar',
  ready: false,            /* true cuando ya llegó el primer estado del servidor */
  onSync: null,
  onAuthUi: null,
  _unsub: null,
  _pending: new Map(),
  _rs: new Map(),          /* id -> sello (updated/deleted) conocido en la nube */
  _timer: 0,

  async login() {
    const provider = new GoogleAuthProvider();
    try { await signInWithPopup(auth, provider); }
    catch (e) {
      const c = e?.code || '';
      /* en apps instaladas / WebView los popups suelen fallar: se usa la redirección */
      if (c === 'auth/popup-blocked' || c === 'auth/operation-not-supported-in-this-environment' || c === 'auth/web-storage-unsupported') { await signInWithRedirect(auth, provider); return; }
      throw e;
    }
  },
  async logout() {
    if (this._unsub) { this._unsub(); this._unsub = null; }
    clearTimeout(this._timer);
    this._pending.clear(); this._rs.clear(); this.ready = false;
    await signOut(auth);
  },
  queue(note) {
    if (!this.user || !this.ready || !note?.id || note.kind === 'card') return;
    this._pending.set(note.id, note);
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.flush(), 600);
  },
  async _purgeSend() {
    if (!this.user || !this.ready) return;
    const ids = readPurged(); if (!ids.length) return;
    const left = [], now = Date.now(), uid = this.user.uid;
    for (const id of ids) {
      try {
        await setDoc(doc(db, 'users', uid, 'notes', id),
          { id, title: '', html: '', cards: [], kind: 'note', pinned: false, created: now, updated: now, deleted: now, purged: true });
      } catch (_) { left.push(id); }
    }
    writePurged(left);
  },
  async flush(allNotes) {
    if (!this.user || !this.ready) return;
    if (Array.isArray(allNotes)) {
      /* solo sube lo que es más nuevo que lo que hay en la nube, o no existe allí */
      for (const n of allNotes) {
        if (!n?.id || n.kind === 'card') continue;
        if (stampOf(n) > (this._rs.get(n.id) ?? -1)) this._pending.set(n.id, n);
      }
    }
    await this._purgeSend();
    if (!this._pending.size) return;
    const uid = this.user.uid, batch = [...this._pending.values()];
    this._pending.clear();
    this.status = 'Sincronizando…';
    this.onAuthUi?.();
    let failed = 0, big = 0;
    for (const n of batch) {
      try {
        const payload = {
          id: n.id,
          title: n.title || 'Sin título',
          html: n.html || '',
          created: n.created || Date.now(),
          updated: n.updated || Date.now(),
          deleted: n.deleted || null,
          pinned: !!n.pinned, due: n.due || null, dueT: !!n.dueT,
          kind: n.kind === 'board' ? 'board' : 'note',
          cards: n.kind === 'board' ? (n.cards || []) : [],
          gone: n.kind === 'board' && n.gone ? n.gone : {}
        };
        if (JSON.stringify(payload).length > MAX_DOC) { big++; continue; }
        await setDoc(doc(db, 'users', uid, 'notes', n.id), payload, { merge: true });
        this._rs.set(n.id, stampOf(payload));
      } catch (_) {
        failed++; this._pending.set(n.id, n);    /* solo se reintenta la que falló */
      }
    }
    if (failed) {
      this.status = 'Pendiente (sin conexión o error)';
      clearTimeout(this._timer); this._timer = setTimeout(() => this.flush(), 15000);
    } else if (big) {
      this.status = `Sincronizado, salvo ${big} nota(s) demasiado grande(s) (¿muchas imágenes?)`;
    } else {
      this.status = 'Sincronizado con Google';
    }
    this.onAuthUi?.();
  }
};
Object.assign(cloud, window.__aureaHooks || {});   /* el script de la app ya corrió antes que este módulo */

onAuthStateChanged(auth, (user) => {
  if (cloud._unsub) { cloud._unsub(); cloud._unsub = null; }
  clearTimeout(cloud._timer);
  cloud._pending.clear(); cloud._rs.clear(); cloud.ready = false;
  cloud.user = user || null;
  if (!user) {
    cloud.status = 'Sin conectar';
    cloud.onAuthUi?.();
    return;
  }
  cloud.status = 'Conectado · sincronizando…';
  cloud.onAuthUi?.();

  let first = true;
  const colRef = collection(db, 'users', user.uid, 'notes');
  cloud._unsub = onSnapshot(colRef, { includeMetadataChanges: true }, (snap) => {
    const mine = readPurged(), skip = new Set(mine);
    const remote = [];
    snap.docChanges().forEach((ch) => {
      if (ch.type === 'removed') { cloud._rs.delete(ch.doc.id); return; }
      const d = ch.doc.data();
      cloud._rs.set(ch.doc.id, stampOf(d));
      if (skip.has(ch.doc.id)) return;
      remote.push({ ...d, kind: d.kind === 'board' ? 'board' : undefined });
    });
    if (remote.length && cloud.onSync) cloud.onSync(remote);
    /* Solo cuando el servidor respondió (no la caché) comparamos y subimos lo local más nuevo */
    if (first && !snap.metadata.fromCache) {
      first = false;
      cloud.ready = true;
      cloud.status = 'Sincronizado con Google';
      cloud.onAuthUi?.();
      cloud.flush(window.__aureaGetNotes ? window.__aureaGetNotes() : []);
    }
  }, (err) => {
    cloud.status = 'Error de sincronización (' + (err?.code || 'desconocido') + ')';
    cloud.onAuthUi?.();
  });
});
