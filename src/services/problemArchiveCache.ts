import type { ArchiveProblem } from '../domain/problemset';
import { databaseOperation } from './indexedDbCache';
import { withCodeforcesLock } from './codeforcesRequestQueue';

const CACHE_KEY = 'cfpm:problemset:archive:v1';
const DB_NAME = 'cfpm-problem-archive-v1';
const STORE = 'public-archive';
const TTL = 15 * 60_000;
interface ArchiveCache { savedAt: number; problems: ArchiveProblem[] }
export interface SharedArchiveStore {
  read(): Promise<unknown>;
  write(entry: ArchiveCache): Promise<void>;
}


const indexedArchive: SharedArchiveStore = {
  read: () => databaseOperation(DB_NAME, STORE, 'readonly', store => store.get(CACHE_KEY)),
  async write(entry) { await databaseOperation(DB_NAME, STORE, 'readwrite', store => store.put(entry, CACHE_KEY)); },
};

function fresh(value: unknown, now: number): value is ArchiveCache {
  if (!value || typeof value !== 'object') return false;
  const { savedAt, problems } = value as Partial<ArchiveCache>;
  return typeof savedAt === 'number' && now >= savedAt && now - savedAt < TTL &&
    Array.isArray(problems) && problems.length > 0 &&
    problems.every(p => p && Number.isInteger(p.contestId) && typeof p.index === 'string' &&
      typeof p.name === 'string' && Array.isArray(p.tags) && p.tags.every(t => typeof t === 'string') &&
      (p.rating === undefined || p.rating === null || Number.isFinite(p.rating)) &&
      (p.solvedCount === null || Number.isFinite(p.solvedCount)));
}

type Lock = <T>(key: string, work: () => Promise<T>) => Promise<T>;

/* One pending fetch per document; a separate named lock lets other tabs
 * recheck the shared archive before taking a slot in the existing API queue. */
export function createProblemArchiveLoader(shared: SharedArchiveStore = indexedArchive, lock: Lock = withCodeforcesLock) {
  let memory: ArchiveCache | undefined;
  let pending: Promise<ArchiveProblem[]> | undefined;

  return (fetchArchive: () => Promise<ArchiveProblem[]>, storage?: Storage, now?: number): Promise<ArchiveProblem[]> => {
    const clock = () => now ?? Date.now();
    if (memory && clock() >= memory.savedAt && clock() - memory.savedAt < TTL) return Promise.resolve(memory.problems);
    if (pending) return pending;
    const load = async (): Promise<ArchiveProblem[]> => {
      // Recheck inside the lock: another tab may have filled the cache.
      try {
        const cached = await shared.read();
        if (fresh(cached, clock())) { memory = cached; return cached.problems; }
      } catch { /* fall back to the previous per-tab cache */ }
      try {
        const legacy: unknown = JSON.parse(storage?.getItem(CACHE_KEY) ?? 'null');
        if (fresh(legacy, clock())) {
          memory = legacy;
          try { await shared.write(legacy); } catch { /* keep the original TTL */ }
          return legacy.problems;
        }
      } catch { /* invalid/blocked session storage */ }
      const problems = await fetchArchive();
      const entry = {
        savedAt: clock(),
        problems: problems.map(({ contestId, index, name, rating, tags, solvedCount }) => ({ contestId, index, name, rating, tags, solvedCount })),
      };
      if (fresh(entry, clock())) {
        memory = entry;
        try {
          await shared.write(entry);
        } catch {
          try { storage?.setItem(CACHE_KEY, JSON.stringify(entry)); } catch { /* quota/privacy restrictions */ }
        }
      }
      return problems;
    };
    // A storage lock failure should not make the archive unavailable. Do not
    // retry a failed API call here: only fall back if the lock never ran work.
    let started = false;
    pending = Promise.resolve().then(() => lock('cfpm:cache:public-problem-archive', () => {
      started = true;
      return load();
    })).catch(error => {
      if (!started) return load();
      throw error;
    }).finally(() => { pending = undefined; });
    return pending;
  };
}

export const loadProblemArchive = createProblemArchiveLoader();
