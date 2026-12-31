import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { buildPersonalProblems, chooseUnsolved, DEFAULT_ARCHIVE_FILTERS, filterArchive, parseArchive, personalStatus, readNativeArchiveFilters, normalizePersonalStatus, normalizePersonalFilterContext, normalizePersonalSort, normalizePersonalSortOrders, personalFilterConflicts, practiceProgress, invalidProblemPositions, problemPositionTokens, type ArchiveProblem } from '../src/domain/problemset.ts';
import { findProblemsetTable, mountProblemsetHost, nativeProblemRows, makeArchiveRow } from '../src/content/problemsetMount.ts';
import type { CodeforcesSubmission, CodeforcesContest } from '../src/types/codeforces.ts';

const contests = new Map<number, CodeforcesContest>([
  [100, { id: 100, name: 'Round (Div. 2)', startTimeSeconds: 1000, durationSeconds: 1000 }],
  [200, { id: 200, name: 'Round (Div. 3)', startTimeSeconds: 3000, durationSeconds: 1000 }],
]);
const problem = (contestId: number, index: string, tags = ['dp'], rating = 1500): ArchiveProblem => ({ contestId, index, name: index, tags, rating, solvedCount: 100 });
const archive = [problem(100,'A'), problem(100,'C1'), problem(100,'D'), problem(200,'E',['dp','graphs'],1700), problem(200,'F',['math'], 1800)];
function sub(id: number, p: ArchiveProblem, verdict: string, time: number, participantType = 'CONTESTANT'): CodeforcesSubmission {
  return { id, problem: p, creationTimeSeconds: time, verdict, author: { participantType } };
}
const submissions = [
  sub(1,archive[0],'OK',1500),
  sub(2,archive[1],'WRONG_ANSWER',1600),
  sub(3,archive[1],'OK',2500,'PRACTICE'),
  sub(4,archive[2],'WRONG_ANSWER',1700),
  sub(4,archive[2],'WRONG_ANSWER',1700),
  sub(5,archive[2],'TESTING',1800),
  sub(6,archive[3],'WRONG_ANSWER',5000,'PRACTICE'),
];
const personal = buildPersonalProblems(submissions,contests);
const select = (filters: Partial<typeof DEFAULT_ARCHIVE_FILTERS>) => filterArchive(archive,personal,contests,{...DEFAULT_ARCHIVE_FILTERS,...filters}).map(p => p.index);

test('personal status, deduplicated attempts, pending verdicts and upsolves', () => {
  assert.equal(personalStatus(personal.get('100-A')), 'solved');
  assert.equal(personalStatus(personal.get('100-C1')), 'upsolved');
  assert.equal(personalStatus(personal.get('100-D')), 'attempted');
  assert.equal(personalStatus(personal.get('200-F')), 'untouched');
  assert.equal(personal.get('100-D')?.errors, 1);
  assert.equal(personal.get('100-D')?.submissions.length, 2);
  assert.deepEqual(select({status:'pending'}), ['D']);
  assert.deepEqual(select({status:'attempted-unsolved'}), ['E','D']);
  assert.deepEqual(select({status:'upsolved'}), ['C1']);
  assert.deepEqual(select({status:'unsolved'}), ['E','F','D']);
});
test('simplified statuses and contest scopes distinguish touched, solved and genuinely unsolved', () => {
  assert.deepEqual(select({status:'untouched'}), ['F']);
  assert.deepEqual(select({status:'attempted'}), ['E','A','C1','D']);
  assert.deepEqual(select({status:'attempted-unsolved',statusScope:'all'}), ['E','D']);
  assert.deepEqual(select({status:'attempted-unsolved',statusScope:'contest'}), ['D']);
  assert.deepEqual(select({status:'attempted-unsolved',statusScope:'practice'}), ['E']);
  assert.deepEqual(select({status:'solved',statusScope:'all'}), ['A','C1']);
  assert.deepEqual(select({status:'solved',statusScope:'contest'}), ['A']);
  assert.deepEqual(select({status:'solved',statusScope:'practice'}), ['C1']);
  assert.deepEqual(select({status:'unsolved'}), ['E','F','D']); // native hide-solved is broader
  const combined = buildPersonalProblems([...submissions, sub(8,archive[2],'WRONG_ANSWER',5000,'PRACTICE'), sub(9,archive[0],'OK',5000,'PRACTICE')],contests);
  const scoped = (status: 'solved' | 'attempted-unsolved', statusScope: 'contest' | 'practice') =>
    filterArchive(archive,combined,contests,{...DEFAULT_ARCHIVE_FILTERS,status,statusScope}).map(p=>p.index);
  assert.deepEqual(scoped('attempted-unsolved','contest'), ['D']);
  assert.deepEqual(scoped('attempted-unsolved','practice'), ['E','D']);
  assert.deepEqual(scoped('solved','contest'), ['A']);
  assert.deepEqual(scoped('solved','practice'), ['C1']); // later re-AC does not move an original contest solve
});

