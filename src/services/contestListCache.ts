import type { CodeforcesContest } from '../types/codeforces';
import { withCodeforcesLock } from './codeforcesRequestQueue';

const CACHE_TTL_MS = 15 * 60_000;

interface CachedContestList {
  savedAt: number;
  contests: CodeforcesContest[];
}

const memory = new Map<string, CachedContestList>();
const pending = new Map<string, Promise<CodeforcesContest[]>>();

export function contestListLanguage(): 'en' | 'ru' | undefined {
  const doc = globalThis.document;
  const locale = doc?.documentElement.lang || doc?.querySelector('.format-time[data-locale]')?.getAttribute('data-locale');
  const language = locale?.toLowerCase().split('-')[0];
  return language === 'en' || language === 'ru' ? language : undefined;
}

function isFresh(entry: CachedContestList | undefined): entry is CachedContestList {
  if (!entry || typeof entry.savedAt !== 'number') return false;
  const age = Date.now() - entry.savedAt;
  return age >= 0 && age < CACHE_TTL_MS;
}

function isContestList(value: unknown): value is CodeforcesContest[] {
  return Array.isArray(value) && value.length > 0 && value.every(contest =>
    Number.isInteger(contest?.id) && typeof contest.name === 'string',
  );
}

function readCache(key: string): CodeforcesContest[] | undefined {
  const inMemory = memory.get(key);
  if (isFresh(inMemory)) return inMemory.contests;

  try {
    const raw = globalThis.localStorage?.getItem(key);
    if (!raw) return;
    const entry: CachedContestList | undefined = JSON.parse(raw) ?? undefined;
    if (isFresh(entry) && isContestList(entry.contests)) {
      memory.set(key, entry);
      return entry.contests;
    }
  } catch {
    /* An unreadable cache is a miss. */
  }
}

export function loadContestList(
  language: 'en' | 'ru' | undefined,
  fetchList: () => Promise<CodeforcesContest[]>,
): Promise<CodeforcesContest[]> {
  const key = `cfpm_contest_list_v1:${language ?? 'default'}`;
  const cached = readCache(key);
  if (cached) return Promise.resolve(cached);

  const running = pending.get(key);
  if (running) return running;

  const request = withCodeforcesLock(`cfpm:cache:${key}`, async () => {
    const fromAnotherTab = readCache(key);
    if (fromAnotherTab) return fromAnotherTab;

    const contests = await fetchList();
    if (isContestList(contests)) {
      const entry = { savedAt: Date.now(), contests };
      memory.set(key, entry);
      try {
        globalThis.localStorage?.setItem(key, JSON.stringify(entry));
      } catch {
        /* Use the in-memory copy if site storage is blocked or full. */
      }
    }
    return contests;
  }).finally(() => pending.delete(key));

  pending.set(key, request);
  return request;
}
