import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../public/timer-alerts.js', import.meta.url), 'utf8');
const problemKey = 'contest/2123/A';
const alarmName = 'cfpm:timer-alert:' + problemKey;
const initialTime = 1_700_000_000_000;
const codeforcesURL = 'https://codeforces.com/contest/2123/problem/A';

type MessageListener = (
  message: { type: string; problemKey: string; deadline: number | null },
  sender: { url: string },
  respond: (ok: boolean) => void,
) => boolean;

function setup({ firefox = false, failNotification = false, alarmFloor = 0, openURL = '', notificationsAllowed = true } = {}) {
  let now = initialTime;
  let messageListener: MessageListener | undefined;
  let alarmListener: ((alarm: { name: string }) => void) | undefined;
  let clickListener: ((id: string) => void) | undefined;
  let permissionListener: (() => void) | undefined;
  let startup: (() => void) | undefined;
  let nextTimeout = 0;
  const scheduled = new Map<string, number>();
  type SavedAlarm = number | boolean | { deadline: number; url: string };
  const storage = new Map<string, SavedAlarm>();
  const timeouts = new Map<number, { callback: () => void; at: number }>();
  const notifications: Array<{ name: string; title: string }> = [];
  const chimes: string[] = [];
  const openedURLs: string[] = [];
  const activatedTabs: number[] = [];
  const focusedWindows: number[] = [];
  const offscreenURLs: string[] = [];
  const api = {
    runtime: {
      onMessage: { addListener(listener: MessageListener) { messageListener = listener; } },
      onStartup: { addListener(listener: () => void) { startup = listener; } },
      getURL(path: string) { return `extension://cfpm/${path}`; },
      async getContexts() { return offscreenURLs; },
      async sendMessage(message: { type: string }) { chimes.push(message.type); },
    },
    alarms: {
      async create(name: string, info: { when: number }) {
        scheduled.set(name, Math.max(info.when, now + alarmFloor));
      },
      async get(name: string) { return scheduled.has(name) ? { name } : undefined; },
      async clear(name: string) { return scheduled.delete(name); },
      onAlarm: { addListener(listener: typeof alarmListener) { alarmListener = listener; } },
    },
    storage: {
      local: {
        async get(name: string | null) {
          return name === null ? Object.fromEntries(storage) : { [name]: storage.get(name) };
        },
        async set(items: Record<string, SavedAlarm>) {
          for (const [name, value] of Object.entries(items)) storage.set(name, value);
        },
        async remove(name: string) { storage.delete(name); },
      },
    },
    permissions: {
      onAdded: { addListener(listener: typeof permissionListener) { permissionListener = listener; } },
    },
    get notifications() {
      if (!notificationsAllowed) return undefined;
      return {
        onClicked: {
          addListener(listener: typeof clickListener) { clickListener = listener; },
          hasListener(listener: typeof clickListener) { return clickListener === listener; },
        },
        create(name: string, options: { title: string }) {
          if (failNotification) throw Error('Desktop notifications unavailable');
          notifications.push({ name, title: options.title });
        },
      };
    },
    tabs: {
      async query({ url }: { url: string }) {
        return url === openURL ? [{ id: 7, windowId: 2, url }] : [];
      },
      async update(id: number, { active }: { active: boolean }) {
        if (active) activatedTabs.push(id);
        return { windowId: 2 };
      },
      async create({ url }: { url: string }) {
        openedURLs.push(url);
        return { windowId: 1 };
      },
    },
    windows: {
      async update(id: number, { focused }: { focused: boolean }) {
        if (focused) focusedWindows.push(id);
      },
    },
    offscreen: firefox ? undefined : {
      async createDocument({ url }: { url: string }) { offscreenURLs.push(url); },
    },
  };
  runInNewContext(source, {
    [firefox ? 'browser' : 'chrome']: api,
    Date: class extends Date { static now() { return now; } },
    Audio: class {
      constructor(private readonly url: string) {}
      async play() { chimes.push(this.url); }
    },
    setTimeout(callback: () => void, delay: number) {
      const id = ++nextTimeout;
      timeouts.set(id, { callback, at: now + delay });
      return id;
    },
    clearTimeout(id: number) { timeouts.delete(id); },
  });

  return {
    scheduled, storage, notifications, chimes, offscreenURLs, openedURLs, activatedTabs, focusedWindows,
    grantNotifications() {
      notificationsAllowed = true;
      permissionListener?.();
    },
    async click(id: string) {
      clickListener?.(id);
      await setImmediate();
    },
    sync(deadline: number | null, senderURL = codeforcesURL): Promise<boolean> {
      return new Promise(resolve => {
        if (!messageListener?.({ type: 'CFPM_SYNC_TIMER_ALERT', problemKey, deadline }, { url: senderURL }, resolve)) {
          resolve(false);
        }
      });
    },
    async alarm() {
      scheduled.delete(alarmName);
      alarmListener?.({ name: alarmName });
      await setImmediate();
    },
    async advance(target: number) {
      now = target;
      for (const [id, timeout] of timeouts) {
        if (timeout.at <= now) {
          timeouts.delete(id);
          timeout.callback();
        }
      }
      await setImmediate();
    },
    async restart() {
      startup?.();
      await setImmediate();
    },
  };
}

