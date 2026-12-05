import type { CodeforcesContest, CodeforcesRatingChange, CodeforcesSubmission } from '../types/codeforces';
import { CATEGORIES, DEFAULT_INDICES } from '../types/settings';
import type { Category } from '../types/settings';
import type { ModeData, ProblemEntry, ResolvedTimeline } from '../types/performance';
import { classifyContest, decideUserDivisionForContest } from './classification';

/* Gym contest ids start here (same rule as buildSubmissionUrl). */
const GYM_CONTEST_ID_MIN = 100001;

interface EngineInput {
  contestMap: Record<number, CodeforcesContest>;
  rawSubmissions: CodeforcesSubmission[];
  ratedContestSet: Set<number>;
  userRatingHistory: CodeforcesRatingChange[];
}

export class PerformanceEngine {
  private readonly contestMap: Record<number, CodeforcesContest>;
  private readonly rawSubmissions: CodeforcesSubmission[];
  private readonly ratedContestSet: Set<number>;
  private readonly userRatingHistory: CodeforcesRatingChange[];

  constructor(input: EngineInput) {
    this.contestMap = input.contestMap;
    this.rawSubmissions = input.rawSubmissions;
    this.ratedContestSet = input.ratedContestSet;
    this.userRatingHistory = input.userRatingHistory;
  }

