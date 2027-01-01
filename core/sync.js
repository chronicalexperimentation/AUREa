/* Sincronización con Firebase (autenticación, Firestore). Se arranca como módulo y espera a que la app local esté lista. */
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult, signOut, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, collection, doc, getDoc, setDoc, onSnapshot } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';
import { setCloud, hooks, ready } from './cloud.js';
import { stampOf, toCloud } from './format.js';
import { MIN_IMG, hashIn, hashOf, imagesOf, isImg, mapImages, missingIn, refTo } from './images.js';

const firebaseConfig = {
  apiKey: "AIzaSyDI3BoH-rAVqzzXr0RsLBt8zUO8TaouCZA",
  authDomain: "aurea-c2822.firebaseapp.com",
  projectId: "aurea-c2822",
  storageBucket: "aurea-c2822.firebasestorage.app",
  messagingSenderId: "292218690982",
  appId: "1:292218690982:web:c70b0f7fd760d11ed98367"
};

await ready;   /* la app local termina de cargar (y deja sus enganches) antes de abrir la sesión */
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

const cloud = {
  user: null,
  status: 'Sin conectar',
  ready: false,            /* true cuando ya llegó el primer estado del servidor */
  onSync: null,
  onAuthUi: null,
  _unsub: null,
  _pending: new Map(),
  _rs: new Map(),          /* id -> sello (updated/deleted) conocido en la nube */
  _timer: 0,
  /* Imágenes: cada una en users/{uid}/images/{huella} */
  _img: new Map(),         /* huella -> imagen, lo que ya está en este dispositivo */
  _hash: new Map(),        /* imagen -> huella */
  _have: new Set(),        /* huellas que ya están en la nube */
  _up: new Map(),          /* huella -> subida en curso */
  _get: false,             /* hay una descarga en curso */
  _again: false,
  _inline: false,          /* las reglas no dejan usar `images`: las imágenes siguen dentro de la nota */
  _reset() {
    clearTimeout(this._timer); this._pending.clear(); this._rs.clear(); this.ready = false;
    this._img.clear(); this._hash.clear(); this._have.clear(); this._up.clear(); this._inline = false;
  },
  async _learn(n) {        /* calcula la huella de las imágenes que lleva una nota */
    if (!globalThis.crypto?.subtle) return;
    for (const u of imagesOf(n)) {
      if (u.length < MIN_IMG || u.length > MAX_DOC || this._hash.has(u) || !isImg(u)) continue;
      const h = await hashOf(u); this._hash.set(u, h); this._img.set(h, u);
    }
  },
  _upload(uid, h) {
    if (this._have.has(h)) return null;
    if (!this._up.has(h)) this._up.set(h, setDoc(doc(db, 'users', uid, 'images', h), { data: this._img.get(h), created: Date.now() })
      .then(() => { this._have.add(h); }).finally(() => this._up.delete(h)));
    return this._up.get(h);
  },
  /* Lo que sube de una nota: primero sus imágenes y después ella, con marcas en su lugar */
  async _pack(n, uid) {
    for (;;) {
      const t = stampOf(n); await this._learn(n);
      const full = toCloud(n), used = new Set();
      if (this._inline) return full;
      const slim = mapImages(full, u => { const h = this._hash.get(u); if (!h) return u; used.add(h); return refTo(h); });
      try { for (const h of used) await this._upload(uid, h); }
      catch (e) { if (e?.code !== 'permission-denied') throw e; this._inline = true; continue; }
      if (stampOf(n) === t) return slim;       /* si cambió mientras subían las imágenes, se prepara otra vez */
    }
  },
  /* Descarga las imágenes que faltan y se las pasa a la app */
  async fetchImages() {
    if (this._get) { this._again = true; return; }
    if (!this.user) return;
    const uid = this.user.uid, ids = [...missingIn(hooks.getNotes())]; if (!ids.length) return;
    this._get = true; this._again = false;
    try {
      const known = ids.filter(h => this._img.has(h)); if (known.length) hooks.onImages?.(new Map(known.map(h => [h, this._img.get(h)])));
      const left = ids.filter(h => !this._img.has(h));
      const worker = async () => {
        for (let h; (h = left.shift());) {
          try {
            const s = await getDoc(doc(db, 'users', uid, 'images', h)), u = s.exists() ? s.data().data : null;
            if (this.user?.uid !== uid) return;
            if (!isImg(u)) continue;
            this._img.set(h, u); this._hash.set(u, h); this._have.add(h); hooks.onImages?.(new Map([[h, u]]));
          } catch (_) { /* sin conexión: se vuelve a pedir más tarde */ }
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
    } finally { this._get = false; }
    if (this._again) this.fetchImages();       /* pidieron más mientras descargaba */
  },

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
    this._reset();
    await signOut(auth);
  },
  queue(note) {
    if (!this.user || !note?.id || note.kind === 'card') return;
    this._pending.set(note.id, note);
    if (!this.ready) return;                    /* aún no respondió el servidor: sube en cuanto lo haga */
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
      const vivas = new Set(allNotes);          /* lo eliminado mientras esperaba no debe volver */
      for (const [id, n] of this._pending) if (!vivas.has(n)) this._pending.delete(id);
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
        const payload = await this._pack(n, uid);
        if (this.user?.uid !== uid) return;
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
    } else if (this._inline) {
      this.status = 'Sincronizado, con las imágenes dentro de las notas (faltan reglas de Firestore)';
    } else {
      this.status = 'Sincronizado con Google';
    }
    this.onAuthUi?.();
    this.fetchImages();
  }
};
Object.assign(cloud, { onSync: hooks.onSync, onAuthUi: hooks.onAuthUi });
setCloud(cloud);

onAuthStateChanged(auth, async (user) => {
  if (cloud._unsub) { cloud._unsub(); cloud._unsub = null; }
  cloud._reset();
  cloud.user = user || null;
  if (!user) {
    cloud.status = 'Sin conectar';
    cloud.onAuthUi?.();
    return;
  }
  cloud.status = 'Conectado · sincronizando…';
  cloud.onAuthUi?.();

  for (const n of hooks.getNotes()) { try { await cloud._learn(n); } catch (_) {} }   /* para reconocer las imágenes que ya están aquí */
  if (cloud.user !== user) return;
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
      for (const u of imagesOf(d)) { const h = hashIn(u); if (h) cloud._have.add(h); }
      remote.push({ ...mapImages(d, u => cloud._img.get(hashIn(u)) || u), kind: d.kind === 'board' ? 'board' : undefined });
    });
    if (remote.length && cloud.onSync) { cloud.onSync(remote); cloud.fetchImages(); }
    /* Solo cuando el servidor respondió (no la caché) comparamos y subimos lo local más nuevo */
    if (first && !snap.metadata.fromCache) {
      first = false;
      cloud.ready = true;
      cloud.status = 'Sincronizado con Google';
      cloud.onAuthUi?.();
      cloud.flush(hooks.getNotes());
    }
  }, (err) => {
    cloud.status = 'Error de sincronización (' + (err?.code || 'desconocido') + ')';
    cloud.onAuthUi?.();
  });
});
addEventListener('online', () => cloud.fetchImages());
