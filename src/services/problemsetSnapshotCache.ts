import type { ArchiveProblem } from '../domain/problemset';
import type { CodeforcesContest, CodeforcesSubmission } from '../types/codeforces';
import { databaseOperation } from './indexedDbCache';
import { contestListLanguage } from './contestListCache';

const DB = 'cfpm-problemset-snapshot-v1';
const STORE = 'snapshot';
const KEY = 'latest';
export const SNAPSHOT_MAX_AGE = 24 * 60 * 60_000;

export type ProblemsetSnapshot = {
  savedAt: number;
  submissions: CodeforcesSubmission[];
  contests: CodeforcesContest[];
  archive: ArchiveProblem[];
};
type RecordEntry = ProblemsetSnapshot & { handle: string; language: string };

function valid(entry: unknown, handle: string, language: string, now: number): entry is RecordEntry {
  if (!entry || typeof entry !== 'object') return false;
  const x = entry as Partial<RecordEntry>;
  return x.handle === handle && x.language === language &&
    typeof x.savedAt === 'number' && Number.isFinite(x.savedAt) && now >= x.savedAt && now - x.savedAt < SNAPSHOT_MAX_AGE &&
    Array.isArray(x.archive) && x.archive.length > 0 && x.archive.every(p =>
      p && Number.isInteger(p.contestId) && typeof p.index === 'string' && typeof p.name === 'string' &&
      Array.isArray(p.tags) && p.tags.every(t => typeof t === 'string') &&
      (p.rating == null || Number.isFinite(p.rating)) && (p.solvedCount === null || Number.isFinite(p.solvedCount))) &&
    Array.isArray(x.contests) && x.contests.every(c => c && Number.isInteger(c.id) && typeof c.name === 'string') &&
    Array.isArray(x.submissions) && x.submissions.every(s => s && Number.isInteger(s.id) &&
      Number.isFinite(s.creationTimeSeconds) && s.problem && typeof s.problem.index === 'string' &&
      typeof s.problem.name === 'string' && (s.problem.contestId === undefined || Number.isInteger(s.problem.contestId)));
}

export async function readProblemsetSnapshot(handle: string): Promise<ProblemsetSnapshot | null> {
  if (!handle) return null;
  const language = contestListLanguage() ?? 'default';
  try {
    const entry = await databaseOperation(DB, STORE, 'readonly', store => store.get(KEY));
    if (!valid(entry, handle.toLowerCase(), language, Date.now())) return null;
    // Old snapshots can contain rated contest IDs; ignore them without
    // invalidating the cached archive and submission history.
    const { savedAt, submissions, contests, archive } = entry;
    return { savedAt, submissions, contests, archive };
  } catch { return null; }
}

export async function saveProblemsetSnapshot(handle: string, snapshot: ProblemsetSnapshot): Promise<void> {
  if (!handle) return;
  const language = contestListLanguage() ?? 'default';
  // Only retain the public submission fields used by the filters and attempt popup,
  // not the raw API response (which can contain additional party metadata).
  const entry: RecordEntry = {
    savedAt: snapshot.savedAt, contests: snapshot.contests, archive: snapshot.archive,
    handle: handle.toLowerCase(), language,
    submissions: snapshot.submissions.map(s => ({
      id: s.id, contestId: s.contestId, creationTimeSeconds: s.creationTimeSeconds, verdict: s.verdict,
      problem: { contestId: s.problem?.contestId, index: s.problem?.index, name: s.problem?.name, tags: s.problem?.tags },
      author: s.author ? { participantType: s.author.participantType } : undefined,
    })),
  };
  if (!valid(entry, entry.handle, language, Date.now())) return;
  try {
    // One bounded slot per Codeforces origin. A different account/locale
    // cannot read the previous snapshot; a later successful load replaces it.
    await databaseOperation(DB, STORE, 'readwrite', store => store.put(entry, KEY));
  } catch { /* IndexedDB is optional; the live dataset is still usable. */ }
}