  recalc(mode: 'total' | 'rated' | 'unrated', timelineValue: ResolvedTimeline, now = Math.floor(Date.now() / 1000)): ModeData {
    let cutoffTime = 0;
    let endTime = now;
    let contestWiseN: number | null = null;
    let contestRankLo: number | null = null;
    let contestRankHi: number | null = null;

    if (typeof timelineValue === 'object' && timelineValue.type === 'custom') {
      if (timelineValue.start && timelineValue.end) {
        cutoffTime = new Date(timelineValue.start).getTime() / 1000;
        endTime = new Date(timelineValue.end).getTime() / 1000 + 86399;
      }
    } else if (typeof timelineValue === 'object' && timelineValue.type === 'contests') {
      contestWiseN = timelineValue.n;
    } else if (typeof timelineValue === 'object' && timelineValue.type === 'contestRank') {
      contestRankLo = timelineValue.lo;
      contestRankHi = timelineValue.hi;
    } else if (typeof timelineValue === 'string' && timelineValue !== 'all') {
      cutoffTime = now - Number.parseInt(timelineValue, 10) * 30 * 24 * 60 * 60;
    }

    const buildParticipatedBase = (modeName: typeof mode): Set<number> => {
      const inWindow = new Set<number>();
      this.rawSubmissions.forEach(submission => {
        if (!submission.problem) return;
        const contestId = submission.problem.contestId;
        if (typeof contestId !== 'number') return;
        const contest = this.contestMap[contestId];
        if (!contest || typeof contest.startTimeSeconds !== 'number' || typeof contest.durationSeconds !== 'number') return;
        const submittedAt = submission.creationTimeSeconds;
        if (typeof submittedAt === 'number' && submittedAt >= contest.startTimeSeconds && submittedAt <= contest.startTimeSeconds + contest.durationSeconds) {
          inWindow.add(contestId);
        }
      });

      const participated = new Set<number>();
      if (modeName === 'total') {
        this.ratedContestSet.forEach(id => participated.add(id));
        inWindow.forEach(id => participated.add(id));
      } else if (modeName === 'rated') {
        this.ratedContestSet.forEach(id => participated.add(id));
      } else {
        inWindow.forEach(id => { if (!this.ratedContestSet.has(id)) participated.add(id); });
      }
      return participated;
    };

    let contestWiseIds: Set<number> | null = null;
    if (contestWiseN !== null || contestRankLo !== null) {
      const participated = buildParticipatedBase(mode);
      const sorted = Array.from(participated)
        .filter(id => this.contestMap[id] && typeof this.contestMap[id].startTimeSeconds === 'number')
        .sort((a, b) => this.contestMap[b].startTimeSeconds - this.contestMap[a].startTimeSeconds);
      contestWiseIds = contestWiseN !== null
        ? new Set(sorted.slice(0, contestWiseN))
        : new Set(sorted.slice((contestRankLo as number) - 1, contestRankHi as number));
    }

    const filteredSubmissions = this.rawSubmissions.filter(submission => {
      if (!submission.creationTimeSeconds) return false;
      if (contestWiseIds !== null) return !!submission.problem && typeof submission.problem.contestId === 'number' && contestWiseIds.has(submission.problem.contestId);
      if (cutoffTime === 0 && endTime === now) return true;
      return submission.creationTimeSeconds >= cutoffTime && submission.creationTimeSeconds <= endTime;
    });

    const inWindowSet = new Set<number>();
    filteredSubmissions.forEach(submission => {
      if (!submission.problem || typeof submission.problem.contestId !== 'number') return;
      const contest = this.contestMap[submission.problem.contestId];
      if (!contest || typeof contest.startTimeSeconds !== 'number' || typeof contest.durationSeconds !== 'number') return;
      const submittedAt = submission.creationTimeSeconds;
      if (typeof submittedAt === 'number' && submittedAt >= contest.startTimeSeconds && submittedAt <= contest.startTimeSeconds + contest.durationSeconds) {
        inWindowSet.add(submission.problem.contestId);
      }
    });

    let participated: Set<number>;
    if (contestWiseIds !== null) {
      participated = contestWiseIds;
    } else {
      participated = new Set<number>();
      if (mode === 'total') {
        this.ratedContestSet.forEach(id => participated.add(id));
        inWindowSet.forEach(id => participated.add(id));
      } else if (mode === 'rated') {
        this.ratedContestSet.forEach(id => participated.add(id));
      } else {
        inWindowSet.forEach(id => { if (!this.ratedContestSet.has(id)) participated.add(id); });
      }

      if (cutoffTime !== 0 || endTime !== now) {
        const tmp = new Set<number>();
        participated.forEach(id => {
          const contest = this.contestMap[id];
          if (contest && contest.startTimeSeconds >= cutoffTime && contest.startTimeSeconds <= endTime) tmp.add(id);
        });
        participated = tmp;
      }
    }

    const categoryIndexTimes = {} as ModeData['categoryIndexTimes'];
    const categoryIndexAttempts = {} as ModeData['categoryIndexAttempts'];
    const categoryIndexJudgedAttempts = {} as ModeData['categoryIndexJudgedAttempts'];
    const categoryIndexSolved = {} as ModeData['categoryIndexSolved'];
    const categoryContestCount = {} as ModeData['categoryContestCount'];
    const categoryIndexWrongIds = {} as ModeData['categoryIndexWrongIds'];
    const categoryIndexAcIds = {} as ModeData['categoryIndexAcIds'];
    CATEGORIES.forEach(category => {
      categoryIndexTimes[category] = {};
      categoryIndexAttempts[category] = {};
      categoryIndexJudgedAttempts[category] = {};
      categoryIndexSolved[category] = {};
      categoryContestCount[category] = 0;
      categoryIndexWrongIds[category] = {};
      categoryIndexAcIds[category] = {};
    });

    const contestCategories = new Map<number, Category>();
    participated.forEach(contestId => {
      const contest = this.contestMap[contestId];
      if (!contest) return;
      const contestCategory = classifyContest(contest);
      const category = contestCategory === 'Div1+Div2'
        ? decideUserDivisionForContest(contestId, contest, !this.ratedContestSet.has(contestId), this.userRatingHistory)
        : contestCategory;
      contestCategories.set(contestId, category);
      categoryContestCount[category] += 1;
    });

    const deltaInfoByCategory = Object.fromEntries(
      CATEGORIES.map(category => [category, { delta: 0, count: 0 }]),
    ) as ModeData['deltaInfoByCategory'];
    this.userRatingHistory.forEach(change => {
      const category = contestCategories.get(change.contestId);
      if (category === undefined || !this.ratedContestSet.has(change.contestId)) return;
      const info = deltaInfoByCategory[category];
      info.delta += change.newRating - change.oldRating;
      info.count += 1;
    });

    const firstAcceptedByProblem = new Map<string, {
      category: Category;
      contest: CodeforcesContest;
      submission: CodeforcesSubmission;
    }>();
    filteredSubmissions.forEach(submission => {
      if (!submission.problem || typeof submission.problem.contestId !== 'number') return;
      const contestId = submission.problem.contestId;
      const categoryKey = contestCategories.get(contestId);
      if (categoryKey === undefined) return;
      const contest = this.contestMap[contestId];
      if (!contest || typeof contest.startTimeSeconds !== 'number' || typeof contest.durationSeconds !== 'number') return;
      const start = contest.startTimeSeconds;
      const end = start + contest.durationSeconds;
      const submittedAt = submission.creationTimeSeconds;
      if (typeof submittedAt !== 'number' || submittedAt < start || submittedAt > end) return;
      const index = submission.problem.index;
      const pid = `${contestId}-${index}`;
      categoryIndexAttempts[categoryKey][index] = (categoryIndexAttempts[categoryKey][index] || 0) + 1;
      categoryIndexTimes[categoryKey][index] = categoryIndexTimes[categoryKey][index] || [];

      const verdict = submission.verdict;
      if (!verdict || verdict === 'TESTING' || verdict === 'SUBMITTED' || verdict === 'SKIPPED') return;

      const judgedAttempts = categoryIndexJudgedAttempts[categoryKey];
      judgedAttempts[index] = (judgedAttempts[index] || 0) + 1;

      if (verdict !== 'OK') {
        if (!categoryIndexWrongIds[categoryKey][index]) categoryIndexWrongIds[categoryKey][index] = [];
        categoryIndexWrongIds[categoryKey][index].push(submission.id);
        return;
      }

      const first = firstAcceptedByProblem.get(pid)?.submission;
      if (!first || submittedAt < first.creationTimeSeconds ||
          (submittedAt === first.creationTimeSeconds && submission.id < first.id)) {
        firstAcceptedByProblem.set(pid, { category: categoryKey, contest, submission });
      }
    });

    firstAcceptedByProblem.forEach(({ category, contest, submission }) => {
      const { index } = submission.problem;
      categoryIndexSolved[category][index] = (categoryIndexSolved[category][index] || 0) + 1;
      if (!categoryIndexAcIds[category][index]) categoryIndexAcIds[category][index] = [];
      categoryIndexAcIds[category][index].push(submission.id);

      const timeMin = (submission.creationTimeSeconds - contest.startTimeSeconds) / 60;
      const maxAllowed = Math.max(1, Math.round(contest.durationSeconds / 60));
      if (timeMin >= 0 && timeMin <= maxAllowed) categoryIndexTimes[category][index].push(timeMin);
    });

    /* Whether a submission was made while its contest was running (by its time). */
    const madeDuringContest = (submission: CodeforcesSubmission): boolean => {
      const contestId = submission.problem?.contestId;
      if (typeof contestId !== 'number') return false;
      const contest = this.contestMap[contestId];
      const submittedAt = submission.creationTimeSeconds;
      return (
        !!contest &&
        typeof contest.startTimeSeconds === 'number' &&
        typeof contest.durationSeconds === 'number' &&
        typeof submittedAt === 'number' &&
        submittedAt >= contest.startTimeSeconds &&
        submittedAt <= contest.startTimeSeconds + contest.durationSeconds
      );
    };

    const everAC = new Set<string>();
    const acInContest = new Set<string>();
    const attemptedInContest = new Set<string>();
    this.rawSubmissions.forEach(submission => {
      if (!submission.problem || typeof submission.problem.contestId !== 'number') return;
      const pid = `${submission.problem.contestId}-${submission.problem.index}`;
      const during = madeDuringContest(submission);
      if (during) attemptedInContest.add(pid);
      if (submission.verdict === 'OK') {
        everAC.add(pid);
        if (during) acInContest.add(pid);
      }
    });

    const submissionTimingMap = new Map<number, { contestStart: number; submittedAt: number }>();
    const submissionContestMap = new Map<number, number>();

    const makeProbEntry = (submission: CodeforcesSubmission, contestName: string): ProblemEntry => ({
      pid: `${submission.problem.contestId}-${submission.problem.index}`,
      name: submission.problem.name || submission.problem.index,
      contestId: submission.problem.contestId as number,
      contestName,
      index: submission.problem.index,
      rating: submission.problem.rating || null,
      tags: (submission.problem.tags || []).slice(),
      solved: everAC.has(`${submission.problem.contestId}-${submission.problem.index}`),
      solvedInContest: acInContest.has(`${submission.problem.contestId}-${submission.problem.index}`),
      attemptedInContest: attemptedInContest.has(`${submission.problem.contestId}-${submission.problem.index}`),
      wa: 0, tle: 0, rte: 0, mle: 0, other: 0,
      acIds: [], waIds: [], tleIds: [], rteIds: [], mleIds: [], otherIds: [],
    });

    const categoryRawWAMap = Object.fromEntries(CATEGORIES.map(category => [category, new Map<string, ProblemEntry>()])) as Record<Category, Map<string, ProblemEntry>>;
    const recordVerdict = (problem: ProblemEntry, verdict: string | undefined, submissionId: number): void => {
      const key = verdict === 'WRONG_ANSWER' ? 'wa' : verdict === 'TIME_LIMIT_EXCEEDED' ? 'tle' : verdict === 'RUNTIME_ERROR' ? 'rte' : verdict === 'MEMORY_LIMIT_EXCEEDED' ? 'mle' : 'other';
      problem[key] += 1;
      problem[`${key}Ids` as 'waIds' | 'tleIds' | 'rteIds' | 'mleIds' | 'otherIds'].push(submissionId);
    };

    const recordedIds = new Set<number>();
    const inContestPids = new Set<string>();
    filteredSubmissions.forEach(submission => {
      if (!submission.problem || typeof submission.problem.contestId !== 'number') return;
      const contestId = submission.problem.contestId;
      const contest = this.contestMap[contestId];
      if (!contest || !madeDuringContest(submission)) return;
      const pid = `${contestId}-${submission.problem.index}`;
      inContestPids.add(pid);
      const categoryKey = contestCategories.get(contestId);
      if (categoryKey === undefined) return;
      if (!categoryRawWAMap[categoryKey].has(pid)) categoryRawWAMap[categoryKey].set(pid, makeProbEntry(submission, contest.name || `Contest ${contestId}`));
      const problem = categoryRawWAMap[categoryKey].get(pid) as ProblemEntry;
      submissionTimingMap.set(submission.id, { contestStart: contest.startTimeSeconds, submittedAt: submission.creationTimeSeconds });
      submissionContestMap.set(submission.id, contestId);
      recordedIds.add(submission.id);
      if (submission.verdict === 'OK') problem.acIds.push(submission.id);
      else recordVerdict(problem, submission.verdict, submission.id);
    });

    /*
     * A problem touched during its contest, right or wrong, is listed here
     * with all of its submissions: the ones above are those made during the
     * contest, and this adds every other one the user made on it (after the
     * contest, accepted or not), whatever period is shown.
     */
    this.rawSubmissions.forEach(submission => {
      if (!submission.problem || typeof submission.problem.contestId !== 'number') return;
      if (recordedIds.has(submission.id)) return;
      const contestId = submission.problem.contestId;
      const pid = `${contestId}-${submission.problem.index}`;
      const entry = CATEGORIES.map(category => categoryRawWAMap[category].get(pid)).find(found => found !== undefined);
      if (!entry) return;
      const contest = this.contestMap[contestId];
      if (contest && madeDuringContest(submission)) {
        submissionTimingMap.set(submission.id, { contestStart: contest.startTimeSeconds, submittedAt: submission.creationTimeSeconds });
        submissionContestMap.set(submission.id, contestId);
      }
      recordedIds.add(submission.id);
      if (submission.verdict === 'OK') entry.acIds.push(submission.id);
      else recordVerdict(entry, submission.verdict, submission.id);
    });

    const categoryRawProblems = {} as ModeData['categoryRawProblems'];
    CATEGORIES.forEach(category => {
      categoryRawProblems[category] = Array.from(categoryRawWAMap[category].values());
    });

    /* Contest attempts in the period keep a problem out of Practice, regardless of mode. */
    const practiceRawWAMap = new Map<string, ProblemEntry>();
    filteredSubmissions.forEach(submission => {
      if (!submission.problem || typeof submission.problem.contestId !== 'number') return;
      const contestId = submission.problem.contestId;
      const contest = this.contestMap[contestId];
      if (!contest) return;
      let duringContest = false;
      if (typeof contest.startTimeSeconds === 'number' && typeof contest.durationSeconds === 'number') {
        const start = contest.startTimeSeconds;
        const end = start + contest.durationSeconds;
        const submittedAt = submission.creationTimeSeconds;
        if (typeof submittedAt === 'number' && submittedAt >= start && submittedAt <= end) duringContest = true;
      }
      if (duringContest) return;
      const pid = `${contestId}-${submission.problem.index}`;
      if (inContestPids.has(pid)) return;
      if (!practiceRawWAMap.has(pid)) practiceRawWAMap.set(pid, makeProbEntry(submission, contest.name || `Contest ${contestId}`));
      const problem = practiceRawWAMap.get(pid) as ProblemEntry;
      if (submission.verdict === 'OK') problem.acIds.push(submission.id);
      else recordVerdict(problem, submission.verdict, submission.id);
    });

    /*
     * A submission is only placed in the lists above when its contest is in
     * contestMap (Codeforces' regular contest list: gym contests are not in
     * it). The rest are counted, once per problem, so the Problems box can
     * say how many it leaves out.
     */
    const omittedGym = new Set<string>();
    const omittedOther = new Set<string>();
    filteredSubmissions.forEach(submission => {
      const problem = submission.problem;
      if (!problem) return;
      const contestId = problem.contestId;
      if (typeof contestId === 'number' && this.contestMap[contestId]) return;
      const key = `${contestId ?? problem.problemsetName ?? ''}-${problem.index}`;
      (typeof contestId === 'number' && contestId >= GYM_CONTEST_ID_MIN ? omittedGym : omittedOther).add(key);
    });

    return {
      categoryIndexTimes,
      categoryIndexAttempts,
      categoryIndexJudgedAttempts,
      categoryIndexSolved,
      categoryIndexWrongIds,
      categoryIndexAcIds,
      categoryRawProblems,
      practiceRawProblems: Array.from(practiceRawWAMap.values()),
      omittedProblems: { gym: omittedGym.size, other: omittedOther.size },
      participatedCount: participated.size,
      categoryContestCount,
      deltaInfoByCategory,
      submissionTimingMap,
      submissionContestMap,
    };
  }
}

export { DEFAULT_INDICES };
