import { normalizePersonalFilterContext, normalizePersonalSortOrders, normalizePersonalStatus, type ArchiveFilters, type AttemptSource, type PersonalFilterStatus, type SortDirection } from '../domain/problemset';

export type PersonalFilters = Pick<ArchiveFilters, 'division' | 'positions' | 'minErrors' | 'include' | 'statusScope'> & { status: PersonalFilterStatus; ratingOrder: SortDirection; attemptOrder: SortDirection; releaseOrder: SortDirection; hideRating: boolean; hideSolvedCount: boolean; hidePositions: boolean; showSubmissions: boolean; source: AttemptSource; months: string };
export const DEFAULT_PERSONAL_FILTERS: PersonalFilters = { status: 'all', statusScope: 'all', division: 'all', positions: '', minErrors: 0, include: [], ratingOrder: 'off', attemptOrder: 'off', releaseOrder: 'off', hideRating: false, hideSolvedCount: false, hidePositions: false, showSubmissions: false, source: 'all', months: 'all' };
type Preferences = { enabled: boolean; filters: PersonalFilters };

export function problemsetPreferencesKey(handle: string) { return `cfpm:problemset:filters:${handle.toLowerCase()}`; }

type ParsedPreferences = Preferences & { updatedAt: number };

function parse(raw: string | null): ParsedPreferences | null {
  try {
    const saved = JSON.parse(raw ?? 'null');
    if (!saved || typeof saved !== 'object' || typeof saved.enabled !== 'boolean' || !saved.filters || typeof saved.filters !== 'object') return null;
    const p = saved.filters;
    // Exclusions must never be silently inverted into inclusions.
    return { updatedAt: typeof saved.updatedAt === 'number' && Number.isFinite(saved.updatedAt) ? saved.updatedAt : 0, enabled: saved.enabled, filters: normalizePersonalFilterContext({
      ...DEFAULT_PERSONAL_FILTERS,
      division: ['all', 'Div1', 'Div2', 'Div3', 'Div4', 'Div1+Div2', 'Other'].includes(p.division) ? p.division : 'all',
      positions: typeof p.positions === 'string' ? p.positions : '',
      minErrors: typeof p.minErrors === 'number' && Number.isFinite(p.minErrors) ? Math.max(0, Math.floor(p.minErrors)) : 0,
      include: Array.isArray(p.include) ? p.include.filter((tag: unknown) => typeof tag === 'string') : [],
      hideRating: p.hideRating === true, hideSolvedCount: p.hideSolvedCount === true, hidePositions: p.hidePositions === true, showSubmissions: p.showSubmissions === true,
      source: ['all', 'contest', 'practice', 'rated', 'unrated'].includes(p.source) ? p.source : 'all',
      months: ['all', '1', '3', '6', '12', '24'].includes(p.months) ? p.months : 'all',
      releaseOrder: p.releaseOrder === 'asc' || p.releaseOrder === 'desc' ? p.releaseOrder : 'off',
      ...normalizePersonalSortOrders(p.ratingOrder, p.attemptOrder, p.sort, p.errorsFirst),
      ...normalizePersonalStatus(p.status, p.statusScope),
    }) };
  } catch { return null; }
}

export function saveProblemsetPreferences(handle: string | null, enabled: boolean, filters: PersonalFilters) {
  if (!handle) return;
  const key = problemsetPreferencesKey(handle);
  const value = JSON.stringify({ enabled, filters, updatedAt: Date.now() });
  try {
    localStorage.setItem(key, value);
  } catch {
    try { sessionStorage.setItem(key, value); } catch { /* optional preference */ }
    return;
  }
  try { sessionStorage.removeItem(key); } catch { /* legacy storage may be blocked */ }
}

export function readProblemsetPreferences(handle: string | null): Preferences {
  const fallback = { enabled: false, filters: DEFAULT_PERSONAL_FILTERS };
  if (!handle) return fallback;
  const key = problemsetPreferencesKey(handle);
  let saved: ParsedPreferences | null = null;
  let legacy: ParsedPreferences | null = null;
  try { saved = parse(localStorage.getItem(key)); } catch { /* optional storage */ }
  try { legacy = parse(sessionStorage.getItem(key)); } catch { /* optional storage */ }
  // A newer fallback can exist if localStorage was readable but a write
  // hit its quota. Old pre-persistence session records never beat local.
  if (legacy && (!saved || legacy.updatedAt > saved.updatedAt)) {
    saveProblemsetPreferences(handle, legacy.enabled, legacy.filters);
    return { enabled: legacy.enabled, filters: legacy.filters };
  }
  return saved ? { enabled: saved.enabled, filters: saved.filters } : fallback;
}
