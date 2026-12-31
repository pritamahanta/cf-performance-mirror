import { problemKey, type ArchiveProblem, type PersonalStatus } from '../domain/problemset';

export function findProblemsetTable(doc: Document, path: string): HTMLTableElement | null {
  if (!/^\/problemset(?:\/page\/\d+)?\/?$/.test(path)) return null;
  return doc.querySelector<HTMLTableElement>('table.problems');
}

export function nativeProblemRows(table: HTMLTableElement): { row: HTMLTableRowElement; key: string }[] {
  return Array.from(table.rows).flatMap(row => {
    const link = row.querySelector<HTMLAnchorElement>('td.id a[href], td a[href^="/problemset/problem/"]');
    const match = link && /^\/problemset\/problem\/(\d+)\/([a-z][a-z0-9]*)\/?$/i.exec(link.pathname);
    return match ? [{ row, key: problemKey(Number(match[1]), match[2]) }] : [];
  });
}

const POSITION_SUFFIX_CLASS = 'cfpm-ps-position-suffix';

function problemIdSuffix(link: HTMLAnchorElement): { start: number; end: number } | null {
  // Verify both the displayed ID and its destination before concealing text.
  const path = /^\/(?:problemset\/problem\/(\d+)|contest\/(\d+)\/problem)\/([a-z][a-z0-9]*)\/?$/i.exec(link.pathname);
  const label = /^(\s*)(\d+)([a-z][a-z0-9]*)(\s*)$/i.exec(link.textContent ?? '');
  if (!path || !label || link.origin !== link.ownerDocument.location?.origin ||
      label[2] !== (path[1] ?? path[2]) || label[3].toUpperCase() !== path[3].toUpperCase()) return null;
  const start = label[1].length + label[2].length;
  return { start, end: start + label[3].length };
}

function unwrapSuffixes(spans: HTMLElement[]): void {
  for (const span of spans) span.replaceWith(...Array.from(span.childNodes));
}

function wrapPositionSuffix(link: HTMLAnchorElement, suffix: { start: number; end: number }): HTMLElement[] {
  const doc = link.ownerDocument;
  const walker = doc.createTreeWalker(link, 4 /* SHOW_TEXT */);
  const segments: { node: Text; start: number; end: number }[] = [];
  let offset = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const start = Math.max(0, suffix.start - offset);
    const end = Math.min(node.length, suffix.end - offset);
    if (start < end) segments.push({ node, start, end });
    offset += node.length;
    if (offset >= suffix.end) break;
  }
  return segments.map(({ node, start, end }) => {
    const span = doc.createElement('span');
    span.className = POSITION_SUFFIX_CLASS;
    const range = doc.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    // A single text-node range is safe even inside nested native markup.
    // The original link and its complete textContent remain intact.
    range.surroundContents(span);
    return span;
  });
}

/**
 * Keep the contest number visible and conceal only the problem index.
 * Own a separate stylesheet so a shared-style replacement cannot reveal
 * the suffix. Reapply to native/archive rows inserted after mount.
 */
export function mountProblemsetPositionMask(table: HTMLTableElement): () => void {
  const doc = table.ownerDocument;
  const style = doc.createElement('style');
  style.id = 'cfpm-problemset-position-mask';
  style.textContent = `
    table.cfpm-ps-hide-positions .${POSITION_SUFFIX_CLASS} {
      display: none !important;
    }
  `;
  doc.head.append(style);
  table.classList.add('cfpm-ps-hide-positions');
  const masked = new Map<HTMLAnchorElement, HTMLElement[]>();

  function sync() {
    const targets = new Map<HTMLAnchorElement, { start: number; end: number }>();
    for (const row of Array.from(table.rows)) {
      const cell = Array.from(row.cells).find(c => c.classList.contains('id')) ?? row.cells[0];
      if (!cell || cell.tagName !== 'TD' || cell.colSpan !== 1) continue;
      for (const link of Array.from(cell.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
        const suffix = problemIdSuffix(link);
        if (suffix) { targets.set(link, suffix); break; }
      }
    }
    // Rows can be detached and reused. Restore them before discarding
    // references, and remask if a native script replaced the label.
    for (const [link, spans] of masked) {
      if (!targets.has(link) || spans.some(span => !link.contains(span))) {
        unwrapSuffixes(spans);
        masked.delete(link);
      }
    }
    for (const [link, suffix] of targets) {
      if (masked.has(link)) continue;
      // A site-cloned row may already contain a copied mask span.
      unwrapSuffixes(Array.from(link.querySelectorAll<HTMLElement>(`.${POSITION_SUFFIX_CLASS}`)));
      masked.set(link, wrapPositionSuffix(link, suffix));
    }
  }

  sync();
  const observer = new doc.defaultView!.MutationObserver(sync);
  observer.observe(table, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['href'] });
  return () => {
    observer.disconnect();
    for (const spans of masked.values()) unwrapSuffixes(spans);
    masked.clear();
    table.classList.remove('cfpm-ps-hide-positions');
    style.remove();
  };
}

