import { useEffect, useState } from 'react';
import { loadProblemClockVisibility } from '../services/problemClockStore';
import { loadSettings } from '../services/storage';
import { watchWidgetVisibility } from '../services/widgetVisibility';
import type { Widget, WidgetVisibility } from '../services/widgetVisibility';

export function readLegacyWidgetVisibility(): WidgetVisibility {
  const saved = loadSettings() ?? {};
  return {
    problemClock: loadProblemClockVisibility(),
    problemsetFilters: true,
    timings: true,
    onlineFriends: saved.friendsVisible !== false,
    friendSubmissions: saved.friendSubmissionsVisible !== false,
  };
}

export function useWidgetVisibility(widget: Widget): boolean {
  // Wait for extension storage before rendering or fetching for a widget.
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const legacy = readLegacyWidgetVisibility();
    return watchWidgetVisibility(
      visibility => setVisible(visibility[widget]),
      () => {},
      legacy,
    );
  }, [widget]);

  return visible;
}