test('legacy status selections migrate to valid new options without hidden scope', () => {
  assert.deepEqual(normalizePersonalStatus('pending',undefined),{status:'attempted-unsolved',statusScope:'contest'});
  assert.deepEqual(normalizePersonalStatus('upsolved',undefined),{status:'solved',statusScope:'practice'});
  assert.deepEqual(normalizePersonalStatus('attempted','contest'),{status:'attempted',statusScope:'all'});
  assert.deepEqual(normalizePersonalStatus('solved','practice'),{status:'solved',statusScope:'practice'});
  assert.deepEqual(normalizePersonalStatus('unknown','contest'),{status:'all',statusScope:'all'});
});

test('untouched clears only incompatible submission filters and preserves display preferences', () => {
  const saved = { status:'untouched' as const, statusScope:'contest' as const, source:'rated' as const, months:'3', minErrors:4, ratingOrder:'desc' as const, attemptOrder:'desc' as const, releaseOrder:'asc' as const, include:['dp'], showSubmissions:true };
  assert.deepEqual(normalizePersonalFilterContext(saved), {
    ...saved, statusScope:'all', source:'all', months:'all', minErrors:0, attemptOrder:'off',
  });
  const solved = {...saved,status:'solved' as const,statusScope:'practice' as const,source:'contest' as const};
  assert.deepEqual(normalizePersonalFilterContext(solved),solved); // original attempt + outside solve is meaningful
});

test('native hide-solved restriction remains and personal includes intersect native filters', () => {
  assert.equal(personalFilterConflicts({status:'solved'},{status:'unsolved'}).length,1);
  assert.equal(personalFilterConflicts({status:'untouched'},{status:'unsolved'}).length,0);
  const native = filterArchive(archive,personal,contests,{...DEFAULT_ARCHIVE_FILTERS,include:['dp','math'],match:'any'});
  assert.deepEqual(filterArchive(native,personal,contests,{...DEFAULT_ARCHIVE_FILTERS,include:['dp','graphs']}).map(p=>p.index),['E']);
  const required = filterArchive(archive,personal,contests,{...DEFAULT_ARCHIVE_FILTERS,include:['dp']});
  assert.deepEqual(filterArchive(required,personal,contests,{...DEFAULT_ARCHIVE_FILTERS,include:['math']}),[]);
});

