import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ALL_CF_TAGS } from '../domain/friction';
import { buildPersonalProblems, chooseUnsolved, DEFAULT_ARCHIVE_FILTERS, filterArchive, personalStatus, problemKey, readNativeArchiveFilters, matchesAttemptScope, type AttemptSource, type ArchiveFilters, type ArchiveProblem, type PersonalFilterStatus, type StatusScope, normalizePersonalStatus, type PersonalProblem } from '../domain/problemset';
import { makeArchiveRow, nativeProblemRows, nativeProblemNameLink, nativeProblemsetControlStyles } from '../content/problemsetMount';
import { fetchContests, fetchProblemArchive, fetchUserSubmissions, fetchUserRating, UserFacingError } from '../services/codeforcesApi';
import { useTheme } from '../hooks/useTheme';
import { loadProblemArchive } from '../services/problemArchiveCache';
import type { CodeforcesContest, CodeforcesSubmission } from '../types/codeforces';
import { SubmissionPopup, type SubmissionVerdicts } from './friction/SubmissionPopup';

const PAGE_SIZE = 50;
const STATUS_LABEL = { untouched: 'Untouched', attempted: 'Attempted', solved: 'Solved', upsolved: 'Upsolved' };
type Dataset = { personal: Map<string, PersonalProblem>; contests: Map<number, CodeforcesContest>; archive: ArchiveProblem[]; rated: Set<number> };
type Popup = { anchor: HTMLElement; submissions: CodeforcesSubmission[] };
type NativeCell = { cell: HTMLElement; key: string };
type PersonalFilters = Pick<ArchiveFilters, 'division' | 'positions' | 'minErrors' | 'exclude' | 'statusScope'> & { status: PersonalFilterStatus; errorsFirst: boolean; hideRating: boolean; showSubmissions: boolean; source: AttemptSource; months: string };
const defaults: PersonalFilters = { status: 'all', statusScope: 'all', division: 'all', positions: '', minErrors: 0, exclude: [], errorsFirst: false, hideRating: false, showSubmissions: false, source: 'all', months: 'all' };

