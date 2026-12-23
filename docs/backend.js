import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  getAuth, connectAuthEmulator, setPersistence, browserLocalPersistence,
  onAuthStateChanged, signInWithEmailAndPassword, signOut,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import {
  getDatabase, connectDatabaseEmulator, ref, get, set, update, onValue,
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
    releasedEvents: async () => {
      const positions = await Promise.allSettled(['01', '02', '03'].map(async (slot) => {
        const snapshot = await get(ref(db, `eventDiscoveries/${slot}`));
        return snapshot.val();
      }));
      return positions.filter((result) => result.status === 'fulfilled' && result.value?.eventId)
        .map((result) => result.value).reduce((events, item) => ({ ...events, [item.eventId]: item }), {});
    },
    write: (path, value) => set(ref(db, path), value),
    publish: (updates) => update(ref(db), updates),
    subscribe: (path, callback) => onValue(ref(db, path), (snapshot) => callback(snapshot.val())),
  };
}
