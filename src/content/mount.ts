export function mountProblemClockHost(): HTMLElement | null {
  const existing = document.getElementById('cfpm-problem-clock');
  if (existing) return existing;

  const statement = document.querySelector<HTMLElement>('.problem-statement');
  if (!statement?.querySelector(':scope > .header')) return null;

  // Never inject clock text into .ttypography: Codeforces compares it
  // against the stored problem statement when displaying change notices.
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
  Object.assign(host.style, {
    lineHeight: '0',
    position: 'relative',
    inset: 'auto',
    insetInlineEnd: 'auto',
    width: 'max-content',
    paddingBlockEnd: '0px',
    zIndex: '2',
  });
  host.dataset.placement = 'fallback';
  anchor.append(host);

  // The secondary menu already occupies a row. Overlay only its verified
  // free space, preserving its height and native link hit areas.
  const menus = Array.from(new Set(Array.from(document.querySelectorAll<HTMLElement>('.second-level-menu, .second-level-menu-list'))
    .map(el => el.closest<HTMLElement>('.second-level-menu') ?? el.parentElement)
    .filter((el): el is HTMLElement => el !== null)))
    .filter(el => !el.contains(nativeRoot) &&
      !!(el.compareDocumentPosition(nativeRoot) & 4 /* DOCUMENT_POSITION_FOLLOWING */) &&
      !!el.querySelector('a[href]'));
  const menu = menus[menus.length - 1];
  if (!menu || typeof ResizeObserver === 'undefined') return host;

  const view = document.defaultView;
  if (!view) return host;
  const observer = new ResizeObserver(() => place());
  const observed = new Set<Element>();
  const observe = (element: Element) => {
    if (!observed.has(element)) {
      observer.observe(element);
      observed.add(element);
    }
  };

  const fallback = () => {
    if (host.parentElement !== anchor) anchor.append(host);
    anchor.style.display = 'flex';
    host.dataset.placement = 'fallback';
    host.style.position = 'relative';
    host.style.inset = 'auto';
    host.style.transform = 'none';
  };

  function place() {
    const clock = host.querySelector<HTMLElement>('.cfpm-clock');
    if (!clock || !menu?.isConnected || !nativeRoot.isConnected) {
      fallback();
      return;
    }
    const bounds = menu.getBoundingClientRect();
    const frame = nativeRoot.getBoundingClientRect();
    const bar = clock.getBoundingClientRect();
    const controls = clock.querySelector<HTMLElement>('.cfpm-clock-controls');
    const reveal = clock.querySelector<HTMLElement>('.cfpm-clock-reveal');
    if (controls) observe(controls);

    // Reserve the full expanded width even while collapsed or animating.
    // This prevents a click from ever expanding into a native navigation link.
    const expandedWidth = bar.width + Math.max(0,
      (controls?.getBoundingClientRect().width ?? 0) - (reveal?.getBoundingClientRect().width ?? 0));
    const items = Array.from(menu.querySelectorAll<HTMLElement>(
      'li, a, button, input, select, textarea, label, img, svg, [role="button"], [role="link"]',
    )).filter(el => !host.contains(el));
    for (const el of items) observe(el);
    const boxes = items.map(el => el.getBoundingClientRect())
      .filter(box => box.width > 0 && box.height > 0);

    // Include non-interactive text such as a native mode or contest label.
    const walker = document.createTreeWalker(menu, 4 /* SHOW_TEXT */);
    const range = document.createRange();
    while (walker.nextNode()) {
      const node = walker.currentNode;
      if (!host.contains(node) && node.textContent?.trim()) {
        range.selectNodeContents(node);
        boxes.push(...Array.from(range.getClientRects()).filter(box => box.width > 0 && box.height > 0));
      }
    }
    if (!boxes.length || !bar.width || !bar.height || !bounds.width || !frame.width) {
      fallback();
      return;
    }

    const first = boxes[0];
    const centerY = first.top + first.height / 2;
    const top = centerY - bar.height / 2;
    const bottom = centerY + bar.height / 2;
    const gap = 8;
    // Prefer the problem column's right edge; if the links reach that far,
    // try the full navigation width before adding a fallback row.
    const right = [Math.min(bounds.right, frame.right), bounds.right].find(edge => {
      const left = edge - expandedWidth;
      return left >= bounds.left && !boxes.some(box =>
        box.right + gap > left && box.left - gap < edge &&
        box.bottom > top && box.top < bottom,
      );
    });
    // A timer may be a little taller than the native link. Use its existing
    // surrounding whitespace, but never spill into the next or prior section.
    const nextElement = menu.nextElementSibling === anchor ? anchor.nextElementSibling : menu.nextElementSibling;
    const prevElement = menu.previousElementSibling;
    if (nextElement) observe(nextElement);
    if (prevElement) observe(prevElement);
    const next = nextElement?.getBoundingClientRect();
    const prev = prevElement?.getBoundingClientRect();
    const menuStyle = view!.getComputedStyle(menu);
    const clipped = /^(hidden|clip|auto|scroll)$/.test(menuStyle.overflowY) &&
      (top < bounds.top || bottom > bounds.bottom);
    // Subtract the temporary fallback row when deciding if the menu can be used.
    const frameTop = frame.top - anchor.getBoundingClientRect().height;
    if (right === undefined || clipped || bottom > frameTop ||
        (next && next.width > 0 && next.height > 0 && bottom > (nextElement === nativeRoot ? frameTop : next.top)) ||
        (prev && prev.width > 0 && prev.height > 0 && top < prev.bottom)) {
      fallback();
      return;
    }

    if (menuStyle.position === 'static') menu.style.position = 'relative';
    if (host.parentElement !== menu) menu.append(host);
    anchor.style.display = 'none';
    host.dataset.placement = 'menu';
    Object.assign(host.style, {
      position: 'absolute',
      inset: 'auto',
      top: `${centerY - bounds.top - menu.clientTop}px`,
      left: `${right - bounds.left - menu.clientLeft}px`,
      transform: 'translate(-100%, -50%)',
    });
  }

  observe(menu);
  observe(nativeRoot);
  observe(host);
  view.addEventListener('resize', place);
  const changes = new view.MutationObserver(records => {
    if (records.some(record => !host.contains(record.target) &&
      (record.type !== 'childList' || [...record.addedNodes, ...record.removedNodes].some(node => node !== host)))) {
      place();
    }
  });
  changes.observe(menu, { childList: true, subtree: true, characterData: true, attributes: true,
    attributeFilter: ['class', 'style', 'hidden'] });
  if (menu.parentElement) changes.observe(menu.parentElement, { childList: true });
  // Initial layout may precede React rendering; ResizeObserver will place
  // the toolbar once it is visible, including after a popup visibility change.
  place();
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
