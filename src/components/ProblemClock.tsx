import { useEffect, useRef, useState } from 'react';
import type { CSSProperties, FormEvent } from 'react';
import {
  createProblemClock,
  formatClockTime,
  parseTimerDuration,
  problemClockReading,
  updateProblemClock,
} from '../domain/problemClock';
import type { ProblemClockAction } from '../domain/problemClock';
import { useTheme } from '../hooks/useTheme';
import { loadProblemClock, problemClockStorageKey, saveProblemClock } from '../services/problemClockStore';
import { CfpmMark, ChevronIcon } from './friends/shared';

const MODE_LABELS = { timer: 'Timer', stopwatch: 'Stopwatch' } as const;

export function ProblemClock({ problemKey }: { problemKey: string }) {
  const storageKey = problemClockStorageKey(problemKey);
  const [clock, setClock] = useState(() => loadProblemClock(storageKey) ?? createProblemClock());
  const [now, setNow] = useState(Date.now);
  const [expanded, setExpanded] = useState(false);
  const [durationDraft, setDurationDraft] = useState<string | null>(null);
  const [durationError, setDurationError] = useState(false);
  const clockRef = useRef(clock);
  const storageWritable = useRef(true);
  const theme = useTheme();
  const { mode } = clock;
  const reading = problemClockReading(clock, now);
  const clockText = formatClockTime(reading.seconds);
  const editableDuration = mode === 'timer' && !reading.started;

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (!storageWritable.current || (event.key !== storageKey && event.key !== null)) return;
      const next = loadProblemClock(storageKey) ?? createProblemClock();
      clockRef.current = next;
      setClock(next);
      setNow(Date.now());
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [storageKey]);

  useEffect(() => {
    if (!reading.running) return;

    let interval: number | undefined;
    const tick = () => setNow(Date.now());
    const sync = () => {
      window.clearInterval(interval);
      tick();
      interval = document.hidden ? undefined : window.setInterval(tick, 250);
    };

    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [reading.running]);

  const dispatch = (action: ProblemClockAction) => {
    const apply = () => {
      const persisted = storageWritable.current ? loadProblemClock(storageKey) : null;
      const previous = persisted ?? clockRef.current;
      const changedAt = Date.now();
      const next = updateProblemClock(previous, action, changedAt);
      if (next !== previous) storageWritable.current = saveProblemClock(storageKey, next);
      clockRef.current = next;
      setClock(next);
      setNow(changedAt);
    };

    const locks = navigator.locks;
    if (locks) void locks.request(storageKey, apply).catch(apply);
    else apply();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (reading.running) {
      dispatch({ type: 'pause', mode });
      return;
    }

    const duration = editableDuration
      ? parseTimerDuration(durationDraft ?? formatClockTime(clock.durationSeconds))
      : undefined;
    if (duration === null) {
      setDurationError(true);
      return;
    }
    dispatch({ type: 'start', mode, durationSeconds: duration });
    setDurationDraft(null);
    setDurationError(false);
  };

  const primaryLabel = reading.running ? 'Pause'
    : reading.complete ? 'Restart'
      : reading.started ? 'Resume' : 'Start';
  const colors = {
    '--cfpm-clock-bg': theme.bg,
    '--cfpm-clock-text': theme.text,
    '--cfpm-clock-border': theme.borderLight,
    '--cfpm-clock-muted': theme.mutedStrong,
    '--cfpm-clock-active': theme.btnActiveBg,
    '--cfpm-clock-active-text': theme.btnActiveText,
    '--cfpm-clock-active-border': theme.btnActiveBorder,
    '--cfpm-clock-alert': theme.waBadgeText,
    fontFamily: theme.fontFamily,
  } as CSSProperties;

  return (
    <section className="cfpm-clock" aria-label="CFPM problem clock" style={colors}>
      <button
        type="button"
        className="cfpm-clock-toggle"
        aria-expanded={expanded}
        aria-controls="cfpm-clock-controls"
        onClick={() => setExpanded(open => !open)}
      >
        <CfpmMark />
        <span>{MODE_LABELS[mode]}</span>
        <span className="cfpm-clock-summary">
          {!expanded && reading.started && !reading.complete && clockText}
          <span className="cfpm-clock-status" role="status">{reading.complete ? 'Time’s up' : ''}</span>
        </span>
        <ChevronIcon />
      </button>

      <form id="cfpm-clock-controls" hidden={!expanded} onSubmit={submit}>
        <div className="cfpm-clock-modes" role="group" aria-label="Clock mode">
          {(['timer', 'stopwatch'] as const).map(choice => (
            <button
              key={choice}
              type="button"
              aria-pressed={mode === choice}
              onClick={() => {
                dispatch({ type: 'select', mode: choice });
                setDurationError(false);
              }}
            >
              {MODE_LABELS[choice]}
            </button>
          ))}
        </div>

        <div className="cfpm-clock-row">
          {editableDuration ? (
            <label className="cfpm-clock-duration">
              <span>Duration <small>(min:sec)</small></span>
              <input
                type="text"
                value={durationDraft ?? formatClockTime(clock.durationSeconds)}
                maxLength={6}
                autoComplete="off"
                aria-invalid={durationError}
                aria-describedby={durationError ? 'cfpm-clock-error' : undefined}
                onChange={event => {
                  setDurationDraft(event.currentTarget.value);
                  setDurationError(false);
                }}
              />
            </label>
          ) : (
            <span className="cfpm-clock-time" role="timer" aria-label={mode === 'timer' ? 'Time remaining' : 'Elapsed time'}>
              {clockText}
            </span>
          )}

          <div className="cfpm-clock-actions">
            {reading.started && (
              <button
                type="button"
                onClick={() => {
                  dispatch({ type: 'reset', mode });
                  if (mode === 'timer') setDurationDraft(null);
                }}
              >
                Reset
              </button>
            )}
            <button className="cfpm-clock-primary" type="submit">{primaryLabel}</button>
          </div>
        </div>
        {durationError && (
          <div className="cfpm-clock-status" id="cfpm-clock-error" role="alert">Enter a duration from 0:01 to 999:59.</div>
        )}
      </form>
    </section>
  );
}
