import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { act, createElement, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createTheme } from '../src/domain/theme';
import { useTheme } from '../src/hooks/useTheme';
import { getThemeStore } from '../src/services/themeStore';

function fixture() {
  const dom = new JSDOM(`<!doctype html><style id="theme-css">
    .info { background: rgb(255, 255, 255); border: 1px solid rgb(185, 185, 185); font-family: Arial; }
  </style><div class="info"></div><div id="first"></div><div id="second"></div>`, {
    pretendToBeVisual: true,
  });
  const w = dom.window;
  const doc = w.document;
  const intervals = new Map<number, { callback: () => void; delay: number }>();
  const timeouts = new Map<number, { callback: () => void; delay: number }>();
  let nextId = 0;
  let observers = 0;
  let disconnects = 0;
  let hidden = false;
  Object.defineProperty(doc, 'hidden', { get: () => hidden });
  const OriginalObserver = w.MutationObserver;
  w.MutationObserver = class extends OriginalObserver {
    constructor(callback: MutationCallback) {
      super(callback);
      observers++;
    }
    disconnect() {
      disconnects++;
      super.disconnect();
    }
  };
  w.setInterval = ((callback: () => void, delay: number) => {
    intervals.set(++nextId, { callback, delay });
    return nextId;
  }) as typeof w.setInterval;
  w.clearInterval = (id?: number) => { if (id !== undefined) intervals.delete(id); };
  w.setTimeout = ((callback: () => void, delay: number) => {
    timeouts.set(++nextId, { callback, delay });
    return nextId;
  }) as typeof w.setTimeout;
  w.clearTimeout = (id?: number) => { if (id !== undefined) timeouts.delete(id); };
  const info = doc.querySelector<HTMLElement>('.info')!;

  return {
    w, doc, info, intervals, timeouts,
    observerCount: () => observers,
    disconnectCount: () => disconnects,
    visibility(value: boolean) {
      hidden = value;
      doc.dispatchEvent(new w.Event('visibilitychange'));
    },
    runTimeout(delay: number) {
      const entry = [...timeouts].find(([, value]) => value.delay === delay);
      assert.ok(entry, `missing timeout ${delay}`);
      timeouts.delete(entry[0]);
      entry[1].callback();
    },
    poll() { for (const { callback } of [...intervals.values()]) callback(); },
    close() { dom.window.close(); },
  };
}

test('shared theme store samples the native palette and uses one watcher for all subscribers', async () => {
  const f = fixture();
  const store = getThemeStore(f.doc);
  assert.equal(getThemeStore(f.doc), store);
  const initial = store.getSnapshot();
  assert.equal(store.getSnapshot(), initial);
  assert.deepEqual(initial, createTheme(f.doc));
  assert.equal(initial.isDark, false);
  assert.equal(initial.bg, 'rgb(255, 255, 255)');
  assert.equal(initial.border, 'rgb(185, 185, 185)');
  assert.equal(initial.fontFamily, 'Arial');
  let first = 0;
  let second = 0;
  let third = 0;
  const stop1 = store.subscribe(() => { first++; });
  const stop2 = store.subscribe(() => { second++; });
  let stop3: (() => void) | undefined;

  try {
    assert.equal(f.observerCount(), 1);
    assert.deepEqual([...f.intervals.values()].map(i => i.delay), [500]);
    assert.deepEqual([...f.timeouts.values()].map(t => t.delay).sort((a, b) => a - b), [100, 10000]);
    f.runTimeout(100);
    f.poll();
    assert.equal(store.getSnapshot(), initial);
    assert.deepEqual([first, second], [0, 0]);

    // DOM attributes change both widgets together, with no palette changes
    // beyond the existing theme detection rules.
    f.info.style.background = 'rgb(25, 25, 25)';
    f.info.style.borderColor = 'rgb(65, 65, 65)';
    await setImmediate();
    const dark = store.getSnapshot();
    assert.equal(dark.isDark, true);
    assert.equal(dark.bg, 'rgb(25, 25, 25)');
    assert.equal(dark.border, 'rgb(65, 65, 65)');
    assert.deepEqual(dark, createTheme(f.doc));
    assert.deepEqual([first, second], [1, 1]);

    f.runTimeout(10000);
    assert.deepEqual([...f.intervals.values()].map(i => i.delay), [5000]);
    f.visibility(true);
    assert.equal(f.intervals.size, 0);
    // A stylesheet-only change is caught when the tab resumes.
    f.doc.getElementById('theme-css')!.textContent = '.info { font-family: Georgia; }';
    f.visibility(false);
    assert.equal(store.getSnapshot().fontFamily, 'Georgia');
    assert.deepEqual([first, second], [2, 2]);
    assert.deepEqual([...f.intervals.values()].map(i => i.delay), [5000]);

    f.doc.getElementById('theme-css')!.textContent = '.info { font-family: Tahoma; }';
    f.poll();
    assert.equal(store.getSnapshot().fontFamily, 'Tahoma');
    f.doc.getElementById('theme-css')!.textContent = '.info { font-family: Verdana; }';
    f.w.dispatchEvent(new f.w.Event('focus'));
    assert.equal(store.getSnapshot().fontFamily, 'Verdana');

    stop1();
    assert.equal(f.disconnectCount(), 0);
    assert.equal(f.intervals.size, 1);
    const firstCount = first;
    f.doc.getElementById('theme-css')!.textContent = '.info { font-family: monospace; }';
    stop3 = store.subscribe(() => { third++; });
    assert.equal(store.getSnapshot().fontFamily, 'monospace');
    assert.equal(third, 1);
    assert.equal(first, firstCount);
    assert.equal(f.observerCount(), 1);
    stop2();
    assert.equal(f.intervals.size, 1);
    stop3();
    assert.equal(f.disconnectCount(), 1);
    assert.equal(f.intervals.size, 0);
    assert.equal(f.timeouts.size, 0);
    const secondCount = second;

    // No lingering focus/mutation/visibility callbacks after teardown.
    f.info.style.background = 'white';
    f.w.dispatchEvent(new f.w.Event('focus'));
    f.visibility(false);
    await setImmediate();
    assert.equal(second, secondCount);
    assert.equal(third, 1);
    assert.equal(f.intervals.size, 0);
    assert.equal(store.getSnapshot().isDark, false);

    const stop4 = store.subscribe(() => {});
    assert.equal(f.observerCount(), 2);
    assert.deepEqual([...f.intervals.values()].map(i => i.delay), [500]);
    stop4(); // Cancel the pending initial and settle callbacks as well.
    assert.equal(f.disconnectCount(), 2);
    assert.equal(f.intervals.size, 0);
    assert.equal(f.timeouts.size, 0);
  } finally {
    stop1();
    stop2();
    stop3?.();
    f.close();
  }
});