test('both rating and wrong-attempt sorts work in either direction, with stable ties', () => {
  assert.deepEqual(select({sort:'rating-asc'}), ['A','C1','D','E','F']);
  assert.deepEqual(select({sort:'rating-desc'}), ['F','E','A','C1','D']);
  assert.deepEqual(select({sort:'errors-asc'}), ['F','A','E','C1','D']);
  assert.deepEqual(select({sort:'errors-desc'}), ['E','C1','D','F','A']);
  const unrated = {...problem(300,'G'),rating:undefined};
  for (const sort of ['rating-asc','rating-desc'] as const) {
    assert.equal(filterArchive([...archive,unrated],personal,contests,{...DEFAULT_ARCHIVE_FILTERS,sort}).at(-1)?.index,'G');
  }
  assert.equal(normalizePersonalSort(undefined,true),'errors-desc');
  assert.equal(normalizePersonalSort('rating-asc',true),'rating-asc');
  assert.equal(normalizePersonalSort(undefined,false),'default');
  const base = {status:'untouched' as const,statusScope:'all' as const,source:'all' as const,months:'all',minErrors:0};
  assert.deepEqual(normalizePersonalSortOrders(undefined,undefined,'rating-desc'),{ratingOrder:'desc',attemptOrder:'off'});
  assert.deepEqual(normalizePersonalSortOrders(undefined,undefined,'errors-asc'),{ratingOrder:'off',attemptOrder:'asc'});
  assert.deepEqual(normalizePersonalSortOrders('desc','asc','default'),{ratingOrder:'desc',attemptOrder:'asc'});
  assert.deepEqual(normalizePersonalFilterContext({...base,ratingOrder:'desc' as const,attemptOrder:'asc' as const}),{...base,ratingOrder:'desc',attemptOrder:'off'});
});

test('combined sorting prioritizes ratings, then independently sorts wrong attempts for equal ratings', () => {
  assert.deepEqual(select({sort:'rating-desc',errorTieBreak:'desc'}), ['F','E','C1','D','A']);
  assert.deepEqual(select({sort:'rating-desc',errorTieBreak:'asc'}), ['F','E','A','C1','D']);
  assert.deepEqual(select({sort:'rating-asc',errorTieBreak:'desc'}), ['C1','D','A','E','F']);
  assert.deepEqual(select({sort:'rating-asc',errorTieBreak:'asc'}), ['A','C1','D','E','F']);
  const unrated = {...problem(300,'G'),rating:undefined};
  assert.equal(filterArchive([...archive,unrated],personal,contests,{...DEFAULT_ARCHIVE_FILTERS,sort:'rating-desc',errorTieBreak:'desc'}).at(-1)?.index,'G');
});

test('release sorting uses contest dates, not IDs, with unknown dates last and natural position ties', () => {
  const dated = new Map<number, CodeforcesContest>([
    [100, { id:100, name:'Latest', startTimeSeconds:3000, durationSeconds:1000 }],
    [200, { id:200, name:'Oldest', startTimeSeconds:1000, durationSeconds:1000 }],
    [300, { id:300, name:'Unknown', startTimeSeconds:0, durationSeconds:1000 }],
  ]);
  const list = [problem(100,'A'), problem(200,'C2'), problem(200,'C1'), problem(300,'D'), problem(400,'E')];
  const keys = (releaseOrder: 'asc' | 'desc' | 'off') => filterArchive(list,new Map(),dated,{...DEFAULT_ARCHIVE_FILTERS,releaseOrder}).map(p=>p.contestId + p.index);
  assert.deepEqual(keys('asc'), ['200C1','200C2','100A','300D','400E']);
  assert.deepEqual(keys('desc'), ['100A','200C1','200C2','400E','300D']);
  assert.deepEqual(keys('off'), ['400E','300D','200C1','200C2','100A']);
  assert.deepEqual(filterArchive(list,new Map(),dated,{...DEFAULT_ARCHIVE_FILTERS,positions:'C',releaseOrder:'desc'}).map(p=>p.index), ['C1','C2']);
});

