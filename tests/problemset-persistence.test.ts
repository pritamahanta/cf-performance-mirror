import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { ProblemsetEnhancements } from '../src/components/ProblemsetEnhancements';
import { DEFAULT_PERSONAL_FILTERS, readProblemsetPreferences, saveProblemsetPreferences } from '../src/services/problemsetPreferences';
import { readProblemsetSnapshot, saveProblemsetSnapshot, SNAPSHOT_MAX_AGE } from '../src/services/problemsetSnapshotCache';

function indexedDBFixture() {
  const databases = new Map<string, Map<string, unknown>>();
  return {
    databases,
    open(name: string) {
      const exists = databases.has(name);
      if (!exists) databases.set(name, new Map());
      const records = databases.get(name)!;
      const request: any = {};
      queueMicrotask(() => {
        request.result = {
          objectStoreNames: { contains: () => exists },
          createObjectStore() {}, close() {},
          transaction() {
            const tx: any = { objectStore: () => ({
              get(key: string) {
                const result = { result: structuredClone(records.get(key)) };
                queueMicrotask(() => tx.oncomplete?.());
                return result;
              },
              put(value: unknown, key: string) {
                records.set(key, structuredClone(value));
                queueMicrotask(() => tx.oncomplete?.());
                return { result: key };
              },
            }) };
            return tx;
          },
        };
        if (!exists) request.onupgradeneeded?.();
        request.onsuccess?.();
      });
      return request;
    },
  };
}

