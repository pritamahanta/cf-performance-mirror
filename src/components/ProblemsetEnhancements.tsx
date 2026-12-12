import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ALL_CF_TAGS } from '../domain/friction';
import { buildPersonalProblems, chooseUnsolved, DEFAULT_ARCHIVE_FILTERS, filterArchive, personalStatus, problemKey, type ArchiveFilters, type ArchiveProblem, type PersonalProblem } from '../domain/problemset';
import { nativeProblemRows } from '../content/problemsetMount';
import { fetchContests, fetchProblemArchive, fetchUserSubmissions, UserFacingError } from '../services/codeforcesApi';
import { useTheme } from '../hooks/useTheme';
import type { CodeforcesContest, CodeforcesSubmission } from '../types/codeforces';
import { SubmissionPopup, type SubmissionVerdicts } from './friction/SubmissionPopup';

const PAGE_SIZE = 50;
const STATUS_LABEL = { untouched: 'Untouched', attempted: 'Attempted', solved: 'Solved', upsolved: 'Upsolved' };
type Dataset = { personal: Map<string, PersonalProblem>; contests: Map<number, CodeforcesContest> };
type Popup = { anchor: HTMLElement; submissions: CodeforcesSubmission[] };
type NativeCell = { cell: HTMLElement; key: string };
const emptyPersonal = new Map<string, PersonalProblem>();

function problemUrl(p: ArchiveProblem) { return `/problemset/problem/${p.contestId}/${p.index}`; }

function TagSelector({ title, values, onChange }: { title: string; values: string[]; onChange: (tags: string[]) => void }) {
  return <div className="cfpm-ps-field">
    <label>{title}<select value="" onChange={e => { if (e.target.value) onChange([...values, e.target.value]); }}>
      <option value="">Add topic…</option>
      {ALL_CF_TAGS.filter(t => !values.includes(t)).map(t => <option key={t}>{t}</option>)}
    </select></label>
    {values.map(t => <button key={t} type="button" className="cfpm-ps-chip" onClick={() => onChange(values.filter(x => x !== t))} aria-label={`Remove ${t} from ${title}`}>{t} ×</button>)}
  </div>;
}

