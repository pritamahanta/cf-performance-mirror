import type { ClockMode } from '../domain/problemClock';

export function ClockModeIcon({ mode }: { mode: ClockMode }) {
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
          <path d="M12 7v5h5m-.5-7.5 2 2M20 8l.75 2.25" />
        </>
      ) : (
        <>
          <circle cx="12" cy="13" r="7.5" />
          <path d="M9.5 2.5h5M12 2.5v3m5.25 2.25L19 6m-7 4v3l2 1.5" />
        </>
      )}
    </svg>
  );
}
