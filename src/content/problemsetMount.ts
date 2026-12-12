import { problemKey, type ArchiveProblem } from '../domain/problemset';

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

/* Mount inside the existing filter box, not a second roundbox. */
export function mountProblemsetHost(table: HTMLTableElement, doc = document): HTMLElement | null {
  if (doc.getElementById('cfpm-problemset')) return null;
  const sidebar = doc.getElementById('sidebar');
  const boxes = Array.from(sidebar?.querySelectorAll<HTMLElement>('.roundbox') ?? []);
  const box = boxes.find(b => /filter problems|problem filter|фильтр задач|фильтр по задачам/i.test(b.querySelector('.caption')?.textContent ?? ''))
    ?? boxes.find(b => b.querySelector('form[action*="problemset"], select[name*="tag" i], input[name*="tag" i], #tags'));
  if (!box) return null;
  const host = doc.createElement('div');
  host.id = 'cfpm-problemset';
  box.append(host);
  return host;
}

function makeLink(doc: Document, href: string, label: string): HTMLAnchorElement {
  const a = doc.createElement('a'); a.href = href; a.textContent = label; return a;
}

/*
 * Only rows absent from Codeforces' current page are constructed. Preserve
 * the table, header, native row nodes and their original event handlers.
 * Do not clone interactive star/submit widgets with incorrect problem IDs.
 */
export function makeArchiveRow(table: HTMLTableElement, template: HTMLTableRowElement, p: ArchiveProblem, hideTags: boolean): HTMLTableRowElement {
  const doc = table.ownerDocument;
  const row = doc.createElement('tr');
  const href = `/problemset/problem/${p.contestId}/${p.index}`;
  const templateCells = Array.from(template.cells).filter(c => !c.classList.contains('cfpm-ps-native-cell'));
  const idCol = Math.max(0, templateCells.findIndex(c => c.classList.contains('id')));
  const nameCol = templateCells.findIndex((c,i) => i !== idCol && c.querySelector('a[href*="/problemset/problem/"]'));
  const ratingCol = templateCells.findIndex(c => c.querySelector('.ProblemRating') || c.classList.contains('rating'));
  const solvedCol = templateCells.findIndex(c => c.querySelector('a[href*="/problemset/status/"]') || c.classList.contains('solved'));
  templateCells.forEach((templateCell, i) => {
    const cell = row.insertCell();
    cell.className = templateCell.className;
    cell.classList.remove('accepted-problem', 'rejected-problem', 'unsolved-problem');
    if (i === idCol) cell.append(makeLink(doc,href,`${p.contestId}${p.index}`));
    else if (i === (nameCol < 0 ? 1 : nameCol)) {
      cell.append(makeLink(doc, href, p.name));
      if (!hideTags && p.tags.length) {
        const tags = doc.createElement('div'); tags.className = 'cfpm-ps-tags'; tags.textContent = p.tags.join(', '); cell.append(tags);
      }
    } else if (i === (ratingCol < 0 ? templateCells.length - 2 : ratingCol)) {
      const rating = doc.createElement('span'); rating.className = 'ProblemRating'; rating.textContent = p.rating?.toString() ?? '—'; cell.append(rating);
    } else if (i === (solvedCol < 0 ? templateCells.length - 1 : solvedCol)) {
      cell.append(makeLink(doc, `/problemset/status/${p.contestId}/problem/${p.index}`, p.solvedCount?.toString() ?? '—'));
    } else {
      // The real problem page has Codeforces' own submit and favourite actions.
      cell.append(makeLink(doc, href, 'Open'));
    }
  });
  return row;
}