test('release order breaks rating and wrong-attempt ties without changing existing priorities', () => {
  const list = [problem(100,'A'), problem(200,'B'), problem(200,'C'), problem(100,'D',['dp'],1800)];
  const history = buildPersonalProblems([sub(100,list[1],'WRONG_ANSWER',5000),sub(101,list[3],'WRONG_ANSWER',5000)],contests);
  const filters = { ...DEFAULT_ARCHIVE_FILTERS, sort:'rating-asc' as const, errorTieBreak:'desc' as const };
  assert.deepEqual(filterArchive(list,history,contests,{...filters, releaseOrder:'asc'}).map(p=>p.index), ['B','A','C','D']);
  assert.deepEqual(filterArchive(list,history,contests,{...filters, releaseOrder:'desc'}).map(p=>p.index), ['B','C','A','D']);
  assert.deepEqual(filterArchive(list,history,contests,{...DEFAULT_ARCHIVE_FILTERS,sort:'errors-desc',releaseOrder:'asc'}).map(p=>p.index), ['D','B','A','C']);
});

test('practice progress uses completion bands and accurate percentage labels', () => {
  assert.deepEqual(practiceProgress(0,10),{percent:0,label:'0%',band:'red',color:'#d32f2f'});
  assert.equal(practiceProgress(24,100).band,'red');
  assert.equal(practiceProgress(25,100).band,'orange');
  assert.equal(practiceProgress(50,100).band,'yellow');
  assert.equal(practiceProgress(75,100).band,'green');
  assert.equal(practiceProgress(1215,1288).label,'94.3%');
  assert.equal(practiceProgress(1215,1288).band,'green');
  assert.equal(practiceProgress(1215,1288).color,'#2e9d57');
  assert.equal(practiceProgress(35,100).color,'#e67e22');
  assert.equal(practiceProgress(65,100).color,'#d4a017');
  assert.equal(practiceProgress(1,20000).label,'<0.1%');
  assert.equal(practiceProgress(19999,20000).label,'>99.9%');
  assert.equal(practiceProgress(20000,20000).label,'100%');
  assert.equal(practiceProgress(0,0).label,'0%');
});

test('problem positions are normalized, deduplicated and validated against the archive', () => {
  assert.deepEqual(problemPositionTokens('a, C1 a  c'), ['A','C1','C']);
  assert.deepEqual(invalidProblemPositions('a,c,c1,z,xyz',archive), ['Z','XYZ']);
  assert.deepEqual(invalidProblemPositions('',archive), []);
});

test('filters and sorting span the archive, including split problem positions', () => {
  assert.deepEqual(select({division:'Div2',positions:'C,D',minErrors:1}), ['C1','D']);
  assert.deepEqual(select({include:['dp','graphs'],match:'all'}), ['E']);
  assert.deepEqual(select({include:['dp','math'],match:'any',minRating:'1600'}), ['E','F']);
  assert.deepEqual(select({sort:'errors'}), ['E','C1','D','F','A']);
  assert.equal(chooseUnsolved(archive,personal,() => 0)?.index,'D');
  assert.equal(chooseUnsolved(archive.slice(0,2),personal),undefined);
});
test('virtual and practice attempts during real contest are not contest attempts', () => {
  const p = buildPersonalProblems([sub(1,archive[0],'WRONG_ANSWER',1500,'PRACTICE'),sub(2,archive[0],'OK',1600,'VIRTUAL')],contests);
  assert.equal(personalStatus(p.get('100-A')), 'solved');
  assert.equal(p.get('100-A')?.attemptedInContest,false);
});
test('archive parser joins solved counts by canonical key and rejects missing catalog', () => {
  const parsed = parseArchive({problems:[archive[0],archive[0],{...archive[1],contestId:100001}],problemStatistics:[{contestId:100,index:'A',solvedCount:42}]});
  assert.equal(parsed.length,1);
  assert.equal(parsed[0].solvedCount,42);
  assert.throws(() => parseArchive({problems:[]}));
});
test('mount is restricted to native archive routes, preserves rows and does not duplicate host', () => {
  const dom = new JSDOM('<div id="sidebar"><div class="roundbox" id="filter"><div class="caption">→ Filter Problems</div><form action="/problemset"></form></div></div><div id="pageContent"><table class="problems"><tr><th>ID</th></tr><tr><td class="id"><a href="/problemset/problem/100/C1">100C1</a></td><td><a href="/problemset/submit">Submit</a></td></tr></table></div>',{url:'https://codeforces.com/problemset/page/2'});
  const doc = dom.window.document;
  const table = findProblemsetTable(doc,'/problemset/page/2')!;
  assert.ok(table);
  assert.deepEqual(nativeProblemRows(table).map(r => r.key), ['100-C1']);
  assert.equal(findProblemsetTable(doc,'/problemset/problem/100/C1'),null);
  assert.equal(mountProblemsetHost(table,doc)?.parentElement?.id,'pageContent');
  assert.equal(mountProblemsetHost(table,doc),null);
  assert.ok(table.querySelector('a[href="/problemset/submit"]'));
  dom.window.close();
});

