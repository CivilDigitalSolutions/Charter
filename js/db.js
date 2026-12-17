// Tiny key/value wrapper around IndexedDB.
// IndexedDB is the browser's built-in local database. It is used instead of
// localStorage because localStorage is limited to ~5 MB and cannot hold
// file handles, while IndexedDB can hold attachments and the handle to your
// project file so the app can reopen it next time.

const DB_NAME = 'project-planner';
const STORE = 'kv';
let dbPromise;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function run(mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const req = fn(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req && req.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

export const kvGet = key => run('readonly', s => s.get(key));
export const kvSet = (key, value) => run('readwrite', s => s.put(value, key));
export const kvDel = key => run('readwrite', s => s.delete(key));
