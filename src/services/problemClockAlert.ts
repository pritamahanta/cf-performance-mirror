import { withDeadline } from './deadline';

type ClockRuntime = { sendMessage: (message: unknown) => Promise<unknown> };

export async function syncProblemClockAlert(problemKey: string, deadline: number | null): Promise<void> {
  const extension = globalThis as typeof globalThis & {
    browser?: { runtime?: ClockRuntime };
    chrome?: { runtime?: ClockRuntime };
  };
  const runtime = extension.browser?.runtime ?? extension.chrome?.runtime;
  if (!runtime?.sendMessage) return;

  try {
    await withDeadline(
      runtime.sendMessage({ type: 'CFPM_SYNC_TIMER_ALERT', problemKey, deadline }),
      2_000,
    );
  } catch {
    /* The inline clock still works while the extension reloads. */
  }
}
