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

function makeLink(doc: Document, href: string, label: string): HTMLAnchorElement {
  const a = doc.createElement('a'); a.href = href; a.textContent = label; return a;
}

const statusClasses = ['accepted-problem', 'rejected-problem', 'unsolved-problem'];

function cleanClone<T extends HTMLElement>(source: T, deep = true): T {
  const clone = source.cloneNode(deep) as T;
  for (const node of [clone, ...Array.from(clone.querySelectorAll<HTMLElement>('*'))]) {
    for (const attr of Array.from(node.attributes)) {
      if (/^(id|on.*|data-.*|problemid|problemindex|problemcode|contestid|favoriteid|favouriteid)$/i.test(attr.name)) node.removeAttribute(attr.name);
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

function fillTags(cell: HTMLTableCellElement, tags: string[], title: HTMLAnchorElement | undefined) {
  const links = tagLinks(cell);
  const old = links[0];
  const oldParent = old?.parentElement;
  const tagBox = oldParent && oldParent !== cell && (!title || !oldParent.contains(title)) ? oldParent : undefined;
  links.forEach(a => a.remove());
  if (tagBox) tagBox.replaceChildren();
  if (!tags.length) { tagBox?.remove(); return; }
  const box = tagBox ?? cell.ownerDocument.createElement('div');
  if (!tagBox) {
    box.className = 'notice small';
    cell.append(box);
  }
  tags.forEach((tag, i) => {
    if (i) box.append(', ');
    const a = old ? cleanClone(old, false) : cell.ownerDocument.createElement('a');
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
  if (url.pathname !== '/problemset/submit' || url.origin !== a.ownerDocument.location?.origin) return null;
  // Reuse observed URL formats, but do not carry over any old problem-specific parameters.
  const query = new URLSearchParams();
  if (url.searchParams.has('problemCode')) query.set('problemCode', `${p.contestId}${p.index}`);
  else if (url.searchParams.has('contestId') && url.searchParams.has('problemIndex')) {
    query.set('contestId', String(p.contestId));
    query.set('problemIndex', p.index);
  } else return null;
  url.search = query.toString();
  const link = cleanClone(a);
  link.setAttribute('href', url.pathname + url.search);
  link.removeAttribute('title');
  link.setAttribute('aria-label', 'Submit solution');
  return link;
}

/*
 * Build off-page matches from the actual native row's DOM and styles. The
 * original page's rows are never cloned when they can be reused directly.
 * Favourite widgets have problem-specific state/handlers, so do not copy them.
 */
export function makeArchiveRow(table: HTMLTableElement, template: HTMLTableRowElement, p: ArchiveProblem, hideTags: boolean, status: PersonalStatus = 'untouched'): HTMLTableRowElement {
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
      if (i !== idCol) fillTags(cell, hideTags ? [] : p.tags, a);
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
      const submits = Array.from(source.querySelectorAll<HTMLAnchorElement>('a[href]')).map(a => nativeSubmitLink(a, p)).filter((a): a is HTMLAnchorElement => !!a);
      cell.replaceChildren(...submits);
    }
  });
  return row;
}
