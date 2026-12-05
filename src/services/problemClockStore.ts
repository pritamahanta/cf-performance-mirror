import { isProblemClockState } from '../domain/problemClock';
import type { ProblemClockState } from '../domain/problemClock';

export const PROBLEM_CLOCK_VISIBILITY_KEY = 'cfpm_problem_clock_visible';
export const PROBLEM_CLOCK_VISIBILITY_CHANGED = 'cfpm:clock-visibility-changed';

export function loadProblemClockVisibility(): boolean {
  try {
    return localStorage.getItem(PROBLEM_CLOCK_VISIBILITY_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function saveProblemClockVisibility(visible: boolean): void {
  try {
    localStorage.setItem(PROBLEM_CLOCK_VISIBILITY_KEY, String(visible));
    window.dispatchEvent(new Event(PROBLEM_CLOCK_VISIBILITY_CHANGED));
  } catch {
    /* The change can still be reflected on the current page. */
  }
}

export function problemClockStorageKey(problemKey: string): string {
  return `cfpm_problem_clock_v1:${problemKey}`;
}

export function loadProblemClock(key: string): ProblemClockState | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    return isProblemClockState(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveProblemClock(key: string, state: ProblemClockState): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}
