import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountProblemsetPositionMask } from '../src/content/problemsetMount';

test('position mask keeps contest numbers, original links and full IDs across row changes', async () => {
  const { window: w } = new JSDOM(`<table class="problems"><tbody>
    <tr><th>#</th><th>Name</th></tr>
    <tr><td class="id dark left"><a href="/problemset/problem/2305/H"> 2305H </a></td><td><a href="/problemset/problem/2305/H">2305H</a></td></tr>
    <tr><td class="id"><a href="/problemset/problem/2305/G2"><b>2305G</b><i>2</i></a></td></tr>
    <tr><td><a href="/contest/2303/problem/D1">2303D1</a></td></tr>
    <tr><td class="id"><a href="/problemset/problem/2305/H">2305G</a></td></tr>
    <tr><td class="id"><a href="https://example.org/problemset/problem/2305/H">2305H</a></td></tr>
    <tr><td colspan="2"><a href="/problemset/problem/2305/H">2305H</a></td></tr>
  </tbody></table>`, { url: 'https://codeforces.com/problemset' });
  const table = w.document.querySelector('table')!;
  const row = table.rows[1];
  const link = row.cells[0].querySelector('a')!;
  const html = link.innerHTML;
  const split = table.rows[2].querySelector('a')!;
  const splitHtml = split.innerHTML;
  const selector = '.cfpm-ps-position-suffix';
  function verify(a: HTMLAnchorElement, full: string, number: string) {
    assert.equal(a.textContent?.trim(), full);
    assert.equal(w.getComputedStyle(a).visibility, 'visible');
    const spans = Array.from(a.querySelectorAll<HTMLElement>(selector));
    assert.ok(spans.length);
    for (const span of spans) assert.equal(w.getComputedStyle(span).display, 'none');
    const clone = a.cloneNode(true) as HTMLAnchorElement;
    for (const span of clone.querySelectorAll(selector)) span.remove();
    assert.equal(clone.textContent?.trim(), number);
  }
  let clicks = 0;
  link.addEventListener('click', e => { e.preventDefault(); clicks++; });
  const cleanup = mountProblemsetPositionMask(table);
  try {
    verify(link, '2305H', '2305');
    verify(split, '2305G2', '2305');
    verify(table.rows[3].querySelector('a')!, '2303D1', '2303');
    assert.equal(row.querySelector('a'), link);
    assert.equal(link.getAttribute('href'), '/problemset/problem/2305/H');
    link.click();
    assert.equal(clicks, 1);
    assert.equal(row.cells[1].querySelector(selector), null);
    for (const i of [4, 5, 6]) assert.equal(table.rows[i].querySelector(selector), null);
    const newRow = row.cloneNode(true) as HTMLTableRowElement;
    row.remove();
    table.tBodies[0].append(newRow);
    await new Promise<void>(resolve => setImmediate(resolve));
    assert.equal(link.innerHTML, html);
    const newLink = newRow.querySelector('a')!;
    verify(newLink, '2305H', '2305');
    newLink.href = '/problemset/problem/2305/G1';
    newLink.textContent = '2305G1';
    await new Promise<void>(resolve => setImmediate(resolve));
    verify(newLink, '2305G1', '2305');
    cleanup();
    assert.equal(table.querySelector(selector), null);
    assert.equal(split.innerHTML, splitHtml);
    assert.equal(newLink.textContent, '2305G1');
    assert.equal(table.classList.contains('cfpm-ps-hide-positions'), false);
    assert.equal(w.document.getElementById('cfpm-problemset-position-mask'), null);
  } finally {
    cleanup();
    w.close();
  }
});
