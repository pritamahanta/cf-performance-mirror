import { useEffect, useMemo, useState } from 'react';
import type { PerformanceEngine } from '../domain/performanceEngine';
import { normalizeSettings, problemsView, toProblemsPatch } from '../domain/settings';
import type { Theme } from '../domain/theme';
import { resolveTimelineValue, timelineLabel } from '../domain/timeline';
import { usePerformanceData } from '../hooks/usePerformanceData';
import { loadSettings, saveSettings, SETTINGS_CHANGED_EVENT } from '../services/storage';
import type { DeltaInfo, ModeData } from '../types/performance';
import type { ExtensionSettings, PerformanceView } from '../types/settings';
import { Controls } from './controls/Controls';
import { FrictionPanel } from './friction/FrictionPanel';
import { PerformanceTable } from './PerformanceTable';

export type SubmissionOrder = 'time' | 'contest';

interface Props {
  engine: PerformanceEngine;
  view: PerformanceView;
  theme: Theme;
  popupSort: SubmissionOrder;
  onPopupSortChange: (sort: SubmissionOrder) => void;
}

function timelineDisplayLabel(settings: ExtensionSettings): string {
  if (settings.timeline === 'custom' && settings.customStart && settings.customEnd) {
    return `${settings.customStart} → ${settings.customEnd}`;
  }

  if (settings.timeline === 'cc' && settings.customContestFrom && settings.customContestTo) {
    const from = Number.parseInt(settings.customContestFrom, 10);
    const to = Number.parseInt(settings.customContestTo, 10);

    if (!Number.isNaN(from) && !Number.isNaN(to)) {
      const lo = Math.min(from, to);
      const hi = Math.max(from, to);
      return lo === 1 ? `Last ${hi} contests` : `Contests ${lo}–${hi} most recent`;
    }
    return 'Custom contests';
  }

  return timelineLabel(settings.timeline);
}

function infoText(settings: ExtensionSettings, data: ModeData, delta: DeltaInfo): string {
  const count = data.categoryContestCount[settings.category] || 0;
  const change = delta?.count > 0
    ? ` · Δ ${delta.delta >= 0 ? '+' : ''}${delta.delta} (${delta.count} rated)`
    : '';
  const mode = settings.mode[0].toUpperCase() + settings.mode.slice(1);
  return `${data.participatedCount} contests total · ${settings.category}: ${count}${change} · ${mode} · ${timelineDisplayLabel(settings)}`;
}

export function PerformanceMirror({ engine, view, theme, popupSort, onPopupSortChange }: Props) {
  const [settings, setSettings] = useState(() => normalizeSettings(loadSettings()));
  const timings = view === 'timings';
  const active = timings ? settings : problemsView(settings);
  const { timeline, customStart, customEnd, customContestFrom, customContestTo } = active;

  const resolvedTimeline = useMemo(
    () => resolveTimelineValue(timeline, customStart, customEnd, customContestFrom, customContestTo),
    [timeline, customStart, customEnd, customContestFrom, customContestTo],
  );
  const { modeData, deltaInfoByCategory } = usePerformanceData(engine, active.mode, resolvedTimeline);
  const deltaInfo = deltaInfoByCategory[active.category];

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  // Sidebar chevrons write to the same settings object from separate React roots.
  useEffect(() => {
    const sync = () => {
      const { friendsExpanded, friendSubmissionsExpanded } = normalizeSettings(loadSettings());
      setSettings(current =>
        current.friendsExpanded === friendsExpanded && current.friendSubmissionsExpanded === friendSubmissionsExpanded
          ? current
          : { ...current, friendsExpanded, friendSubmissionsExpanded },
      );
    };
    window.addEventListener(SETTINGS_CHANGED_EVENT, sync);
    return () => window.removeEventListener(SETTINGS_CHANGED_EVENT, sync);
  }, []);

  const updateSettings = (patch: Partial<ExtensionSettings>) => {
    setSettings(current => ({ ...current, ...(timings ? patch : toProblemsPatch(patch)) }));
  };

  return (
    <>
      <Controls key={view} settings={active} theme={theme} onChange={updateSettings} />
      <div className="cfpm-info" style={{ color: theme.muted }}>{infoText(active, modeData, deltaInfo)}</div>

      {timings ? (
        <div className="cfpm-table-scroll" style={{ marginBottom: 0 }}>
          <PerformanceTable
            modeData={modeData}
            category={active.category}
            deltaInfo={deltaInfo ?? null}
            theme={theme}
            popupSort={popupSort}
            onPopupSortChange={onPopupSortChange}
          />
        </div>
      ) : (
        <FrictionPanel
          modeData={modeData}
          category={active.category}
          settings={active}
          theme={theme}
          onSettingsChange={updateSettings}
          popupSort={popupSort}
          onPopupSortChange={onPopupSortChange}
        />
      )}
    </>
  );
}
