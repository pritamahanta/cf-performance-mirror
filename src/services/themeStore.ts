import { createTheme, type Theme } from '../domain/theme';

const FAST_POLL_MS = 500;
const FAST_POLL_WINDOW_MS = 10_000;
const SLOW_POLL_MS = 1_500;

type ThemeStore = {
  getSnapshot: () => Theme;
  refresh: () => void;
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

    // Most theme extensions add or replace a style/link, or change a
    // root attribute. Watch those directly rather than waiting for a poll.
    // Filter ordinary page/widget mutations before reading computed styles.
    const surfaceSelector = '.info, .datatable, .roundbox, #pageContent, .second-level-menu-list';
    const isStylesheet = (node: Node | null): boolean => {
      const element = node?.nodeType === 1 ? node as Element : node?.parentElement;
      return !!element?.matches('style, link');
    };
    const containsStylesheet = (node: Node): boolean =>
      isStylesheet(node) || (node.nodeType === 1 && !!(node as Element).querySelector('style, link[rel~="stylesheet"]'));
    const observer = new view.MutationObserver(records => {
      if (doc.hidden) return;
      const relevant = records.some(record => {
        if (isStylesheet(record.target)) return true;
        if (record.type === 'attributes') {
          const target = record.target as Element;
          return target === doc.documentElement || target === doc.body || target.matches(surfaceSelector);
        }
        if (record.type !== 'childList') return false;
        return [...record.addedNodes, ...record.removedNodes].some(node => containsStylesheet(node) ||
          (node.nodeType === 1 && (node as Element).matches(surfaceSelector)));
      });
      if (relevant) update();
    });
    const attributes = ['class', 'style', 'data-theme', 'data-color-mode', 'data-color-scheme', 'href', 'rel', 'media', 'disabled'];
    observer.observe(doc.documentElement, { attributes: true, attributeFilter: attributes });
    for (const element of [doc.head, doc.body]) {
      if (element) observer.observe(element, {
        subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: attributes,
      });
    }

    // Linked CSS may finish loading after its DOM insertion. CSSOM-only
    // edits cannot be observed reliably; keep one bounded fallback poller.
    const onStylesheetLoad = (event: Event) => {
      if (!doc.hidden && event.target instanceof view.Element && event.target.matches('link[rel~="stylesheet"]')) update();
    };
    doc.addEventListener('load', onStylesheetLoad, true);
    const media = view.matchMedia?.('(prefers-color-scheme: dark)');
    const onMediaChange = () => { if (!doc.hidden) update(); };
    media?.addEventListener?.('change', onMediaChange);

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
      doc.removeEventListener('load', onStylesheetLoad, true);
      media?.removeEventListener?.('change', onMediaChange);
      clearPolling();
      view.clearTimeout(settleTimeoutId);
      view.clearTimeout(initialTimeoutId);
      doc.removeEventListener('visibilitychange', onVisibilityChange);
      view.removeEventListener('focus', update);
    };
  }

  return {
    getSnapshot,
    refresh: update,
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
