import { useEffect, useState } from 'react';
import { normalizeSettings } from '../domain/settings';
import { loadSettings, SETTINGS_CHANGED_EVENT } from '../services/storage';
import { useWidgetVisibility } from './useWidgetVisibility';

function readExpanded(): boolean {
  return normalizeSettings(loadSettings()).friendsExpanded;
}

export function useFriendsVisible() {
  const enabled = useWidgetVisibility('onlineFriends');
  const [expanded, setExpanded] = useState(readExpanded);

  useEffect(() => {
    const sync = () => setExpanded(readExpanded());
    window.addEventListener(SETTINGS_CHANGED_EVENT, sync);
    return () => window.removeEventListener(SETTINGS_CHANGED_EVENT, sync);
  }, []);

  return { enabled, expanded };
}
