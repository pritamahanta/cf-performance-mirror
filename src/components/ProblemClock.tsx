import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ChangeEvent, CSSProperties, FormEvent } from 'react';
import {
  createProblemClock,
  formatClockTime,
  parseTimerDuration,
  problemClockDeadline,
  problemClockReading,
  updateProblemClock,
} from '../domain/problemClock';
import type { ProblemClockAction } from '../domain/problemClock';
import { useWidgetVisibility } from '../hooks/useWidgetVisibility';
import { useTheme } from '../hooks/useTheme';
import { syncProblemClockAlert } from '../services/problemClockAlert';
import { loadProblemClock, loadProblemClockCollapsed, problemClockStorageKey, saveProblemClock, saveProblemClockCollapsed } from '../services/problemClockStore';
import { ClockModeIcon } from './ClockModeIcon';

const MODE_LABELS = { timer: 'Timer', stopwatch: 'Stopwatch' } as const;

type DurationFields = { hours: string; minutes: string };

export function ProblemClock({ problemKey }: { problemKey: string }) {
  const visible = useWidgetVisibility('problemClock');
  return visible ? <ProblemClockToolbar problemKey={problemKey} /> : null;
}

function ProblemClockToolbar({ problemKey }: { problemKey: string }) {
  const storageKey = problemClockStorageKey(problemKey);
  const [clock, setClock] = useState(() => loadProblemClock(storageKey) ?? createProblemClock());
  const [now, setNow] = useState(Date.now);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Collapsing is presentation-only: keep this component and its clock effects mounted.
  const [collapsed, setCollapsed] = useState(loadProblemClockCollapsed);
  const toolbarRef = useRef<HTMLElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const minutesEdited = useRef(false);
  const [durationDraft, setDurationDraft] = useState<DurationFields | null>(null);
  const [durationError, setDurationError] = useState(false);
  const clockRef = useRef(clock);
  const storageWritable = useRef(true);
  const theme = useTheme();
  const { mode } = clock;
  const reading = problemClockReading(clock, now);
  const urgent = mode === 'timer' && reading.seconds < 60;
  const showHours = mode === 'timer';
  const clockText = formatClockTime(reading.seconds, showHours);
  const modeLabel = MODE_LABELS[mode];
  const durationMinutes = Math.floor(clock.durationSeconds / 60);
  const duration = durationDraft ?? {
    hours: String(Math.floor(durationMinutes / 60) || ''),
    minutes: String(durationMinutes % 60).padStart(2, '0'),
  };

  // Measure the intrinsic controls, not the clipped animated wrapper.
  // This keeps the duration consistent even when the stopwatch gains digits.
  useLayoutEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const measure = () => {
      const width = controls.getBoundingClientRect().width;
      if (width > 0) {
        toolbarRef.current?.style.setProperty('--cfpm-clock-controls-width', `${width}px`);
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(controls);
    return () => observer.disconnect();
  }, [showHours, clockText.length, theme.fontFamily]);

  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
    setDurationDraft(null);
    setDurationError(false);
  }, []);

  useEffect(() => {
    if (!settingsOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !toolbarRef.current?.contains(event.target)) closeSettings();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      closeSettings();
      settingsButton.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [closeSettings, settingsOpen]);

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
    const restore = async () => {
      const saved = loadProblemClock(storageKey);
      const deadline = saved ? problemClockDeadline(saved) : null;
      if (deadline !== null && deadline > Date.now()) {
        await syncProblemClockAlert(problemKey, deadline);
      }
    };

    const locks = navigator.locks;
    if (locks) void locks.request(storageKey, restore).catch(restore);
    else void restore();
  }, [problemKey, storageKey]);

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
    const apply = async () => {
      const persisted = storageWritable.current ? loadProblemClock(storageKey) : null;
      const previous = persisted ?? clockRef.current;
      const changedAt = Date.now();
      const next = updateProblemClock(previous, action, changedAt);
      if (next !== previous) storageWritable.current = saveProblemClock(storageKey, next);
      clockRef.current = next;
      setClock(next);
      setNow(changedAt);

      const deadline = problemClockDeadline(next);
      if (deadline !== problemClockDeadline(previous)) {
        await syncProblemClockAlert(problemKey, deadline);
      }
    };

    const locks = navigator.locks;
    if (locks) void locks.request(storageKey, apply).catch(apply);
    else void apply();
  };

  const editDuration = (field: keyof DurationFields, event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget.value;
    const digit = (event.nativeEvent as InputEvent).data ?? '';
    // A click can collapse the selection over a prefilled minutes value.
    const replaceMinutes = field === 'minutes' && !minutesEdited.current && input.length > 2 && /^\d$/.test(digit);
    const value = replaceMinutes ? digit : input;
    if (!/^\d*$/.test(value)) return;
    const next = { ...duration, [field]: value };
    if (field === 'minutes' && value.length > 2) {
      next.hours += value.slice(0, -2);
      next.minutes = value.slice(-2);
    }
    if (next.hours.length > 2) return;
    if (field === 'minutes') minutesEdited.current = true;
    setDurationDraft(next);
    setDurationError(false);
  };

  const setDuration = (event: FormEvent) => {
    event.preventDefault();
    const durationSeconds = durationDraft
      ? parseTimerDuration(durationDraft.hours, durationDraft.minutes)
      : clock.durationSeconds;
    if (durationSeconds === null) {
      setDurationError(true);
      return;
    }
    dispatch({ type: 'configure', mode: 'timer', durationSeconds });
    closeSettings();
    settingsButton.current?.focus();
  };

  const primaryLabel = reading.running ? 'Pause'
    : reading.complete ? 'Restart'
      : reading.started ? 'Resume' : 'Start';
  // Keep intrinsic toolbar sizing independent of the host page and any older injected CSS.
  const toolbarStyle = {
    display: 'inline-flex',
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'center',
    width: 'max-content',
    boxSizing: 'border-box',
    gap: 0,
    marginBlockEnd: 0,
    '--cfpm-clock-bg': theme.bg,
    '--cfpm-clock-text': theme.text,
    '--cfpm-clock-border': theme.borderLight,
    '--cfpm-clock-muted': theme.mutedStrong,
    '--cfpm-clock-active': theme.btnActiveBg,
    '--cfpm-clock-active-text': theme.btnActiveText,
    '--cfpm-clock-active-border': theme.btnActiveBorder,
    '--cfpm-clock-alert': theme.waBadgeText,
    '--cfpm-clock-timer-icon': theme.tleFg,
    '--cfpm-clock-stopwatch-icon': theme.problemLink,
    fontFamily: theme.fontFamily,
  } as CSSProperties;

  return (
    <section ref={toolbarRef} className="cfpm-clock" aria-label="CFPM problem clock" data-show-hours={showHours} data-collapsed={collapsed} style={toolbarStyle}>
      <button
        type="button"
        className="cfpm-clock-icon cfpm-clock-toggle"
        aria-label={collapsed ? `Show ${mode}` : `Hide ${mode}`}
        title={collapsed ? `${modeLabel} ${clockText}${reading.complete ? ' — Time’s up' : ''}` : `Hide ${mode}`}
        aria-expanded={!collapsed}
        aria-controls="cfpm-clock-controls"
        data-mode={mode}
        data-complete={reading.complete}
        data-running={reading.running}
        data-urgent={urgent}
        style={collapsed ? { color: urgent ? theme.waBadgeText : theme.problemLink } : undefined}
        onClick={event => {
          if (!collapsed) event.currentTarget.focus();
          closeSettings();
          const next = !collapsed;
          setCollapsed(next);
          saveProblemClockCollapsed(next);
        }}
      >
        {collapsed ? <ClockModeIcon mode={mode} elapsedSeconds={Math.floor(reading.elapsedMs / 1000)} /> : (
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            <path d="m10 4-4 4 4 4" />
          </svg>
        )}
      </button>
      <span className="cfpm-clock-announcement" role="status">{reading.complete ? 'Time’s up' : ''}</span>
      <div
        id="cfpm-clock-controls"
        className="cfpm-clock-reveal"
        inert={collapsed}
        aria-hidden={collapsed}
        style={{
          display: 'block',
          flex: '0 0 auto',
          width: 'max-content',
          maxWidth: collapsed ? 0 : 'var(--cfpm-clock-controls-width, 240px)',
          overflow: 'hidden',
          opacity: collapsed ? 0 : 1,
          pointerEvents: collapsed ? 'none' : 'auto',
          transition: 'var(--cfpm-clock-transition, max-width 300ms cubic-bezier(.4, 0, .2, 1), opacity 220ms ease)',
        }}
      >
        {/* Keep the row horizontal even if another extension injects older clock CSS. */}
        <div ref={controlsRef} className="cfpm-clock-controls" style={{
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          flexWrap: 'nowrap',
          width: 'max-content',
          gap: 3,
          paddingInlineStart: 3,
        }}>
          <button
            type="button"
            className="cfpm-clock-icon"
            title={`${primaryLabel} ${mode}`}
            aria-label={`${primaryLabel} ${mode}`}
            onClick={() => dispatch({ type: reading.running ? 'pause' : 'start', mode })}
          >
            <span className={reading.running ? 'cfpm-clock-pause' : 'cfpm-clock-play'} aria-hidden="true" />
          </button>
          <span
            className="cfpm-clock-time"
            role="timer"
            aria-label={mode === 'timer' ? 'Time remaining' : 'Elapsed time'}
            title={reading.complete ? 'Time’s up' : `${modeLabel} ${clockText}`}
            data-complete={reading.complete}
            data-urgent={urgent}
            style={{ flex: '0 0 auto', minWidth: showHours ? 62 : 48, overflow: 'visible', textOverflow: 'clip', color: urgent ? theme.waBadgeText : undefined }}
          >
            {clockText}
          </span>
          <button
            type="button"
            className="cfpm-clock-icon cfpm-clock-reset"
            title={`Reset ${mode}`}
            aria-label={`Reset ${mode}`}
            disabled={!reading.started}
            onClick={() => dispatch({ type: 'reset', mode })}
          >
            <span aria-hidden="true">↺</span>
          </button>
          <button
            ref={settingsButton}
            type="button"
            className="cfpm-clock-icon cfpm-clock-options"
            aria-label="Clock settings"
            title="Clock settings"
            aria-expanded={settingsOpen}
            aria-controls="cfpm-clock-settings"
            onClick={() => settingsOpen ? closeSettings() : setSettingsOpen(true)}
          >
            <span aria-hidden="true">⋯</span>
          </button>
        </div>
      </div>
      <div id="cfpm-clock-settings" className="cfpm-clock-popover" hidden={!settingsOpen || collapsed}>
        <div className="cfpm-clock-modes" role="group" aria-label="Clock mode">
          {(['timer', 'stopwatch'] as const).map(choice => (
            <button
              key={choice}
              type="button"
              className={`cfpm-clock-mode-${choice}`}
              aria-label={MODE_LABELS[choice]}
              title={MODE_LABELS[choice]}
              aria-pressed={mode === choice}
              onClick={() => {
                dispatch({ type: 'select', mode: choice });
                setDurationDraft(null);
                setDurationError(false);
              }}
            >
              <ClockModeIcon mode={choice} />
            </button>
          ))}
        </div>
        {mode === 'timer' && (
          <form className="cfpm-clock-duration" aria-label="Timer duration" onSubmit={setDuration}>
            {(['hours', 'minutes'] as const).map(field => (
              <label key={field}>
                <input
                  type="text"
                  inputMode="numeric"
                  value={duration[field]}
                  placeholder="00"
                  autoComplete="off"
                  aria-label={field === 'hours' ? 'Hours' : 'Minutes'}
                  aria-invalid={durationError}
                  aria-describedby={durationError ? 'cfpm-clock-error' : undefined}
                  onFocus={event => {
                    if (field === 'minutes') minutesEdited.current = false;
                    event.currentTarget.select();
                  }}
                  onChange={event => editDuration(field, event)}
                />
                <small>{field === 'hours' ? 'hr' : 'min'}</small>
              </label>
            ))}
            <button type="submit">Set</button>
            {durationError && (
              <div id="cfpm-clock-error" role="alert">Enter a duration from 1 min to 99 hr 59 min.</div>
            )}
          </form>
        )}
      </div>
    </section>
  );
}
