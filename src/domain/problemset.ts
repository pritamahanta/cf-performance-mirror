import { classifyContest, type ContestCategory } from './classification';
import type { CodeforcesContest, CodeforcesProblem, CodeforcesSubmission } from '../types/codeforces';

export interface ArchiveProblem extends CodeforcesProblem { contestId: number; solvedCount: number | null }
export interface PersonalProblem {
  submissions: CodeforcesSubmission[];
  solved: boolean;
  attemptedInContest: boolean;
  solvedInContest: boolean;
  errors: number;
}
export type PersonalStatus = 'untouched' | 'attempted' | 'solved' | 'upsolved';
export type PersonalFilterStatus = 'all' | 'untouched' | 'attempted' | 'attempted-unsolved' | 'solved';
export type StatusScope = 'all' | 'contest' | 'practice';
export type PersonalSort = 'default' | 'rating-asc' | 'rating-desc' | 'errors-asc' | 'errors-desc';
export type SortDirection = 'off' | 'asc' | 'desc';

export function normalizePersonalSort(sort: unknown, legacyErrorsFirst: unknown = false): PersonalSort {
  if (sort === 'default' || sort === 'rating-asc' || sort === 'rating-desc' || sort === 'errors-asc' || sort === 'errors-desc') return sort;
  return legacyErrorsFirst === true ? 'errors-desc' : 'default';
}

export function normalizePersonalSortOrders(rating: unknown, attempts: unknown, legacySort: unknown, legacyErrorsFirst: unknown = false): { ratingOrder: SortDirection; attemptOrder: SortDirection } {
  const previous = normalizePersonalSort(legacySort, legacyErrorsFirst);
  const valid = (value: unknown): value is SortDirection => value === 'off' || value === 'asc' || value === 'desc';
  return {
    ratingOrder: valid(rating) ? rating : previous === 'rating-asc' ? 'asc' : previous === 'rating-desc' ? 'desc' : 'off',
    attemptOrder: valid(attempts) ? attempts : previous === 'errors-asc' ? 'asc' : previous === 'errors-desc' ? 'desc' : 'off',
  };
}

export function normalizePersonalStatus(status: unknown, scope: unknown): { status: PersonalFilterStatus; statusScope: StatusScope } {
  // Migrate previous saved dropdown values to the five simplified choices.
  if (status === 'pending') return { status: 'attempted-unsolved', statusScope: 'contest' };
  if (status === 'upsolved') return { status: 'solved', statusScope: 'practice' };
  if (status === 'unsolved') return { status: 'attempted-unsolved', statusScope: 'all' };
  if (status === 'solved' || status === 'attempted-unsolved') return {
    status, statusScope: scope === 'contest' || scope === 'practice' ? scope : 'all',
  };
  if (status === 'untouched' || status === 'attempted') return { status, statusScope: 'all' };
  return { status: 'all', statusScope: 'all' };
}

export interface ArchiveFilters {
  status: 'all' | 'attempted' | 'attempted-unsolved' | 'pending' | 'solved' | 'unsolved' | 'upsolved' | 'untouched';
  statusScope: StatusScope;
  division: 'all' | ContestCategory;
  positions: string;
  minErrors: number;
  minRating: string;
  maxRating: string;
  include: string[];
  match: 'all' | 'any';
  sort: 'newest' | 'errors' | 'errors-asc' | 'errors-desc' | 'rating-asc' | 'rating-desc' | 'solved-count' | 'solved-count-asc';
  errorTieBreak?: 'asc' | 'desc';
  releaseOrder?: SortDirection;
}
export const DEFAULT_ARCHIVE_FILTERS: ArchiveFilters = {
  status: 'all', statusScope: 'all', division: 'all', positions: '', minErrors: 0, minRating: '', maxRating: '',
  include: [], match: 'all', sort: 'newest',
};
export function problemKey(contestId: number, index: string): string {
  return `${contestId}-${index.toUpperCase()}`;
}
export function isWrong(verdict?: string): boolean {
  return !!verdict && !['OK', 'TESTING', 'SUBMITTED', 'SKIPPED'].includes(verdict);
}
export function isOriginalContestSubmission(s: CodeforcesSubmission, contest?: CodeforcesContest): boolean {
  return !!contest && Number.isFinite(contest.startTimeSeconds) && contest.durationSeconds > 0 &&
    s.creationTimeSeconds >= contest.startTimeSeconds && s.creationTimeSeconds <= contest.startTimeSeconds + contest.durationSeconds &&
    (!s.author?.participantType || ['CONTESTANT', 'OUT_OF_COMPETITION'].includes(s.author.participantType));
}
export type AttemptSource = 'all' | 'contest' | 'practice' | 'rated' | 'unrated';
export function matchesAttemptScope(entry: PersonalProblem | undefined, contests: ReadonlyMap<number, CodeforcesContest>, rated: ReadonlySet<number>, source: AttemptSource, months: string, now = Date.now() / 1000): boolean {
  if (source === 'all' && months === 'all') return true;
  const cutoff = months === 'all' ? 0 : now - Number(months) * 30 * 86400;
  return !!entry?.submissions.some(s => {
    if (s.creationTimeSeconds < cutoff || s.creationTimeSeconds > now) return false;
    const contestId = s.problem.contestId ?? 0;
    const inContest = isOriginalContestSubmission(s, contests.get(contestId));
    if (source === 'contest') return inContest;
    if (source === 'practice') return !inContest;
    if (source === 'rated') return inContest && rated.has(contestId);
    if (source === 'unrated') return inContest && !rated.has(contestId);
    return true;
  });
}
/* The untouched state cannot have submission-based constraints. Keep this
 * invariant across changes, saved settings and application, not just the UI. */
