import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { readContestProblemInfo } from '../src/domain/contestProblemInfo.ts';

const problem = { contestId: 2123, index: 'A' };

function readPage(
  markup: string,
  pathname = '/problemset/problem/2123/A',
  ref = problem,
) {
  const { window } = new JSDOM(markup, { url: `https://codeforces.com${pathname}` });
  try {
    return readContestProblemInfo(window.document, ref);
  } finally {
    window.close();
  }
}

const roundTable = (links: string) => `
  <aside id="sidebar">
    <table class="rtable"><tbody><tr><th>${links}</th></tr></tbody></table>
  </aside>
`;
const statement = (title: string) => `
  <div class="problem-statement">
    <div class="header"><div class="title">${title}</div></div>
  </div>
`;

test('reads both names on problemset and contest URLs', () => {
  const page = roundTable('<a href="/contest/2123">Codeforces Round 1034 (Div. 3)</a>') +
    statement('A. Blackboard Game');

  for (const pathname of ['/problemset/problem/2123/A', '/contest/2123/problem/A']) {
    assert.deepEqual(readPage(page, pathname), {
      contestName: 'Codeforces Round 1034 (Div. 3)',
      problemName: 'Blackboard Game',
    });
  }
});

test('handles a numbered index, localized labels, and whitespace without repeating the index', () => {
  const page = roundTable('<a href="/contest/2123?locale=ru"> Раунд &nbsp; 42 </a>') +
    statement(' E2. &nbsp;<span>Вторая задача</span> ');

  assert.deepEqual(readPage(page, '/contest/2123/problem/E2?locale=ru', { contestId: 2123, index: 'e2' }), {
    contestName: 'Раунд 42',
    problemName: 'Вторая задача',
  });
});

test('matches a same-origin sidebar link for the exact contest', () => {
  const page = '<a href="/contest/2123">Problems</a>' + roundTable(
    '<a href="https://example.com/contest/2123">External</a>' +
    '<a href="/contest/21230">Other round</a>' +
    '<a href="/contest/2123/standings">Standings</a>' +
    '<a href="/contest/2123"> &nbsp; </a>' +
    '<a href="https://codeforces.com/contest/2123/?locale=en">Correct round</a>',
  );

  assert.deepEqual(readPage(page), { contestName: 'Correct round', problemName: undefined });
});

test('also reads a contest link under the sidebar caption', () => {
  const page = '<div id="sidebar"><div class="caption"><a href="/contest/2123">Round title</a></div></div>';
  assert.equal(readPage(page).contestName, 'Round title');
});

test('keeps the problem name if the contest link is missing', () => {
  assert.deepEqual(readPage(statement('A. Blackboard Game')), {
    contestName: undefined,
    problemName: 'Blackboard Game',
  });
});

test('falls back to the problem index if the statement title is missing or mismatched', () => {
  const sidebar = roundTable('<a href="/contest/2123">Codeforces Round 1034 (Div. 3)</a>');

  for (const title of ['', 'A. &nbsp;', 'B. Another problem', 'Unlabeled title']) {
    assert.deepEqual(readPage(sidebar + statement(title)), {
      contestName: 'Codeforces Round 1034 (Div. 3)',
      problemName: undefined,
    });
  }
});
