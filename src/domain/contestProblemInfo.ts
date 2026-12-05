import type { ProblemRef } from './friendSubmissions';

export interface ContestProblemInfo {
  contestName?: string;
  problemName?: string;
}

function labelText(element: Element | null): string {
  return element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

export function readContestProblemInfo(
  doc: Document,
  problem: ProblemRef,
): ContestProblemInfo {
  const title = labelText(doc.querySelector('.problem-statement > .header > .title'));
  const heading = /^([a-z][a-z0-9]*)\.\s+(.+)$/i.exec(title);
  const problemName = heading && heading[1].toUpperCase() === problem.index.toUpperCase()
    ? heading[2]
    : undefined;

  const contestPath = `/contest/${problem.contestId}`;
  const sidebarLinks = doc.querySelectorAll<HTMLAnchorElement>(
    '#sidebar .rtable th a[href], #sidebar .caption a[href]',
  );
  const contestLink = Array.from(sidebarLinks).find(
    link => link.origin === doc.location?.origin &&
      (link.pathname === contestPath || link.pathname === `${contestPath}/`) &&
      labelText(link).length > 0,
  );

  return { contestName: labelText(contestLink ?? null) || undefined, problemName };
}