export function normalizePersonalFilterContext<T extends {
  status: PersonalFilterStatus; statusScope: StatusScope; source: AttemptSource;
  months: string; minErrors: number; ratingOrder: SortDirection; attemptOrder: SortDirection;
}>(filters: T): T {
  const normalized = { ...filters, ...normalizePersonalStatus(filters.status, filters.statusScope) };
  return normalized.status === 'untouched'
    ? { ...normalized, source: 'all', months: 'all', minErrors: 0, attemptOrder: 'off' }
    : normalized;
}

export function problemPositionTokens(value: string): string[] {
  return Array.from(new Set(value.toUpperCase().split(/[\s,]+/).filter(Boolean)));
}

export function invalidProblemPositions(value: string, archive: readonly ArchiveProblem[]): string[] {
  const tokens = problemPositionTokens(value);
  if (!tokens.length) return [];
  const indexes = new Set<string>();
  for (const p of archive) {
    const index = p.index.toUpperCase();
    indexes.add(index);
    const letter = /^([A-Z])[0-9]+$/.exec(index)?.[1];
    if (letter) indexes.add(letter);
  }
  return tokens.filter(token => !indexes.has(token));
}

/* Native hide-solved is authoritative; includes intersect rather than
 * contradict each other, so empty topic combinations only need a preview. */
export function personalFilterConflicts(filters: { status: PersonalFilterStatus }, native: Partial<ArchiveFilters>): string[] {
  return filters.status === 'solved' && native.status === 'unsolved'
    ? ['Turn off Codeforces’ Hide solved setting to select Solved.'] : [];
}

