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

function setup({ firefox = false, failNotification = false, alarmFloor = 0 } = {}) {
  let now = initialTime;
  let messageListener: MessageListener | undefined;
  let alarmListener: ((alarm: { name: string }) => void) | undefined;
  let startup: (() => void) | undefined;
  let nextTimeout = 0;
  const scheduled = new Map<string, number>();
  const storage = new Map<string, number>();
  const timeouts = new Map<number, { callback: () => void; at: number }>();
  const notifications: Array<{ name: string; title: string }> = [];
  const chimes: string[] = [];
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
        async set(items: Record<string, number>) {
          for (const [name, value] of Object.entries(items)) storage.set(name, value);
        },
        async remove(name: string) { storage.delete(name); },
      },
    },
    notifications: {
      create(name: string, options: { title: string }) {
        if (failNotification) throw Error('Desktop notifications unavailable');
        notifications.push({ name, title: options.title });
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
    scheduled, storage, notifications, chimes, offscreenURLs,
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

test('a Chrome alarm plays the offscreen chime and sends one desktop notification', async () => {
  const browser = setup();
  const deadline = initialTime + 60000;
  assert.equal(await browser.sync(deadline), true);
  assert.equal(browser.scheduled.get(alarmName), deadline);
  await browser.advance(deadline);
  await browser.alarm();
  await browser.alarm();
  assert.deepEqual(browser.notifications, [{ name: alarmName, title: 'CFPM · Time’s up' }]);
  assert.deepEqual(browser.offscreenURLs, ['timer-alert-audio.html']);
  assert.deepEqual(browser.chimes, ['CFPM_PLAY_TIMER_CHIME']);
  assert.equal(browser.storage.has(alarmName), false);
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
});
