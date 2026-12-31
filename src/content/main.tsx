import { ProblemsetEnhancements } from '../components/ProblemsetEnhancements';
import { findProblemsetTable, mountProblemsetHost } from './problemsetMount';
import { getLoggedInHandle } from '../services/onlineStore';
import { createRoot } from 'react-dom/client';

import { ProfilePerformance } from '../components/ProfilePerformance';
import { ProblemClock } from '../components/ProblemClock';
import { FriendSubmissionsPanel } from '../components/friends/FriendSubmissionsPanel';
import { OnlineFriendsPanel } from '../components/friends/OnlineFriendsPanel';
import { parseProblemPage } from '../domain/friendSubmissions';
import { readLegacyWidgetVisibility } from '../hooks/useWidgetVisibility';
import { problemClockKey } from '../domain/problemClock';
import { migrateWidgetVisibility, watchWidgetVisibility } from '../services/widgetVisibility';
import { createToggleableMount } from './toggleableMount';
import { mountProblemTitleMask } from './problemTitleMask';

import {
  mountFriendSubmissionsHost,
  mountOnlineFriendsHost,
  mountPerformanceMenuItem,
  mountProblemClockHost,
} from './mount';

import css from '../styles/performance-mirror.css?inline';

const HANDLE_RE =
  /^[a-zA-Z0-9_\-.]{2,24}$/;

/*
 * The performance panel belongs on a user's profile page
 * only, i.e. /profile/<handle>. It must not be inferred from
 * "the second path segment", which on other pages is not a
 * handle at all (/contest/2269/problem/B -> "2269",
 * /blog/entry/12345 -> "12345") but still passes HANDLE_RE.
 */
const PROFILE_PATH_RE =
  /^\/profile\/([^/]+)\/?$/;

function getProfileHandle():
  string | null {
  const match =
    PROFILE_PATH_RE.exec(
      window.location.pathname,
    );

  if (!match) {
    return null;
  }

  let handle: string;

  try {
    handle =
      decodeURIComponent(
        match[1],
      ).trim();
  } catch {
    return null;
  }

  return HANDLE_RE.test(handle)
    ? handle
    : null;
}

function ensureStylesInjected(): void {
  const styleId = 'cfpm-toggle-style-v2';
  const style = document.querySelector<HTMLStyleElement>(`style#${styleId}`)
    ?? document.createElement('style');
  // Keep this layout revision separate from older running extension instances.
  // Refresh only our current style node before mounting.
  if (style.textContent !== css) style.textContent = css;
  if (!style.isConnected) {
    style.id = styleId;
    document.head.appendChild(style);
  }
}

/*
 * The Online Friends box is independent of the
 * full performance-mirror app: it should appear
 * in the Codeforces sidebar on any page that has
 * one (contest pages, blog pages, problem pages,
 * ...), not only on /profile/* pages. Mounted
 * separately from Root/App/PerformanceMirror so it
 * doesn't depend on being on a profile page at all.
 */
function mountOnlineFriendsWidget(): void {
  const host =
    mountOnlineFriendsHost();

  if (!host) {
    return;
  }

  if (
    host.dataset
      .cfpmMounted ===
    'true'
  ) {
    return;
  }

  host.dataset.cfpmMounted =
    'true';

  /*
   * The panel reads and follows the saved
   * visibility setting itself, so the toolbar switch
   * takes effect without a page reload.
   */
  createRoot(host).render(
    <OnlineFriendsPanel />,
  );
}

/*
 * The Friends submissions box, independent of Online Friends. Only
 * mounted on a problem page of a regular contest (parseProblemPage is
 * null everywhere else, gym problems included), so other pages get no
 * box and make no requests. Like the other box it follows the saved
 * visibility setting itself.
 */
function mountFriendSubmissionsWidget(): void {
  const problem =
    parseProblemPage(
      window.location.pathname,
    );

  if (!problem) {
    return;
  }

  const host =
    mountFriendSubmissionsHost();

  if (!host) {
    return;
  }

  if (
    host.dataset
      .cfpmMounted ===
    'true'
  ) {
    return;
  }

  host.dataset.cfpmMounted =
    'true';

  createRoot(host).render(
    <FriendSubmissionsPanel
      problem={problem}
    />,
  );
}

function mountProblemClock(): void {
  const problemKey = problemClockKey(window.location.pathname);
  if (!problemKey || document.getElementById('cfpm-problem-clock')) return;

  const host = mountProblemClockHost();
  if (host) createRoot(host).render(<ProblemClock problemKey={problemKey} />);
}

function installApp(): void {
  ensureStylesInjected();
  void migrateWidgetVisibility(readLegacyWidgetVisibility()).catch(() => {});

  mountProblemClock();
  mountOnlineFriendsWidget();

  mountFriendSubmissionsWidget();

  const problemset = findProblemsetTable(document, window.location.pathname);
  const handle = getProfileHandle();
  const problemPage = parseProblemPage(window.location.pathname);
  const titleMask = createToggleableMount(() =>
    mountProblemTitleMask(document, getLoggedInHandle()));

  // Only instantiate these features when enabled. Unmounting restores the
  // native problemset rows/pagination and closes any open Timings dialog.
  const filters = createToggleableMount(() => {
    if (!problemset) return;
    const host = mountProblemsetHost(problemset);
    if (!host) return;
    const anchor = host.classList.contains('cfpm-ps-menu-host') ? host.parentElement : null;
    const root = createRoot(host);
    root.render(<ProblemsetEnhancements table={problemset} handle={getLoggedInHandle()} />);
    return () => {
      root.unmount();
      host.remove();
      anchor?.classList.remove('cfpm-ps-nav-anchor');
    };
  });
  const timings = createToggleableMount(() => {
    if (!handle) return;
    const item = mountPerformanceMenuItem(handle);
    if (!item) return;
    const root = createRoot(item);
    root.render(<ProfilePerformance handle={handle} />);
    return () => {
      root.unmount();
      item.remove();
    };
  });
  if (problemset || handle || problemPage) {
    watchWidgetVisibility(visibility => {
      filters(visibility.problemsetFilters);
      if (problemPage) titleMask(visibility.problemsetFilters);
      timings(visibility.timings);
    }, () => {}, readLegacyWidgetVisibility());
  }
}

installApp();
