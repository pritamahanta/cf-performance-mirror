export function mountProblemClockHost(): HTMLElement | null {
  const existing = document.getElementById('cfpm-problem-clock');
  if (existing) return existing;

  const statement = document.querySelector<HTMLElement>('.problem-statement');
  if (!statement?.querySelector(':scope > .header')) return null;

  // Keep a dedicated in-flow row outside the native statement. Codeforces
  // compares .ttypography text, and header overlays can collide with notices,
  // multiline titles or content added after the initial page layout.
  const nativeRoot = statement.closest('.ttypography') ?? statement;
  const anchor = document.createElement('div');
  anchor.className = 'cfpm-clock-anchor';
  Object.assign(anchor.style, {
    display: 'flex',
    justifyContent: 'flex-end',
    alignItems: 'flex-start',
    position: 'relative',
    height: 'auto',
  });
  nativeRoot.before(anchor);

  const host = document.createElement('div');
  host.id = 'cfpm-problem-clock';
  // Older styles used an absolute overlay. Explicitly reset those coordinates
  // so even a cached/duplicate stylesheet cannot remove this row from flow.
  Object.assign(host.style, {
    position: 'relative',
    inset: 'auto',
    insetInlineEnd: 'auto',
    width: 'max-content',
    paddingBlockEnd: '0px',
    zIndex: '2',
  });
  anchor.append(host);
  return host;
}

/*
 * Finds a sidebar box by its title. Matches on the
 * box's own caption (e.g. "-> Top rated") rather
 * than all of its text, so a box that merely
 * mentions one of these phrases in its content
 * (a "Pay attention" announcement, say) can't be
 * mistaken for it. Boxes without a caption fall
 * back to matching their whole text, as before.
 */
export function findSidebarBoxByText(
  sidebar: Element,
  text: string | readonly string[],
): Element | null {
  const targets =
    (typeof text === 'string'
      ? [text]
      : text
    ).map(item =>
      item.toLowerCase(),
    );

  const boxes =
    sidebar.querySelectorAll(
      '.roundbox',
    );

  for (const box of boxes) {
    const label =
      (
        box.querySelector(
          '.caption',
        ) ?? box
      ).textContent
        ?.trim()
        .toLowerCase() ?? '';

    if (
      targets.some(target =>
        label.includes(target),
      )
    ) {
      return box;
    }
  }

  return null;
}

/*
 * Puts a cfpm sidebar box where it is visible without
 * scrolling (see the layout below), falling back to the top
 * of the sidebar if Codeforces' own box titles aren't found.
 */
function placeInSidebar(
  sidebar: HTMLElement,
  host: HTMLElement,
): void {
  /*
   * Top rated and Top contributors are each about
   * ten rows tall, so placing the box below them
   * pushes it off-screen on most displays. Put it
   * directly above them instead, so it is visible
   * without scrolling:
   *
   * (profile / Pay attention)
   * Online Friends
   * Top rated
   * Top contributors
   * Find user
   */
  const anchor =
    findSidebarBoxByText(
      sidebar,
      /* The Russian site titles this box "Лидеры (рейтинг)". */
      ['top rated', 'лидеры (рейтинг)'],
    ) ??
    findSidebarBoxByText(
      sidebar,
      'top contributors',
    ) ??
    findSidebarBoxByText(
      sidebar,
      'find user',
    );

  if (anchor) {
    anchor.insertAdjacentElement(
      'beforebegin',
      host,
    );

    return;
  }

  /*
   * Fallback if the sidebar titles aren't found
   * (Codeforces changed the markup, or the page is
   * not in English): still keep it near the top, right
   * after the first box, instead of at the very bottom.
   */
  const firstBox =
    sidebar.querySelector(
      '.roundbox',
    );

  if (firstBox) {
    firstBox.insertAdjacentElement(
      'afterend',
      host,
    );
  } else {
    sidebar.appendChild(host);
  }
}

export function mountOnlineFriendsHost():
  HTMLElement | null {
  const existing =
    document.getElementById(
      'cfpm-online-friends',
    );

  if (existing) {
    return existing;
  }

  const sidebar =
    document.getElementById(
      'sidebar',
    );

  if (!sidebar) {
    return null;
  }

  const host =
    document.createElement('div');

  host.id =
    'cfpm-online-friends';

  host.style.width =
    '100%';

  host.style.boxSizing =
    'border-box';

  placeInSidebar(
    sidebar,
    host,
  );

  return host;
}

/*
 * The Friends submissions box (problem pages only): directly
 * ABOVE Online Friends when that box is in the sidebar, otherwise
 * in the same place Online Friends would go.
 */
export function mountFriendSubmissionsHost():
  HTMLElement | null {
  const existing =
    document.getElementById(
      'cfpm-friend-submissions',
    );

  if (existing) {
    return existing;
  }

  const sidebar =
    document.getElementById(
      'sidebar',
    );

  if (!sidebar) {
    return null;
  }

  const host =
    document.createElement('div');

  host.id =
    'cfpm-friend-submissions';

  host.style.width =
    '100%';

  host.style.boxSizing =
    'border-box';

  const onlineFriends =
    document.getElementById(
      'cfpm-online-friends',
    );

  if (
    onlineFriends &&
    onlineFriends.parentElement ===
      sidebar
  ) {
    onlineFriends.insertAdjacentElement(
      'beforebegin',
      host,
    );
  } else {
    placeInSidebar(
      sidebar,
      host,
    );
  }

  return host;
}

export function mountPerformanceMenuItem(handle: string, doc = document): HTMLElement | null {
  for (const card of doc.querySelectorAll('#cfpm-compact')) card.remove();
  if (doc.getElementById('cfpm-performance-menu')) return null;

  const profile = `/profile/${handle.toLowerCase()}`;
  const submissions = `/submissions/${handle.toLowerCase()}`;
  const contests = `/contests/with/${handle.toLowerCase()}`;
  const linksIn = (menu: Element) => Array.from(menu.querySelectorAll<HTMLAnchorElement>('a[href]'));
  const pathOf = (link: HTMLAnchorElement) => link.pathname.replace(/\/$/, '').toLowerCase();
  const menu = Array.from(doc.querySelectorAll('.second-level-menu-list, .second-level-menu > ul')).find(list =>
    linksIn(list).some(link => [profile, submissions, contests].includes(pathOf(link))),
  );

  if (menu) {
    const links = linksIn(menu);
    const neighbor = links.find(link => pathOf(link) === contests)
      ?? links.find(link => pathOf(link) === submissions);
    const item = doc.createElement('li');
    item.id = 'cfpm-performance-menu';
    const after = neighbor?.closest('li');
    if (after?.parentElement === menu) after.after(item);
    else menu.append(item);
    return item;
  }

  // Some layouts omit the secondary menu. Keep one usable link by the profile content.
  const item = doc.createElement('div');
  item.id = 'cfpm-performance-menu';
  item.className = 'cfpm-performance-menu-fallback';
  (doc.getElementById('pageContent') ?? doc.body).prepend(item);
  return item;
}
