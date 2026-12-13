const WIDGET_KEYS = {
  problemClock: 'cfpm:widget:problemClock',
  problemsetFilters: 'cfpm:widget:problemsetFilters',
  timings: 'cfpm:widget:timings',
  onlineFriends: 'cfpm:widget:onlineFriends',
  friendSubmissions: 'cfpm:widget:friendSubmissions',
} as const;

export type Widget = keyof typeof WIDGET_KEYS;
export type WidgetVisibility = Record<Widget, boolean>;

const LEGACY_KEY = 'cfpm:widgets:legacy';
const STORAGE_KEYS = [LEGACY_KEY, ...Object.values(WIDGET_KEYS)];
const DEFAULT_VISIBILITY: WidgetVisibility = {
  problemClock: true,
  problemsetFilters: true,
  timings: true,
  onlineFriends: true,
  friendSubmissions: true,
};

type StorageListener = (changes: Record<string, unknown>, area: string) => void;

interface WidgetStorage {
  local: {
    get: (keys: string | string[]) => Promise<Record<string, unknown>>;
    set: (values: Record<string, unknown>) => Promise<void>;
  };
  onChanged: {
    addListener: (listener: StorageListener) => void;
    removeListener: (listener: StorageListener) => void;
  };
}

function widgetStorage(): WidgetStorage {
  const extension = globalThis as typeof globalThis & {
    browser?: { storage?: WidgetStorage };
    chrome?: { storage?: WidgetStorage };
  };
  const storage = extension.browser?.storage ?? extension.chrome?.storage;
  if (!storage) throw new Error('Extension storage is unavailable.');
  return storage;
}

export async function migrateWidgetVisibility(legacy: Partial<WidgetVisibility>): Promise<void> {
  const { local } = widgetStorage();
  const saved = await local.get(LEGACY_KEY);
  // Keep the import separate so it cannot overwrite a switch used before migration finishes.
  if (saved[LEGACY_KEY] === undefined) await local.set({ [LEGACY_KEY]: legacy });
}

export async function saveWidgetVisibility(widget: Widget, visible: boolean): Promise<void> {
  await widgetStorage().local.set({ [WIDGET_KEYS[widget]]: visible });
}

export function watchWidgetVisibility(
  onVisibility: (visibility: WidgetVisibility) => void,
  onError: () => void,
  fallback = DEFAULT_VISIBILITY,
): () => void {
  let storage: WidgetStorage;
  try {
    storage = widgetStorage();
  } catch {
    onError();
    return () => {};
  }

  let revision = 0;
  const refresh = async () => {
    const current = ++revision;
    try {
      const saved = await storage.local.get(STORAGE_KEYS);
      if (current !== revision) return;
      const legacy = saved[LEGACY_KEY] as Partial<WidgetVisibility> | undefined;
      const read = (widget: Widget) => {
        const value = saved[WIDGET_KEYS[widget]] ?? legacy?.[widget];
        return typeof value === 'boolean' ? value : fallback[widget];
      };
      onVisibility({
        problemClock: read('problemClock'),
        problemsetFilters: read('problemsetFilters'),
        timings: read('timings'),
        onlineFriends: read('onlineFriends'),
        friendSubmissions: read('friendSubmissions'),
      });
    } catch {
      if (current === revision) onError();
    }
  };

  const onChanged: StorageListener = (changes, area) => {
    if (area === 'local' && STORAGE_KEYS.some(key => key in changes)) void refresh();
  };
  storage.onChanged.addListener(onChanged);
  void refresh();

  return () => {
    revision++;
    storage.onChanged.removeListener(onChanged);
  };
}
