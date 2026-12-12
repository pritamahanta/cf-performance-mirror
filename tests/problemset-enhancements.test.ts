import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { buildPersonalProblems, chooseUnsolved, DEFAULT_ARCHIVE_FILTERS, filterArchive, parseArchive, personalStatus, type ArchiveProblem } from '../src/domain/problemset.ts';
import { findProblemsetTable, mountProblemsetHost, nativeProblemRows } from '../src/content/problemsetMount.ts';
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
test('filters and sorting span the archive, including split problem positions', () => {
  assert.deepEqual(select({division:'Div2',positions:'C,D',minErrors:1}), ['C1','D']);
  assert.deepEqual(select({include:['dp','graphs'],match:'all'}), ['E']);
  assert.deepEqual(select({include:['dp','math'],match:'any',exclude:['graphs'],minRating:'1600'}), ['F']);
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
  const dom = new JSDOM('<div id="sidebar"></div><div id="pageContent"><table class="problems"><tr><th>ID</th></tr><tr><td class="id"><a href="/problemset/problem/100/C1">100C1</a></td><td><a href="/problemset/submit">Submit</a></td></tr></table></div>',{url:'https://codeforces.com/problemset/page/2'});
  const doc = dom.window.document;
  const table = findProblemsetTable(doc,'/problemset/page/2')!;
  assert.ok(table);
  assert.deepEqual(nativeProblemRows(table).map(r => r.key), ['100-C1']);
  assert.equal(findProblemsetTable(doc,'/problemset/problem/100/C1'),null);
  assert.equal(mountProblemsetHost(table,doc)?.parentElement?.id,'sidebar');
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
