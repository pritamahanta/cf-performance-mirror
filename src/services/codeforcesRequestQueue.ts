import { withDeadline } from './deadline';

const REQUEST_GAP_MS = 2_100;
const API_LOCK = 'cfpm:codeforces-api-v1';
const NEXT_REQUEST_KEY = 'cfpm_api_next_request_v1';
export const WORKER_REPLY_TIMEOUT_MS = 20_000;
const MAX_RESERVATION_MS = WORKER_REPLY_TIMEOUT_MS + REQUEST_GAP_MS;

let nextRequestAt = 0;
let tabQueue: Promise<unknown> = Promise.resolve();

function sharedNextRequestAt(now: number): number {
  try {
    const stored = Number(globalThis.localStorage?.getItem(NEXT_REQUEST_KEY));
    if (Number.isFinite(stored) && stored <= now + MAX_RESERVATION_MS) {
      return stored;
    }
  } catch {
    /* Storage can be blocked or full. The tab still keeps its own pace. */
  }
  return 0;
}

function reserveNextRequest(at: number): void {
  nextRequestAt = at;
  try {
    globalThis.localStorage?.setItem(NEXT_REQUEST_KEY, String(at));
  } catch {
    /* A storage failure does not prevent requests. */
  }
}

async function waitForSlot(delay: number, signal?: AbortSignal): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const waiting = new Promise<void>(resolve => { timer = setTimeout(resolve, delay); });
    await withDeadline(waiting, 0, signal, 'Codeforces request');
  } finally {
    clearTimeout(timer);
  }
}

export async function withCodeforcesLock<T>(
  key: string,
  work: () => Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  const locks = globalThis.navigator?.locks;
  return locks ? locks.request(key, { signal }, work) : work();
}

/*
 * All API attempts, including retries, take a slot here. The saved reservation
 * survives switching or closing tabs. A worker request may start after the
 * message is sent, so reserve through its dispatch deadline until it replies.
 */
export function queueCodeforcesRequest<T>(
  start: (startBefore: number) => Promise<T>,
  signal?: AbortSignal,
  workerStartWindowMs = 0,
): Promise<T> {
  const dispatch = async () => {
    signal?.throwIfAborted();
    const now = Date.now();
    const wait = Math.min(MAX_RESERVATION_MS, Math.max(nextRequestAt, sharedNextRequestAt(now)) - now);
    if (wait > 0) await waitForSlot(wait, signal);
    signal?.throwIfAborted();

    const startBefore = Date.now() + workerStartWindowMs;
    reserveNextRequest(startBefore + REQUEST_GAP_MS);
    const reply = await start(startBefore);
    if (workerStartWindowMs > 0) reserveNextRequest(Date.now() + REQUEST_GAP_MS);
    return reply;
  };

  const result = tabQueue.then(() => withCodeforcesLock(API_LOCK, dispatch, signal));
  tabQueue = result.catch(() => undefined);
  return signal ? withDeadline(result, 0, signal, 'Codeforces request') : result;
}
