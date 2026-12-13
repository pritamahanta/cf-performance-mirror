import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { createProblemArchiveLoader, type SharedArchiveStore } from '../src/services/problemArchiveCache';
import type { ArchiveProblem } from '../src/domain/problemset';

const problems: ArchiveProblem[] = [{ contestId: 123, index: 'A', name: 'Example', tags: ['math'], rating: 800, solvedCount: 101 }];
const ttl = 15 * 60_000;
function sharedStore() {
  let entry: unknown;
  const store: SharedArchiveStore = { async read() { return entry; }, async write(value) { entry = structuredClone(value); } };
  return { store, set(value: unknown) { entry = value; }, get: () => entry };
}
function lockQueue() {
  let queue: Promise<unknown> = Promise.resolve();
  return <T>(_key: string, work: () => Promise<T>) => {
    const result = queue.then(work);
    queue = result.catch(() => {});
    return result;
  };
}

test('archive cache coalesces concurrent loads and reuses the shared result across tabs until TTL', async () => {
  const { store } = sharedStore();
  const lock = lockQueue();
  const first = createProblemArchiveLoader(store, lock);
  const second = createProblemArchiveLoader(store, lock);
  const third = createProblemArchiveLoader(store, lock);
  let requests = 0;
  const fetch = async () => { requests++; return problems; };
  const a = first(fetch, undefined, 1000);
  assert.equal(first(fetch, undefined, 1000), a);
  const result = await Promise.all([a, second(fetch, undefined, 1000)]);
  assert.deepEqual(result, [problems, problems]);
  assert.equal(requests, 1);
  assert.deepEqual(await third(fetch, undefined, 1000 + ttl - 1), problems);
  assert.equal(requests, 1);
  await third(fetch, undefined, 1000 + ttl);
  assert.equal(requests, 2);
});

test('legacy session cache is promoted without extending its expiry', async () => {
  const { window } = new JSDOM('', { url: 'https://codeforces.com' });
  const { store, get } = sharedStore();
  const load = createProblemArchiveLoader(store, lockQueue());
  try {
    window.sessionStorage.setItem('cfpm:problemset:archive:v1', JSON.stringify({ savedAt: 1000, problems }));
    let calls = 0;
    const fetch = async () => { calls++; return problems; };
    assert.deepEqual(await load(fetch, window.sessionStorage, 2000), problems);
    assert.equal(calls, 0);
    assert.equal((get() as { savedAt: number }).savedAt, 1000);
    await load(fetch, window.sessionStorage, 1000 + ttl);
    assert.equal(calls, 1);
  } finally { window.close(); }
});

test('blocked IndexedDB falls back to per-tab storage and errors remain retryable', async () => {
  const { window } = new JSDOM('', { url: 'https://codeforces.com' });
  const broken: SharedArchiveStore = {
    async read() { throw Error('blocked'); },
    async write() { throw Error('quota'); },
  };
  const load = createProblemArchiveLoader(broken, lockQueue());
  try {
    let calls = 0;
    const fetch = async () => {
      if (++calls === 1) throw Error('network');
      return problems;
    };
    await assert.rejects(load(fetch, window.sessionStorage, 1000), /network/);
    assert.deepEqual(await load(fetch, window.sessionStorage, 1000), problems);
    const another = createProblemArchiveLoader(broken, lockQueue());
    assert.deepEqual(await another(fetch, window.sessionStorage, 2000), problems);
    assert.equal(calls, 2);
  } finally { window.close(); }
});

test('malformed and future-dated shared records are ignored; a lock failure safely falls back', async () => {
  const { store, set } = sharedStore();
  let calls = 0;
  const fetch = async () => { calls++; return problems; };
  for (const value of [{ savedAt: 1000, problems: [null] }, { savedAt: 1000, problems: [{ ...problems[0], tags: [null] }] }, { savedAt: 2000, problems }]) {
    set(value);
    const load = createProblemArchiveLoader(store, async () => { throw Error('lock unavailable'); });
    assert.deepEqual(await load(fetch, undefined, 1000), problems);
  }
  assert.equal(calls, 3);
});

test('default IndexedDB adapter writes one public record and reads it from a new loader', async () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  const records = new Map<string, unknown>();
  let created = false;
  let opens = 0;
  // Model the asynchronous IDB open/upgrade/request/commit sequence; no
  // browser IndexedDB binary is needed for this test.
  const factory = {
    open() {
      opens++;
      const request: any = {};
      const db = {
        objectStoreNames: { contains: () => created },
        createObjectStore() { created = true; },
        close() {},
        transaction() {
          const transaction: any = {
            objectStore: () => ({
              get(key: string) {
                const read = { result: structuredClone(records.get(key)) };
                queueMicrotask(() => transaction.oncomplete?.());
                return read;
              },
              put(value: unknown, key: string) {
                records.set(key, structuredClone(value));
                queueMicrotask(() => transaction.oncomplete?.());
                return { result: key };
              },
            }),
          };
          return transaction;
        },
      };
      queueMicrotask(() => {
        request.result = db;
        if (!created) request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  };
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, value: factory });
  try {
    let calls = 0;
    const fetch = async () => { calls++; return problems; };
    await createProblemArchiveLoader()(fetch, undefined, 1000);
    assert.equal(records.size, 1);
    assert.deepEqual(await createProblemArchiveLoader()(fetch, undefined, 2000), problems);
    assert.equal(calls, 1);
    assert.equal(opens, 3);
  } finally {
    if (before) Object.defineProperty(globalThis, 'indexedDB', before);
    else Reflect.deleteProperty(globalThis, 'indexedDB');
  }
});
