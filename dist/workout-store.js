const legacyStorageKey = 'rep-journal-v1';

export async function connectWorkoutStore(app, uid, onChange, onStatus) {
  const { collection, doc, getDocsFromServer, getFirestore, onSnapshot, runTransaction } =
    await import('https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js');
  const db = getFirestore(app);
  const workouts = collection(db, 'journals', uid, 'workouts');
  const records = new Map();

  function apply(snapshots) {
    const changed = new Set();
    for (const snapshot of snapshots) {
      const record = snapshot.data();
      if (record.revision <= (records.get(snapshot.id)?.revision ?? 0)) continue;
      records.set(snapshot.id, record);
      changed.add(snapshot.id);
    }
    if (changed.size) {
      const sessions = Object.fromEntries(
        [...records].filter(([, record]) => record.session).map(([key, record]) => [key, record.session])
      );
      onChange(sessions, changed);
    }
  }

  async function importLegacyWorkouts() {
    const marker = `rep-journal-firestore-v1:${uid}`;
    let sessions;
    try {
      if (localStorage.getItem(marker)) return;
      sessions = JSON.parse(localStorage.getItem(legacyStorageKey))?.sessions;
    } catch {
      onStatus('Could not read workouts previously saved in this browser.');
      return;
    }
    if (!sessions) return;

    for (const [key, session] of Object.entries(sessions)) {
      const ref = doc(workouts, key);
      await runTransaction(db, async transaction => {
        const existing = await transaction.get(ref);
        if (!existing.exists()) transaction.set(ref, {revision: 1, session});
      });
    }

    try {
      localStorage.setItem(marker, 'imported');
    } catch {
      // A later import will skip records that already exist in Firestore.
    }
  }

  await importLegacyWorkouts();
  apply((await getDocsFromServer(workouts)).docs);
  const stop = onSnapshot(workouts, {includeMetadataChanges: true}, snapshot => {
    if (snapshot.metadata.fromCache) {
      onStatus('Offline. Reconnect to save workout changes.');
      return;
    }
    apply(snapshot.docs);
    onStatus('');
  }, () => onStatus('Cloud sync stopped. Reload the page to reconnect.'));

  return {
    stop,
    async save(key, session) {
      const expectedRevision = records.get(key)?.revision ?? 0;
      const ref = doc(workouts, key);
      const result = await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(ref);
        const revision = snapshot.data()?.revision ?? 0;
        if (revision !== expectedRevision) return {conflict: snapshot};
        const next = {revision: revision + 1, session};
        transaction.set(ref, next);
        return {record: next};
      });
      if (result.conflict) {
        if (result.conflict.exists()) apply([result.conflict]);
        return false;
      }
      apply([{id: key, data: () => result.record}]);
      return true;
    }
  };
}
