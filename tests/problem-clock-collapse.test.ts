import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { ProblemClock } from '../src/components/ProblemClock.tsx';
import { problemClockStorageKey, PROBLEM_CLOCK_COLLAPSED_KEY } from '../src/services/problemClockStore.ts';

test('clock collapses without changing timer progress, alarms or extension visibility', async () => {
  const dom = new JSDOM('<div id="host"></div>', {
    url: 'https://codeforces.com/contest/2123/problem/A',
    pretendToBeVisual: true,
  });
  const w = dom.window;
  const previous = new Map<string, PropertyDescriptor | undefined>();
  const setGlobal = (name: string, value: unknown) => {
    previous.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  };
  for (const key of ['window', 'document', 'localStorage', 'navigator', 'MutationObserver', 'Node'] as const) {
    setGlobal(key, key === 'window' ? w : w[key]);
  }
  setGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const alerts: unknown[] = [];
  const listeners = new Set<(changes: Record<string, unknown>, area: string) => void>();
  let enabled = true;
  setGlobal('chrome', {
    storage: {
      local: { get: async () => ({ 'cfpm:widget:problemClock': enabled }) },
      onChanged: {
        addListener: (listener: (changes: Record<string, unknown>, area: string) => void) => listeners.add(listener),
        removeListener: (listener: (changes: Record<string, unknown>, area: string) => void) => listeners.delete(listener),
      },
    },
    runtime: { sendMessage: async (message: unknown) => { alerts.push(message); } },
  });

  const originalNow = Date.now;
  let now = 1000;
  Date.now = () => now;
  const problemKey = 'contest/2123/A';
  const key = problemClockStorageKey(problemKey);
  const root = createRoot(w.document.getElementById('host')!);
  const button = (label: string) => {
    const element = w.document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
    assert.ok(element, label);
    return element;
  };
  const click = async (label: string) => { await act(async () => button(label).click()); };
  const toolbar = () => w.document.querySelector<HTMLElement>('.cfpm-clock')!;
  const controls = () => toolbar().querySelector<HTMLElement>('#cfpm-clock-controls')!;
  const time = () => controls().querySelector<HTMLElement>('.cfpm-clock-time');
  const settings = () => w.document.querySelector<HTMLElement>('#cfpm-clock-settings')!;
  const tick = async (next: number) => {
    now = next;
    await act(async () => w.document.dispatchEvent(new w.Event('visibilitychange')));
  };

  try {
    await act(async () => root.render(createElement(ProblemClock, { problemKey })));
    assert.ok(time());
    assert.equal(w.localStorage.getItem(PROBLEM_CLOCK_COLLAPSED_KEY), null);
    assert.equal(controls().querySelectorAll('button').length, 3);
    assert.equal(toolbar().style.display, 'inline-flex');
    assert.equal(toolbar().style.flexWrap, 'nowrap');
    assert.equal(toolbar().style.width, 'max-content');
    const row = controls().querySelector<HTMLElement>('.cfpm-clock-controls')!;
    // Regression: the nested controls must stay horizontal without the new stylesheet.
    assert.equal(w.getComputedStyle(row).display, 'flex');
    assert.equal(w.getComputedStyle(row).flexDirection, 'row');
    assert.equal(w.getComputedStyle(row).flexWrap, 'nowrap');
    assert.match(controls().style.transition, /300ms/);
    assert.deepEqual(
      [button('Hide timer'), ...controls().querySelectorAll('button, [role="timer"]')].map(el => el.getAttribute('aria-label')),
      ['Hide timer', 'Start timer', 'Time remaining', 'Reset timer', 'Clock settings'],
    );
    assert.equal(controls().hasAttribute('inert'), false);
    assert.equal(controls().getAttribute('aria-hidden'), 'false');
    const originalControls = controls();
    const originalTime = time();
    await click('Start timer');
    const savedTimer = w.localStorage.getItem(key);
    assert.ok(savedTimer);
    assert.equal(alerts.length, 1);

    await click('Clock settings');
    assert.equal(settings().hidden, false);
    const toggle = button('Hide timer');
    toggle.focus();
    await click('Hide timer');
    assert.equal(controls(), originalControls);
    assert.equal(time(), originalTime);
    assert.equal(controls().hasAttribute('inert'), true);
    assert.equal(parseFloat(controls().style.maxWidth), 0);
    assert.equal(controls().style.opacity, '0');
    assert.equal(controls().getAttribute('aria-hidden'), 'true');
    assert.equal(settings().hidden, true);
    assert.equal(toolbar().style.width, 'max-content');
    assert.equal(button('Show timer'), toggle);
    assert.equal(w.localStorage.getItem(PROBLEM_CLOCK_COLLAPSED_KEY), 'true');
    assert.equal(w.document.activeElement, toggle);
    assert.equal(toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(toggle.dataset.running, 'true');
    assert.equal(toggle.dataset.urgent, 'false');
    const normalColor = toggle.style.color;
    assert.ok(normalColor);
    const liveHand = () => toggle.querySelector('.cfpm-clock-live-hand')?.getAttribute('transform');

    await tick(11000);
    assert.match(toggle.title, /00:24:50/);
    assert.equal(liveHand(), 'rotate(60 12 12)');
    assert.equal(w.localStorage.getItem(key), savedTimer);
    assert.equal(alerts.length, 1);

    await click('Show timer');
    assert.equal(time(), originalTime);
    assert.equal(w.localStorage.getItem(PROBLEM_CLOCK_COLLAPSED_KEY), 'false');
    assert.match(controls().style.maxWidth, /--cfpm-clock-controls-width/);
    assert.equal(controls().style.opacity, '1');
    assert.equal(controls().hasAttribute('inert'), false);
    assert.equal(controls().getAttribute('aria-hidden'), 'false');
    assert.equal(settings().hidden, true);
    assert.equal(w.document.querySelector('[role="timer"]')?.textContent, '00:24:50');
    assert.ok(button('Pause timer'));
    // Rapid reversal must not leave the toolbar hidden, inert or reset.
    await click('Hide timer');
    await click('Show timer');
    assert.equal(controls(), originalControls);
    assert.equal(controls().hasAttribute('inert'), false);
    assert.equal(w.localStorage.getItem(key), savedTimer);
    assert.equal(alerts.length, 1);
    await click('Hide timer');
    await tick(1441000);
    assert.match(toggle.title, /00:01:00/);
    assert.equal(toggle.dataset.urgent, 'false');
    assert.equal(toggle.style.color, normalColor);
    assert.equal(time()!.dataset.urgent, 'false');
    assert.equal(time()!.style.color, '');
    await tick(1442000);
    assert.match(toggle.title, /00:00:59/);
    assert.equal(toggle.dataset.urgent, 'true');
    assert.notEqual(toggle.style.color, normalColor);
    const urgentColor = toggle.style.color;
    assert.equal(time()!.dataset.urgent, 'true');
    assert.equal(time()!.style.color, urgentColor);
    await click('Show timer');
    assert.equal(time()!.style.color, urgentColor);
    assert.equal(time()!.textContent, '00:00:59');
    await click('Hide timer');
    assert.equal(toggle.dataset.running, 'true');
    assert.equal(liveHand(), 'rotate(6 12 12)');
    await tick(1501000);
    assert.match(toggle.title, /00:00:00/);
    assert.equal(toggle.dataset.complete, 'true');
    assert.equal(toggle.dataset.running, 'false');
    assert.equal(toggle.style.color, urgentColor);
    assert.equal(time()!.style.color, urgentColor);
    assert.equal(w.document.querySelector('[role="status"]')?.textContent, 'Time’s up');
    assert.equal(alerts.length, 1);
    await click('Show timer');
    assert.ok(button('Restart timer'));

    await click('Clock settings');
    await click('Stopwatch');
    await click('Clock settings');
    await click('Start stopwatch');
    const savedStopwatch = w.localStorage.getItem(key);
    const alertCount = alerts.length;
    await click('Hide stopwatch');
    await tick(1506000);
    assert.match(button('Show stopwatch').title, /00:05/);
    assert.equal(toggle.dataset.running, 'true');
    assert.equal(toggle.dataset.urgent, 'false');
    assert.equal(toggle.style.color, normalColor);
    assert.equal(time()!.dataset.urgent, 'false');
    assert.equal(time()!.style.color, '');
    assert.equal(liveHand(), 'rotate(30 12 13)');
    assert.equal(w.localStorage.getItem(key), savedStopwatch);
    assert.equal(alerts.length, alertCount);
    await click('Show stopwatch');
    assert.ok(button('Pause stopwatch'));
    await click('Pause stopwatch');
    await click('Hide stopwatch');
    assert.equal(toggle.dataset.running, 'false');
    assert.equal(toggle.dataset.urgent, 'false');
    assert.equal(liveHand(), 'rotate(30 12 13)');
    await click('Show stopwatch');

    // Disabling the widget in the extension popup still removes the entire clock.
    await click('Hide stopwatch');
    enabled = false;
    await act(async () => {
      for (const listener of listeners) listener({ 'cfpm:widget:problemClock': false }, 'local');
    });
    assert.equal(w.document.querySelector('.cfpm-clock'), null);
    assert.equal(w.localStorage.getItem(PROBLEM_CLOCK_COLLAPSED_KEY), 'true');
    const pausedClock = w.localStorage.getItem(key);
    const pausedAlerts = alerts.length;

    // Re-enabling/remounting must restore presentation, without starting
    // the paused stopwatch or changing the saved clock state.
    enabled = true;
    await act(async () => {
      for (const listener of listeners) listener({ 'cfpm:widget:problemClock': true }, 'local');
    });
    assert.equal(toolbar().dataset.collapsed, 'true');
    assert.equal(button('Show stopwatch').dataset.running, 'false');
    assert.match(button('Show stopwatch').title, /00:05/);
    assert.equal(w.localStorage.getItem(key), pausedClock);
    assert.equal(alerts.length, pausedAlerts);

    // A new problem page uses the last presentation preference, not the
    // previous problem's clock progress. Expanding also persists.
    const otherProblem = 'contest/2123/B';
    await act(async () => root.render(null));
    await act(async () => root.render(createElement(ProblemClock, { problemKey: otherProblem })));
    assert.equal(toolbar().dataset.collapsed, 'true');
    assert.equal(button('Show timer').dataset.running, 'false');
    assert.match(button('Show timer').title, /00:25:00/);
    assert.equal(w.localStorage.getItem(problemClockStorageKey(otherProblem)), null);
    await click('Show timer');
    assert.equal(w.localStorage.getItem(PROBLEM_CLOCK_COLLAPSED_KEY), 'false');

    await act(async () => root.render(null));
    await act(async () => root.render(createElement(ProblemClock, { problemKey })));
    assert.equal(toolbar().dataset.collapsed, 'false');
    assert.ok(button('Resume stopwatch'));
    assert.equal(time()?.textContent, '00:05');
    assert.equal(w.localStorage.getItem(key), pausedClock);
    assert.equal(alerts.length, pausedAlerts);

    // A running countdown survives a reload while collapsed, including
    // the existing deadline restoration performed by each page mount.
    await act(async () => root.render(null));
    await act(async () => root.render(createElement(ProblemClock, { problemKey: otherProblem })));
    await click('Start timer');
    const runningKey = problemClockStorageKey(otherProblem);
    const runningState = w.localStorage.getItem(runningKey);
    const runningAlert = alerts.at(-1);
    const runningAlertCount = alerts.length;
    assert.ok(runningState);
    await click('Hide timer');
    assert.equal(w.localStorage.getItem(runningKey), runningState);
    assert.equal(alerts.length, runningAlertCount);
    await act(async () => root.render(null));
    now += 10_000;
    await act(async () => root.render(createElement(ProblemClock, { problemKey: otherProblem })));
    assert.equal(toolbar().dataset.collapsed, 'true');
    assert.equal(button('Show timer').dataset.running, 'true');
    assert.match(button('Show timer').title, /00:24:50/);
    assert.equal(w.localStorage.getItem(runningKey), runningState);
    assert.equal(alerts.length, runningAlertCount + 1);
    assert.deepEqual(alerts.at(-1), runningAlert);
    await click('Show timer');
    assert.equal(time()?.textContent, '00:24:50');
    assert.ok(button('Pause timer'));
  } finally {
    await act(async () => root.unmount());
    Date.now = originalNow;
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    w.close();
  }
});
