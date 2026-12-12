import type { ArchiveProblem } from '../domain/problemset';

const CACHE_KEY = 'cfpm:problemset:archive:v1';
const TTL = 15 * 60_000;
interface ArchiveCache { savedAt: number; problems: ArchiveProblem[] }

export async function loadProblemArchive(fetchArchive: () => Promise<ArchiveProblem[]>, storage?: Storage, now = Date.now()): Promise<ArchiveProblem[]> {
  try {
    const cache = JSON.parse(storage?.getItem(CACHE_KEY) ?? 'null') as ArchiveCache | null;
    if (cache && now >= cache.savedAt && now - cache.savedAt < TTL &&
        Array.isArray(cache.problems) && cache.problems.length > 0 &&
        cache.problems.every(p => Number.isInteger(p.contestId) && typeof p.index === 'string' && typeof p.name === 'string' && Array.isArray(p.tags))) return cache.problems;
  } catch { /* private mode, invalid data, or unavailable storage */ }
  const problems = await fetchArchive();
  try {
    storage?.setItem(CACHE_KEY, JSON.stringify({ savedAt: now, problems: problems.map(({ contestId, index, name, rating, tags, solvedCount }) => ({ contestId, index, name, rating, tags, solvedCount })) }));
  } catch { /* quota or privacy restrictions do not block the current page */ }
  return problems;
}
