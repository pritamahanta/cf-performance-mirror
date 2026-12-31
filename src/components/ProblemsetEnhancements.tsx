import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ALL_CF_TAGS } from '../domain/friction';
import { buildPersonalProblems, chooseUnsolved, DEFAULT_ARCHIVE_FILTERS, filterArchive, personalStatus, problemKey, readNativeArchiveFilters, matchesAttemptScope, type AttemptSource, type ArchiveFilters, type ArchiveProblem, type PersonalFilterStatus, type StatusScope, normalizePersonalFilterContext, invalidProblemPositions, problemPositionTokens, type SortDirection, personalFilterConflicts, practiceProgress, type PersonalProblem } from '../domain/problemset';
import { makeArchiveRow, nativeProblemRows, nativeProblemNameLink, alignProblemsetHost, nativeApplyButtonStyle, mountProblemsetPositionMask } from '../content/problemsetMount';
import { fetchContests, fetchProblemArchive, fetchUserSubmissions, fetchUserRating, UserFacingError } from '../services/codeforcesApi';
import { useTheme } from '../hooks/useTheme';
import { loadProblemArchive } from '../services/problemArchiveCache';
import { DEFAULT_PERSONAL_FILTERS as defaults, readProblemsetPreferences, saveProblemsetPreferences, type PersonalFilters } from '../services/problemsetPreferences';
import { readProblemsetSnapshot, saveProblemsetSnapshot, type ProblemsetSnapshot } from '../services/problemsetSnapshotCache';
import type { CodeforcesContest, CodeforcesSubmission } from '../types/codeforces';
import { SubmissionPopup, type SubmissionVerdicts } from './friction/SubmissionPopup';

// Keep this panel-owned layout out of the shared style node: an older
// installed extension instance may replace that node with its own CSS.
const OPTION_LAYOUT_CSS = `
  #cfpm-ps-filter-panel .cfpm-ps-option-grid {
    display: flex; flex-wrap: wrap; gap: 10px; align-items: flex-start; min-width: 0;
  }
  #cfpm-ps-filter-panel .cfpm-ps-option-group {
    flex: 1 1 128px; min-width: 0; display: grid; gap: 4px; align-content: start;
  }
  #cfpm-ps-filter-panel .cfpm-ps-option-heading { font-weight: 600; margin-bottom: 1px; }
  #cfpm-ps-filter-panel .cfpm-ps-option-group .cfpm-ps-check {
    display: flex; align-items: center; min-width: 0; min-height: 20px; gap: 5px;
  }
  #cfpm-ps-filter-panel .cfpm-ps-option-group .cfpm-ps-check input { flex: 0 0 auto; margin: 0; }
  #cfpm-ps-filter-panel .cfpm-ps-option-group .cfpm-ps-check span { min-width: 0; overflow-wrap: anywhere; }
  #cfpm-ps-filter-panel .cfpm-ps-sort-row {
    display: flex; align-items: center; gap: 4px; min-width: 0; min-height: 20px;
  }
  #cfpm-ps-filter-panel .cfpm-ps-sort-row .cfpm-ps-check { flex: 1; }
  #cfpm-ps-filter-panel .cfpm-ps-sort-direction {
    flex: 0 0 auto; border: 1px solid; border-radius: 3px; min-width: 20px; height: 20px; padding: 0 4px; line-height: 1;
  }
  #cfpm-ps-filter-panel .cfpm-ps-release-order { display: grid; gap: 3px; min-width: 0; }
  #cfpm-ps-filter-panel .cfpm-ps-release-order select { width: 100%; min-width: 0; box-sizing: border-box; font: inherit; }
`;

const PAGE_SIZE = 50;
const PERSONAL_PREFETCH_MAX_AGE = 30_000;
const STATUS_LABEL = { untouched: 'Untouched', attempted: 'Attempted', solved: 'Solved', upsolved: 'Upsolved' };
type Dataset = { personal: Map<string, PersonalProblem>; contests: Map<number, CodeforcesContest>; archive: ArchiveProblem[]; rated: Set<number> };
type Popup = { anchor: HTMLElement; submissions: CodeforcesSubmission[] };
type NativeCell = { cell: HTMLElement; key: string };

function needsArchiveFilters(filters: PersonalFilters): boolean {
  return filters.status !== 'all' || filters.division !== 'all' || !!filters.positions.trim() ||
    filters.minErrors > 0 || filters.include.length > 0 || filters.ratingOrder !== 'off' || filters.attemptOrder !== 'off' || filters.releaseOrder !== 'off' ||
    filters.source !== 'all' || filters.months !== 'all';
}
function checkboxByLabel(pattern: RegExp): boolean | undefined {
  const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('#sidebar input[type=checkbox]'));
  const input = inputs.find(i => {
    if (i.closest('#cfpm-problemset')) return false;
    return pattern.test([i.name, i.id, ...Array.from(i.labels ?? []).map(l => l.textContent), i.parentElement?.textContent].join(' '));
  });
  return input?.checked;
}
function publicArchive() {
  let storage: Storage | undefined;
  try { storage = sessionStorage; } catch { /* storage may be unavailable */ }
  return loadProblemArchive(fetchProblemArchive, storage);
}
function nativeState() {
  return {
    filters: readNativeArchiveFilters(location.search,
      checkboxByLabel(/hide.?solved|скрывать реш[её]нные/i) ?? false,
      checkboxByLabel(/combine.*(?:or|или)|tagsbyor|объединять.*или/i) ?? false),
    hideUnsolvedTags: checkboxByLabel(/show.?tags|show tags for unsolved|показывать.*теги/i) === false,
  };
}

