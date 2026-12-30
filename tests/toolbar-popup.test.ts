import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('../public/popup.html', import.meta.url), 'utf8');

for (const firefox of [false, true]) {
  test(`toolbar controls are independent and desktop alerts are nested (${firefox ? 'Firefox' : 'Chrome'})`, async () => {
    const { window } = new JSDOM(html);
    // Exercise the default on Chrome and a previously saved mute on Firefox.
    const soundKey = 'cfpm:timer:sound';
    const values: Record<string, unknown> = firefox ? { [soundKey]: false } : {};
    let failSoundSave = false;
    const listeners = new Set<(changes: Record<string, unknown>, area: string) => void>();
    let permission = false;
    let permissionRequests = 0;
    const api = {
      runtime: { getManifest: () => firefox ? { permissions: ['notifications'] } : { optional_permissions: ['notifications'] } },
      storage: {
        local: {
          async get(keys: string | string[]) {
            return Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map(k => [k, values[k]]));
          },
          async set(update: Record<string, unknown>) {
            if (failSoundSave && soundKey in update) throw Error('Storage unavailable');
            Object.assign(values, update);
            for (const listener of listeners) listener(update, 'local');
          },
        },
        onChanged: {
          addListener(listener: typeof listeners extends Set<infer T> ? T : never) { listeners.add(listener); },
          removeListener(listener: typeof listeners extends Set<infer T> ? T : never) { listeners.delete(listener); },
        },
      },
      permissions: {
        async contains() { return permission; },
        async request() { permissionRequests++; permission = true; return true; },
        async remove() { permission = false; return true; },
      },
    };
    const globals = { window, document: window.document, [firefox ? 'browser' : 'chrome']: api };
    const old = new Map(Object.keys(globals).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
    for (const [k, v] of Object.entries(globals)) Object.defineProperty(globalThis, k, { configurable: true, value: v });
    try {
      await import(`../src/popup/main.ts?browser=${firefox ? 'firefox' : 'chrome'}`);
      await setImmediate();
      const input = (name: string) => window.document.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
      const filters = input('problemsetFilters');
      const timings = input('timings');
      const clock = input('problemClock');
      const alerts = window.document.querySelector<HTMLInputElement>('#timer-notifications input')!;
      const sound = window.document.querySelector<HTMLInputElement>('#timer-sound input')!;
      const status = window.document.querySelector<HTMLElement>('#settings-status')!;
      assert.equal(sound.disabled, false);
      assert.equal(sound.checked, !firefox);
      assert.ok(clock.closest('.clock-group')?.contains(sound));
      if (!sound.checked) {
        sound.click();
        await setImmediate();
        assert.equal(values[soundKey], true);
      }
      assert.equal(filters.checked, true);
      assert.equal(timings.checked, true);
      assert.equal(clock.checked, true);
      assert.equal(alerts.disabled, false);
      assert.equal(alerts.checked, firefox);
      assert.ok(clock.closest('.clock-group')?.contains(alerts));
      filters.click();
      await setImmediate();
      assert.equal(values['cfpm:widget:problemsetFilters'], false);
      assert.equal(timings.checked, true);
      timings.click();
      await setImmediate();
      assert.equal(values['cfpm:widget:timings'], false);
      assert.equal(clock.checked, true);
      clock.click();
      await setImmediate();
      assert.equal(alerts.disabled, true);
      assert.equal(alerts.checked, firefox);
      assert.equal(sound.disabled, false);
      sound.click(); // Existing countdowns can be muted when the widget is hidden.
      await setImmediate();
      assert.equal(sound.checked, false);
      assert.equal(values[soundKey], false);
      alerts.click(); // Disabled child cannot change the permission or preference.
      assert.equal(permissionRequests, 0);
      assert.equal(values['cfpm:timer:desktopAlerts'], undefined);
      clock.click();
      await setImmediate();
      assert.equal(alerts.disabled, false);
      assert.equal(sound.checked, false);
      alerts.click();
      await setImmediate();
      if (firefox) {
        assert.equal(values['cfpm:timer:desktopAlerts'], false);
        assert.equal(alerts.checked, false);
        assert.equal(permissionRequests, 0);
      } else {
        assert.equal(permission, true);
        assert.equal(alerts.checked, true);
        assert.equal(permissionRequests, 1);
      }
      alerts.click();
      await setImmediate();
      assert.equal(alerts.checked, firefox);
      assert.equal(sound.checked, false);
      assert.equal(values[soundKey], false);
      const requestsBefore = permissionRequests;
      failSoundSave = true;
      sound.click();
      await setImmediate();
      assert.equal(sound.disabled, false);
      assert.equal(sound.checked, false);
      assert.equal(values[soundKey], false);
      assert.match(status.textContent ?? '', /Could not change timer sound/);
      failSoundSave = false;
      sound.click();
      await setImmediate();
      assert.equal(sound.checked, true);
      assert.equal(values[soundKey], true);
      assert.equal(status.hidden, true);
      assert.equal(permissionRequests, requestsBefore);
      assert.equal(alerts.checked, firefox);
      assert.equal(filters.checked, false);
      assert.equal(timings.checked, false);
    } finally {
      window.dispatchEvent(new window.Event('pagehide'));
      window.close();
      for (const [key, descriptor] of old) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
    }
    assert.equal(listeners.size, 0);
  });
}
