// Only the Firebase functions the app uses. Bundled into vendor/firebase.js by tools/build.mjs.
export { initializeApp } from 'firebase/app';
export {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence,
  signInWithEmailAndPassword, signOut, onAuthStateChanged, updateProfile, sendPasswordResetEmail
} from 'firebase/auth';
export {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, memoryLocalCache,
  doc, collection, setDoc, deleteDoc, onSnapshot, writeBatch, increment,
  runTransaction, getDocsFromServer, waitForPendingWrites
} from 'firebase/firestore';