test('Chrome plays the chime without notification permission and handles clicks after a grant', async () => {
  const browser = setup({ notificationsAllowed: false });
  const firstDeadline = initialTime + 60000;
  assert.equal(await browser.sync(firstDeadline), true);
  await browser.advance(firstDeadline);
  await browser.alarm();
  assert.deepEqual(browser.chimes, ['CFPM_PLAY_TIMER_CHIME']);
  assert.equal(browser.notifications.length, 0);

  browser.grantNotifications();
  const secondDeadline = firstDeadline + 60000;
  assert.equal(await browser.sync(secondDeadline), true);
  await browser.advance(secondDeadline);
  await browser.alarm();
  assert.equal(browser.notifications.length, 1);
  await browser.click(browser.notifications[0].name);
  assert.deepEqual(browser.openedURLs, [codeforcesURL]);
});

test('a Chrome alarm plays the offscreen chime and sends one desktop notification', async () => {
  const browser = setup();
  const deadline = initialTime + 60000;
  assert.equal(await browser.sync(deadline), true);
  assert.equal(browser.scheduled.get(alarmName), deadline);
  await browser.advance(deadline);
  await browser.alarm();
  await browser.alarm();
  assert.deepEqual(browser.notifications, [{ name: 'cfpm:timer-done:' + codeforcesURL, title: 'CFPM · Time’s up' }]);
  assert.deepEqual(browser.offscreenURLs, ['timer-alert-audio.html']);
  assert.deepEqual(browser.chimes, ['CFPM_PLAY_TIMER_CHIME']);
  assert.equal(browser.storage.has(alarmName), false);
});

test('clicking the expiry notification opens the exact problem page and focuses its window', async () => {
  const browser = setup();
  const deadline = initialTime + (99 * 60 + 59) * 60_000;
  const originalURL = 'https://codeforces.com/problemset/problem/2123/A?locale=ru';
  assert.equal(await browser.sync(deadline + 1, originalURL), false);
  assert.equal(await browser.sync(deadline, originalURL), true);
  await browser.advance(deadline);
  await browser.alarm();
  assert.deepEqual(browser.openedURLs, []);
  await browser.click(browser.notifications[0].name);
  assert.deepEqual(browser.openedURLs, [originalURL]);
  assert.deepEqual(browser.focusedWindows, [1]);
});

test('clicking the expiry notification focuses an existing problem tab', async () => {
  const browser = setup({ firefox: true, openURL: codeforcesURL });
  await browser.sync(initialTime + 5000);
  await browser.advance(initialTime + 5000);
  await browser.click(browser.notifications[0].name);
  assert.deepEqual(browser.activatedTabs, [7]);
  assert.deepEqual(browser.focusedWindows, [2]);
  assert.deepEqual(browser.openedURLs, []);
});

test('short countdowns alert on time despite the older Chrome alarm floor', async () => {
  const browser = setup({ alarmFloor: 30000 });
  const deadline = initialTime + 5000;
  await browser.sync(deadline);
  assert.equal(browser.scheduled.get(alarmName), initialTime + 30000);
  await browser.advance(deadline - 1);
  assert.equal(browser.notifications.length, 0);
  await browser.advance(deadline);
  await browser.alarm();
  assert.equal(browser.notifications.length, 1);
  assert.equal(browser.chimes.length, 1);
});