/* Align the filters with the native Problems / Submit navigation. */
export function mountProblemsetHost(table: HTMLTableElement, doc = document): HTMLElement | null {
  if (doc.getElementById('cfpm-problemset') || !table.isConnected) return null;
  const host = doc.createElement('div');
  host.id = 'cfpm-problemset';
  const menu = Array.from(doc.querySelectorAll<HTMLElement>('.second-level-menu, .second-level-menu-list')).find(el => {
    const paths = Array.from(el.querySelectorAll<HTMLAnchorElement>('a[href]')).map(a => a.pathname.replace(/\/$/, ''));
    return paths.some(path => /^\/problemset(?:\/page\/\d+)?$/.test(path)) && paths.includes('/problemset/submit');
  });
  if (menu) {
    const anchor = menu.closest<HTMLElement>('.second-level-menu') ?? menu.parentElement;
    if (anchor) {
      anchor.classList.add('cfpm-ps-nav-anchor');
      host.classList.add('cfpm-ps-menu-host');
      anchor.append(host);
      return host;
    }
  }
  // A missing/unfamiliar menu must not prevent filtering.
  (table.closest('.datatable') ?? table).before(host);
  return host;
}

/* The native secondary menu can be a few pixels wider than the rounded
 * problemset frame. Align to the actual frame, not that wider container. */
export function alignProblemsetHost(table: HTMLTableElement, host: HTMLElement): void {
  if (!host.classList.contains('cfpm-ps-menu-host')) return;
  const frame = table.closest('.datatable') ?? table;
  const target = frame.getBoundingClientRect();
  const current = host.getBoundingClientRect();
  if (target.width <= 0 || current.width <= 0) return;
  const difference = current.right - target.right;
  if (Math.abs(difference) < 0.5) return;
  const previous = Number.parseFloat(host.style.right) || 0;
  host.style.right = `${Math.round((previous + difference) * 100) / 100}px`;
}

/* Use the native Apply control's typography and colours, but not its
 * computed border dimensions: browsers paint input and button borders
 * differently. The extension normalizes all footer/action borders in CSS. */
export function nativeApplyButtonStyle(doc: Document): import('react').CSSProperties {
  const buttons = Array.from(doc.querySelectorAll<HTMLElement>('#sidebar input[type="submit"], #sidebar input[type="button"], #sidebar button'));
  const apply = buttons.find(el => /^(apply|применить)$/i.test((el.getAttribute('value') || el.textContent || '').trim()));
  if (!apply || !doc.defaultView) return {};
  const style = doc.defaultView.getComputedStyle(apply);
  return {
    fontFamily: style.fontFamily || undefined,
    fontSize: style.fontSize || undefined,
    fontWeight: style.fontWeight || undefined,
    color: style.color || undefined,
    backgroundColor: style.backgroundColor || undefined,
  };
}

function makeLink(doc: Document, href: string, label: string): HTMLAnchorElement {
  const a = doc.createElement('a'); a.href = href; a.textContent = label; return a;
}

const statusClasses = ['accepted-problem', 'rejected-problem', 'unsolved-problem'];

