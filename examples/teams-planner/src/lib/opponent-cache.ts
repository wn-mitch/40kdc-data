/**
 * Device-local cache for the loaded event's full opponents (list text included,
 * ~1 MB per 32-team event). It lives in IndexedDB rather than localStorage:
 * localStorage caps at ~5 MB per origin on iPad Safari and fails writes once the
 * plan, matrix and an event or two share it, which silently lost the event on
 * reload. A failure here only means the lists must be reloaded, never data loss.
 */
import { loadOpponents, type OpponentData } from "../../../_shared/opponents";

const DB_NAME = "teams-planner";
const STORE = "opponents";
const KEY = "current";
/** Where builds before the IndexedDB move kept the event; migrated on first read. */
const LEGACY_KEY = "teams-planner.opponents.v1";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(STORE, mode);
        const req = op(tx.objectStore(STORE));
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onerror = tx.onabort = () => {
          db.close();
          reject(tx.error);
        };
      }),
  );
}

/** The cached event, migrating a legacy localStorage copy forward. */
export async function readCachedOpponents(): Promise<OpponentData | null> {
  try {
    const stored = await run("readonly", (s) => s.get(KEY));
    if (stored) return loadOpponents(stored);
  } catch {
    /* IndexedDB unavailable (private mode) — fall through to the legacy copy */
  }
  try {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (!raw) return null;
    const data = loadOpponents(JSON.parse(raw));
    if (data && (await writeCachedOpponents(data))) localStorage.removeItem(LEGACY_KEY);
    return data;
  } catch {
    return null;
  }
}

/** Store the event; resolves false when the device refused it. */
export async function writeCachedOpponents(data: OpponentData): Promise<boolean> {
  try {
    await run("readwrite", (s) => s.put(data, KEY));
    return true;
  } catch {
    return false;
  }
}
