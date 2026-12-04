// Persistent storage (IndexedDB): library files, settings, imported data, test results.
const DB_NAME = 'robot-lab';
const STORES = ['files', 'kv', 'data', 'symbols', 'results'];
let dbp = null;

function db() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB_NAME, 1);
    r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    const r = fn(s);
    if (r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('aborted'));
  });
}
export const idb = {
  get: (store, key) => tx(store, 'readonly', (s) => s.get(key)),
  put: (store, key, val) => tx(store, 'readwrite', (s) => s.put(val, key)),
  del: (store, key) => tx(store, 'readwrite', (s) => s.delete(key)),
  keys: (store) => tx(store, 'readonly', (s) => s.getAllKeys()),
  all: (store) => tx(store, 'readonly', (s) => s.getAll()),
};

export const kv = {
  get: async (k, d) => { try { const v = await idb.get('kv', k); return v === undefined ? d : v; } catch (e) { return d; } },
  set: (k, v) => idb.put('kv', k, v).catch(() => {}),
};

let uid = Date.now();
export const files = {
  all: async () => ((await idb.all('files').catch(() => [])) || []),
  get: (id) => idb.get('files', id),
  put: (f) => { f.updated = Date.now(); if (!f.created) f.created = f.updated; return idb.put('files', f.id, f); },
  del: (id) => idb.del('files', id),
  newId: () => 'f' + (++uid).toString(36),
};

export const results = {
  list: async () => {
    const keys = await idb.keys('results').catch(() => []);
    return keys;
  },
  get: (id) => idb.get('results', id),
  put: (r) => idb.put('results', r.id, r),
  del: (id) => idb.del('results', id),
};

export async function gunzip(u8) {
  if (u8[0] !== 0x1f || u8[1] !== 0x8b) return u8;
  const ds = new DecompressionStream('gzip');
  const out = await new Response(new Blob([u8]).stream().pipeThrough(ds)).arrayBuffer();
  return new Uint8Array(out);
}
export async function gzip(u8) {
  if (typeof CompressionStream === 'undefined') return u8;
  const cs = new CompressionStream('gzip');
  const out = await new Response(new Blob([u8]).stream().pipeThrough(cs)).arrayBuffer();
  return new Uint8Array(out);
}