export function ProblemsetEnhancements({ table, handle }: { table: HTMLTableElement; handle: string | null }) {
  const theme = useTheme();
  const [saved] = useState(() => readProblemsetPreferences(handle));
  const optedIn = useRef(saved.enabled);
  const [data, setData] = useState<Dataset | null>(null);
  const [loading, setLoading] = useState(false);
  const mounted = useRef(true);
  const loadingRef = useRef(false);
  const activateOnLoad = useRef(false);
  const [showingCached, setShowingCached] = useState(false);
  const prefetched = useRef<{ data: Dataset; snapshot: ProblemsetSnapshot; startedAt: number } | null>(null);
  const freshPrefetch = () => {
    const age = Date.now() - (prefetched.current?.startedAt ?? 0);
    return prefetched.current && age >= 0 && age < PERSONAL_PREFETCH_MAX_AGE ? prefetched.current : null;
  };
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(hoverTimer.current);
      clearTimeout(idleTimer.current);
    };
  }, []);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<PersonalFilters>(saved.filters);
  const [filters, setFilters] = useState<PersonalFilters>(saved.filters);
  const [native, setNative] = useState(nativeState);
  const [page, setPage] = useState(0);
  const [cells, setCells] = useState<NativeCell[]>([]);
  const [paginationHost, setPaginationHost] = useState<HTMLElement | null>(null);
  const [popup, setPopup] = useState<Popup | null>(null);
  const closePopup = useCallback(() => setPopup(null), []);
  const originals = useMemo(() => nativeProblemRows(table).map(r => ({ ...r, parent: r.row.parentNode!, next: r.row.nextSibling })), [table]);

  async function loadPersonal(prefetch = false) {
    if (!handle || !mounted.current) return;
    // Clicking during a prefetch joins the same load instead of issuing new
    // requests. Background work alone never opts the user into personal filters.
    if (!prefetch) activateOnLoad.current = true;
    clearTimeout(idleTimer.current);
    clearTimeout(hoverTimer.current);
    hoverTimer.current = undefined;
    if (loadingRef.current) return;
    const warmed = freshPrefetch();
    if (prefetch && warmed) return;
    if (!prefetch && warmed) {
      prefetched.current = null;
      activateOnLoad.current = false;
      setData(warmed.data); setError(''); setShowingCached(false);
      void saveProblemsetSnapshot(handle, warmed.snapshot);
      return;
    }
    prefetched.current = null;
    loadingRef.current = true;
    const startedAt = Date.now();
    setLoading(true); setError(''); closePopup();
    try {
      if (!prefetch && !data) {
        const cached = await readProblemsetSnapshot(handle);
        if (!mounted.current) return;
        if (cached) {
          const contests = new Map(cached.contests.map(c => [c.id, c]));
          setData({ personal: buildPersonalProblems(cached.submissions, contests), contests, archive: cached.archive, rated: new Set(cached.rated) });
          setShowingCached(true);
        }
      }
      const [submissions, contestList, archive, ratingHistory] = await Promise.all([
        fetchUserSubmissions(handle), fetchContests(), publicArchive(), fetchUserRating(handle),
      ]);
      if (!mounted.current) return;
      const contests = new Map(contestList.map(c => [c.id, c]));
      const rated = ratingHistory.map(r => r.contestId);
      const snapshot = { savedAt: startedAt, submissions, contests: contestList, archive, rated };
      const dataset = { personal: buildPersonalProblems(submissions, contests), contests, archive, rated: new Set(rated) };
      if (activateOnLoad.current) {
        closePopup();
        setData(dataset);
        setShowingCached(false);
        void saveProblemsetSnapshot(handle, snapshot);
      } else {
        // Keep an unused prefetch in memory only. Never change the native
        // table or saved filters until the user opens/uses the controls.
        prefetched.current = { data: dataset, snapshot, startedAt };
      }
    } catch (e) {
      if (mounted.current) setError(e instanceof UserFacingError ? e.message : 'Could not load problemset data. Please retry.');
    } finally {
      loadingRef.current = false;
      activateOnLoad.current = false;
      if (mounted.current) setLoading(false);
    }
  }
  useEffect(() => {
    if (!handle) return;
    if (saved.enabled && (needsArchiveFilters(saved.filters) || saved.filters.showSubmissions || saved.filters.hideRating || saved.filters.hideSolvedCount)) {
      void loadPersonal();
      return;
    }
    // Warm public data after initial rendering. Personal history starts on
    // filter intent (or when saved filters already need it), not on every
    // native page navigation where a user may never open Filters.
    idleTimer.current = setTimeout(() => {
      if (!mounted.current || loadingRef.current || document.visibilityState === 'hidden') return;
      void fetchContests().catch(() => {});
      void publicArchive().catch(() => {});
    }, 700);
    return () => clearTimeout(idleTimer.current);
  }, []);
  useEffect(() => {
    // Browser back/forward cache can restore the same document without
    // remounting React. Refresh on that return without removing its results.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted && handle && optedIn.current &&
          (needsArchiveFilters(filters) || filters.showSubmissions || filters.hideRating || filters.hideSolvedCount)) {
        void loadPersonal();
      }
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [handle, data, filters]);
  function schedulePersonalPrefetch() {
    if (!handle || data || loadingRef.current || freshPrefetch() || hoverTimer.current !== undefined) return;
    hoverTimer.current = setTimeout(() => {
      hoverTimer.current = undefined;
      if (mounted.current && !loadingRef.current) void loadPersonal(true);
    }, 250);
  }
  function cancelHoverPrefetch() {
    clearTimeout(hoverTimer.current);
    hoverTimer.current = undefined;
  }
  useEffect(() => {
    // Native settings may change through an AJAX checkbox; native tag/rating
    // filters and header sorting normally navigate and remount the extension.
    const sidebar = document.getElementById('sidebar');
    const update = (e: Event) => {
      if ((e.target as Element | null)?.closest('#cfpm-problemset')) return;
      setNative(nativeState()); setPage(0); closePopup();
    };
    sidebar?.addEventListener('change', update);
    return () => sidebar?.removeEventListener('change', update);
  }, [closePopup]);

  const [open, setOpen] = useState(false);
  const actionButtonStyle = useMemo(() => ({
    backgroundColor: theme.isDark ? theme.btnBg : '#efefef',
    color: theme.text,
    borderColor: theme.isDark ? theme.btnBorder : '#767676',
    ...nativeApplyButtonStyle(document),
  }), [open, theme]);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [panelPosition, setPanelPosition] = useState({ top: 0, right: 8, maxHeight: 560 });
  useLayoutEffect(() => {
    const host = triggerRef.current?.closest<HTMLElement>('#cfpm-problemset');
    const frame = table.closest('.datatable') ?? table;
    const reposition = () => {
      if (host) alignProblemsetHost(table, host);
      if (!open) return;
      const rect = triggerRef.current?.closest('.cfpm-ps-trigger-group')?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(312, window.innerWidth - 16);
      setPanelPosition({
        top: rect.bottom + 5,
        right: Math.max(8, Math.min(window.innerWidth - rect.right, window.innerWidth - width - 8)),
        maxHeight: Math.max(100, Math.min(560, window.innerHeight - rect.bottom - 13)),
      });
    };
    reposition();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(reposition) : undefined;
    if (observer) {
      observer.observe(frame);
      if (host?.parentElement) observer.observe(host.parentElement);
    }
    window.addEventListener('resize', reposition);
    if (open) document.addEventListener('scroll', reposition, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', reposition);
      document.removeEventListener('scroll', reposition, true);
    };
  }, [open, table]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (e: PointerEvent) => {
      if (e.target && !panelRef.current?.contains(e.target as Node) && !triggerRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const closeEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); triggerRef.current?.focus(); }
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('keydown', closeEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('keydown', closeEscape);
    };
  }, [open]);

  const custom = needsArchiveFilters(filters);
  const nativeMatches = useMemo(() => data
    ? filterArchive(data.archive, data.personal, data.contests, { ...DEFAULT_ARCHIVE_FILTERS, ...native.filters }, false)
    : [], [data, native]);
  const matchPersonal = useCallback((selection: PersonalFilters, sortResults: boolean) => {
    if (!data) return [];
    const nativeFilters = native.filters;
    const applicable = normalizePersonalFilterContext(selection);
    // Native filters are intersected first; reuse this unsorted result for
    // both the applied table and the live preview in the dropdown.
    return filterArchive(nativeMatches.filter(p => matchesAttemptScope(data.personal.get(problemKey(p.contestId, p.index)), data.contests, data.rated, applicable.source, applicable.months)), data.personal, data.contests, {
      ...DEFAULT_ARCHIVE_FILTERS, ...applicable,
      sort: applicable.ratingOrder !== 'off' ? `rating-${applicable.ratingOrder}`
        : applicable.attemptOrder !== 'off' ? `errors-${applicable.attemptOrder}`
        : applicable.releaseOrder !== 'off' ? 'newest' : nativeFilters.sort ?? 'newest',
      errorTieBreak: applicable.ratingOrder !== 'off' && applicable.attemptOrder !== 'off' ? applicable.attemptOrder : undefined,
    }, sortResults);
  }, [data, native, nativeMatches]);
  const matched = useMemo(() => matchPersonal(filters, true), [matchPersonal, filters]);
  const validateFilters = useCallback((selection: PersonalFilters) => {
    const messages = personalFilterConflicts(selection, native.filters);
    if (data) {
      const invalid = invalidProblemPositions(selection.positions, data.archive);
      if (invalid.length) messages.push(`Invalid problem position${invalid.length > 1 ? 's' : ''}: ${invalid.join(', ')}.`);
    }
    return messages;
  }, [native, data]);
  const draftConflicts = useMemo(() => validateFilters(draft), [validateFilters, draft]);
  const appliedConflict = useMemo(() => validateFilters(filters)[0], [validateFilters, filters]);
  const preview = useMemo(() => open && !draftConflicts.length
    ? (draft === filters ? matched : matchPersonal(draft, false))
    : [], [open, draftConflicts.length, draft, filters, matched, matchPersonal]);
  const progress = useMemo(() => preview.reduce((totals,p) => {
    const entry = data?.personal.get(problemKey(p.contestId,p.index));
    if (entry?.solved) totals.solved++;
    else if (entry) totals.attempted++;
    else totals.untouched++;
    return totals;
  }, { solved: 0, attempted: 0, untouched: 0 }), [preview, data]);
  const completion = practiceProgress(progress.solved, preview.length);
  const pageCount = Math.max(1, Math.ceil(matched.length / PAGE_SIZE));
  const actualPage = Math.min(page, pageCount - 1);

  // This display-only preference can be restored without loading history.
  // Keep it applied to the table through native-row and archive-row swaps.
  useLayoutEffect(() => {
    if (filters.hidePositions) return mountProblemsetPositionMask(table);
  }, [table, filters.hidePositions]);

  useLayoutEffect(() => {
    if (!data || !originals.length) return;
    const template = originals[0].row;
    // Reuse a real tag wrapper even when the chosen row is an unattempted
    // problem whose tags are hidden by Codeforces' native settings.
    const tagPrototype = originals.map(({ row }) => nativeProblemNameLink(row)?.closest<HTMLTableCellElement>('td'))
      .find(cell => cell?.querySelector('a[href*="tags="]')) ?? undefined;
    const inserted: HTMLTableRowElement[] = [];
    const parent = originals[0].parent;
    const originalMap = new Map(originals.map(r => [r.key, r.row]));
    let rows: { row: HTMLTableRowElement; key: string }[] = originals;
    if (custom) {
      // Construct replacement rows before touching the native table.
      rows = matched.slice(actualPage * PAGE_SIZE, (actualPage + 1) * PAGE_SIZE).map((p, index) => {
        const key = problemKey(p.contestId,p.index);
        const entry = data.personal.get(key);
        const nativeTemplate = originals[index % originals.length].row;
        const row = originalMap.get(key) ?? makeArchiveRow(table, nativeTemplate, p, native.hideUnsolvedTags && !entry?.solved, personalStatus(entry), tagPrototype);
        if (!originalMap.has(key)) inserted.push(row);
        return { row, key };
      });
      const fragment = document.createDocumentFragment();
      if (!rows.length) {
        const empty = document.createElement('tr');
        const cell = empty.insertCell(); cell.colSpan = template.cells.length; cell.textContent = appliedConflict ?? 'No matching problems.'; fragment.appendChild(empty); inserted.push(empty);
      }
      originals.forEach(r => r.row.remove());
      rows.forEach(({ row }) => fragment.appendChild(row));
      parent.appendChild(fragment);
    }
    const next = (filters.showSubmissions ? rows : []).flatMap(({ row, key }) => {
      const entry = data.personal.get(key);
      const link = nativeProblemNameLink(row);
      if (!entry?.submissions.length || !link) return [];
      // Attach to the native title wrapper without adding or resizing columns.
      const cell = document.createElement('span');
      cell.className = 'cfpm-ps-attempt-host';
      link.after(cell);
      return [{ cell, key }];
    });
    table.classList.toggle('cfpm-ps-hide-rating', filters.hideRating);
    table.classList.toggle('cfpm-ps-hide-solved-count', filters.hideSolvedCount);
    setCells(next);
    return () => {
      next.forEach(({ cell }) => cell.remove());
      inserted.forEach(row => row.remove());
      if (custom) {
        // Restore precise native row order and even native event handlers.
        for (const r of originals.slice().reverse()) r.parent.insertBefore(r.row, r.next?.parentNode === r.parent ? r.next : null);
      }
      table.classList.remove('cfpm-ps-hide-rating', 'cfpm-ps-hide-solved-count');
    };
  }, [data, table, originals, custom, matched, actualPage, native.hideUnsolvedTags, filters.hideRating, filters.hideSolvedCount, filters.showSubmissions, appliedConflict]);

  useLayoutEffect(() => {
    if (!data || !custom) return;
    const content = table.closest('#pageContent') ?? table.parentElement;
    const paginations = Array.from(content?.querySelectorAll<HTMLElement>('.pagination') ?? []).filter(p => !p.closest('#sidebar'));
    const host = document.createElement('div'); host.className = 'cfpm-ps-pagination';
    const originalChildren = paginations.flatMap(p => Array.from(p.children) as HTMLElement[]);
    const hidden = originalChildren.map(el => ({ el, previous: el.hidden }));
    hidden.forEach(({ el }) => { el.hidden = true; el.classList.add('cfpm-ps-hidden'); });
    if (paginations.length) paginations[paginations.length - 1].appendChild(host);
    else (table.closest('.datatable') ?? table).after(host);
    setPaginationHost(host);
    return () => {
      host.remove(); hidden.forEach(({ el, previous }) => { el.hidden = previous; el.classList.remove('cfpm-ps-hidden'); });
      setPaginationHost(null);
    };
  }, [data, custom, table]);

  function change<K extends keyof PersonalFilters>(key: K, value: PersonalFilters[K]) {
    setDraft(f => normalizePersonalFilterContext({ ...f, [key]: value }));
  }
  function apply(next: PersonalFilters) {
    const normalized = normalizePersonalFilterContext({ ...next, positions: problemPositionTokens(next.positions).join(', ') });
    closePopup(); setPage(0); setFilters(normalized); setDraft(normalized); optedIn.current = true; saveProblemsetPreferences(handle, true, normalized);
  }
  const untouched = draft.status === 'untouched';
  const hideSolved = native.filters.status === 'unsolved';
  const showProgressBreakdown = draft.status === 'all' || draft.status === 'attempted';
  // Count the settings cleared by Clear filters. Status and its scope
  // are one selection; the separately retained Show attempts isn't counted.
  const activeCount = [filters.status !== 'all', filters.division !== 'all', !!filters.positions.trim(), filters.minErrors > 0, filters.include.length > 0, filters.ratingOrder !== 'off', filters.attemptOrder !== 'off', filters.releaseOrder !== 'off', filters.hideRating, filters.hideSolvedCount, filters.hidePositions, filters.source !== 'all', filters.months !== 'all'].filter(Boolean).length;
  const hasApplied = activeCount - Number(filters.hidePositions) > 0 || filters.showSubmissions;
  const restoring = !data && hasApplied && loading;
  const statusText = restoring ? 'Restoring applied filters; native problems are visible until ready.'
    : loading && data ? 'Updating results…'
    : error && data ? 'Showing previous results. Open Filters to retry.'
    : error && hasApplied ? 'Could not restore filters. Open Filters to retry.'
    : '';
  const advancedCount = [draft.minErrors > 0, draft.include.length > 0, draft.ratingOrder !== 'off', draft.attemptOrder !== 'off', draft.releaseOrder !== 'off', draft.hideRating, draft.hideSolvedCount, draft.hidePositions, draft.source !== 'all', draft.months !== 'all'].filter(Boolean).length;
  function submissionCell(entry?: PersonalProblem) {
    if (!entry) return null;
    const status = personalStatus(entry);
    const explanation = `${entry.submissions.length} submissions · ${entry.errors} unsuccessful · ${STATUS_LABEL[status]}`;
    return <button type="button" className="cfpm-ps-attempts" title={explanation} aria-label={`View ${explanation}`}
      onClick={e => { e.stopPropagation(); setPopup({ anchor: e.currentTarget, submissions: entry.submissions }); }}>
      <span style={{ color: status === 'upsolved' ? theme.accentBlue : theme.mutedStrong }}>{entry.submissions.length}</span>
      {entry.errors > 0 && <><span aria-hidden="true" style={{ color: theme.muted }}>·</span><span style={{ color: theme.waBadgeText }}>{entry.errors}</span></>}
    </button>;
  }
  const popupVerdicts: SubmissionVerdicts = new Map(popup?.submissions.map(s => {
    const ok = s.verdict === 'OK';
    const pending = !s.verdict || ['TESTING','SUBMITTED','SKIPPED'].includes(s.verdict);
    return [s.id, { label: ({ OK: 'AC', WRONG_ANSWER: 'WA', TIME_LIMIT_EXCEEDED: 'TLE', RUNTIME_ERROR: 'RTE', MEMORY_LIMIT_EXCEEDED: 'MLE', COMPILATION_ERROR: 'CE' } as Record<string, string>)[s.verdict ?? ''] ?? s.verdict ?? 'Pending', bg: ok ? theme.solvedBadge : pending ? theme.btnBg : theme.waBadge, fg: ok ? theme.solvedBadgeText : pending ? theme.muted : theme.waBadgeText }];
  }));
  const popupContests = new Map(popup?.submissions.map(s => [s.id, s.contestId ?? s.problem.contestId ?? 0]));
  const popupProblem = popup?.submissions[0]?.problem;

  return <>
    <div className="cfpm-ps-toolbar" style={{ color: theme.text }}>
      <div className="cfpm-ps-trigger-group" data-active={activeCount > 0}
        style={{ color: theme.text, background: theme.btnBg, borderColor: theme.btnBorder }}>
      <button ref={triggerRef} type="button" className="cfpm-ps-trigger"
        aria-label={activeCount > 0 ? `Filters, ${activeCount} active` : 'Filters'}
        aria-expanded={open} aria-controls="cfpm-ps-filter-panel" title={statusText || undefined}
        onPointerEnter={schedulePersonalPrefetch} onPointerLeave={cancelHoverPrefetch}
        onFocus={schedulePersonalPrefetch} onBlur={cancelHoverPrefetch}
        onClick={() => {
          if (open) { setOpen(false); return; }
          setDraft(filters); setOpen(true);
          if (handle) {
            if (!optedIn.current) {
              optedIn.current = true;
              saveProblemsetPreferences(handle, true, filters);
            }
            if (!data) void loadPersonal();
          }
        }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          {statusText ? (error ? <><circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 4h.01"/></>
            : <><path d="M20 10a8 8 0 1 0-2 8M20 4v6h-6"/></>)
            : <><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="currentColor"/><circle cx="15" cy="17" r="2" fill="currentColor"/></>}
        </svg>
        Filters{activeCount > 0 && <span className="cfpm-ps-count" aria-hidden="true" style={{ background: theme.btnActiveBg, color: theme.btnActiveText }}>{activeCount}</span>}
        {activeCount === 0 && <span aria-hidden="true">▾</span>}
      </button>
      {activeCount > 0 && <button type="button" className="cfpm-ps-quick-reset"
        aria-label="Clear active CFPM filters"
        title={loading ? 'Wait for filters to finish loading' : 'Clear active CFPM filters (keep Show attempts)'}
        disabled={!handle || loading}
        onClick={() => {
          // Don't race an in-flight personal load, or apply unsaved draft changes.
          if (loadingRef.current || !handle) return;
          apply({ ...defaults, showSubmissions: filters.showSubmissions });
          setOpen(false);
          triggerRef.current?.focus();
          // Focusing the trigger must not start another personal prefetch.
          cancelHoverPrefetch();
        }}>
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>
      </button>}
      </div>
      {open && createPortal(<div ref={panelRef} id="cfpm-ps-filter-panel" className="cfpm-ps-controls cfpm-ps-floating"
        style={{ color: theme.text, background: theme.bg, borderColor: theme.border, ...panelPosition }}>
        <style data-cfpm-ps-option-layout>{OPTION_LAYOUT_CSS}</style>
        {!handle ? <small>Log in for personal submission filters.</small> : <>
          {!data && <>{loading ? <small role="status">Loading personal filters…</small> : <button type="button" className="cfpm-ps-action-button" style={actionButtonStyle} onClick={() => void loadPersonal()}>Retry loading filters</button>}</>}
          {error && <p role="alert">{error}{data ? ' Showing previous results.' : ''}</p>}
          {error && data && <button type="button" className="cfpm-ps-action-button" style={actionButtonStyle} disabled={loading} onClick={() => void loadPersonal()}>Retry refresh</button>}
          {data && loading && <small role="status">{showingCached ? 'Showing saved results while updating…' : 'Updating results…'}</small>}
          {data && <>
            <label>Status<select value={draft.status} onChange={e => setDraft(f => normalizePersonalFilterContext({ ...f, status: e.target.value as PersonalFilterStatus, statusScope: 'all' }))}>
              <option value="all">All</option><option value="untouched">Untouched</option><option value="attempted">Touched</option><option value="attempted-unsolved">Unsolved</option><option value="solved" disabled={hideSolved}>Solved</option>
            </select></label>
            {hideSolved && draft.status !== 'solved' && <small>Codeforces is hiding solved problems.</small>}
            {draft.status === 'untouched' && <small>No previous submissions.</small>}
            {draft.status === 'attempted' && <small>Submitted at least once, solved or unsolved.</small>}
            {(draft.status === 'solved' || draft.status === 'attempted-unsolved') && <label>
              When<select value={draft.statusScope} onChange={e => change('statusScope', e.target.value as StatusScope)}
                title="Original contest only; practice and virtual submissions count as out of contest.">
                <option value="all">All</option><option value="contest">In contest</option><option value="practice">Out of contest</option>
              </select>
              {draft.status === 'attempted-unsolved' && <small>Submitted at least once, but not solved.</small>}
            </label>}
            <div className="cfpm-ps-field-row">
              <label>Contest division<select value={draft.division} onChange={e => change('division', e.target.value as ArchiveFilters['division'])}>
                <option value="all">All divisions</option><option value="Div1">Div. 1</option><option value="Div2">Div. 2 / Educational</option><option value="Div3">Div. 3</option><option value="Div4">Div. 4</option><option value="Div1+Div2">Combined / Global</option><option value="Other">Other</option>
              </select></label>
              <label>Problem positions<input value={draft.positions} placeholder="C, D, E2" onChange={e => change('positions', e.target.value)} /></label>
            </div>
            <details className="cfpm-ps-section"><summary>More filters{advancedCount > 0 ? ` (${advancedCount})` : ''}</summary>
              <div className="cfpm-ps-section-content">
                {!untouched && <>
                  <div className="cfpm-ps-field-row">
                    <label>Submission activity<select value={draft.source} onChange={e => change('source', e.target.value as AttemptSource)}>
                      <option value="all">All activity</option><option value="contest">Original contest</option><option value="practice">Practice / virtual</option><option value="rated">Rated contests</option><option value="unrated">Unrated contests</option>
                    </select></label>
                    <label>Submission period<select value={draft.months} onChange={e => change('months', e.target.value)}>
                      <option value="all">All time</option>{['1','3','6','12','24'].map(m => <option key={m} value={m}>Last {m} month{m === '1' ? '' : 's'}</option>)}
                    </select></label>
                  </div>
                  <small>Activity and period select previously submitted problems; counts and status remain all-time.</small>
                </>}
                <div className="cfpm-ps-field-row">
                  {!untouched && <label>Minimum wrong attempts<input type="number" min={0} step={1} value={draft.minErrors} onChange={e => change('minErrors', Math.max(0, Math.floor(Number(e.target.value) || 0)))} /></label>}
                  <label>Include topics<select value="" title="Matches all selected topics" onChange={e => { if (e.target.value && !draft.include.includes(e.target.value)) change('include', [...draft.include, e.target.value]); }}><option value="">Add topic…</option>{ALL_CF_TAGS.filter(t => !draft.include.includes(t)).map(t => <option key={t}>{t}</option>)}</select></label>
                </div>
                {draft.include.length > 0 && <div>{draft.include.map(t => <button key={t} type="button" className="cfpm-ps-chip" onClick={() => change('include', draft.include.filter(x => x !== t))}>{t} ×</button>)}</div>}
                <div className="cfpm-ps-option-grid">
                  <div className="cfpm-ps-option-group" role="group" aria-label="Sort by">
                    <span className="cfpm-ps-option-heading">Sort by</span>
                    {([
                      { label: 'Ratings', accessibleLabel: 'Sort by ratings', key: 'ratingOrder', initial: 'asc' },
                      { label: 'Wrong attempts', accessibleLabel: 'Sort by wrong attempts', key: 'attemptOrder', initial: 'desc' },
                    ] as const).filter(option => !untouched || option.key !== 'attemptOrder').map(option => {
                      const order = draft[option.key];
                      const checked = order !== 'off';
                      const ascending = order === 'asc';
                      const direction = ascending ? 'low to high' : 'high to low';
                      return <div key={option.key} className="cfpm-ps-sort-row">
                        <label className="cfpm-ps-check"><input type="checkbox" aria-label={option.accessibleLabel} checked={checked}
                          onChange={e => change(option.key, e.target.checked ? option.initial : 'off')} /><span>{option.label}</span></label>
                        {checked && <button type="button" className="cfpm-ps-sort-direction"
                          title={`${direction} — click to reverse`} aria-label={`${option.accessibleLabel}: ${direction}. Reverse order`}
                          style={{ background: theme.btnBg, color: theme.text, borderColor: theme.btnBorder }}
                          onClick={() => change(option.key, ascending ? 'desc' : 'asc')}>{ascending ? '↑' : '↓'}</button>}
                      </div>;
                    })}
                    <label className="cfpm-ps-release-order">Release date
                      <select aria-label="Sort by release date" value={draft.releaseOrder}
                        title="Based on contest start time; unknown dates last"
                        onChange={e => change('releaseOrder', e.target.value as SortDirection)}>
                        <option value="off">Off</option>
                        <option value="desc">Latest first</option>
                        <option value="asc">Oldest first</option>
                      </select>
                    </label>
                  </div>
                  <div className="cfpm-ps-option-group" role="group" aria-label="Hide">
                    <span className="cfpm-ps-option-heading">Hide</span>
                    <label className="cfpm-ps-check" title="Hide problem positions while keeping contest numbers visible"><input type="checkbox" aria-label="Hide problem positions" checked={draft.hidePositions} onChange={e => change('hidePositions', e.target.checked)} /><span>Problem positions</span></label>
                    <label className="cfpm-ps-check"><input type="checkbox" aria-label="Hide ratings" checked={draft.hideRating} onChange={e => change('hideRating', e.target.checked)} /><span>Ratings</span></label>
                    <label className="cfpm-ps-check" title="Hide the number of users who solved each problem"><input type="checkbox" aria-label="Hide solved count" checked={draft.hideSolvedCount} onChange={e => change('hideSolvedCount', e.target.checked)} /><span>Solved count</span></label>
                  </div>
                </div>
                {(() => {
                  const priority = [
                    draft.ratingOrder !== 'off' && 'Ratings',
                    draft.attemptOrder !== 'off' && 'Wrong attempts',
                    draft.releaseOrder !== 'off' && 'Release date',
                  ].filter(Boolean);
                  return priority.length > 1 ? <small>Sort priority: {priority.join(' → ')}</small> : null;
                })()}
              </div>
            </details>
            {!untouched && <label className="cfpm-ps-check"><input type="checkbox" checked={draft.showSubmissions} onChange={e => change('showSubmissions', e.target.checked)} /> Show attempts</label>}
            {draftConflicts.length > 0 && <div role="alert" style={{ color: theme.waBadgeText }}>{draftConflicts.map(message => <div key={message}>{message}</div>)}</div>}
            {!draftConflicts.length && preview.length === 0 && <small>No matching problems for the selected filters.</small>}
            <div className="cfpm-ps-actions">
              <button type="button" className="cfpm-ps-action-button" style={actionButtonStyle} onClick={() => apply({ ...defaults, showSubmissions: draft.showSubmissions })}>Clear filters</button>
              <button type="button" className="cfpm-ps-action-button cfpm-ps-apply" disabled={draftConflicts.length > 0} style={actionButtonStyle}
                onClick={() => { apply(draft); setOpen(false); triggerRef.current?.focus(); }}>Apply</button>
            </div>
            <details className="cfpm-ps-section"><summary>Practice progress</summary>
              <div className="cfpm-ps-section-content">
                <small>{draftConflicts.length ? 'Resolve the filter conflicts to preview results.' : `${preview.length.toLocaleString()} matching${showProgressBreakdown ? ` · ${progress.solved.toLocaleString()} solved · ${progress.attempted.toLocaleString()} attempted · ${progress.untouched.toLocaleString()} untouched` : ''}`}</small>
                {!draftConflicts.length && <div className="cfpm-ps-progress" data-band={completion.band}>
                  <div className="cfpm-ps-progress-track" role="progressbar" aria-label="Solved within matching problems"
                    aria-valuemin={0} aria-valuemax={preview.length || 1} aria-valuenow={progress.solved} aria-valuetext={preview.length ? `${completion.label} solved` : 'No matching problems'}
                    style={completion.percent === 0 ? { backgroundColor: 'rgba(211, 47, 47, 0.14)' } : undefined}>
                    <div className="cfpm-ps-progress-fill" style={{ width: `${completion.percent}%`, backgroundColor: completion.color }} />
                  </div>
                  <span className="cfpm-ps-progress-label" style={completion.percent === 0 ? { color: completion.color } : undefined} title={`${progress.solved} of ${preview.length} problems solved`}>{completion.label}</span>
                </div>}
                <button type="button" className="cfpm-ps-action-button" style={actionButtonStyle} disabled={loading} onClick={() => void loadPersonal()}>{loading ? 'Refreshing…' : 'Refresh history'}</button>
              </div>
            </details>
            {draft.status !== 'solved' && <button type="button" className="cfpm-ps-action-button" style={actionButtonStyle} disabled={draftConflicts.length > 0 || preview.length === progress.solved}
              title="Uses the selected filters" onClick={() => {
                if (draftConflicts.length) return;
                const p = chooseUnsolved(preview, data.personal);
                if (p) { apply(draft); location.assign(`/problemset/problem/${p.contestId}/${p.index}`); }
              }}>Random unsolved problem</button>}
          </>}
        </>}
      </div>, document.body)}
    </div>
    {cells.map(({ cell, key }, i) => createPortal(submissionCell(data?.personal.get(key)), cell, key + ':' + i))}
    {paginationHost && createPortal(<>
      <button type="button" disabled={actualPage === 0} onClick={() => { closePopup(); setPage(actualPage - 1); }}>Previous</button>
      <span>Page {actualPage + 1} / {pageCount}</span>
      <button type="button" disabled={actualPage + 1 >= pageCount} onClick={() => { closePopup(); setPage(actualPage + 1); }}>Next</button>
    </>, paginationHost)}
    {popup && popupProblem && <SubmissionPopup handle={handle ?? undefined} label="Submissions" ids={popup.submissions.map(s => s.id)} verdicts={popupVerdicts} contestId={popupProblem.contestId ?? 0} contestMap={popupContests} timingMap={new Map()} submissionDates={new Map(popup.submissions.map(s => [s.id, s.creationTimeSeconds]))} badgeBg={theme.btnBg} badgeFg={theme.text} theme={theme} crossContestSort="time" anchor={popup.anchor} problemIndex={popupProblem.index} problemName={popupProblem.name} problemContestName={data?.contests.get(popupProblem.contestId ?? 0)?.name} onClose={closePopup} />}
  </>;
}
