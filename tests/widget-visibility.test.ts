import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import {
  migrateWidgetVisibility,
  saveWidgetVisibility,
  watchWidgetVisibility,
} from '../src/services/widgetVisibility.ts';
import type { WidgetVisibility } from '../src/services/widgetVisibility.ts';
import { createToggleableMount } from '../src/content/toggleableMount.ts';

test('toolbar saves individual switches and observers import existing Codeforces choices once', async () => {
  type Listener = (changes: Record<string, unknown>, area: string) => void;
  const listeners = new Set<Listener>();
  const values = new Map<string, unknown>();
  const before = Object.getOwnPropertyDescriptor(globalThis, 'chrome');
  Object.defineProperty(globalThis, 'chrome', {
    configurable: true,
    value: {
      storage: {
        local: {
          async get(keys: string | string[]) {
            const requested = typeof keys === 'string' ? [keys] : keys;
            return Object.fromEntries(requested.map(key => [key, values.get(key)]));
          },
          async set(changes: Record<string, unknown>) {
            for (const [key, value] of Object.entries(changes)) values.set(key, value);
            for (const listener of listeners) listener(changes, 'local');
          },
        },
        onChanged: {
          addListener: (listener: Listener) => listeners.add(listener),
          removeListener: (listener: Listener) => listeners.delete(listener),
        },
      },
    },
  });

  const toolbar: WidgetVisibility[] = [];
  const page: WidgetVisibility[] = [];
  const onError = () => assert.fail('widget storage failed');
  const stopToolbar = watchWidgetVisibility(value => toolbar.push(value), onError);
  const stopPage = watchWidgetVisibility(value => page.push(value), onError);
  try {
    await setImmediate();
    assert.deepEqual(toolbar.at(-1), { problemClock: true, onlineFriends: true, friendSubmissions: true, problemsetFilters: true, timings: true });
    await saveWidgetVisibility('problemsetFilters', false);
    await saveWidgetVisibility('problemClock', false);

    const legacy = { problemClock: true, onlineFriends: false, friendSubmissions: true };
    await migrateWidgetVisibility(legacy);
    await migrateWidgetVisibility({ problemClock: true, onlineFriends: true, friendSubmissions: false });
    await setImmediate();
    assert.deepEqual(page.at(-1), { problemClock: false, onlineFriends: false, friendSubmissions: true, problemsetFilters: false, timings: true });
    assert.deepEqual(toolbar.at(-1), page.at(-1));

    await Promise.all([
      saveWidgetVisibility('problemClock', true),
      saveWidgetVisibility('friendSubmissions', false),
      saveWidgetVisibility('timings', false),
    ]);
    await setImmediate();
    assert.deepEqual(page.at(-1), { problemClock: true, onlineFriends: false, friendSubmissions: false, problemsetFilters: false, timings: false });
    assert.deepEqual(toolbar.at(-1), page.at(-1));
    await saveWidgetVisibility('problemsetFilters', true);
    await saveWidgetVisibility('timings', true);
    await setImmediate();
    assert.equal(page.at(-1)?.problemsetFilters, true);
    assert.equal(page.at(-1)?.timings, true);
    assert.equal(page.at(-1)?.friendSubmissions, false);
  } finally {
    stopToolbar();
    stopPage();
    if (before) Object.defineProperty(globalThis, 'chrome', before);
    else Reflect.deleteProperty(globalThis, 'chrome');
  }
  assert.equal(listeners.size, 0);
});

test('a toggleable feature mounts once, disposes completely and can be remounted', () => {
  const calls: string[] = [];
  const toggle = createToggleableMount(() => {
    calls.push('mount');
    return () => calls.push('dispose');
  });
  toggle(false);
  toggle(true);
  toggle(true);
  toggle(false);
  toggle(false);
  toggle(true);
  toggle(false);
  assert.deepEqual(calls, ['mount', 'dispose', 'mount', 'dispose']);
});
