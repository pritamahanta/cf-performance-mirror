# CF Performance Mirror
Analyse your Codeforces profile — solve times, WA% by topic and problem, division breakdown, and time-range filters.

## Install from Chrome Web Store

- [Install CF Performance Mirror (Chrome)](https://chromewebstore.google.com/detail/cf-performance-mirror/lpbkkcofbkmghobeeeipbdgohbckcdgj)

## Install from Firefox Add-ons

- [Install CF Performance Mirror (Firefox)](https://addons.mozilla.org/en-US/firefox/addon/cf-performance-mirror/)

## Overview
Analyze overall performance, solve time, failure rates, rating changes, and errors by division and time range. Track your Codeforces performance with clear insights into solve times, failure rates, rating changes, and problem-level errors, broken down by division and time range. Filter by contest type and focus on selected topics or rating ranges to quickly spot weak areas and improve efficiently, all directly on your profile page.

## How it works
The Timings panel runs entirely client-side on `codeforces.com/profile/<handle>`. When you open **Timings**, it fetches data from the public Codeforces APIs (`user.status`, `contest.list`, `user.rating`). No login needed, no server, no tracking. The public contest list is cached in `localStorage` for 15 minutes.

The Online Friends panel is **on by default** and shows which of your Codeforces friends are online. It needs you to be logged in to Codeforces. See [Online Friends: what it does and its limits](#online-friends-what-it-does-and-its-limits) below and `PRIVACY_POLICY.md`.

The Friends submissions box is **on by default** and shows which of your Codeforces friends have submitted the problem and whether they solved it. See [Friends submissions](#friends-submissions-problem-pages-only).

## How to use it (profile page)

- Click **Timings** in the Codeforces profile menu. It shows average and median solve time, solved count, attempts and failure rate for each problem letter.
- Use the contest category, time range and Total / Rated / Unrated controls.
- Close the panel with the ✕, by clicking outside it, or with Esc.

## Problemset enhancements

- On the regular Codeforces problemset, click **Filters** on the right of the native Problems / Submit navigation. The extension uses the logged-in handle, loads public history, rating history, contest metadata and the problem archive. Public metadata is warmed on the problemset after initial rendering; personal data loads on demand or is briefly prefetched on filter intent. Enable **Show attempts beside names** and Apply to add compact inline counts next to previously attempted problem names. Click counts to inspect verdicts, dates and source code. No extra column is added.
- Use Codeforces' native topic, difficulty, AND/OR and hide-solved controls as usual. Extra filters include status (All, Untouched, Touched, Unsolved, Solved), division, problem positions, submission activity (contest, practice, rated/unrated), submission period, minimum errors, included topics, rating, wrong-attempt and release-date sorting (rating and wrong-attempt checkboxes with reversible arrows, plus a release-date dropdown with Off, Latest first and Oldest first; priority is rating, wrong attempts, then release date when enabled together; release order uses contest start time, with missing dates last), hidden problem positions (contest numbers remain visible), ratings and solved counts. Hide problem positions also masks the matching prefix in regular problem-page titles without changing the statement HTML. **Apply** updates the same problem table across the full archive. Clear filters to restore Codeforces' native rows and pagination.
- Touched means any submitted problem; Unsolved means touched without an AC. Solved and Unsolved support All, In contest, and Out of contest. Original contest participation is distinguished from practice and virtual attempts; an original contest solve remains an in-contest solve even if resubmitted later. Unsolved problems attempted both in and out of contest can match both scopes. The native hide-solved option still includes untouched problems.
- Untouched hides and resets submission-based filters (activity, period, minimum errors and wrong-attempt sorting), while preserving the optional attempt-display preference for other statuses. The filter panel intersects included topics with the native filters, prevents conflicting hide-solved selections, and validates problem positions. Matching counts and random selection use the current draft; random selection saves the chosen filters before navigation.
- Native rows on the current page retain their original controls. Additional archive matches use the live native row markup, status styling, and recognized native submit links; the reconstructed unfilled favourite icon opens the original problem, because the favourite state and internal entity ID are not available from the public archive.
- Random unsolved selection and optional Practice progress cover all matching results. The filter dropdown and progress section are closed by default. Applied extra filters and the opt-in choice are saved locally per logged-in handle across tabs and browser restarts. The last successfully loaded problemset snapshot is reused for up to 24 hours while fresh history loads when returning to active filters, including browser back navigation. If the refresh fails, previous results remain visible with a retry option; if no usable snapshot exists, native problems remain visible until the filters load. Unused personal prefetches expire after 30 seconds. Public archive metadata is cached in IndexedDB for 15 minutes across tabs, with a sessionStorage/in-memory fallback. In-flight requests are reused; the API pacing remains unchanged.
- Pending upsolves require a submission during the original contest and no accepted submission. Practice and virtual submissions are not counted as original contest attempts. Unsuccessful counts exclude testing, submitted and skipped verdicts. No additional browser permissions are used.

## Widget settings

Click **CF Performance Mirror** in the browser toolbar or Extensions menu to turn **Problemset Filters**, **Timings**, **Problem Clock**, **Online Friends**, and **Friends’ Submissions** on or off. **Timer sound** and **Desktop timer alerts** are independent settings under Problem Clock. Timer sound is available even when the clock widget is hidden, since existing countdowns can still finish. Disabling Problemset Filters restores the native list while retaining saved filter settings. Changes take effect in open Codeforces tabs. Existing visibility choices are imported when Codeforces first loads after the update.

## Where it appears
- The **Timings** menu item appears on Codeforces profile pages (URLs matching `https://codeforces.com/profile/*`).
- Use the clock at the right of the problem header to start, pause, or reset it. Its settings let you choose Timer or Stopwatch and set the countdown in hours and minutes. Progress is saved per problem in the browser. The last collapsed or expanded state is remembered on reload and when opening another problem. Switching modes pauses the previous clock.
- By default, the countdown plays a chime when it finishes while the browser is open. Turn off **Timer sound** in the toolbar popup to mute the chime, including for countdowns already running. On Chrome, turn on **Desktop timer alerts** in the toolbar popup to also get a notification. Firefox requests notification access when installing the extension. Click a notification to return to the problem. Browser and operating system audio and notification settings apply.
- The Online Friends panel, while turned on, appears site-wide on `codeforces.com` pages that have a sidebar, not only profile pages.
- The Friends submissions box, while turned on, appears in the sidebar of problem pages only (`/problemset/problem/<contest>/<problem>` and `/contest/<id>/problem/<problem>` of regular contests; gym contests are skipped), directly above Online Friends.
- The Friends submissions box makes requests when it is on, whether its list is open or closed. Its header chevron opens or closes the list.
- The Online Friends panel makes requests while it is on and open. Its header chevron opens or closes the list.

## Online Friends: what it does and its limits

**What it requests** (all to `codeforces.com`, nothing else):
- `https://codeforces.com/friends`: your friend list, read with your browser's existing login session.
- Each friend's public profile page; the download is cut off shortly after the "Last visit" line. A friend is shown as online when it says "online now" (English) or "сейчас на сайте" (Russian).
- The `user.info` API for your friends' handles (100 per request): rating, rank and last-activity time. The last-activity time only decides which friends are checked first; being online is decided by the profile page. The ratings and ranks it gets are also saved in the 6-hour ratings cache that Friends submissions uses (see *Caching* below).

**When it runs and how fast**
- Only while the panel is turned on and open. Hiding the Codeforces tab cancels the running profile checks and stops new lookups until the tab is visible again.
- Profile checks: at most 3 at a time, then at most 2 per second after an initial burst of 20. The burst allowance is per page load.
- The extension spaces Codeforces API requests at least 2.1 seconds apart across features. Tabs share this pacing when Web Locks and site storage are available. Otherwise, each tab paces its own requests.
- Where the browser supports Web Locks, only one tab per account scans at a time.

**What the list means**
- A friend is listed only if they were confirmed online within the last 6 minutes (time with the tab hidden does not count).
- A full pass over all friends needs at least (number of friends − 20) ÷ 2 seconds because of the burst of 20 and the 2-per-second cap. When the last full pass took 5 minutes or more, the panel notes that someone who just came online can take several minutes to appear and that short visits may be missed.
- If some friends could not be checked, the panel says the list may be missing online friends.
- Only the English and Russian Codeforces interface languages are understood. A page in any other wording counts as "unknown", never as offline or online; if no friend can be checked, the panel shows an error.
- If the friends page shows you as logged in but lists no friends, the panel says "No friends found on your Codeforces friends page." instead of showing an error.

## Friends submissions (problem pages only)

Independent of Online Friends: it lists friends whether or not they are online.

**What it requests** (all to `codeforces.com`, nothing else), only while the feature is turned on (the box does not have to be open):
- `https://codeforces.com/friends`: your whole friend list, read with your browser's existing login session.
- The `user.info` API, one request per up to 100 friends, to colour handles by rating. If it fails, the handles are shown uncoloured.
- Codeforces' own friends-only status page of the problem you are viewing (`/problemset/status/<contest>/problem/<letter>?friends=on`), once, using your login. It shows which friends have submitted the problem, so only those friends are looked up below; if the page is unavailable or may be incomplete, every friend is looked up instead.
- The `contest.status` API, once per friend who has submitted the problem (every friend when the page above cannot be used), for the contest of the problem you are viewing.
- These API requests share the same pacing as the profile panel and Online Friends. The rating requests go first. Checking 103 friends takes at least about 3.6 minutes on a cold cache. Friends appear in the list as their results arrive.

**What it shows**
- Only friends with at least one submission on this problem, as rows like Online Friends: a coloured dot (green = solved, red = not solved), the friend's handle, and the number of their submissions on this problem. Solved friends come first, earliest solve first. The list has a fixed maximum height and scrolls.
- A friend counts as solved when any of their submissions to that problem has the verdict "OK". The check does not tell contest submissions from later practice ones, and does not notice an accepted solution that was hacked afterwards.
- The count opens a list of that friend's submissions on this problem (verdict, contest time or date); each one opens its source code in the page (see *Opening a submission's source code* below).
- Friends whose submissions could not be loaded are counted in a note ("N friends couldn't be checked.") and are not retried until the page is reloaded.

**Caching (so reopening a problem page is fast)**
- Each friend's submissions in a contest are kept in `localStorage` for up to 24 hours, shared by all tabs, including an empty result. A copy younger than 30 minutes is used without any request. An older copy is shown at once while a new request refreshes it; the footer reads "Updating… N left" until every refresh has returned. If a refresh fails, the old copy stays on screen and that friend is counted in the "couldn't be checked" note. Copies older than 24 hours are deleted. There is no polling: reload the page to refresh again.
- Friends' ratings and ranks are kept in `localStorage` for 6 hours, keyed by handle (this is public Codeforces data, not tied to your account). The Online Friends panel saves the ratings it fetches into the same cache, so whichever box fetches them first saves the other the request.
- Your friends list is kept in `sessionStorage` (this tab only) for 5 minutes, per logged-in account; it is not stored when the page does not show who is logged in.
- Failed requests are never cached.

## Opening a submission's source code

In the Friends submissions list, the profile Timings panel, and the problemset inline attempts, a submission can be opened to show its source code in the page. Only when you click one, the extension loads that submission's Codeforces page (`https://codeforces.com/contest/<id>/submission/<id>`, or `/gym/<id>/submission/<id>`) using your login session and reads the source from it. If Codeforces refuses that request with HTTP 403, it tries once more by loading the same page in a hidden frame on `codeforces.com`. If the source cannot be read (for example, Codeforces does not let you view it), the box says so and links to the submission. The source is kept in memory only (up to 25 submissions, until the Codeforces page is closed or reloaded) and is not stored on disk.

## Privacy & security 🛡️
- No server operated by the developer, no tracking, no ads — nothing is uploaded anywhere.
- The performance panel uses only public Codeforces APIs and needs no login.
- The Online Friends panel is on by default (you can turn it off) and, while on, uses your existing Codeforces login session to read your own friends page; it never sees or stores your password or session token. It keeps the friend list, online status, ratings and last-activity times in `localStorage`, and both on your device. The Friends submissions box, while on, keeps short-lived caches of friends' contest submissions and ratings in `localStorage`, and of your friend list in `sessionStorage` (this tab only). See `PRIVACY_POLICY.md` for the full list.
- Uses host permission for `https://codeforces.com/*`, local extension storage for widget settings and timer deadlines, and the alarms permission to schedule countdown alerts. Desktop alerts use the notifications permission, which is optional in Chrome. Chrome uses the offscreen permission to play the chime.
- Inspect the source before installing if you want to verify behavior — the codebase is small and self-contained.

## Motivation / Philosophy
- Built for competitive programmers who want a private, quick snapshot of where they struggle and how long they take on problems.
- Lightweight, focused on actionable insights rather than dashboards — no tracking, no servers.

— Friendly to the CP community.
## Architecture

The extension is written in React + TypeScript.

- `src/domain/` contains Codeforces classification, timeline, performance, table, and friction logic.
- `src/services/` contains Codeforces API and local-storage access.
- `src/components/` contains the React UI.
- `src/hooks/` contains React state/effects such as performance data and live theme detection.
- `src/content/` mounts the profile menu item and the Codeforces page widgets.

## Development

```bash
npm install
npm run typecheck
npm run build
npm test
```

### Build

- **Chrome** uses `npm run build`. Load `dist/` as an unpacked extension.
- **Firefox** uses `npm run build:firefox`. Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary Add-on**, and select `dist-firefox/manifest.json`.

Both packages contain the generated content script and toolbar popup, the background scripts, the browser's manifest, and the icons.

### Firefox review build

The release build was verified on Linux with Node.js 24.24.0 and npm 11.21.3. Install Node.js from [nodejs.org](https://nodejs.org/en/download) and run the following from the source archive root:

```bash
npm ci
npm run build:firefox
```

The resulting add-on is in `dist-firefox/`. Zip its contents with `manifest.json` at the archive root. Submit a separate source archive to AMO from the same committed revision using `git archive --format=zip --output=cf-performance-mirror-source.zip HEAD`.
