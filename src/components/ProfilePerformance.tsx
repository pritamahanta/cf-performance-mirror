import { useCallback, useRef, useState } from 'react';
import { PerformanceEngine } from '../domain/performanceEngine';
import { useTheme } from '../hooks/useTheme';
import { fetchContests, fetchUserDataset, UserFacingError } from '../services/codeforcesApi';
import { PerformanceMirror } from './PerformanceMirror';
import type { SubmissionOrder } from './PerformanceMirror';
import { Sandbox } from './Sandbox';

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; engine: PerformanceEngine }
  | { status: 'error'; message: string };

export function ProfilePerformance({ handle }: { handle: string }) {
  const [open, setOpen] = useState(false);
  const [loadState, setLoadState] = useState<LoadState | null>(null);
  const [popupSort, setPopupSort] = useState<SubmissionOrder>('time');
  const trigger = useRef<HTMLAnchorElement>(null);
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
        Timings
      </a>
      {open && (
        <Sandbox
          label="Timings"
          theme={theme}
          maxWidth={1120}
          onClose={closePanel}
          title="Timings"
        >
          {loadState?.status === 'ready' ? (
            <PerformanceMirror engine={loadState.engine} theme={theme}
              popupSort={popupSort} onPopupSortChange={setPopupSort} />
          ) : (
            <div className="cfpm-performance-status">
              <p role="status">{loadState?.status === 'error' ? loadState.message : 'Loading…'}</p>
              {loadState?.status === 'error' && <button type="button" className="cfpm-pill-btn" onClick={() => void load()}>Retry</button>}
            </div>
          )}
        </Sandbox>
      )}
    </>
  );
}