function cleanClone<T extends HTMLElement>(source: T, deep = true): T {
  const clone = source.cloneNode(deep) as T;
  for (const node of [clone, ...Array.from(clone.querySelectorAll<HTMLElement>('*'))]) {
    for (const attr of Array.from(node.attributes)) {
      if (/^(id|on.*|data-.*|problemid|problemindex|problemcode|contestid|favoriteid|favouriteid|entityid|entitytype)$/i.test(attr.name)) node.removeAttribute(attr.name);
    }
    node.classList.remove(...statusClasses);
    if (node.matches('script, iframe, object, embed, input, button, form')) node.remove();
  }
  return clone;
}

function problemLink(cell: Element) {
  return Array.from(cell.querySelectorAll<HTMLAnchorElement>('a[href]')).find(a =>
    /^\/(?:problemset\/problem\/\d+|contest\/\d+\/problem)\/[A-Za-z0-9]+\/?$/.test(a.pathname));
}

export function nativeProblemNameLink(row: HTMLTableRowElement): HTMLAnchorElement | undefined {
  const cells = Array.from(row.cells);
  const idCol = Math.max(0, cells.findIndex(c => c.classList.contains('id')));
  return cells.filter((_, i) => i !== idCol).map(problemLink).find(Boolean);
}

function tagLinks(cell: Element) {
  return Array.from(cell.querySelectorAll<HTMLAnchorElement>('a[href]')).filter(a =>
    /^\/problemset(?:\/page\/\d+)?\/?$/.test(a.pathname) && new URL(a.href).searchParams.has('tags'));
}

function setProblemLink(a: HTMLAnchorElement, href: string, label: string) {
  a.setAttribute('href', href);
  a.textContent = label;
  a.removeAttribute('title');
  a.removeAttribute('aria-label');
}

function tagWrapper(cell: Element, first: HTMLAnchorElement | undefined, title: HTMLAnchorElement | undefined) {
  let parent = first?.parentElement;
  while (parent?.parentElement && parent.parentElement !== cell && (!title || !parent.parentElement.contains(title))) parent = parent.parentElement;
  return parent && parent !== cell && (!title || !parent.contains(title)) ? parent : undefined;
}

function fillTags(cell: HTMLTableCellElement, tags: string[], title: HTMLAnchorElement | undefined, prototype?: HTMLTableCellElement) {
  const links = tagLinks(cell);
  const sourceTag = prototype ? tagLinks(prototype)[0] : undefined;
  const old = links[0] ?? sourceTag;
  const emptyNativeBox = Array.from(cell.children).find((child): child is HTMLElement =>
    child instanceof cell.ownerDocument.defaultView!.HTMLElement &&
    child.style.cssFloat === 'right' && !child.textContent?.trim() && !child.querySelector('a[href]') && (!title || !child.contains(title)));
  const tagBox = tagWrapper(cell, links[0], title) ?? emptyNativeBox;
  const sourceBox = prototype ? tagWrapper(prototype, sourceTag, problemLink(prototype)) : undefined;
  links.forEach(a => a.remove());
  if (tagBox) tagBox.replaceChildren();
  if (!tags.length) { tagBox?.remove(); return; }
  const box = tagBox ?? (sourceBox ? cleanClone(sourceBox, false) : cell.ownerDocument.createElement('div'));
  if (!tagBox && !sourceBox) box.className = 'notice small';
  if (!tagBox) {
    // Hidden tags often leave Codeforces' clearfix after the title. Insert
    // before it, otherwise the float starts on a different line.
    const clearfix = Array.from(cell.children).find(child =>
      child instanceof cell.ownerDocument.defaultView!.HTMLElement &&
      !child.textContent?.trim() && (child.style.clear === 'both' || child.classList.contains('clearfix') || child.classList.contains('clear')));
    cell.insertBefore(box, clearfix ?? null);
  }
  // Match the native problemset: the title sits on the left, and tags
  // are muted, inline and right-aligned on the same line wherever they fit.
  box.style.cssFloat = 'right';
  box.style.clear = 'none';
  box.style.textAlign = 'right';
  box.style.display = 'block';
  box.style.color = '#999';
  if (!tagBox && !sourceBox) box.style.fontSize = '11px';
  tags.forEach((tag, i) => {
    if (i) box.append(', ');
    const a = old ? cleanClone(old, false) : cell.ownerDocument.createElement('a');
    if (!old) a.className = 'notice';
    a.style.textDecoration = 'none';
    a.style.color = 'inherit';
    const url = new URL('/problemset', cell.ownerDocument.location?.href ?? 'https://codeforces.com');
    url.searchParams.set('tags', tag);
    a.setAttribute('href', url.pathname + url.search);
    a.textContent = tag;
    a.removeAttribute('title');
    box.append(a);
  });
}