test('pausing or resetting cancels the old notification and sound', async () => {
  const browser = setup();
  await browser.sync(initialTime + 5000);
  await browser.sync(null);
  await browser.advance(initialTime + 6000);
  await browser.alarm();
  assert.equal(browser.notifications.length, 0);
  assert.equal(browser.chimes.length, 0);

  await browser.sync(initialTime + 10000);
  await browser.sync(initialTime + 16000);
  await browser.advance(initialTime + 10000);
  await browser.alarm();
  assert.equal(browser.notifications.length, 0);
  await browser.advance(initialTime + 16000);
  assert.equal(browser.notifications.length, 1);
});

test('Firefox plays the bundled audio even if desktop notifications are unavailable', async () => {
  const browser = setup({ firefox: true, failNotification: true });
  await browser.sync(initialTime + 5000);
  await browser.advance(initialTime + 5000);
  assert.deepEqual(browser.chimes, ['extension://cfpm/timer-chime.wav']);
  assert.deepEqual(browser.offscreenURLs, []);
});

test('startup restores absent browser alarms and foreign pages cannot schedule one', async () => {
  const browser = setup();
  const deadline = initialTime + 60000;
  assert.equal(await browser.sync(deadline, 'https://example.com/'), false);
  assert.equal(browser.storage.size, 0);
  browser.storage.set(alarmName, deadline);
  await browser.restart();
  assert.equal(browser.scheduled.get(alarmName), deadline);
  await browser.advance(deadline);
  await browser.alarm();
  assert.equal(browser.notifications[0].name, alarmName);
  await browser.click(browser.notifications[0].name);
  assert.deepEqual(browser.openedURLs, [codeforcesURL]);
});

test('Firefox desktop-alert preference can be turned off while preserving the timer chime', async () => {
  const browser = setup({ firefox: true });
  browser.storage.set('cfpm:timer:desktopAlerts', false);
  const deadline = initialTime + 60000;
  assert.equal(await browser.sync(deadline), true);
  await browser.advance(deadline);
  await browser.alarm();
  assert.equal(browser.notifications.length, 0);
  assert.equal(browser.chimes.length, 1);

  browser.storage.set('cfpm:timer:desktopAlerts', true);
  assert.equal(await browser.sync(deadline + 60000), true);
  await browser.advance(deadline + 60000);
  await browser.alarm();
  assert.equal(browser.notifications.length, 1);
  assert.equal(browser.chimes.length, 2);
});

for (const firefox of [false, true]) {
  test(`timer sound can be muted and restored during a countdown (${firefox ? 'Firefox' : 'Chrome'})`, async () => {
    const browser = setup({ firefox });
    const soundKey = 'cfpm:timer:sound';
    const firstDeadline = initialTime + 60000;
    assert.equal(await browser.sync(firstDeadline), true);
    browser.storage.set(soundKey, false);
    assert.equal(browser.scheduled.get(alarmName), firstDeadline);
    await browser.advance(firstDeadline);
    await browser.alarm();
    await browser.alarm();
    assert.equal(browser.notifications.length, 1);
    assert.deepEqual(browser.chimes, []);
    assert.deepEqual(browser.offscreenURLs, []);
    assert.equal(browser.storage.has(alarmName), false);
    assert.equal(browser.scheduled.has(alarmName), false);
    await browser.click(browser.notifications[0].name);
    assert.deepEqual(browser.openedURLs, [codeforcesURL]);

    const secondDeadline = firstDeadline + 60000;
    assert.equal(await browser.sync(secondDeadline), true);
    browser.storage.set(soundKey, true);
    await browser.advance(secondDeadline);
    await browser.alarm();
    assert.equal(browser.notifications.length, 2);
    assert.deepEqual(browser.chimes, [firefox ? 'extension://cfpm/timer-chime.wav' : 'CFPM_PLAY_TIMER_CHIME']);
    assert.equal(browser.storage.has(alarmName), false);
  });

  test(`muted countdowns stay silent on startup without desktop alerts (${firefox ? 'Firefox' : 'Chrome'})`, async () => {
    const browser = setup({ firefox, notificationsAllowed: firefox });
    browser.storage.set('cfpm:timer:sound', false);
    if (firefox) browser.storage.set('cfpm:timer:desktopAlerts', false);
    browser.storage.set(alarmName, initialTime - 1000);
    await browser.restart();
    assert.deepEqual(browser.notifications, []);
    assert.deepEqual(browser.chimes, []);
    assert.deepEqual(browser.offscreenURLs, []);
    assert.equal(browser.storage.has(alarmName), false);
    assert.equal(browser.scheduled.has(alarmName), false);
    assert.equal(browser.storage.get('cfpm:timer:sound'), false);
  });
}
