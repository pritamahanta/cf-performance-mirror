export interface MountResult {
  host: HTMLElement;
  root: Document;
  appRoot: HTMLDivElement;
  onlineFriendsHost: HTMLElement | null;
  widthSource: Element | null;
}

export function mountProblemClockHost(): HTMLElement | null {
  const statement = document.querySelector<HTMLElement>('.problem-statement, .problemindexholder');
  if (!statement) return null;

  const header = statement.querySelector<HTMLElement>('.problem-statement > .header, .header') ?? statement;
  const rows = Array.from(header.querySelectorAll<HTMLElement>(
    ':scope > .title, :scope > .time-limit, :scope > .memory-limit, :scope > .input-file, :scope > .output-file',
  ));
  const host = document.createElement('div');
  host.id = 'cfpm-problem-clock';
  header.classList.add('cfpm-clock-anchor');
  header.append(host);

  const fallback = rows[rows.length - 1];
  const range = document.createRange();
  /* Prefer the title row, then use a free spot on an existing details row. */
  const position = () => {
    fallback?.classList.remove('cfpm-clock-room');
    const bounds = header.getBoundingClientRect();
    const toolbar = host.getBoundingClientRect();
    if (toolbar.width === 0) return;
    const left = bounds.right - toolbar.width - 8;
    const textBoxes = rows.flatMap(row => {
      range.selectNodeContents(row);
      return Array.from(range.getClientRects());
    });
    const topFor = (row: HTMLElement) => {
      const box = row.getBoundingClientRect();
      return Math.max(bounds.top, box.top + (box.height - toolbar.height) / 2);
    };
    const available = rows.find(row => {
      const top = topFor(row);
      return textBoxes.every(box => box.right <= left || box.bottom <= top || box.top >= top + toolbar.height);
    });
    if (!available && fallback) {
      fallback.style.setProperty('--cfpm-clock-room', `${toolbar.width + 8}px`);
      fallback.classList.add('cfpm-clock-room');
    }
    const row = available ?? fallback;
    host.style.top = row ? `${topFor(row) - bounds.top}px` : '0px';
  };

  const observer = new ResizeObserver(position);
  observer.observe(header);
  observer.observe(host);
  return host;
}

function findProblemRatingsBox(): Element | null {
  const boxes =
    document.querySelectorAll('.box');

  for (const box of boxes) {
    const headings =
      box.querySelectorAll(
        'h2, h3, .title, [class*="title"], [class*="header"]',
      );

    for (const heading of headings) {
      if (
        heading.textContent
          ?.trim()
          .toLowerCase()
          .includes('problem ratings')
      ) {
        return box;
      }
    }

    const firstText =
      box.firstElementChild;

    if (
      firstText?.textContent
        ?.trim()
        .toLowerCase()
        .includes('problem ratings')
    ) {
      return box;
    }
  }

  return null;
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

export function mountExtension():
  MountResult {
  const existing =
    document.getElementById(
      'cfpm-compact',
    );

  if (existing) {
    const appRoot =
      existing.querySelector<HTMLDivElement>(
        '#cfpm-react-root',
      ) ||
      (existing as HTMLDivElement);

    return {
      host: existing,
      root: document,
      appRoot,
      onlineFriendsHost:
        document.getElementById(
          'cfpm-online-friends',
        ),
      widthSource: null,
    };
  }

  const host =
    document.createElement('div');

  host.id =
    'cfpm-compact';

  const visible =
    Array.from(
      document.querySelectorAll(
        '.box',
      ),
    ).filter(element => {
      const rect =
        element.getBoundingClientRect();

      return (
        rect.width > 220 &&
        rect.height > 50
      );
    });

  let widthSource:
    Element | null = null;

  if (visible.length > 0) {
    widthSource =
      visible[visible.length - 1];

    host.style.width =
      `${Math.round(
        widthSource.getBoundingClientRect()
          .width,
      )}px`;

    widthSource.insertAdjacentElement(
      'afterend',
      host,
    );
  } else {
    const main =
      document.querySelector(
        '#pageContent, #mainContent, .mainContent, .content',
      );

    if (main) {
      widthSource = main;

      host.style.width =
        `${Math.round(
          main.getBoundingClientRect()
            .width,
        )}px`;

      main.appendChild(host);
    } else {
      document.body.appendChild(
        host,
      );

      host.style.width =
        '880px';
    }
  }

  const appRoot =
    document.createElement('div');

  appRoot.id =
    'cfpm-react-root';

  host.appendChild(
    appRoot,
  );

  const existingRatingsBox =
    findProblemRatingsBox();

  if (
    existingRatingsBox &&
    existingRatingsBox !== host
  ) {
    existingRatingsBox.insertAdjacentElement(
      'afterend',
      host,
    );

    return {
      host,
      root: document,
      appRoot,
      onlineFriendsHost:
        mountOnlineFriendsHost(),
      widthSource,
    };
  }

  let relocated = false;

  const relocateObserver =
    new MutationObserver(
      () => {
        if (relocated) return;

        const ratingsBox =
          findProblemRatingsBox();

        if (
          !ratingsBox ||
          ratingsBox === host
        ) {
          return;
        }

        relocated = true;

        relocateObserver.disconnect();

        setTimeout(() => {
          ratingsBox.insertAdjacentElement(
            'afterend',
            host,
          );
        }, 50);
      },
    );

  relocateObserver.observe(
    document.body,
    {
      childList: true,
      subtree: true,
    },
  );

  setTimeout(() => {
    if (!relocated) {
      relocateObserver.disconnect();
    }
  }, 10000);

  return {
    host,
    root: document,
    appRoot,
    onlineFriendsHost:
      mountOnlineFriendsHost(),
    widthSource,
  };
}

export function observeWidth(
  host: HTMLElement,
  source: Element | null,
): ResizeObserver | null {
  if (
    !source ||
    !window.ResizeObserver
  ) {
    return null;
  }

  const observer =
    new ResizeObserver(
      entries => {
        for (const entry of entries) {
          const width =
            Math.round(
              entry.contentRect.width,
            );

          if (width > 220) {
            host.style.width =
              `${width}px`;
          }
        }
      },
    );

  observer.observe(source);

  return observer;
}