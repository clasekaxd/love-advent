import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  getAuth, connectAuthEmulator, setPersistence, browserLocalPersistence,
  onAuthStateChanged, signInWithEmailAndPassword, signOut,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getDatabase, connectDatabaseEmulator, ref, get, set, update, onValue, query, orderByChild, endAt, limitToFirst,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';

export async function connect(config, emulator) {
  const app = initializeApp(config);
  const auth = getAuth(app);
  const db = getDatabase(app);
  if (emulator) {
    connectAuthEmulator(auth, emulator.auth, { disableWarnings: true });
    connectDatabaseEmulator(db, emulator.host, emulator.port);
  }
  await setPersistence(auth, browserLocalPersistence);
  return {
    onSession: (callback) => onAuthStateChanged(auth, callback),
    login: (email, password) => signInWithEmailAndPassword(auth, email, password),
    logout: () => signOut(auth),
    read: async (path) => (await get(ref(db, path))).val(),
    releasedEvents: async (cutoff) => (await get(query(ref(db, 'eventIndex'), orderByChild('releaseAt'), endAt(cutoff), limitToFirst(3)))).val(),
    write: (path, value) => set(ref(db, path), value),
    publish: (updates) => update(ref(db), updates),
    subscribe: (path, callback) => onValue(ref(db, path), (snapshot) => callback(snapshot.val())),
  };
}