test('random picks and filters can reach beyond the first page', () => {
  const large = Array.from({length: 125}, (_, i) => problem(1000+i,'A'));
  const matched = filterArchive(large,new Map(),contests,DEFAULT_ARCHIVE_FILTERS);
  assert.equal(matched.length,125);
  assert.equal(chooseUnsolved(matched,new Map(),() => 0.999)?.contestId,1000);
});

test('native filters combine tags, difficulty, sorting, and solved preferences', () => {
  const native = readNativeArchiveFilters('?tags=dp,graphs,1500-1800&order=BY_RATING_ASC', true, true);
  assert.equal(native.status, 'unsolved');
  assert.equal(native.sort, 'rating-asc');
  assert.equal(native.match, 'any');
  assert.deepEqual(native.include, ['dp','graphs']);
  assert.equal(native.minRating, '1500');
  assert.equal(native.maxRating, '1800');
  const filtered = filterArchive(archive, personal, contests, {...DEFAULT_ARCHIVE_FILTERS, ...native});
  assert.deepEqual(filtered.map(p => p.index), ['D','E']);
});

test('archive rows inherit native markup and correct status, icons and links without stale actions', () => {
  const dom = new JSDOM('<table class="problems"><tr><th>ID</th><th>Title</th><th>Actions</th><th>Rating</th><th>Solved</th></tr><tr id="old" class="dark accepted-problem"><td class="id accepted-problem"><a href="/problemset/problem/100/A">100A</a></td><td style="text-align:left"><div style="float:left"><a href="/problemset/problem/100/A">Old</a></div><div class="notice small"><a class="notice" href="/problemset?tags=math">math</a></div></td><td class="act"><a href="/problemset/submit?problemCode=100A"><img src="/images/submit.png"></a><img class="add-to-favourite" src="/images/star.png" entityId="12345" data-problem-id="100A" onclick="bad()"></td><td><span class="ProblemRating">800</span></td><td class="right"><a href="/problemset/status/100/problem/A"><img src="/images/solved.png"> x100</a></td></tr></table>', {url:'https://codeforces.com/problemset'});
  const table = dom.window.document.querySelector('table')!;
  const row = makeArchiveRow(table,table.rows[1],archive[3],false,'attempted');
  assert.equal(row.cells.length,5);
  assert.ok(row.classList.contains('dark'));
  assert.ok(row.classList.contains('rejected-problem'));
  assert.equal(row.classList.contains('accepted-problem'),false);
  assert.equal(row.id,'');
  assert.equal(row.cells[1].style.textAlign,'left');
  assert.equal(row.cells[1].querySelector('div[style] a')?.textContent,'E');
  assert.equal(row.cells[1].querySelector('.notice.small a')?.textContent,archive[3].tags[0]);
  assert.ok(row.cells[1].querySelector('a[href="/problemset?tags=dp"]'));
  assert.equal(row.cells[3].textContent,'1700');
  assert.ok(row.querySelector('a[href="/problemset/status/200/problem/E"] img'));
  assert.match(row.cells[4].textContent ?? '',/x100/);
  assert.ok(row.querySelector('a[href="/problemset/submit?problemCode=200E"] img'));
  assert.equal(row.querySelector('a[href*="100A"]'),null);
  assert.equal(row.querySelector('.add-to-favourite'),null);
  assert.ok(row.cells[2].querySelector('a[href="/problemset/problem/200/E"] img[src="/images/star.png"]'));
  assert.equal(row.cells[2].querySelector('[entityid], [onclick]'),null);
  assert.equal(row.cells[1].querySelector<HTMLElement>('.notice.small')?.style.textAlign,'right');
  assert.equal(row.cells[1].querySelector<HTMLElement>('.notice.small')?.style.cssFloat,'right');
  assert.equal(row.cells[1].querySelector<HTMLElement>('.notice.small a')?.style.textDecoration,'none');
  assert.equal(row.cells[1].querySelector<HTMLElement>('.notice.small a')?.style.color,'inherit');
  assert.equal(row.cells[1].querySelector<HTMLElement>('.notice.small')?.style.clear,'none');
  assert.equal(row.cells[0].classList.contains('accepted-problem'),false);
  assert.equal(dom.window.document.querySelectorAll('table').length,1);
  assert.equal(table.rows[1].id,'old');
  table.rows[1].cells[2].querySelector('a')!.setAttribute('href','/problemset/submit/100/A');
  const pathRow = makeArchiveRow(table,table.rows[1],archive[3],false,'solved');
  assert.ok(pathRow.cells[2].querySelector('a[href="/problemset/submit/200/E"] img'));
  assert.ok(pathRow.classList.contains('accepted-problem'));
  const nameCell = table.rows[1].cells[1];
  nameCell.querySelector('.notice.small')?.remove();
  const clear = dom.window.document.createElement('div'); clear.style.clear = 'both'; nameCell.append(clear);
  const fallbackTags = makeArchiveRow(table,table.rows[1],archive[3],false);
  assert.ok(fallbackTags.cells[1].querySelector('.notice.small a.notice'));
  assert.equal(fallbackTags.cells[1].querySelector<HTMLElement>('.notice.small')?.style.textAlign,'right');
  assert.equal((fallbackTags.cells[1].querySelector('.notice.small')?.nextElementSibling as HTMLElement)?.style.clear,'both');
  const hidden = makeArchiveRow(table,table.rows[1],archive[3],true,'upsolved');
  assert.equal(hidden.cells[1].querySelector('.notice.small'),null);
  assert.ok(hidden.classList.contains('accepted-problem'));
  dom.window.close();
});

