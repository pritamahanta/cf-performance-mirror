import { useSyncExternalStore } from 'react';
import type { Theme } from '../domain/theme';
import { getThemeStore } from '../services/themeStore';

export function useTheme(): Theme {
  const store = getThemeStore(document);
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
}
