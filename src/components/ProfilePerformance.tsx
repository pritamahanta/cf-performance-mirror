import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { PerformanceEngine } from '../domain/performanceEngine';
import { useTheme } from '../hooks/useTheme';
import { fetchContests, fetchUserDataset, UserFacingError } from '../services/codeforcesApi';
import { loadPerformanceView, savePerformanceView } from '../services/storage';
import type { PerformanceView } from '../types/settings';
import { PerformanceMirror } from './PerformanceMirror';
import type { SubmissionOrder } from './PerformanceMirror';
import { Sandbox } from './Sandbox';

const TABS = [
  { view: 'timings', label: 'Timings' },
  { view: 'problems', label: 'Problems' },
] as const;

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; engine: PerformanceEngine }
  | { status: 'error'; message: string };

export function ProfilePerformance({ handle }: { handle: string }) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(loadPerformanceView);
  const [loadState, setLoadState] = useState<LoadState | null>(null);
  const [popupSort, setPopupSort] = useState<Record<PerformanceView, SubmissionOrder>>({
    timings: 'time',
    problems: 'time',
  });
  const trigger = useRef<HTMLAnchorElement>(null);
  const activeTab = useRef<HTMLButtonElement>(null);
  const loading = useRef(false);
  const theme = useTheme();

  const load = async () => {
    if (loading.current) return;
    loading.current = true;
    setLoadState({ status: 'loading' });
    try {
      const [contests, dataset] = await Promise.all([fetchContests(), fetchUserDataset(handle)]);
      setLoadState({
        status: 'ready',
        engine: new PerformanceEngine({
          contestMap: Object.fromEntries(contests.map(contest => [contest.id, contest])),
          rawSubmissions: dataset.submissions,
          ratedContestSet: new Set(dataset.ratingHistory.map(change => change.contestId)),
          userRatingHistory: dataset.ratingHistory,
        }),
      });
    } catch (error) {
      setLoadState({
        status: 'error',
        message: error instanceof UserFacingError
          ? error.message
          : 'Could not connect to Codeforces. Please check your connection and try again.',
      });
    } finally {
      loading.current = false;
    }
  };

  const openPanel = () => {
    setOpen(true);
    if (!loadState) void load();
  };

  const closePanel = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);

  useEffect(() => {
    if (open) activeTab.current?.focus();
  }, [open]);

  const selectView = (next: PerformanceView) => {
    setView(next);
    savePerformanceView(next);
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    let next: PerformanceView;
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowRight':
        next = view === 'timings' ? 'problems' : 'timings';
        break;
      case 'Home':
        next = 'timings';
        break;
      case 'End':
        next = 'problems';
        break;
      default:
        return;
    }
    event.preventDefault();
    selectView(next);
    document.getElementById(`cfpm-performance-tab-${next}`)?.focus();
  };

  return (
    <>
      <a
        ref={trigger}
        className="cfpm-performance-trigger"
        href="#cfpm-performance"
        role="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={event => {
          event.preventDefault();
          openPanel();
        }}
        onKeyDown={event => {
          if (event.key === ' ') {
            event.preventDefault();
            openPanel();
          }
        }}
      >
        Performance
      </a>
      {open && (
        <Sandbox
          label="Performance"
          theme={theme}
          maxWidth={1120}
          onClose={closePanel}
          title={(
            <div className="cfpm-performance-header">
              <span className="cfpm-performance-mark" style={{ color: theme.muted }}>cfpm</span>
              <div className="cfpm-performance-tabs" role="tablist" aria-label="Performance views">
                {TABS.map(({ view: tab, label }) => (
                  <button
                    key={tab}
                    ref={tab === view ? activeTab : undefined}
                    id={`cfpm-performance-tab-${tab}`}
                    type="button"
                    role="tab"
                    aria-controls={`cfpm-performance-panel-${tab}`}
                    aria-selected={tab === view}
                    tabIndex={tab === view ? 0 : -1}
                    style={{
                      color: tab === view ? theme.btnActiveText : theme.text,
                      background: tab === view ? theme.btnActiveBg : 'transparent',
                    }}
                    onClick={() => selectView(tab)}
                    onKeyDown={onTabKeyDown}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        >
          {TABS.map(({ view: tab }) => (
            <div
              key={tab}
              id={`cfpm-performance-panel-${tab}`}
              role="tabpanel"
              aria-labelledby={`cfpm-performance-tab-${tab}`}
              hidden={view !== tab}
            >
              {view === tab && (loadState?.status === 'ready' ? (
                <PerformanceMirror
                  engine={loadState.engine}
                  view={view}
                  theme={theme}
                  popupSort={popupSort[view]}
                  onPopupSortChange={sort => setPopupSort(previous => ({ ...previous, [view]: sort }))}
                />
              ) : (
                <div className="cfpm-performance-status">
                  <p role="status">{loadState?.status === 'error' ? loadState.message : 'Loading…'}</p>
                  {loadState?.status === 'error' && (
                    <button type="button" className="cfpm-pill-btn" onClick={() => void load()}>Retry</button>
                  )}
                </div>
              ))}
            </div>
          ))}
        </Sandbox>
      )}
    </>
  );
}
