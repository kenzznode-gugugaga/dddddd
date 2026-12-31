// IndexedDB persistence: game saves + offline user accounts.
const DB_NAME = 'meridian-city';
const DB_VERSION = 1;

let _dbPromise = null;

function openDB() {
  if (_dbPromise) return _dbPromise;
  _dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('saves')) db.createObjectStore('saves', { keyPath: 'slot' });
      if (!db.objectStoreNames.contains('users')) db.createObjectStore('users', { keyPath: 'username' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return _dbPromise;
}

function tx(store, mode, fn) {
  return openDB().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    const req = fn(s);
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

/* ---------------- game saves ---------------- */
export const SAVE_SLOTS = ['autosave', 'slot1', 'slot2', 'slot3'];

export function saveGame(slot, data) {
  const record = { slot, updated: Date.now(), data };
  return tx('saves', 'readwrite', (s) => s.put(record)).then(() => record);
}

export function loadGame(slot) {
  return tx('saves', 'readonly', (s) => s.get(slot)).then((r) => (r ? r.data : null));
}

export async function saveMeta(slot) {
  const r = await tx('saves', 'readonly', (s) => s.get(slot));
  return r ? { slot: r.slot, updated: r.updated } : null;
}

export async function listSaves() {
  const keys = await tx('saves', 'readonly', (s) => s.getAllKeys());
  const out = [];
  for (const k of keys) {
    const meta = await saveMeta(k);
    if (meta) out.push(meta);
  }
  return out.sort((a, b) => b.updated - a.updated);
}

export function deleteSave(slot) {
  return tx('saves', 'readwrite', (s) => s.delete(slot));
}

/* ---------------- offline accounts ---------------- */
export function getUser(username) {
  return tx('users', 'readonly', (s) => s.get(username));
}

export function putUser(user) {
  return tx('users', 'readwrite', (s) => s.put(user));
}

export async function hashPassword(password) {
  const enc = new TextEncoder().encode('meridian::' + password);
  if (crypto && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', enc);
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback (non-secure contexts): simple FNV-1a chain; accounts are local-only anyway.
  let h = 0x811c9dc5;
  for (let i = 0; i < enc.length; i++) { h ^= enc[i]; h = Math.imul(h, 0x01000193); }
  return 'fnv' + (h >>> 0).toString(16);
}
