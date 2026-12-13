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
  exclude: string[];
  match: 'all' | 'any';
  sort: 'newest' | 'errors' | 'rating-asc' | 'rating-desc' | 'solved-count' | 'solved-count-asc';
}
export const DEFAULT_ARCHIVE_FILTERS: ArchiveFilters = {
  status: 'all', statusScope: 'all', division: 'all', positions: '', minErrors: 0, minRating: '', maxRating: '',
  include: [], exclude: [], match: 'all', sort: 'newest',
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
  months: string; minErrors: number; errorsFirst: boolean;
}>(filters: T): T {
  const normalized = { ...filters, ...normalizePersonalStatus(filters.status, filters.statusScope) };
  return normalized.status === 'untouched'
    ? { ...normalized, source: 'all', months: 'all', minErrors: 0, errorsFirst: false }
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

/* Native includes are authoritative. For OR, excluding some of the native
 * topics is fine as long as at least one selected topic remains possible. */
export function canExcludeTopic(tag: string, exclusions: readonly string[], native: Partial<ArchiveFilters>): boolean {
  const required = native.include ?? [];
  if (!required.includes(tag)) return true;
  if (native.match !== 'any') return false;
  return required.some(topic => topic !== tag && !exclusions.includes(topic));
}

export function personalFilterConflicts(filters: { status: PersonalFilterStatus; exclude: readonly string[] }, native: Partial<ArchiveFilters>): string[] {
  const messages: string[] = [];
  if (filters.status === 'solved' && native.status === 'unsolved') {
    messages.push('Turn off Codeforces’ Hide solved setting to select Solved.');
  }
  const included = native.include ?? [];
  if (included.length && (native.match === 'any'
    ? included.every(tag => filters.exclude.includes(tag))
    : included.some(tag => filters.exclude.includes(tag)))) {
    messages.push('Excluded topics conflict with the native topic filter. Remove an exclusion or change the native filter.');
  }
  return messages;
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
    if (filters.exclude.some(tag => p.tags.includes(tag))) return false;
    return true;
  });
  if (!sortResults) return result;
  const newest = (a: ArchiveProblem, b: ArchiveProblem) => b.contestId - a.contestId || a.index.localeCompare(b.index, undefined, { numeric: true });
  return result.sort((a, b) => {
    if (filters.sort === 'errors') return (personal.get(problemKey(b.contestId, b.index))?.errors ?? 0) - (personal.get(problemKey(a.contestId, a.index))?.errors ?? 0) || newest(a,b);
    if (filters.sort === 'rating-asc' || filters.sort === 'rating-desc') {
      if (a.rating == null || b.rating == null) return Number(a.rating == null) - Number(b.rating == null) || newest(a,b);
      return (filters.sort === 'rating-asc' ? a.rating - b.rating : b.rating - a.rating) || newest(a,b);
    }
    if (filters.sort === 'solved-count' || filters.sort === 'solved-count-asc') return (filters.sort === 'solved-count' ? 1 : -1) * ((b.solvedCount ?? -1) - (a.solvedCount ?? -1)) || newest(a,b);
    return newest(a,b);
  });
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
