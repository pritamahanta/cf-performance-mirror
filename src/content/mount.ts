export function mountProblemClockHost(): HTMLElement | null {
  const statement = document.querySelector<HTMLElement>('.problem-statement');
  const header = statement?.querySelector<HTMLElement>(':scope > .header');
  if (!statement || !header) return null;

  // Codeforces compares the text of .ttypography against its stored statement.
  // Keep the clock outside that subtree, even though it visually overlays the header.
  const nativeRoot = statement.closest('.ttypography') ?? statement;
  const anchor = document.createElement('div');
  anchor.className = 'cfpm-clock-anchor';
  nativeRoot.before(anchor);

  const rows = Array.from(header.querySelectorAll<HTMLElement>(
    ':scope > .title, :scope > .time-limit, :scope > .memory-limit, :scope > .input-file, :scope > .output-file',
  ));
  const host = document.createElement('div');
  host.id = 'cfpm-problem-clock';
  // Measure the current toolbar, not a width left over from the expanded state.
  host.style.width = 'max-content';
  anchor.append(host);

  const range = document.createRange();
  /* Prefer the title row, then use a free spot on an existing details row. */
  const position = () => {
    const bounds = header.getBoundingClientRect();
    const toolbar = host.getBoundingClientRect();
    if (toolbar.width === 0 || toolbar.height === 0) {
      anchor.style.height = '0px';
      return;
    }
    host.style.insetInlineEnd = `${anchor.getBoundingClientRect().right - bounds.right}px`;
    const left = bounds.right - toolbar.width - 8;
    const textBoxes = rows.flatMap(row => {
      range.selectNodeContents(row);
      return Array.from(range.getClientRects());
    });
    const topFor = (row: HTMLElement) => {
      const box = row.getBoundingClientRect();
      return Math.max(header.getBoundingClientRect().top, box.top + (box.height - toolbar.height) / 2);
    };
    const available = rows.find(row => {
      const top = topFor(row);
      return textBoxes.every(box => box.right <= left || box.bottom <= top || box.top >= top + toolbar.height);
    });

    if (!available) {
      // No safe overlay on a narrow page: reserve space outside the statement.
      anchor.style.height = `${toolbar.height + 8}px`;
      host.style.top = '0px';
      return;
    }

    anchor.style.height = '0px';
    host.style.top = `${topFor(available) - anchor.getBoundingClientRect().top}px`;
  };

  const observer = new ResizeObserver(position);
  observer.observe(header);
  observer.observe(host);
  observer.observe(anchor);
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