function updateSolvedCount(a: HTMLAnchorElement, count: number | null) {
  // Preserve native icon and x-prefix, including counts wrapped in a span.
  const walker = a.ownerDocument.createTreeWalker(a, 4 /* SHOW_TEXT */);
  let node: Node | null;
  let numeric: Node | null = null;
  while ((node = walker.nextNode())) if (/\d/.test(node.textContent ?? '')) numeric = node;
  if (numeric) numeric.textContent = count == null ? '' : (numeric.textContent ?? '').replace(/[\d,]+/, String(count));
  else if (count != null) a.append(String(count));
}

function nativeSubmitLink(a: HTMLAnchorElement, p: ArchiveProblem): HTMLAnchorElement | null {
  const url = new URL(a.href);
  if (url.origin !== a.ownerDocument.location?.origin) return null;
  let href: string;
  if (/^\/problemset\/submit\/\d+\/[A-Za-z0-9]+\/?$/.test(url.pathname)) {
    href = `/problemset/submit/${p.contestId}/${p.index}`;
  } else if (url.pathname === '/problemset/submit') {
    const query = new URLSearchParams();
    if (url.searchParams.has('problemCode')) query.set('problemCode', `${p.contestId}${p.index}`);
    else if (url.searchParams.has('contestId') && url.searchParams.has('problemIndex')) {
      query.set('contestId', String(p.contestId)); query.set('problemIndex', p.index);
    } else {
      // Native submit page also supports the path-based, preselected form.
      href = `/problemset/submit/${p.contestId}/${p.index}`;
    }
    href ??= url.pathname + '?' + query.toString();
  } else if (/^\/contest\/\d+\/submit(?:\/[A-Za-z0-9]+)?\/?$/.test(url.pathname)) {
    href = `/problemset/submit/${p.contestId}/${p.index}`;
  } else return null;
  const link = cleanClone(a);
  link.setAttribute('href', href);
  link.title = 'Submit solution';
  link.setAttribute('aria-label', 'Submit solution');
  return link;
}

/* Preserve action icon markup from the live row, without copying a
 * favourite entity ID or implying that it will toggle an unknown favourite. */
function fillActions(cell: HTMLTableCellElement, source: HTMLTableCellElement, p: ArchiveProblem) {
  const doc = cell.ownerDocument;
  const problemHref = `/problemset/problem/${p.contestId}/${p.index}`;
  const actions: HTMLElement[] = [];
  const candidates = Array.from(source.querySelectorAll<HTMLElement>('a[href], img, button, [role=button]'));
  for (const node of candidates) {
    if (node.parentElement?.closest('a[href], button, [role=button]') && source.contains(node.parentElement.closest('a[href], button, [role=button]'))) continue;
    const submit = node.tagName === 'A' ? nativeSubmitLink(node as HTMLAnchorElement, p) : null;
    if (submit) { actions.push(submit); continue; }
    const icon = node.tagName === 'IMG' ? node : node.querySelector('img');
    if (!icon) continue;
    const description = [node.className, node.getAttribute('title'), node.getAttribute('aria-label'), icon.getAttribute('src'), icon.getAttribute('class'), icon.getAttribute('title'), icon.getAttribute('alt')].join(' ');
    if (/submit|send|paper.?plane/i.test(description)) {
      const link = makeLink(doc, `/problemset/submit/${p.contestId}/${p.index}`, '');
      link.title = 'Submit solution';
      link.append(cleanClone(icon));
      actions.push(link);
    } else if (/add.to.favou?rite|favou?rite|star/i.test(description) && !/remove.from.favou?rite|favou?rited|starred|filled.star/i.test(description)) {
      // The archive API does not expose the actual internal favourite ID/state.
      // Keep the recognizable empty star, linking to the problem's own control.
      const link = node.tagName === 'A' ? cleanClone(node as HTMLAnchorElement, false) : makeLink(doc, problemHref, '');
      link.setAttribute('href', problemHref);
      for (const cls of Array.from(link.classList)) if (/favou?rite|star/i.test(cls)) link.classList.remove(cls);
      link.title = 'Open problem to manage favourites';
      link.setAttribute('aria-label', link.title);
      const copy = cleanClone(icon);
      for (const cls of Array.from(copy.classList)) if (/favou?rite|star/i.test(cls)) copy.classList.remove(cls); // don't bind stale favourite actions
      copy.removeAttribute('title');
      copy.setAttribute('alt', '');
      link.append(copy);
      actions.push(link);
    }
  }
  cell.replaceChildren();
  actions.forEach((action, index) => { if (index) cell.append(' '); cell.append(action); });
}