export function ProblemsetEnhancements({ table, handle }: { table: HTMLTableElement; handle: string | null }) {
  const theme = useTheme();
  const [data, setData] = useState<Dataset | null>(null);
  const [archive, setArchive] = useState<ArchiveProblem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [error, setError] = useState('');
  const [enhanced, setEnhanced] = useState(false);
  const [filters, setFilters] = useState<ArchiveFilters>(DEFAULT_ARCHIVE_FILTERS);
  const [hideRating, setHideRating] = useState(false);
  const [hideTags, setHideTags] = useState(false);
  const [page, setPage] = useState(0);
  const [cells, setCells] = useState<NativeCell[]>([]);
  const [archiveHost, setArchiveHost] = useState<HTMLElement | null>(null);
  const [popup, setPopup] = useState<Popup | null>(null);
  const closePopup = useCallback(() => setPopup(null), []);
  const personal = data?.personal ?? emptyPersonal;

  async function loadPersonal() {
    if (!handle || loading) return;
    setLoading(true); setError(''); closePopup();
    try {
      const [submissions, contestList] = await Promise.all([fetchUserSubmissions(handle), fetchContests()]);
      const contests = new Map(contestList.map(c => [c.id, c]));
      setData({ personal: buildPersonalProblems(submissions, contests), contests });
    } catch (e) {
      setError(e instanceof UserFacingError ? e.message : 'Could not load submission history. Please retry.');
    } finally { setLoading(false); }
  }

  async function openArchive() {
    if (!data || archiveLoading) return;
    setError('');
    closePopup();
    if (archive) { setEnhanced(true); return; }
    setArchiveLoading(true);
    try {
      setArchive(await fetchProblemArchive());
      setEnhanced(true);
    } catch (e) {
      setError(e instanceof UserFacingError ? e.message : 'Could not load the full problemset. Please retry.');
    } finally { setArchiveLoading(false); }
  }

  // Native rows stay in place; only one personal-data column is appended.
  useEffect(() => {
    if (!data) return;
    const rows = nativeProblemRows(table);
    if (!rows.length) return;
    const header = Array.from(table.rows).find(r => r.querySelector('th')) ?? (table.rows[0] !== rows[0].row ? table.rows[0] : undefined);
    const label = header?.appendChild(document.createElement('th'));
    if (label) { label.textContent = 'My submissions'; label.scope = 'col'; label.className = 'cfpm-ps-native-cell'; }
    const next = rows.map(({ row, key }) => {
      const cell = row.insertCell();
      cell.className = 'cfpm-ps-native-cell';
      return { cell, key };
    });
    setCells(next);
    return () => { label?.remove(); next.forEach(({ cell }) => cell.remove()); };
  }, [table, !!data]);

  useEffect(() => {
    if (!enhanced) return;
    const native = table.closest<HTMLElement>('.datatable') ?? table;
    const host = document.createElement('div');
    host.className = 'cfpm-ps-results';
    native.after(host);
    const content = table.closest('#pageContent') ?? native.parentElement;
    const pagination = Array.from(content?.querySelectorAll<HTMLElement>('.pagination') ?? []);
    const hidden = [native, ...pagination].map(el => ({ el, previous: el.hidden }));
    hidden.forEach(({ el }) => { el.hidden = true; el.classList.add('cfpm-ps-hidden'); });
    setArchiveHost(host);
    return () => {
      host.remove();
      hidden.forEach(({ el, previous }) => { el.hidden = previous; el.classList.remove('cfpm-ps-hidden'); });
      setArchiveHost(null); closePopup();
    };
  }, [table, enhanced, closePopup]);

  const matched = useMemo(() => archive && data ? filterArchive(archive, personal, data.contests, filters) : [], [archive, data, personal, filters]);
  const progress = useMemo(() => matched.reduce((totals, p) => {
    const entry = personal.get(problemKey(p.contestId, p.index));
    if (entry?.solved) totals.solved++;
    else if (entry) totals.attempted++;
    else totals.untouched++;
    return totals;
  }, { solved: 0, attempted: 0, untouched: 0 }), [matched, personal]);
  const pageCount = Math.max(1, Math.ceil(matched.length / PAGE_SIZE));
  const actualPage = Math.min(page, pageCount - 1);
  const randomAvailable = matched.length > progress.solved;
  function patch<K extends keyof ArchiveFilters>(key: K, value: ArchiveFilters[K]) {
    closePopup(); setPage(0); setFilters(f => ({ ...f, [key]: value }));
  }
  function submissionCell(entry?: PersonalProblem) {
    const status = personalStatus(entry);
    const color = status === 'solved' ? theme.solvedBadgeText : status === 'upsolved' ? theme.accentBlue : status === 'attempted' ? theme.waBadgeText : theme.muted;
    return <div className="cfpm-ps-personal">
      {entry ? <button type="button" className="cfpm-ps-link" title="View submissions and source code" onClick={e => { e.stopPropagation(); setPopup({ anchor: e.currentTarget, submissions: entry.submissions }); }}>{entry.submissions.length}</button> : <span>—</span>}
      {entry && <span title="Judged unsuccessful submissions" style={{ color: entry.errors ? theme.waBadgeText : theme.muted }}> · {entry.errors} err</span>}
      <small style={{ color }}>{STATUS_LABEL[status]}</small>
    </div>;
  }
  const popupVerdicts: SubmissionVerdicts = new Map(popup?.submissions.map(s => {
    const ok = s.verdict === 'OK';
    const pending = !s.verdict || ['TESTING','SUBMITTED','SKIPPED'].includes(s.verdict);
    return [s.id, { label: ({ OK: 'AC', WRONG_ANSWER: 'WA', TIME_LIMIT_EXCEEDED: 'TLE', RUNTIME_ERROR: 'RTE', MEMORY_LIMIT_EXCEEDED: 'MLE', COMPILATION_ERROR: 'CE' } as Record<string, string>)[s.verdict ?? ''] ?? s.verdict ?? 'Pending', bg: ok ? theme.solvedBadge : pending ? theme.btnBg : theme.waBadge, fg: ok ? theme.solvedBadgeText : pending ? theme.muted : theme.waBadgeText }];
  }));
  const popupContests = new Map(popup?.submissions.map(s => [s.id, s.contestId ?? s.problem.contestId ?? 0]));
  const popupProblem = popup?.submissions[0]?.problem;

  return <>
    <div className="roundbox cfpm-ps-box" style={{ color: theme.text, borderColor: theme.border }}>
      <div className="caption">→ Personal problemset</div>
      <div className="cfpm-ps-controls">
        {!handle ? <p>Log in to Codeforces to see your submission history.</p> : <>
          {!data && <button type="button" disabled={loading} onClick={() => void loadPersonal()}>{loading ? 'Loading history…' : 'Show my submissions'}</button>}
          {data && <>
            <small>Showing history for {handle}</small>
            <button type="button" disabled={loading || archiveLoading} onClick={() => void loadPersonal()}>{loading ? 'Refreshing…' : 'Refresh history'}</button>
            <button type="button" disabled={archiveLoading} onClick={() => enhanced ? setEnhanced(false) : void openArchive()}>{archiveLoading ? 'Loading full archive…' : enhanced ? 'Back to Codeforces filters' : 'Search full archive'}</button>
          </>}
          {error && <p role="alert">{error}</p>}
          {enhanced && <>
            <small>Full archive mode uses the filters below, independently of the native filters.</small>
            <label>Status<select value={filters.status} onChange={e => patch('status', e.target.value as ArchiveFilters['status'])}>
              <option value="all">All problems</option><option value="attempted">Previously submitted</option><option value="attempted-unsolved">Attempted but unsolved</option><option value="pending">Pending upsolves</option><option value="solved">Solved (including upsolved)</option><option value="unsolved">Unsolved</option><option value="upsolved">Upsolved</option><option value="untouched">Untouched</option>
            </select></label>
            <label>Contest division<select value={filters.division} onChange={e => patch('division', e.target.value as ArchiveFilters['division'])}>
              <option value="all">All divisions</option><option value="Div1">Div. 1</option><option value="Div2">Div. 2 / Educational</option><option value="Div3">Div. 3</option><option value="Div4">Div. 4</option><option value="Div1+Div2">Combined / Global</option><option value="Other">Other</option>
            </select></label>
            <label>Problem positions<input value={filters.positions} placeholder="C, D, E2" onChange={e => patch('positions', e.target.value)} /></label>
            <label>Minimum wrong attempts<input type="number" min={0} step={1} value={filters.minErrors} onChange={e => patch('minErrors', Math.max(0, Math.floor(Number(e.target.value) || 0)))} /></label>
            <div className="cfpm-ps-rating-range"><label>Min rating<input type="number" min={800} step={100} value={filters.minRating} onChange={e => patch('minRating', e.target.value)} /></label><label>Max rating<input type="number" min={800} step={100} value={filters.maxRating} onChange={e => patch('maxRating', e.target.value)} /></label></div>
            <TagSelector title="Include topics" values={filters.include} onChange={v => patch('include', v)} />
            <label>Match included topics<select value={filters.match} onChange={e => patch('match', e.target.value as ArchiveFilters['match'])}><option value="all">All</option><option value="any">Any</option></select></label>
            <TagSelector title="Exclude topics" values={filters.exclude} onChange={v => patch('exclude', v)} />
            <label>Sort by<select value={filters.sort} onChange={e => patch('sort', e.target.value as ArchiveFilters['sort'])}><option value="newest">Newest</option><option value="errors">Wrong attempts</option><option value="rating-asc">Rating (low to high)</option><option value="rating-desc">Rating (high to low)</option><option value="solved-count">Most solved</option></select></label>
            <label className="cfpm-ps-check"><input type="checkbox" checked={hideRating} onChange={e => setHideRating(e.target.checked)} /> Hide difficulty</label>
            <label className="cfpm-ps-check"><input type="checkbox" checked={hideTags} onChange={e => setHideTags(e.target.checked)} /> Hide topics</label>
            <button type="button" onClick={() => { setFilters(DEFAULT_ARCHIVE_FILTERS); setPage(0); closePopup(); }}>Reset filters</button>
            <button type="button" disabled={!randomAvailable} onClick={() => { const p = chooseUnsolved(matched, personal); if (p) window.location.assign(problemUrl(p)); }}>Random unsolved problem</button>
          </>}
        </>}
      </div>
    </div>
    {!enhanced && cells.map(({ cell, key }, i) => createPortal(submissionCell(personal.get(key)), cell, key + ':' + i))}
    {enhanced && archiveHost && createPortal(<>
      <div className="cfpm-ps-summary" style={{ color: theme.text }}>
        <strong>{matched.length.toLocaleString()} matching problems</strong>
        <span>{progress.solved.toLocaleString()} solved · {matched.length ? Math.round(progress.solved / matched.length * 100) : 0}%</span>
      </div>
      <progress aria-label="Solved within matching problems" value={progress.solved} max={Math.max(1, matched.length)} />
      <div className="cfpm-ps-summary"><small>{progress.attempted.toLocaleString()} attempted, unsolved · {progress.untouched.toLocaleString()} untouched</small></div>
      <table className="cfpm-ps-table" style={{ color: theme.text, borderColor: theme.border }}>
        <thead><tr><th>#</th><th>Problem</th>{!hideRating && <th>Rating</th>}<th>Solved by</th><th>My submissions</th></tr></thead>
        <tbody>{matched.slice(actualPage * PAGE_SIZE, (actualPage + 1) * PAGE_SIZE).map(p => {
          const key = problemKey(p.contestId,p.index);
          return <tr key={key}><td><a href={problemUrl(p)}>{p.contestId}{p.index}</a></td><td><a href={problemUrl(p)}>{p.name}</a>{!hideTags && <small className="cfpm-ps-tags">{p.tags.join(', ')}</small>}</td>{!hideRating && <td>{p.rating ?? '—'}</td>}<td>{p.solvedCount ?? '—'}</td><td>{submissionCell(personal.get(key))}</td></tr>;
        })}{!matched.length && <tr><td colSpan={hideRating ? 4 : 5}>No matching problems.</td></tr>}</tbody>
      </table>
      <div className="cfpm-ps-pagination">
        <button type="button" disabled={actualPage === 0} onClick={() => { closePopup(); setPage(actualPage - 1); }}>Previous</button>
        <span>Page {actualPage + 1} / {pageCount}</span>
        <button type="button" disabled={actualPage + 1 >= pageCount} onClick={() => { closePopup(); setPage(actualPage + 1); }}>Next</button>
      </div>
    </>, archiveHost)}
    {popup && popupProblem && <SubmissionPopup handle={handle ?? undefined} label="Submissions" ids={popup.submissions.map(s => s.id)} verdicts={popupVerdicts} contestId={popupProblem.contestId ?? 0} contestMap={popupContests} timingMap={new Map()} submissionDates={new Map(popup.submissions.map(s => [s.id, s.creationTimeSeconds]))} badgeBg={theme.btnBg} badgeFg={theme.text} theme={theme} crossContestSort="time" anchor={popup.anchor} problemIndex={popupProblem.index} problemName={popupProblem.name} problemContestName={data?.contests.get(popupProblem.contestId ?? 0)?.name} onClose={closePopup} />}
  </>;
}
