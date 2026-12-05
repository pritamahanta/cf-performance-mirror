import { parseProblemPage } from './friendSubmissions';

export type ClockMode = 'timer' | 'stopwatch';

interface ClockTrack {
  elapsedMs: number;
  startedAt: number | null;
}

export interface ProblemClockState {
  mode: ClockMode;
  durationSeconds: number;
  timer: ClockTrack;
  stopwatch: ClockTrack;
}

export type ProblemClockAction =
  | { type: 'select'; mode: ClockMode }
  | { type: 'configure'; mode: 'timer'; durationSeconds: number }
  | { type: 'start'; mode: ClockMode; durationSeconds?: number }
  | { type: 'pause'; mode: ClockMode }
  | { type: 'reset'; mode: ClockMode };

const DEFAULT_DURATION_SECONDS = 25 * 60;
const MAX_DURATION_SECONDS = (99 * 60 + 59) * 60;

export function problemClockKey(pathname: string): string | null {
  const problem = parseProblemPage(pathname);
  if (problem) return `contest/${problem.contestId}/${problem.index}`;

  const path = pathname.replace(/\/$/, '');
  const gym = /^\/(?:gym\/(\d+)\/problem|problemset\/gymProblem\/(\d+))\/([a-z][a-z0-9]*)$/i.exec(path);
  if (gym) return `gym/${gym[1] ?? gym[2]}/${gym[3].toUpperCase()}`;

  return /\/problem\/(?:\d+\/)?[a-z0-9]+$/i.test(path) ? path : null;
}

function stopped(elapsedMs = 0): ClockTrack {
  return { elapsedMs, startedAt: null };
}

export function createProblemClock(): ProblemClockState {
  return {
    mode: 'timer',
    durationSeconds: DEFAULT_DURATION_SECONDS,
    timer: stopped(),
    stopwatch: stopped(),
  };
}

function isDuration(seconds: unknown): seconds is number {
  return typeof seconds === 'number' && Number.isInteger(seconds) &&
    seconds > 0 && seconds <= MAX_DURATION_SECONDS;
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isTrack(value: unknown): value is ClockTrack {
  if (!value || typeof value !== 'object') return false;
  const track = value as Partial<ClockTrack>;
  return isTimestamp(track.elapsedMs) && (track.startedAt === null || isTimestamp(track.startedAt));
}

export function isProblemClockState(value: unknown): value is ProblemClockState {
  if (!value || typeof value !== 'object') return false;
  const state = value as Partial<ProblemClockState>;
  return (state.mode === 'timer' || state.mode === 'stopwatch') && isDuration(state.durationSeconds) &&
    isTrack(state.timer) && isTrack(state.stopwatch) &&
    (state.mode === 'timer' ? state.stopwatch : state.timer).startedAt === null;
}

export function parseTimerDuration(hours: string, minutes: string): number | null {
  const field = /^\d{0,2}$/;
  if (!field.test(hours) || !field.test(minutes)) return null;
  const minuteValue = Number(minutes);
  const duration = (Number(hours) * 60 + minuteValue) * 60;
  return minuteValue < 60 && isDuration(duration) ? duration : null;
}

export function formatClockTime(seconds: number, showHours = false): string {
  const minutes = Math.floor(seconds / 60);
  const minuteText = String(showHours ? minutes % 60 : minutes).padStart(2, '0');
  const secondText = String(seconds % 60).padStart(2, '0');
  const hourText = showHours ? `${String(Math.floor(minutes / 60)).padStart(2, '0')}:` : '';
  return `${hourText}${minuteText}:${secondText}`;
}

export function problemClockDeadline(state: ProblemClockState): number | null {
  const { startedAt, elapsedMs } = state.timer;
  return state.mode === 'timer' && startedAt !== null
    ? startedAt + state.durationSeconds * 1000 - elapsedMs
    : null;
}

export function problemClockReading(state: ProblemClockState, now: number) {
  const track = state[state.mode];
  const limit = state.mode === 'timer' ? state.durationSeconds * 1000 : Infinity;
  const currentRun = track.startedAt === null ? 0 : Math.max(0, now - track.startedAt);
  const elapsedMs = Math.min(limit, track.elapsedMs + currentRun);
  const complete = elapsedMs === limit;

  return {
    elapsedMs,
    complete,
    running: track.startedAt !== null && !complete,
    started: track.startedAt !== null || elapsedMs > 0,
    seconds: state.mode === 'timer' ? Math.ceil((limit - elapsedMs) / 1000) : Math.floor(elapsedMs / 1000),
  };
}

export function updateProblemClock(
  state: ProblemClockState,
  action: ProblemClockAction,
  now: number,
): ProblemClockState {
  const reading = problemClockReading(state, now);

  if (action.type === 'select') {
    if (action.mode === state.mode) return state;
    return { ...state, [state.mode]: stopped(reading.elapsedMs), mode: action.mode };
  }
  if (action.mode !== state.mode) return state;
  if (action.type === 'configure') {
    const { durationSeconds } = action;
    if (!isDuration(durationSeconds) || durationSeconds === state.durationSeconds) return state;
    return { ...state, durationSeconds, timer: stopped() };
  }
  if (action.type === 'reset') return { ...state, [state.mode]: stopped() };
  if (action.type === 'pause') {
    return reading.running ? { ...state, [state.mode]: stopped(reading.elapsedMs) } : state;
  }
  if (reading.running) return state;

  if (state.mode === 'timer' && (!reading.started || reading.complete)) {
    const durationSeconds = action.durationSeconds ?? state.durationSeconds;
    if (!isDuration(durationSeconds)) return state;
    return { ...state, durationSeconds, timer: { elapsedMs: 0, startedAt: now } };
  }
  return { ...state, [state.mode]: { elapsedMs: reading.elapsedMs, startedAt: now } };
}