export function buildPersonalProblems(submissions: readonly CodeforcesSubmission[], contests: ReadonlyMap<number, CodeforcesContest>): Map<string, PersonalProblem> {
  const result = new Map<string, PersonalProblem>();
  const seen = new Set<number>();
  for (const s of submissions) {
    const id = s.problem?.contestId;
    if (!id || !s.problem.index || seen.has(s.id)) continue;
    seen.add(s.id);
    const key = problemKey(id, s.problem.index);
    let entry = result.get(key);
    if (!entry) {
      entry = { submissions: [], solved: false, attemptedInContest: false, solvedInContest: false, errors: 0 };
      result.set(key, entry);
    }
    const contest = contests.get(id);
    const inContest = isOriginalContestSubmission(s, contest);
    entry.submissions.push(s);
    if (s.verdict === 'OK') entry.solved = true;
    if (inContest) {
      entry.attemptedInContest = true;
      if (s.verdict === 'OK') entry.solvedInContest = true;
    }
    if (isWrong(s.verdict)) entry.errors++;
  }
  return result;
}
export function personalStatus(p?: PersonalProblem): PersonalStatus {
  if (!p) return 'untouched';
  if (!p.solved) return 'attempted';
  return p.attemptedInContest && !p.solvedInContest ? 'upsolved' : 'solved';
}
export function filterArchive(archive: readonly ArchiveProblem[], personal: ReadonlyMap<string, PersonalProblem>, contests: ReadonlyMap<number, CodeforcesContest>, filters: ArchiveFilters, sortResults = true): ArchiveProblem[] {
  const positions = problemPositionTokens(filters.positions);
  const result = archive.filter(p => {
    const entry = personal.get(problemKey(p.contestId, p.index));
    const status = personalStatus(entry);
    if (filters.status === 'attempted' && !entry) return false;
    if (filters.status === 'attempted-unsolved' && (!entry || entry.solved)) return false;
    if (filters.status === 'pending' && (!entry?.attemptedInContest || entry.solved)) return false;
    if (filters.status === 'solved' && !entry?.solved) return false;
    if (filters.status === 'unsolved' && entry?.solved) return false;
    if (filters.status === 'upsolved' && status !== 'upsolved') return false;
    if (filters.status === 'untouched' && entry) return false;
    // Personal Unsolved means touched and still without an accepted solution.
    // The native hide-solved filter deliberately remains broader (untouched too).
    if (filters.statusScope !== 'all' && entry) {
      if (filters.status === 'solved' && (filters.statusScope === 'contest' ? !entry.solvedInContest : entry.solvedInContest)) return false;
      if (filters.status === 'attempted-unsolved') {
        const attempted = filters.statusScope === 'contest'
          ? entry.attemptedInContest
          : entry.submissions.some(s => !isOriginalContestSubmission(s, contests.get(s.problem.contestId ?? 0)));
        if (!attempted) return false;
      }
    }
    if (filters.division !== 'all' && classifyContest(contests.get(p.contestId)) !== filters.division) return false;
    if (positions.length && !positions.some(pos => p.index.toUpperCase() === pos || (/^[A-Z]$/.test(pos) && new RegExp('^' + pos + '[0-9]+$').test(p.index.toUpperCase())))) return false;
    if ((entry?.errors ?? 0) < filters.minErrors) return false;
    if (filters.minRating !== '' && (!p.rating || p.rating < Number(filters.minRating))) return false;
    if (filters.maxRating !== '' && (!p.rating || p.rating > Number(filters.maxRating))) return false;
    if (filters.include.length && !filters.include[filters.match === 'all' ? 'every' : 'some'](tag => p.tags.includes(tag))) return false;
    return true;
  });
  if (!sortResults) return result;
  const newest = (a: ArchiveProblem, b: ArchiveProblem) => b.contestId - a.contestId || a.index.localeCompare(b.index, undefined, { numeric: true });
  // Codeforces exposes contest start times, not individual problem release times.
  // Keep the existing ID-based default when this explicit sort is disabled.
  const releaseOrder = filters.releaseOrder;
  const releaseTime = (p: ArchiveProblem) => {
    const start = contests.get(p.contestId)?.startTimeSeconds;
    return typeof start === 'number' && Number.isFinite(start) && start > 0 ? start : null;
  };
  const chronological = releaseOrder === 'asc' || releaseOrder === 'desc'
    ? (a: ArchiveProblem, b: ArchiveProblem) => {
        const aTime = releaseTime(a), bTime = releaseTime(b);
        // Unknown dates go last in either direction; equal dates use a
        // deterministic contest-ID order and natural problem-index order.
        if (aTime === null && bTime !== null) return 1;
        if (bTime === null && aTime !== null) return -1;
        const direction = releaseOrder === 'asc' ? 1 : -1;
        return direction * ((aTime ?? 0) - (bTime ?? 0) || a.contestId - b.contestId)
          || a.index.localeCompare(b.index, undefined, { numeric: true });
      }
    : newest;
  const errorDifference = (a: ArchiveProblem, b: ArchiveProblem) =>
    (personal.get(problemKey(a.contestId, a.index))?.errors ?? 0) - (personal.get(problemKey(b.contestId, b.index))?.errors ?? 0);
  return result.sort((a, b) => {
    if (filters.sort === 'errors' || filters.sort === 'errors-asc' || filters.sort === 'errors-desc') {
      return (filters.sort === 'errors-asc' ? 1 : -1) * errorDifference(a, b) || chronological(a,b);
    }
    if (filters.sort === 'rating-asc' || filters.sort === 'rating-desc') {
      // Keep unrated problems at the end, regardless of sort direction.
      const ratingDifference = a.rating == null || b.rating == null
        ? Number(a.rating == null) - Number(b.rating == null)
        : (filters.sort === 'rating-asc' ? a.rating - b.rating : b.rating - a.rating);
      if (ratingDifference) return ratingDifference;
      // When both controls are selected, break equal-rating ties by errors.
      const errorTie = filters.errorTieBreak ? (filters.errorTieBreak === 'asc' ? 1 : -1) * errorDifference(a,b) : 0;
      return errorTie || chronological(a,b);
    }
    if (filters.sort === 'solved-count' || filters.sort === 'solved-count-asc') return (filters.sort === 'solved-count' ? 1 : -1) * ((b.solvedCount ?? -1) - (a.solvedCount ?? -1)) || chronological(a,b);
    return chronological(a,b);
  });
}
/** One consistent completion percentage and colour band for practice progress. */
const PRACTICE_PROGRESS_COLORS = { red: '#d32f2f', orange: '#e67e22', yellow: '#d4a017', green: '#2e9d57' } as const;

