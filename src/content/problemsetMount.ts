import { problemKey } from '../domain/problemset';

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

export function mountProblemsetHost(table: HTMLTableElement, doc = document): HTMLElement | null {
  if (doc.getElementById('cfpm-problemset')) return null;
  const host = doc.createElement('div');
  host.id = 'cfpm-problemset';
  const sidebar = doc.getElementById('sidebar');
  if (sidebar) sidebar.prepend(host);
  else (table.closest('.datatable') ?? table).before(host);
  return host;
}
