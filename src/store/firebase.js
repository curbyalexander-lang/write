// Google sign-in, and everything the writer owns under users/{uid} in Firestore.
import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  connectAuthEmulator,
  getAuth,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import {
  clearIndexedDbPersistence,
  collection,
  connectFirestoreEmulator,
  deleteDoc,
  doc,
  getDoc,
  increment,
  initializeFirestore,
  onSnapshot,
  persistentLocalCache,
  persistentMultipleTabManager,
  setDoc,
  terminate,
  waitForPendingWrites,
  writeBatch,
} from 'firebase/firestore';

export function connectFirebase(config, { emulators = false } = {}) {
  const app = initializeApp(config);
  const auth = getAuth(app);
  // The on-device cache keeps writing safe through a dropped connection.
  const db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
  if (emulators) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
  }

  return {
    onUser: (callback) => onAuthStateChanged(auth, callback),
    signIn: () =>
      emulators
        ? // The emulator accepts a made-up Google account, so tests need no Google window.
          signInWithCredential(auth, GoogleAuthProvider.credential('{"sub":"test-writer","email":"writer@example.com","email_verified":true}'))
        : signInWithPopup(auth, new GoogleAuthProvider()),
    // Resolves to false, still signed in, if some writing has not reached the server.
    async signOut() {
      const timeout = new Promise((resolve) => setTimeout(resolve, 5000, false));
      const synced = await Promise.race([waitForPendingWrites(db).then(() => true), timeout]);
      if (!synced) return false;
      await signOut(auth);
      await terminate(db);
      // Leaves no copy of the writing behind. Fails harmlessly if another tab is open.
      await clearIndexedDbPersistence(db).catch(() => {});
      return true;
    },
    storeFor: (uid, onError) => createFirebaseStore(db, uid, onError),
  };
}

function createFirebaseStore(db, uid, onError) {
  const at = (...path) => doc(db, 'users', uid, ...path);
  const all = (name) => collection(db, 'users', uid, name);
  const watchAll = (name, callback) =>
    onSnapshot(all(name), (snapshot) => callback(snapshot.docs.map((item) => ({ id: item.id, ...item.data() }))), onError);

  return {
    watchDays: (callback) =>
      watchAll('days', (days) => callback(Object.fromEntries(days.map(({ id, ...day }) => [id, day])))),
    watchSettings: (callback) =>
      onSnapshot(at('settings', 'main'), (snapshot) => callback(snapshot.data() ?? {}), onError),
    watchDocuments: (callback) => watchAll('documents', callback),
    watchProjects: (callback) => watchAll('projects', callback),
    readText: async (id) => (await getDoc(at('texts', id))).data() ?? null,
    watchText: (id, callback) => onSnapshot(at('texts', id), (snapshot) => callback(snapshot.data() ?? null), onError),

    // increment() lets two devices, or an offline one, add to the same day.
    addProgress: (key, { seconds, words, longestStretch, previousLongest, goals, documentId, projectId }) =>
      setDoc(
        at('days', key),
        {
          seconds: increment(seconds),
          words: increment(words),
          documents: { [documentId]: { seconds: increment(seconds), words: increment(words), projectId } },
          ...(longestStretch > previousLongest ? { longestStretch } : {}),
          ...goals,
        },
        { merge: true },
      ),
    addToProject: (key, projectId, { seconds, words }) =>
      setDoc(at('days', key), { projects: { [projectId]: { seconds: increment(seconds), words: increment(words) } } }, { merge: true }),
    saveGoals: (key, goals) => {
      const batch = writeBatch(db);
      batch.set(at('days', key), goals, { merge: true });
      batch.set(at('settings', 'main'), goals, { merge: true });
      return batch.commit();
    },
    saveSettings: (settings) => setDoc(at('settings', 'main'), settings, { merge: true }),
    saveDocument: (id, { title, body, words, rev, isNew, fields }) => {
      const now = Date.now();
      const batch = writeBatch(db);
      batch.set(
        at('documents', id),
        { title, words, updatedAt: now, ...(isNew ? { createdAt: now, trashed: false, ...fields } : {}) },
        { merge: true },
      );
      batch.set(at('texts', id), { body, rev });
      return batch.commit();
    },
    // changes: { [document id]: fields }
    updateDocuments: (changes) => {
      const batch = writeBatch(db);
      for (const [id, fields] of Object.entries(changes)) batch.set(at('documents', id), fields, { merge: true });
      return batch.commit();
    },
    saveProject: (id, project) => setDoc(at('projects', id), project, { merge: true }),
    deleteProject: (id) => deleteDoc(at('projects', id)),
    deleteDocument: (id) => {
      const batch = writeBatch(db);
      batch.delete(at('documents', id));
      batch.delete(at('texts', id));
      return batch.commit();
    },
  };
}
