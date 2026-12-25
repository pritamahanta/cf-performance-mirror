import type { ClockMode } from '../domain/problemClock';

export function ClockModeIcon({ mode, elapsedSeconds }: { mode: ClockMode; elapsedSeconds?: number }) {
  // One real elapsed second advances the hand by six degrees. Settings icons
  // omit elapsedSeconds and keep their existing static appearance.
  const angle = elapsedSeconds === undefined ? null : (elapsedSeconds % 60) * 6;
  const center = mode === 'timer' ? 12 : 13;
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      {mode === 'timer' ? (
        <>
          <path d="M12 3.5a8.5 8.5 0 1 0 8.5 8.5" />
          <path d="M16.5 4.5l2 2M20 8l.75 2.25" />
          {angle === null ? <path d="M12 7v5h5" /> : <path d="M12 12h4" />}
        </>
      ) : (
        <>
          <circle cx="12" cy="13" r="7.5" />
          <path d="M9.5 2.5h5M12 2.5v3m5.25 2.25L19 6" />
          {angle === null ? <path d="M12 10v3l2 1.5" /> : <path d="M12 13l2 1.5" />}
        </>
      )}
      {angle !== null && (
        <path className="cfpm-clock-live-hand"
          d={mode === 'timer' ? 'M12 12v-5' : 'M12 13v-4'}
          transform={`rotate(${angle} 12 ${center})`}
        />
      )}
    </svg>
  );
}
