import { useEffect, useState } from 'react';
import { normalizeSettings } from '../domain/settings';
import { loadSettings, SETTINGS_CHANGED_EVENT } from '../services/storage';
import { useWidgetVisibility } from './useWidgetVisibility';

function readExpanded(): boolean {
  return normalizeSettings(loadSettings()).friendSubmissionsExpanded;
}

export function useFriendSubmissionsVisible() {
  const enabled = useWidgetVisibility('friendSubmissions');
  const [expanded, setExpanded] = useState(readExpanded);

  useEffect(() => {
    const sync = () => setExpanded(readExpanded());
    window.addEventListener(SETTINGS_CHANGED_EVENT, sync);
    return () => window.removeEventListener(SETTINGS_CHANGED_EVENT, sync);
  }, []);

  return { enabled, expanded };
}
