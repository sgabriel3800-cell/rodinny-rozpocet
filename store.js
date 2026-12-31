// Thin data layer over Firebase: login and a small document API (doc / collection / onSnapshot / set / delete / bump / batch).
import {
  initializeApp, initializeAuth, indexedDBLocalPersistence, browserLocalPersistence,
  signInWithEmailAndPassword, signOut, onAuthStateChanged, updateProfile, sendPasswordResetEmail,
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, memoryLocalCache,
  doc, collection, setDoc, deleteDoc, onSnapshot, writeBatch, increment,
  runTransaction, getDocsFromServer, waitForPendingWrites
} from './vendor/firebase.js';
import { firebaseConfig } from './firebase-config.js';

export const configured = !!(firebaseConfig && firebaseConfig.apiKey && firebaseConfig.projectId);

let fa, fs;
export function init() {
  const app = initializeApp(firebaseConfig);
  fa = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
  try {
    // Offline cache in the phone: data shows instantly and changes made offline are sent later.
    fs = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  } catch {
    fs = initializeFirestore(app, { localCache: memoryLocalCache() });
  }
}

const snap = s => ({ id: s.id, exists: s.exists(), data: () => s.data(), metadata: s.metadata });
const opts = { includeMetadataChanges: true };

function docRef(path) {
  const r = doc(fs, path);
  return {
    id: r.id, path,
    set: data => setDoc(r, data),
    delete: () => deleteDoc(r),
    // Adds n to a number field on the server, so two phones changing it at once both count.
    bump: (field, n, extra) => setDoc(r, { ...extra, [field]: increment(n) }, { merge: true }),
    onSnapshot: (next, error) => onSnapshot(r, opts, s => next(snap(s)), error),
    collection: sub => colRef(path + '/' + sub),
  };
}
function colRef(path) {
  const c = collection(fs, path);
  return {
    path,
    doc: id => docRef(id ? path + '/' + id : doc(c).path),
    onSnapshot: (next, error) => onSnapshot(c, opts, s => next({ docs: s.docs.map(snap), size: s.size, empty: s.empty, metadata: s.metadata }), error),
  };
}

export const db = {
  doc: docRef,
  collection: colRef,
  batchSet(list) { const b = writeBatch(fs); for (const [p, d] of list) b.set(doc(fs, p), d); return b.commit(); },
  // Several writes that happen together or not at all: ['set', path, data] or ['del', path].
  batch(ops) { const b = writeBatch(fs); for (const [op, p, d] of ops) { if (op === 'del') b.delete(doc(fs, p)); else b.set(doc(fs, p), d); } return b.commit(); },
  // The next three need the internet.
  // Resolves when everything written on this phone so far has reached the server.
  settled: () => waitForPendingWrites(fs),
  // A collection as the server has it now: Map id → data.
  fresh: async path => new Map((await getDocsFromServer(collection(fs, path))).docs.map(d => [d.id, d.data()])),
  // Reads the server's data and writes in one step. If another phone changes what was read meanwhile, fn runs again.
  transact: fn => runTransaction(fs, t => fn({
    get: async p => { const s = await t.get(doc(fs, p)); return s.exists() ? s.data() : null; },
    set: (p, d) => { t.set(doc(fs, p), d); },
    bump: (p, field, n, extra) => { t.set(doc(fs, p), { ...extra, [field]: increment(n) }, { merge: true }); },
  })),
};

export const auth = {
  onChange: cb => onAuthStateChanged(fa, cb),
  signIn: (email, pass) => signInWithEmailAndPassword(fa, email, pass),
  signOut: () => signOut(fa),
  reset: email => sendPasswordResetEmail(fa, email),
  setName: name => updateProfile(fa.currentUser, { displayName: name }),
  current: () => fa.currentUser,
};
