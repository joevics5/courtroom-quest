/**
 * A random id for this browser, used to give a guest only one free game even if they sign out, or their guest
 * account is recreated. It is kept in three places (localStorage, a cookie, IndexedDB) and any copy that goes
 * missing is rewritten from one that survives, so clearing one of them does not reset it.
 *
 * It is not a fingerprint: it is just a random UUID this site made up. Clearing ALL site data, a private window or
 * another browser gives a new one. That gap is accepted (closing it needs a CAPTCHA or IP check outside the browser).
 */

const KEY = 'cq_device';
const COOKIE_SECONDS = 400 * 24 * 60 * 60; // the longest a browser will keep a cookie
const IDB_NAME = 'cq-device';
const IDB_STORE = 'kv';
const IDB_TIMEOUT_MS = 800;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isDeviceId = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v);

function newId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch { /* fall through */ }
  // very old browsers
  const b = new Uint8Array(16);
  (typeof crypto !== 'undefined' ? crypto : { getRandomValues: (a: Uint8Array) => a.map(() => Math.floor(Math.random() * 256)) }).getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function readLocal(): string | null {
  try {
    const v = window.localStorage.getItem(KEY);
    return isDeviceId(v) ? v.toLowerCase() : null;
  } catch {
    return null;
  }
}
function writeLocal(id: string): void {
  try { window.localStorage.setItem(KEY, id); } catch { /* blocked */ }
}

function readCookie(): string | null {
  try {
    const m = document.cookie.match(new RegExp(`(?:^|; )${KEY}=([^;]*)`));
    return m && isDeviceId(m[1]) ? m[1].toLowerCase() : null;
  } catch {
    return null;
  }
}
function writeCookie(id: string): void {
  try {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${KEY}=${id}; max-age=${COOKIE_SECONDS}; path=/; SameSite=Lax${secure}`;
  } catch { /* blocked */ }
}

function openDb(): Promise<IDBDatabase | null> {
  return new Promise(resolve => {
    try {
      if (typeof indexedDB === 'undefined') return resolve(null);
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => { req.result.createObjectStore(IDB_STORE); };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readIdb(): Promise<string | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise(resolve => {
    try {
      const req = db.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(KEY);
      req.onsuccess = () => { db.close(); resolve(isDeviceId(req.result) ? String(req.result).toLowerCase() : null); };
      req.onerror = () => { db.close(); resolve(null); };
    } catch {
      resolve(null);
    }
  });
}
async function writeIdb(id: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  await new Promise<void>(resolve => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(id, KEY);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); resolve(); };
      tx.onabort = () => { db.close(); resolve(); };
    } catch {
      resolve();
    }
  });
}

const withTimeout = <T,>(p: Promise<T>, fallback: T): Promise<T> =>
  Promise.race([p, new Promise<T>(resolve => setTimeout(() => resolve(fallback), IDB_TIMEOUT_MS))]);

let pending: Promise<string> | null = null;

/** The device id: found in any of the three places, or made once and written to all three. Never rejects. */
export function getDeviceId(): Promise<string> {
  if (!pending) {
    pending = (async () => {
      const local = readLocal();
      const cookie = readCookie();
      const idb = await withTimeout(readIdb(), null);
      const id = local ?? cookie ?? idb ?? newId();
      if (local !== id) writeLocal(id);
      if (cookie !== id) writeCookie(id);
      if (idb !== id) await withTimeout(writeIdb(id), undefined);
      return id;
    })().catch(() => newId());
  }
  return pending;
}

/** Test helper: forget the cached promise. */
export function resetDeviceIdCache(): void {
  pending = null;
}
