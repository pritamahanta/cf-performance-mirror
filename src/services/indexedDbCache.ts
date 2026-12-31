const STORAGE_TIMEOUT = 750;

/* IndexedDB is optional: blocked/private/quota/stalled storage must never
 * block filtering. The timeout also closes a database that opens late. */
export function databaseOperation<T>(dbName: string, storeName: string, mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    let finished = false;
    let db: IDBDatabase | undefined;
    let tx: IDBTransaction | undefined;
    const finish = (error?: unknown, value?: T) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      db?.close();
      if (error !== undefined) reject(error);
      else resolve(value as T);
    };
    const timer = setTimeout(() => {
      try { tx?.abort(); } catch { /* transaction may already have completed */ }
      finish(new Error('IndexedDB cache unavailable'));
    }, STORAGE_TIMEOUT);
    try {
      const request = globalThis.indexedDB.open(dbName, 1);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(storeName)) database.createObjectStore(storeName);
      };
      request.onblocked = () => finish(new Error('IndexedDB cache blocked'));
      request.onerror = () => finish(request.error ?? new Error('IndexedDB cache failed'));
      request.onsuccess = () => {
        db = request.result;
        if (finished) { db.close(); return; }
        try {
          tx = db.transaction(storeName, mode);
          const result = operation(tx.objectStore(storeName));
          tx.oncomplete = () => finish(undefined, result.result);
          tx.onerror = () => finish(tx?.error ?? new Error('IndexedDB cache failed'));
          tx.onabort = () => finish(tx?.error ?? new Error('IndexedDB cache aborted'));
        } catch (error) { finish(error); }
      };
    } catch (error) { finish(error); }
  });
}
