// IndexedDB wrapper for WellMemory.
// Single store `records` keyed by an auto-incremented id.
// Indexed by: url, source, type, capturedAt.

const DB_NAME = 'wellmemory';
const DB_VERSION = 1;
const STORE = 'records';

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        const store = db.createObjectStore(STORE, {
          keyPath: 'id',
          autoIncrement: true,
        });
        store.createIndex('url', 'url', { unique: false });
        store.createIndex('source', 'source', { unique: false });
        store.createIndex('type', 'type', { unique: false });
        store.createIndex('capturedAt', 'capturedAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx(db, mode) {
  return db.transaction(STORE, mode).objectStore(STORE);
}

export async function addRecord(record) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const store = tx(db, 'readwrite');
    const payload = {
      ...record,
      capturedAt: record.capturedAt || Date.now(),
    };
    const req = store.add(payload);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function updateRecord(id, patch) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const store = tx(db, 'readwrite');
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const cur = getReq.result;
      if (!cur) return reject(new Error('Record not found'));
      const next = { ...cur, ...patch, id: cur.id };
      const putReq = store.put(next);
      putReq.onsuccess = () => resolve(next);
      putReq.onerror = () => reject(putReq.error);
    };
    getReq.onerror = () => reject(getReq.error);
  });
}

export async function deleteRecord(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const store = tx(db, 'readwrite');
    const req = store.delete(id);
    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(req.error);
  });
}

export async function getRecord(id) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const store = tx(db, 'readonly');
    const req = store.get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listRecords({ limit = 100, offset = 0, source, type, q } = {}) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const store = tx(db, 'readonly');
    const idx = store.index('capturedAt');
    const results = [];
    let skipped = 0;
    const cursorReq = idx.openCursor(null, 'prev');
    const needle = (q || '').trim().toLowerCase();
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor) return resolve(results);
      const r = cursor.value;
      const okSource = !source || r.source === source;
      const okType = !type || r.type === type;
      const okQ =
        !needle ||
        (r.title || '').toLowerCase().includes(needle) ||
        (r.url || '').toLowerCase().includes(needle) ||
        (typeof r.content === 'string' && r.content.toLowerCase().includes(needle));
      if (okSource && okType && okQ) {
        if (skipped < offset) {
          skipped += 1;
        } else if (results.length < limit) {
          results.push(r);
        } else {
          return resolve(results);
        }
      }
      cursor.continue();
    };
    cursorReq.onerror = () => reject(cursorReq.error);
  });
}

export async function countRecords() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const store = tx(db, 'readonly');
    const req = store.count();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function clearAll() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const store = tx(db, 'readwrite');
    const req = store.clear();
    req.onsuccess = () => resolve(true);
    req.onerror = () => reject(req.error);
  });
}

export async function findByUrl(url) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const store = tx(db, 'readonly');
    const idx = store.index('url');
    const req = idx.getAll(url);
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}