/*
 * Build off-page matches from the actual native row's DOM and styles. The
 * original page's rows are never cloned when they can be reused directly.
 * Favourite widgets have problem-specific state/handlers, so do not copy them.
 */
export function makeArchiveRow(table: HTMLTableElement, template: HTMLTableRowElement, p: ArchiveProblem, hideTags: boolean, status: PersonalStatus = 'untouched', tagPrototype?: HTMLTableCellElement): HTMLTableRowElement {
  const doc = table.ownerDocument;
  const row = cleanClone(template, false);
  const href = `/problemset/problem/${p.contestId}/${p.index}`;
  const templateCells = Array.from(template.cells).filter(c => !c.classList.contains('cfpm-ps-native-cell'));
  const idCol = Math.max(0, templateCells.findIndex(c => c.classList.contains('id')));
  const nameCol = templateCells.findIndex((c,i) => i !== idCol && problemLink(c));
  const ratingCol = templateCells.findIndex(c => c.querySelector('.ProblemRating') || c.classList.contains('rating'));
  const solvedCol = templateCells.findIndex(c => c.querySelector('a[href*="/problemset/status/"]') || c.classList.contains('solved'));
  if (status === 'solved' || status === 'upsolved') row.classList.add('accepted-problem');
  else if (status === 'attempted') row.classList.add('rejected-problem');
  templateCells.forEach((source, i) => {
    const cell = cleanClone(source);
    row.append(cell);
    if (i === idCol || i === (nameCol < 0 ? 1 : nameCol)) {
      let a = problemLink(cell);
      if (!a) { a = makeLink(doc, href, ''); cell.prepend(a); }
      setProblemLink(a, href, i === idCol ? `${p.contestId}${p.index}` : p.name);
      if (i !== idCol) fillTags(cell, hideTags ? [] : p.tags, a, tagPrototype);
      // Unrecognised links and action widgets may refer to the template problem.
      for (const link of Array.from(cell.querySelectorAll<HTMLAnchorElement>('a[href]'))) {
        if (link !== a && !tagLinks(cell).includes(link)) link.remove();
      }
      for (const img of Array.from(cell.querySelectorAll('img'))) img.remove();
    } else if (i === (ratingCol < 0 ? templateCells.length - 2 : ratingCol)) {
      const rating = cell.querySelector('.ProblemRating');
      if (rating) rating.textContent = p.rating?.toString() ?? '';
      else {
        cell.replaceChildren();
        if (p.rating != null) {
          const span = doc.createElement('span'); span.className = 'ProblemRating'; span.textContent = String(p.rating); cell.append(span);
        }
      }
    } else if (i === (solvedCol < 0 ? templateCells.length - 1 : solvedCol)) {
      let a = cell.querySelector<HTMLAnchorElement>('a[href*="/problemset/status/"]');
      if (!a) { cell.replaceChildren(); a = makeLink(doc, '', ''); cell.append(a); }
      a.setAttribute('href', `/problemset/status/${p.contestId}/problem/${p.index}`);
      a.removeAttribute('title');
      updateSolvedCount(a, p.solvedCount);
    } else {
      fillActions(cell, source, p);
    }
  });
  return row;
}