function needsArchiveFilters(filters: PersonalFilters): boolean {
  return filters.status !== 'all' || filters.division !== 'all' || !!filters.positions.trim() ||
    filters.minErrors > 0 || filters.exclude.length > 0 || filters.errorsFirst ||
    filters.source !== 'all' || filters.months !== 'all';
}
function storageKey(handle: string | null) { return `cfpm:problemset:filters:${handle?.toLowerCase() ?? ''}`; }
function readSaved(handle: string | null): { enabled: boolean; filters: PersonalFilters } {
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey(handle)) ?? 'null');
    return { enabled: !!saved?.enabled, filters: { ...defaults, ...saved?.filters, ...normalizePersonalStatus(saved?.filters?.status, saved?.filters?.statusScope) } };
  } catch { return { enabled: false, filters: defaults }; }
}
function save(handle: string | null, enabled: boolean, filters: PersonalFilters) {
  try { sessionStorage.setItem(storageKey(handle), JSON.stringify({ enabled, filters })); } catch { /* optional preference */ }
}
function checkboxByLabel(pattern: RegExp): boolean | undefined {
  const inputs = Array.from(document.querySelectorAll<HTMLInputElement>('#sidebar input[type=checkbox]'));
  const input = inputs.find(i => {
    if (i.closest('#cfpm-problemset')) return false;
    return pattern.test([i.name, i.id, ...Array.from(i.labels ?? []).map(l => l.textContent), i.parentElement?.textContent].join(' '));
  });
  return input?.checked;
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
  const [saved] = useState(() => readSaved(handle));
  const [data, setData] = useState<Dataset | null>(null);
  const [loading, setLoading] = useState(false);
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

  async function loadPersonal() {
    if (!handle || loading) return;
    setLoading(true); setError(''); closePopup();
    try {
      const [submissions, contestList, archive, ratingHistory] = await Promise.all([fetchUserSubmissions(handle), fetchContests(), loadProblemArchive(fetchProblemArchive, (() => { try { return sessionStorage; } catch { return undefined; } })()), fetchUserRating(handle)]);
      const contests = new Map(contestList.map(c => [c.id, c]));
      setData({ personal: buildPersonalProblems(submissions, contests), contests, archive, rated: new Set(ratingHistory.map(r => r.contestId)) });
      save(handle, true, filters);
    } catch (e) {
      setError(e instanceof UserFacingError ? e.message : 'Could not load problemset data. Please retry.');
    } finally { setLoading(false); }
  }
  useEffect(() => { if (saved.enabled && handle && (needsArchiveFilters(saved.filters) || saved.filters.showSubmissions || saved.filters.hideRating)) void loadPersonal(); }, []);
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
  const nativeControls = useMemo(() => nativeProblemsetControlStyles(document), [open, theme.isDark]);
  const panelRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [panelPosition, setPanelPosition] = useState({ top: 0, right: 8, maxHeight: 560 });
  useLayoutEffect(() => {
    if (!open) return;
    const reposition = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(312, window.innerWidth - 16);
      setPanelPosition({
        top: rect.bottom + 5,
        right: Math.max(8, Math.min(window.innerWidth - rect.right, window.innerWidth - width - 8)),
        maxHeight: Math.max(100, Math.min(560, window.innerHeight - rect.bottom - 13)),
      });
    };
    reposition();
    window.addEventListener('resize', reposition);
    document.addEventListener('scroll', reposition, true);
    return () => {
      window.removeEventListener('resize', reposition);
      document.removeEventListener('scroll', reposition, true);
    };
  }, [open]);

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
  const matched = useMemo(() => {
    if (!data) return [];
    const nativeFilters = native.filters;
    // First apply native filters, then intersect personal filters so that
    // native hide-solved is never accidentally overridden by personal status.
    const base = filterArchive(data.archive, data.personal, data.contests, { ...DEFAULT_ARCHIVE_FILTERS, ...nativeFilters });
    return filterArchive(base.filter(p => matchesAttemptScope(data.personal.get(problemKey(p.contestId, p.index)), data.contests, data.rated, filters.source, filters.months)), data.personal, data.contests, {
      ...DEFAULT_ARCHIVE_FILTERS, ...filters,
      sort: filters.errorsFirst ? 'errors' : nativeFilters.sort ?? 'newest',
    });
  }, [data, native, filters]);
  const progress = useMemo(() => matched.reduce((totals,p) => {
    const entry = data?.personal.get(problemKey(p.contestId,p.index));
    if (entry?.solved) totals.solved++;
    else if (entry) totals.attempted++;
    else totals.untouched++;
    return totals;
  }, { solved: 0, attempted: 0, untouched: 0 }), [matched, data]);
  const pageCount = Math.max(1, Math.ceil(matched.length / PAGE_SIZE));
  const actualPage = Math.min(page, pageCount - 1);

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
      originals.forEach(r => r.row.remove());
      rows = matched.slice(actualPage * PAGE_SIZE, (actualPage + 1) * PAGE_SIZE).map((p, index) => {
        const key = problemKey(p.contestId,p.index);
        const entry = data.personal.get(key);
        const nativeTemplate = originals[index % originals.length].row;
        const row = originalMap.get(key) ?? makeArchiveRow(table, nativeTemplate, p, native.hideUnsolvedTags && !entry?.solved, personalStatus(entry), tagPrototype);
        if (!originalMap.has(key)) inserted.push(row);
        parent.appendChild(row);
        return { row, key };
      });
      if (!rows.length) {
        const empty = document.createElement('tr');
        const cell = empty.insertCell(); cell.colSpan = template.cells.length; cell.textContent = 'No matching problems.'; parent.appendChild(empty); inserted.push(empty);
      }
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
    setCells(next);
    return () => {
      next.forEach(({ cell }) => cell.remove());
      inserted.forEach(row => row.remove());
      if (custom) {
        // Restore precise native row order and even native event handlers.
        for (const r of originals.slice().reverse()) r.parent.insertBefore(r.row, r.next?.parentNode === r.parent ? r.next : null);
      }
      table.classList.remove('cfpm-ps-hide-rating');
    };
  }, [data, table, originals, custom, matched, actualPage, native.hideUnsolvedTags, filters.hideRating, filters.showSubmissions]);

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
    setDraft(f => ({ ...f, [key]: value }));
  }
  function apply(next: PersonalFilters) {
    closePopup(); setPage(0); setFilters(next); setDraft(next); save(handle, true, next);
  }
  const activeCount = [filters.status !== 'all', filters.division !== 'all', !!filters.positions.trim(), filters.minErrors > 0, filters.exclude.length > 0, filters.errorsFirst, filters.hideRating, filters.source !== 'all', filters.months !== 'all'].filter(Boolean).length;
  const advancedCount = [draft.minErrors > 0, draft.exclude.length > 0, draft.errorsFirst, draft.hideRating, draft.source !== 'all', draft.months !== 'all'].filter(Boolean).length;
  function submissionCell(entry?: PersonalProblem) {
    if (!entry) return null;
    const status = personalStatus(entry);
    const explanation = `${entry.submissions.length} submissions · ${entry.errors} unsuccessful · ${STATUS_LABEL[status]}`;
    return <button type="button" className="cfpm-ps-attempts" title={explanation} aria-label={`View ${explanation}`}
      onClick={e => { e.stopPropagation(); setPopup({ anchor: e.currentTarget, submissions: entry.submissions }); }}>
      <span style={{ color: status === 'upsolved' ? theme.accentBlue : theme.muted }}>{entry.submissions.length}</span>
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
      <button ref={triggerRef} type="button" className="cfpm-ps-trigger"
        aria-expanded={open} aria-controls="cfpm-ps-filter-panel"
        style={nativeControls.button}
        onClick={() => {
          if (open) { setOpen(false); return; }
          setDraft(filters); setOpen(true);
          if (!data && !loading && handle) void loadPersonal();
        }}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="currentColor"/><circle cx="15" cy="17" r="2" fill="currentColor"/></svg>
        Filters{activeCount > 0 && <span className="cfpm-ps-count" style={{ background: theme.btnActiveBg, color: theme.btnActiveText }}>{activeCount}</span>}
        <span aria-hidden="true">▾</span>
      </button>
      {open && createPortal(<div ref={panelRef} id="cfpm-ps-filter-panel" className="cfpm-ps-controls cfpm-ps-floating"
        style={{ color: theme.text, background: theme.dropdownBg, borderColor: theme.dropdownBorder, ...nativeControls.form, ...panelPosition }}>
        {!handle ? <small>Log in for personal submission filters.</small> : <>
          {!data && <>{loading ? <small role="status">Loading personal filters…</small> : <button type="button" style={nativeControls.button} onClick={() => void loadPersonal()}>Retry loading filters</button>}</>}
          {error && <p role="alert">{error}</p>}
          {data && <>
            <label>Status<select value={draft.status} onChange={e => setDraft(f => ({ ...f, status: e.target.value as PersonalFilterStatus, statusScope: 'all' }))}>
              <option value="all">All</option><option value="untouched">Untouched</option><option value="attempted">Touched</option><option value="attempted-unsolved">Unsolved</option><option value="solved">Solved</option>
            </select></label>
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
                <label>Submission activity<select value={draft.source} onChange={e => change('source', e.target.value as AttemptSource)}>
                  <option value="all">All activity</option><option value="contest">Original contest</option><option value="practice">Practice / virtual</option><option value="rated">Rated contests</option><option value="unrated">Unrated contests</option>
                </select></label>
                <label>Submission period<select value={draft.months} onChange={e => change('months', e.target.value)}>
                  <option value="all">All time</option>{['1','3','6','12','24'].map(m => <option key={m} value={m}>Last {m} month{m === '1' ? '' : 's'}</option>)}
                </select></label>
                <small>Activity and period select previously submitted problems; counts and status remain all-time.</small>
                <label>Minimum wrong attempts<input type="number" min={0} step={1} value={draft.minErrors} onChange={e => change('minErrors', Math.max(0, Math.floor(Number(e.target.value) || 0)))} /></label>
                <label>Exclude topics<select value="" onChange={e => { if (e.target.value) change('exclude', [...draft.exclude, e.target.value]); }}><option value="">Add topic…</option>{ALL_CF_TAGS.filter(t => !draft.exclude.includes(t)).map(t => <option key={t}>{t}</option>)}</select></label>
                {draft.exclude.length > 0 && <div>{draft.exclude.map(t => <button key={t} type="button" className="cfpm-ps-chip" style={nativeControls.button} onClick={() => change('exclude', draft.exclude.filter(x => x !== t))}>{t} ×</button>)}</div>}
                <label className="cfpm-ps-check"><input type="checkbox" checked={draft.errorsFirst} onChange={e => change('errorsFirst', e.target.checked)} /> Sort by wrong attempts</label>
                <label className="cfpm-ps-check"><input type="checkbox" checked={draft.hideRating} onChange={e => change('hideRating', e.target.checked)} /> Hide difficulty</label>
              </div>
            </details>
            <label className="cfpm-ps-check"><input type="checkbox" checked={draft.showSubmissions} onChange={e => change('showSubmissions', e.target.checked)} /> Show attempts beside names</label>
            <div className="cfpm-ps-actions">
              <button type="button" style={nativeControls.button} onClick={() => apply({ ...defaults, showSubmissions: draft.showSubmissions })}>Clear filters</button>
              <button type="button" className="cfpm-ps-apply" style={nativeControls.button}
                onClick={() => { apply(draft); setOpen(false); triggerRef.current?.focus(); }}>Apply</button>
            </div>
            <details className="cfpm-ps-section"><summary>Practice progress</summary>
              <div className="cfpm-ps-section-content">
                <small>{matched.length.toLocaleString()} matching · {progress.solved.toLocaleString()} solved · {progress.attempted.toLocaleString()} attempted · {progress.untouched.toLocaleString()} untouched</small>
                <progress aria-label="Solved within matching problems" value={progress.solved} max={Math.max(1, matched.length)} />
                <button type="button" style={nativeControls.button} disabled={loading} onClick={() => void loadPersonal()}>{loading ? 'Refreshing…' : 'Refresh history'}</button>
              </div>
            </details>
            <button type="button" style={nativeControls.button} disabled={matched.length === progress.solved} title="Uses the currently applied filters" onClick={() => { const p = chooseUnsolved(matched, data.personal); if (p) location.assign(`/problemset/problem/${p.contestId}/${p.index}`); }}>Random unsolved problem</button>
          </>}
        </>}
      </div>, document.body)}
    </div>
    {cells.map(({ cell, key }, i) => createPortal(submissionCell(data?.personal.get(key)), cell, key + ':' + i))}
    {paginationHost && createPortal(<>
      <button type="button" style={nativeControls.button} disabled={actualPage === 0} onClick={() => { closePopup(); setPage(actualPage - 1); }}>Previous</button>
      <span>Page {actualPage + 1} / {pageCount}</span>
      <button type="button" style={nativeControls.button} disabled={actualPage + 1 >= pageCount} onClick={() => { closePopup(); setPage(actualPage + 1); }}>Next</button>
    </>, paginationHost)}
    {popup && popupProblem && <SubmissionPopup handle={handle ?? undefined} label="Submissions" ids={popup.submissions.map(s => s.id)} verdicts={popupVerdicts} contestId={popupProblem.contestId ?? 0} contestMap={popupContests} timingMap={new Map()} submissionDates={new Map(popup.submissions.map(s => [s.id, s.creationTimeSeconds]))} badgeBg={theme.btnBg} badgeFg={theme.text} theme={theme} crossContestSort="time" anchor={popup.anchor} problemIndex={popupProblem.index} problemName={popupProblem.name} problemContestName={data?.contests.get(popupProblem.contestId ?? 0)?.name} onClose={closePopup} />}
  </>;
}