function fixture() {
  const dom = new JSDOM(`<div id="host"></div><table class="problems"><tr><th>ID</th><th>Name</th><th>Rating</th><th>Solved</th></tr>
  <tr id="native"><td class="id"><a href="/problemset/problem/100/A">100A</a></td><td><a href="/problemset/problem/100/A">Native A</a></td><td><span class="ProblemRating">1000</span></td><td><a href="/problemset/status/100/problem/A">1</a></td></tr></table>`,
  { url: 'https://codeforces.com/problemset', pretendToBeVisual: true });
  const w = dom.window;
  const previous = new Map<string, PropertyDescriptor | undefined>();
  function setGlobal(key: string, value: unknown) {
    if (!previous.has(key)) previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  for (const key of ['window', 'document', 'location', 'localStorage', 'sessionStorage', 'MutationObserver'] as const) setGlobal(key, key === 'window' ? w : w[key]);
  setGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const idb = indexedDBFixture();
  setGlobal('indexedDB', idb);
  return { w, idb, setGlobal, close() {
    w.close();
    for (const [key, desc] of previous) {
      if (desc) Object.defineProperty(globalThis, key, desc);
      else Reflect.deleteProperty(globalThis, key);
    }
  } };
}

const key = 'cfpm:problemset:filters:example';
const a = { contestId: 100, index: 'A', name: 'Native A', tags: ['dp'], rating: 1000, solvedCount: 5 };
const b = { contestId: 200, index: 'B', name: 'Saved B', tags: ['dp'], rating: 1200, solvedCount: 5 };
const contests = [100, 200].map(id => ({ id, name: 'Round (Div. 2)', startTimeSeconds: 100, durationSeconds: 100 }));
const submission = (problem: typeof a, id: number) => ({ id, problem, contestId: problem.contestId, creationTimeSeconds: 150, verdict: 'WRONG_ANSWER', author: { participantType: 'CONTESTANT' } });

test('preferences persist across tabs, migrate the old key, isolate accounts and handle malformed values', () => {
  const f = fixture();
  try {
    f.w.sessionStorage.setItem(key, JSON.stringify({ enabled: true, filters: { status: 'pending', sort: 'rating-desc', exclude: ['dp'], positions: 12, hideRating: 'yes', source:'rated', months:'1' } }));
    const migrated = readProblemsetPreferences('Example');
    assert.equal(migrated.filters.status, 'attempted-unsolved');
    assert.equal(migrated.filters.statusScope, 'contest');
    assert.equal(migrated.filters.ratingOrder, 'desc');
    assert.equal(migrated.filters.releaseOrder, 'off');
    assert.equal('source' in migrated.filters, false);
    assert.equal('months' in migrated.filters, false);
    assert.equal(migrated.filters.positions, '');
    assert.equal(migrated.filters.hideRating, false);
    assert.equal(migrated.filters.hidePositions, false);
    assert.deepEqual(migrated.filters.include, []);
    assert.ok(f.w.localStorage.getItem(key));
    f.w.sessionStorage.clear();
    assert.deepEqual(readProblemsetPreferences('EXAMPLE'), migrated);
    assert.equal(readProblemsetPreferences('Other').enabled, false);
    assert.equal(readProblemsetPreferences(null).enabled, false);
    for (const releaseOrder of ['asc','desc'] as const) {
      saveProblemsetPreferences('example', true, { ...DEFAULT_PERSONAL_FILTERS, releaseOrder });
      assert.equal(readProblemsetPreferences('EXAMPLE').filters.releaseOrder, releaseOrder);
    }
    f.w.localStorage.setItem(key, JSON.stringify({ enabled:true, filters:{releaseOrder:'invalid'} }));
    assert.equal(readProblemsetPreferences('Example').filters.releaseOrder, 'off');
    // Legacy durable preferences must not leave an invisible restriction.
    f.w.localStorage.setItem(key, JSON.stringify({enabled:true,filters:{source:'unrated',months:'1',releaseOrder:'desc',hidePositions:true}}));
    const updated = readProblemsetPreferences('example');
    assert.deepEqual(updated.filters, {...DEFAULT_PERSONAL_FILTERS,releaseOrder:'desc',hidePositions:true});
    saveProblemsetPreferences('example', true, updated.filters);
    const stored = JSON.parse(f.w.localStorage.getItem(key)!);
    assert.equal('source' in stored.filters,false);
    assert.equal('months' in stored.filters,false);
    saveProblemsetPreferences('example', true, DEFAULT_PERSONAL_FILTERS);
    assert.deepEqual(readProblemsetPreferences('Example').filters, DEFAULT_PERSONAL_FILTERS);
    // An old tab cannot override newer durable settings on reopen.
    f.w.sessionStorage.setItem(key, JSON.stringify(migrated));
    assert.deepEqual(readProblemsetPreferences('Example').filters, DEFAULT_PERSONAL_FILTERS);
    f.w.localStorage.setItem(key, '{bad json');
    f.w.sessionStorage.clear();
    assert.equal(readProblemsetPreferences('Example').enabled, false);
  } finally { f.close(); }
});

test('snapshot is bounded to one account and locale, rejects stale or malformed data and tolerates blocked storage', async () => {
  const f = fixture();
  try {
    const snapshot = { savedAt: Date.now(), submissions: [submission(b, 1)], contests, archive: [a, b] };
    await saveProblemsetSnapshot('Example', snapshot);
    assert.equal((await readProblemsetSnapshot('example'))?.submissions[0].id, 1);
    assert.equal(await readProblemsetSnapshot('other'), null);
    f.w.document.documentElement.lang = 'ru';
    assert.equal(await readProblemsetSnapshot('example'), null);
    f.w.document.documentElement.lang = '';
    const records = f.idb.databases.get('cfpm-problemset-snapshot-v1')!;
    const entry = records.get('latest') as any;
    assert.equal('rated' in entry,false);
    // Accept previous-release cache records while dropping the now-unused IDs.
    records.set('latest', {...entry,rated:[100]});
    const oldSnapshot = await readProblemsetSnapshot('example');
    assert.ok(oldSnapshot);
    assert.equal('rated' in oldSnapshot,false);
    assert.equal(oldSnapshot.submissions[0].id,1);
    records.set('latest', { ...entry, savedAt: Date.now() - SNAPSHOT_MAX_AGE });
    assert.equal(await readProblemsetSnapshot('example'), null);
    records.set('latest', { ...entry, archive: [null] });
    assert.equal(await readProblemsetSnapshot('example'), null);
    await saveProblemsetSnapshot('other', snapshot);
    assert.equal(records.size, 1);
    assert.equal(await readProblemsetSnapshot('example'), null);
    f.setGlobal('indexedDB', undefined);
    assert.equal(await readProblemsetSnapshot('other'), null);
    await saveProblemsetSnapshot('other', snapshot);
  } finally { f.close(); }
});

test('restored filters show cached problems during a slow refresh and keep them on failure', async () => {
  const f = fixture();
  const { w } = f;
  const table = w.document.querySelector('table')!;
  const native = w.document.getElementById('native');
  const host = w.document.getElementById('host')!;
  let root = createRoot(host);
  let pending: (() => void) | undefined;
  let requests = 0;
  let fail = true;
  // One deferred history request; other API data are available immediately.
  f.setGlobal('fetch', async (url: string) => {
    let result: unknown;
    if (url.includes('/user.status')) {
      requests++;
      await new Promise<void>(resolve => { pending = resolve; });
      if (fail) return new Response(JSON.stringify({ status: 'FAILED', comment: 'unavailable' }));
      result = [submission(b, 1), submission(a, 2)];
    } else if (url.includes('/contest.list')) result = contests;
    else if (url.includes('/problemset.problems')) result = { problems: [a, b], problemStatistics: [] };
    else throw Error(url);
    return new Response(JSON.stringify({ status: 'OK', result }));
  });
  const waitFor = async (predicate: () => boolean, message: string) => {
    const deadline = Date.now() + 20_000;
    while (!predicate() && Date.now() < deadline) {
      await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    }
    assert.ok(predicate(), message + " | " + JSON.stringify({ requests, names: names(), title: trigger()?.title, table: table.innerHTML, host: host.innerHTML }));
  };
  const names = () => Array.from(table.rows).slice(1).map(row => row.cells[1]?.querySelector('a[href*="/problemset/problem/"]')?.textContent?.trim());
  const trigger = () => host.querySelector<HTMLButtonElement>('.cfpm-ps-trigger')!;
  const button = (label: string) => [...w.document.querySelectorAll<HTMLButtonElement>('#cfpm-ps-filter-panel button')].find(b => b.textContent === label)!;
  try {
    saveProblemsetPreferences('Example', true, { ...DEFAULT_PERSONAL_FILTERS, status: 'attempted', hideRating: true, hideSolvedCount: true, releaseOrder: 'asc' });
    await saveProblemsetSnapshot('Example', { savedAt: Date.now(), submissions: [submission(b, 1)], contests, archive: [a, b] });
    w.sessionStorage.clear();
    await act(async () => root.render(createElement(ProblemsetEnhancements, { table, handle: 'Example' })));
    await waitFor(() => names().includes('Saved B') && requests === 1, 'cached results appear before the refresh resolves');
    assert.deepEqual(names(), ['Saved B']);
    assert.equal(table.classList.contains('cfpm-ps-hide-rating'), true);
    assert.match(trigger().title, /Updating results/);
    await act(async () => trigger().click());
    assert.equal(w.document.querySelector<HTMLSelectElement>('#cfpm-ps-filter-panel select')?.value, 'attempted');
    assert.doesNotMatch(w.document.querySelector('#cfpm-ps-filter-panel')!.textContent!, /Showing saved results while updating|Updating results/);
    await act(async () => pending?.());
    await waitFor(() => Boolean(button('Retry refresh')), 'failed refresh exposes retry');
    assert.deepEqual(names(), ['Saved B']);
    assert.match(trigger().title, /Showing previous results/);
    assert.ok(table.classList.contains('cfpm-ps-hide-rating'));
    assert.ok(table.classList.contains('cfpm-ps-hide-solved-count'));
    fail = false;
    await act(async () => button('Retry refresh').click());
    await waitFor(() => requests === 2, 'retry should issue fresh history request');
    assert.deepEqual(names(), ['Saved B']);
    await act(async () => pending?.());
    await waitFor(() => names().includes('Native A') && names().includes('Saved B') && !trigger().title, 'fresh data replaces results without clearing filters');
    assert.equal(readProblemsetPreferences('Example').filters.status, 'attempted');
    assert.equal(readProblemsetPreferences('Example').filters.releaseOrder, 'asc');
    assert.deepEqual(names(), ['Native A', 'Saved B']);
    await act(async () => root.unmount());
    assert.equal(table.rows[1], native);
    assert.equal(table.classList.contains('cfpm-ps-hide-rating'), false);
    // Remount with unavailable cache: native rows remain until live data arrives.
    f.setGlobal('indexedDB', undefined);
    root = createRoot(host);
    await act(async () => root.render(createElement(ProblemsetEnhancements, { table, handle: 'Example' })));
    await waitFor(() => requests === 3, 'cold restore starts a request');
    assert.equal(table.rows[1], native);
    assert.match(trigger().title, /Restoring applied filters/);
    assert.ok(table.classList.contains('cfpm-ps-hide-rating'));
    assert.ok(table.classList.contains('cfpm-ps-hide-solved-count'));
    await act(async () => pending?.());
    await waitFor(() => names().includes('Saved B') && names().includes('Native A'), 'cold restore completes');
    assert.equal(table.classList.contains('cfpm-ps-hide-rating'), true);
    assert.deepEqual(names(), ['Native A', 'Saved B']);
    // A browser back/forward-cache return refreshes the same mounted list.
    await act(async () => w.dispatchEvent(new w.PageTransitionEvent('pageshow', { persisted: true })));
    await waitFor(() => requests === 4, 'browser back should refresh history');
    assert.ok(names().includes('Saved B'));
    await act(async () => trigger().click());
    const status = w.document.querySelector<HTMLSelectElement>('#cfpm-ps-filter-panel select')!;
    await act(async () => {
      status.value = 'attempted-unsolved';
      status.dispatchEvent(new w.Event('change', { bubbles: true }));
    });
    await act(async () => button('Apply').click());
    assert.equal(readProblemsetPreferences('example').filters.status, 'attempted-unsolved');
    await act(async () => pending?.());
    await waitFor(() => !trigger().title, 'back-navigation refresh completes');
    assert.ok(names().includes('Saved B'));
    assert.equal(readProblemsetPreferences('example').filters.status, 'attempted-unsolved', 'a refresh must not overwrite newer applied settings');
  } finally {
    pending?.();
    await act(async () => root.unmount());
    f.close();
  }
});


test('position-only preference restores immediately without personal history and resets cleanly', async () => {
  const f = fixture();
  const { w } = f;
  const table = w.document.querySelector('table')!;
  const host = w.document.getElementById('host')!;
  const native = table.rows[1];
  const id = native.cells[0].querySelector('a')!;
  const name = native.cells[1].querySelector('a')!;
  const style = w.document.createElement('style');
  style.id = 'cfpm-toggle-style-v2';
  // The reported live DOM had this style node but not the mask rule.
  style.textContent = '.cfpm-ps-hide-rating .ProblemRating { visibility: hidden; }';
  w.document.head.append(style);
  native.cells[0].className = 'id dark left';
  const getMask = () => w.document.getElementById('cfpm-problemset-position-mask');
  // Do not run the unrelated public idle warm-up.
  Object.defineProperty(w.document, 'visibilityState', { get: () => 'hidden' });
  let calls = 0;
  let releaseHistory!: () => void;
  const historyGate = new Promise<void>(resolve => { releaseHistory = resolve; });
  f.setGlobal('fetch', async (url: string) => {
    calls++;
    let result: unknown;
    if (url.includes('/user.status')) { await historyGate; result = []; }
    else if (url.includes('/contest.list')) result = contests;
    else if (url.includes('/problemset.problems')) result = { problems: [a,b], problemStatistics: [] };
    else throw Error(url);
    return new Response(JSON.stringify({ status:'OK', result }));
  });
  let root = createRoot(host);
  const mount = () => act(async () => root.render(createElement(ProblemsetEnhancements, { table, handle: 'Example' })));
  const verifyHidden = () => {
    assert.equal(table.rows[1], native);
    assert.equal(native.cells.length, 4);
    assert.ok(getMask());
    assert.equal(style.textContent?.includes('cfpm-ps-hide-positions'), false);
    assert.equal(w.getComputedStyle(id).visibility, 'visible');
    assert.equal(w.getComputedStyle(id).opacity || '1', '1');
    assert.equal(id.textContent?.trim(), '100A');
    const suffix = id.querySelector<HTMLElement>('.cfpm-ps-position-suffix')!;
    assert.equal(suffix.textContent, 'A');
    assert.equal(w.getComputedStyle(suffix).display, 'none');
    assert.equal(w.getComputedStyle(name).visibility, 'visible');
    assert.equal(name.getAttribute('href'), '/problemset/problem/100/A');
    assert.equal(host.querySelector('.cfpm-ps-count')?.textContent, '1');
  };
  try {
    saveProblemsetPreferences('example', true, { ...DEFAULT_PERSONAL_FILTERS, hidePositions: true });
    w.sessionStorage.clear();
    await mount();
    verifyHidden();
    // Overwriting the shared style must not affect the independent mask.
    style.textContent = 'a { color: blue; }';
    verifyHidden();
    await act(async () => root.unmount());
    assert.equal(getMask(), null);
    assert.equal(id.querySelector('.cfpm-ps-position-suffix'), null);
    assert.equal(id.textContent?.trim(), '100A');
    assert.equal(w.getComputedStyle(id).visibility, 'visible');
    assert.equal(readProblemsetPreferences('Example').filters.hidePositions, true);
    root = createRoot(host);
    // The first-column fallback also handles native markup without td.id.
    native.cells[0].classList.remove('id');
    await mount();
    verifyHidden();
    // A native/theme rule or alternate URL must not reveal the ID.
    id.setAttribute('href', '/contest/100/problem/A');
    id.style.setProperty('visibility', 'visible', 'important');
    assert.equal(w.getComputedStyle(id.querySelector<HTMLElement>('.cfpm-ps-position-suffix')!).display, 'none');
    assert.equal(w.getComputedStyle(name).opacity || '1', '1');
    await act(async () => w.dispatchEvent(new w.PageTransitionEvent('pageshow', { persisted: true })));
    assert.equal(calls, 0);
    assert.equal(host.querySelector('.cfpm-ps-quick-reset'), null);
    await act(async () => host.querySelector<HTMLButtonElement>('.cfpm-ps-trigger')!.click());
    const clear = [...w.document.querySelectorAll<HTMLButtonElement>('#cfpm-ps-filter-panel button')].find(b => b.textContent === 'Clear filters')!;
    assert.ok(clear, 'Clear must remain available even without loaded history');
    assert.equal(clear.disabled,false);
    await act(async () => clear.click());
    assert.equal(w.getComputedStyle(id).visibility, 'visible');
    assert.equal(w.getComputedStyle(id).opacity || '1', '1');
    assert.equal(readProblemsetPreferences('Example').filters.hidePositions, false);
    assert.equal(getMask(), null);
    assert.equal(id.querySelector('.cfpm-ps-position-suffix'), null);
    assert.equal(id.textContent?.trim(), '100A');
    assert.equal(host.querySelector('.cfpm-ps-quick-reset'), null);
    await act(async () => releaseHistory());
    const deadline = Date.now() + 20_000;
    while (!w.document.querySelector('.cfpm-ps-apply') && Date.now() < deadline) {
      await act(async () => { await new Promise(r => setTimeout(r,50)); });
    }
    assert.ok(w.document.querySelector('.cfpm-ps-apply'));
    assert.equal(readProblemsetPreferences('Example').filters.hidePositions,false);
    assert.equal(getMask(),null);
    assert.ok(calls > 0);
  } finally {
    releaseHistory();
    await act(async () => root.unmount());
    f.close();
  }
});


test('rating and solved-count masks restore independently without history and survive failed loading', async () => {
  const f = fixture();
  const { w } = f;
  const table = w.document.querySelector('table')!;
  const host = w.document.getElementById('host')!;
  const rating = table.querySelector<HTMLElement>('.ProblemRating')!;
  const solved = table.querySelector<HTMLElement>('a[href*="/problemset/status/"]')!;
  const style = w.document.createElement('style');
  style.textContent = '.cfpm-ps-hide-rating .ProblemRating { visibility: hidden; } .cfpm-ps-hide-solved-count td a[href*="/problemset/status/"] { visibility: hidden; }';
  w.document.head.append(style);
  Object.defineProperty(w.document, 'visibilityState', { get: () => 'hidden' });
  f.setGlobal('indexedDB', undefined);
  let historyCalls = 0;
  f.setGlobal('fetch', async (url: string) => {
    if (url.includes('/user.status')) {
      historyCalls++;
      return new Response(JSON.stringify({ status: 'FAILED', comment: 'unavailable' }));
    }
    const result = url.includes('/contest.list') ? contests : { problems: [a, b], problemStatistics: [] };
    return new Response(JSON.stringify({ status: 'OK', result }));
  });
  let root: ReturnType<typeof createRoot> | undefined;
  const verify = (hideRating: boolean, hideSolvedCount: boolean) => {
    assert.equal(w.getComputedStyle(rating).visibility, hideRating ? 'hidden' : 'visible');
    assert.equal(w.getComputedStyle(solved).visibility, hideSolvedCount ? 'hidden' : 'visible');
  };
  try {
    for (const [hideRating, hideSolvedCount] of [[true,false], [false,true], [true,true]]) {
      saveProblemsetPreferences('example', true, { ...DEFAULT_PERSONAL_FILTERS, hideRating, hideSolvedCount });
      root = createRoot(host);
      await act(async () => root!.render(createElement(ProblemsetEnhancements, { table, handle: 'Example' })));
      verify(hideRating, hideSolvedCount);
      await act(async () => w.dispatchEvent(new w.PageTransitionEvent('pageshow', { persisted: true })));
      assert.equal(historyCalls, 0);
      if (hideRating && hideSolvedCount) break;
      await act(async () => root!.unmount());
      root = undefined;
      verify(false,false);
    }
    await act(async () => host.querySelector<HTMLButtonElement>('.cfpm-ps-trigger')!.click());
    verify(true,true);
    const deadline = Date.now() + 20_000;
    while (!w.document.querySelector('#cfpm-ps-filter-panel [role="alert"]') && Date.now() < deadline) {
      await act(async () => { await new Promise(r => setTimeout(r,50)); });
    }
    assert.ok(w.document.querySelector('#cfpm-ps-filter-panel [role="alert"]'));
    assert.ok(historyCalls > 0);
    verify(true,true);
    const clear = [...w.document.querySelectorAll<HTMLButtonElement>('#cfpm-ps-filter-panel button')].find(b => b.textContent === 'Clear filters')!;
    await act(async () => clear.click());
    verify(false,false);
    assert.equal(readProblemsetPreferences('example').filters.hideRating,false);
    assert.equal(readProblemsetPreferences('example').filters.hideSolvedCount,false);
  } finally {
    if (root) await act(async () => root!.unmount());
    f.close();
  }
});
