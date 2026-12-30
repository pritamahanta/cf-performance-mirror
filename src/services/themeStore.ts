import { createTheme, type Theme } from '../domain/theme';

const FAST_POLL_MS = 500;
const FAST_POLL_WINDOW_MS = 10_000;
const SLOW_POLL_MS = 5_000;

type ThemeStore = {
  getSnapshot: () => Theme;
  subscribe: (listener: () => void) => () => void;
};

const stores = new WeakMap<Document, ThemeStore>();

function createThemeStore(doc: Document): ThemeStore {
  const view = doc.defaultView!;
  const listeners = new Set<() => void>();
  let snapshot: Theme | undefined;
  let stopWatching: (() => void) | undefined;

  const getSnapshot = () => snapshot ??= createTheme(doc);

  const update = () => {
    const next = createTheme(doc);
    if (
      snapshot &&
      next.isDark === snapshot.isDark &&
      next.bg === snapshot.bg &&
      next.border === snapshot.border &&
      next.fontFamily === snapshot.fontFamily
    ) return;

    snapshot = next;
    for (const listener of [...listeners]) listener();
  };

  function startWatching() {
    let intervalId: number | null = null;
    let settled = false;

    const clearPolling = () => {
      if (intervalId !== null) {
        view.clearInterval(intervalId);
        intervalId = null;
      }
    };

    const startPolling = (everyMs: number) => {
      clearPolling();
      if (!doc.hidden) intervalId = view.setInterval(update, everyMs);
    };

    // Retain computed-style polling: stylesheet swaps and OS theme
    // changes do not necessarily modify any of these DOM attributes.
    const observer = new view.MutationObserver(update);
    for (const element of [
      doc.documentElement, doc.body,
      ...['.info', '.roundbox', '#pageContent'].map(selector => doc.querySelector(selector)),
    ]) {
      if (element) observer.observe(element, {
        attributes: true,
        attributeFilter: ['class', 'style', 'data-theme'],
      });
    }

    startPolling(FAST_POLL_MS);
    const settleTimeoutId = view.setTimeout(() => {
      settled = true;
      startPolling(SLOW_POLL_MS);
    }, FAST_POLL_WINDOW_MS);
    const initialTimeoutId = view.setTimeout(update, 100);

    const onVisibilityChange = () => {
      if (doc.hidden) {
        clearPolling();
        return;
      }
      update();
      startPolling(settled ? SLOW_POLL_MS : FAST_POLL_MS);
    };

    doc.addEventListener('visibilitychange', onVisibilityChange);
    view.addEventListener('focus', update);

    return () => {
      observer.disconnect();
      clearPolling();
      view.clearTimeout(settleTimeoutId);
      view.clearTimeout(initialTimeoutId);
      doc.removeEventListener('visibilitychange', onVisibilityChange);
      view.removeEventListener('focus', update);
    };
  }

  return {
    getSnapshot,
    subscribe(listener) {
      // Each registration has a unique identity, even if callers
      // happen to subscribe with the same callback.
      const registration = () => listener();
      listeners.add(registration);
      if (listeners.size === 1) {
        stopWatching = startWatching();
      }
      // Catch changes since the last sample, including when a new widget
      // mounts while an existing one is already using the slower poller.
      update();

      return () => {
        if (!listeners.delete(registration) || listeners.size !== 0) return;
        stopWatching?.();
        stopWatching = undefined;
        snapshot = undefined;
      };
    },
  };
}

/** All React roots in a document share one snapshot, observer and poller. */
export function getThemeStore(doc: Document): ThemeStore {
  let store = stores.get(doc);
  if (!store) {
    store = createThemeStore(doc);
    stores.set(doc, store);
  }
  return store;
}
