import { isProblemClockState } from '../domain/problemClock';
import type { ProblemClockState } from '../domain/problemClock';

export const PROBLEM_CLOCK_VISIBILITY_KEY = 'cfpm_problem_clock_visible';
// Read the existing preference when the extension upgrades to toolbar settings.
export function loadProblemClockVisibility(): boolean {
  try {
    return localStorage.getItem(PROBLEM_CLOCK_VISIBILITY_KEY) !== 'false';
  } catch {
    return true;
  }
}

// A single presentation preference for newly opened problem pages.
export const PROBLEM_CLOCK_COLLAPSED_KEY = 'cfpm_problem_clock_collapsed';

export function loadProblemClockCollapsed(): boolean {
  try {
    return localStorage.getItem(PROBLEM_CLOCK_COLLAPSED_KEY) === 'true';
  } catch {
    return false;
  }
}

export function saveProblemClockCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(PROBLEM_CLOCK_COLLAPSED_KEY, String(collapsed));
  } catch {
    // The clock remains interactive if site storage is blocked or full.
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
