// IndexedDB: the trip library (photos and music stored as blobs) and a cache
// of traced routes. Every call resolves; failures surface as null/false so the
// app keeps working with storage blocked.
let dbp = null;
function open() {
  return (dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('triptrail', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('trips', { keyPath: 'id' });
      r.result.createObjectStore('routes');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = r.onblocked = () => rej(r.error || new Error('blocked'));
  }).catch(e => { dbp = null; throw e; }));
}
async function run(store, mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const tx = db.transaction(store, mode), req = fn(tx.objectStore(store));
    tx.oncomplete = () => res(req.result);
    tx.onerror = tx.onabort = () => rej(tx.error);
  });
}
const soft = (p, miss) => p.catch(e => { console.warn('storage:', e?.message || e); return miss; });

export const putTrip = rec => soft(run('trips', 'readwrite', s => s.put(rec)).then(() => true), false);
export const getTrip = id => soft(run('trips', 'readonly', s => s.get(id)), null);
export const allTrips = () => soft(run('trips', 'readonly', s => s.getAll()), []);
export const deleteTrip = id => soft(run('trips', 'readwrite', s => s.delete(id)), null);
export const getRoute = key => soft(run('routes', 'readonly', s => s.get(key)), null);
export const putRoute = (key, val) => soft(run('routes', 'readwrite', s => s.put(val, key)), null);