test('two independent React roots share a live theme across StrictMode and widget remounts', async () => {
  const f = fixture();
  const other = fixture();
  const old = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({
    window: f.w, document: f.doc, navigator: f.w.navigator,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    old.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const root1 = createRoot(f.doc.getElementById('first')!);
  const root2 = createRoot(f.doc.getElementById('second')!);
  let unmounted1 = false;
  const snapshots = new Map<string, ReturnType<typeof useTheme>>();
  function Widget({ name }: { name: string }) {
    const theme = useTheme();
    snapshots.set(name, theme);
    return createElement('span', null, theme.isDark ? 'dark' : 'light');
  }
  const render = (name: string) => createElement(StrictMode, null, createElement(Widget, { name }));
  try {
    await act(async () => {
      root1.render(render('first'));
      root2.render(render('second'));
    });
    assert.equal(snapshots.get('first'), snapshots.get('second'));
    assert.equal(f.intervals.size, 1);
    assert.equal(f.observerCount() - f.disconnectCount(), 1);
    assert.equal(f.doc.getElementById('first')!.textContent, 'light');
    assert.notEqual(getThemeStore(f.doc), getThemeStore(other.doc));

    await act(async () => { f.doc.documentElement.classList.add('dark-mode'); });
    assert.equal(f.doc.getElementById('first')!.textContent, 'dark');
    assert.equal(f.doc.getElementById('second')!.textContent, 'dark');
    assert.equal(snapshots.get('first'), snapshots.get('second'));
    assert.equal(getThemeStore(other.doc).getSnapshot().isDark, false);

    await act(async () => { root1.unmount(); });
    unmounted1 = true;
    assert.equal(f.intervals.size, 1);
    await act(async () => { f.doc.documentElement.classList.remove('dark-mode'); });
    assert.equal(f.doc.getElementById('second')!.textContent, 'light');

    await act(async () => { root2.render(null); });
    assert.equal(f.intervals.size, 0);
    assert.equal(f.timeouts.size, 0);
    f.doc.body.classList.add('dark');
    await act(async () => { root2.render(render('second')); });
    assert.equal(f.doc.getElementById('second')!.textContent, 'dark');
    assert.equal(f.intervals.size, 1);
  } finally {
    await act(async () => {
      if (!unmounted1) root1.unmount();
      root2.unmount();
    });
    for (const [key, descriptor] of old) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    f.close();
    other.close();
  }
  assert.equal(f.intervals.size, 0);
  assert.equal(f.timeouts.size, 0);
  assert.equal(f.observerCount(), f.disconnectCount());
});