test('public archive is reused within TTL and refreshed after expiration', async () => {
  const { loadProblemArchive } = await import('../src/services/problemArchiveCache.ts');
  const dom = new JSDOM('', {url:'https://codeforces.com/problemset'});
  const storage = dom.window.sessionStorage;
  let calls = 0;
  const fetch = async () => {calls++; return archive;};
  await loadProblemArchive(fetch,storage,1000);
  assert.equal((await loadProblemArchive(fetch,storage,2000)).length,archive.length);
  assert.equal(calls,1);
  await loadProblemArchive(fetch,storage,1000+15*60_000);
  assert.equal(calls,2);
  dom.window.close();
});

test('activity and period filter only matching submissions with all-time personal statuses', async () => {
  const { matchesAttemptScope } = await import('../src/domain/problemset.ts');
  const rated = new Set([100]);
  assert.equal(matchesAttemptScope(personal.get('100-C1'), contests, rated, 'rated', 'all', 6000), true);
  assert.equal(matchesAttemptScope(personal.get('200-E'), contests, rated, 'contest', 'all', 6000), false);
  assert.equal(matchesAttemptScope(personal.get('200-E'), contests, rated, 'practice', 'all', 6000), true);
  assert.equal(matchesAttemptScope(personal.get('100-A'), contests, rated, 'all', '1', 4_000_000), false);
  assert.equal(matchesAttemptScope(undefined, contests, rated, 'all', 'all', 6000), true);
});