export function practiceProgress(solved: number, total: number): { percent: number; label: string; band: keyof typeof PRACTICE_PROGRESS_COLORS; color: string } {
  const percent = total > 0 ? Math.max(0, Math.min(100, solved / total * 100)) : 0;
  const band = percent < 25 ? 'red' : percent < 50 ? 'orange' : percent < 75 ? 'yellow' : 'green';
  // Do not show 100% before the last problem is solved, or 0% after a solve.
  const rounded = Math.round(percent * 10) / 10;
  const label = percent > 0 && rounded === 0 ? '<0.1%' : percent < 100 && rounded === 100 ? '>99.9%' : `${rounded}%`;
  return { percent, label, band, color: PRACTICE_PROGRESS_COLORS[band] };
}

export function chooseUnsolved(problems: readonly ArchiveProblem[], personal: ReadonlyMap<string, PersonalProblem>, random = Math.random): ArchiveProblem | undefined {
  const candidates = problems.filter(p => !personal.get(problemKey(p.contestId, p.index))?.solved);
  return candidates[Math.floor(random() * candidates.length)];
}
export function parseArchive(value: unknown): ArchiveProblem[] {
  const data = value as { problems?: CodeforcesProblem[]; problemStatistics?: { contestId: number; index: string; solvedCount: number }[] } | null;
  if (!Array.isArray(data?.problems) || !Array.isArray(data?.problemStatistics)) throw new Error('Incomplete problemset data.');
  const counts = new Map(data.problemStatistics.map(p => [problemKey(p.contestId, p.index), p.solvedCount]));
  const unique = new Map<string, ArchiveProblem>();
  for (const p of data.problems) {
    if (!Number.isInteger(p.contestId) || p.contestId! <= 0 || p.contestId! >= 100001 || !p.index || !Array.isArray(p.tags)) continue;
    const key = problemKey(p.contestId!, p.index);
    unique.set(key, { ...p, contestId: p.contestId!, solvedCount: counts.get(key) ?? null });
  }
  return [...unique.values()];
}

/* Codeforces applies difficulty and selected topics through its tags query. */
export function readNativeArchiveFilters(search: string, hideSolved: boolean, orTags: boolean): Partial<ArchiveFilters> {
  const query = new URLSearchParams(search);
  const tokens = query.getAll('tags').flatMap(value => value.split(/[,;]/)).map(t => t.trim()).filter(Boolean);
  const ratings = tokens.find(t => /^\d+-\d+$/.test(t));
  const [minRating, maxRating] = ratings?.split('-') ?? ['', ''];
  const order = (query.get('order') ?? '').toUpperCase();
  const sort = order.includes('RATING') ? (order.includes('DESC') ? 'rating-desc' : 'rating-asc')
    : order.includes('SOLVED') ? (order.includes('ASC') ? 'solved-count-asc' : 'solved-count') : 'newest';
  return {
    minRating, maxRating,
    include: tokens.filter(t => t !== ratings),
    match: orTags || /^(true|on|1)$/i.test(query.get('combineTagsByOr') ?? query.get('tagsByOr') ?? '') ? 'any' : 'all',
    status: hideSolved || /^(true|on|1)$/i.test(query.get('hideSolved') ?? '') ? 'unsolved' : 'all',
    sort,
  };
}
