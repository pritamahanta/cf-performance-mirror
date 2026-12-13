import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { FriendColumnHeader } from '../src/components/friends/shared';
import { FriendSubmissionListRow } from '../src/components/friends/FriendSubmissionsPanel';
import { summarizeFriend } from '../src/domain/friendSubmissions';

test('Friends submissions uses Subs, User and Rating cells with the status strip in User', async () => {
  const { window } = new JSDOM('<table class="rtable"><tbody></tbody></table>', { url: 'https://codeforces.com' });
  const old = new Map<string, PropertyDescriptor | undefined>();
  const globals = { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true };
  for (const [key, value] of Object.entries(globals)) {
    old.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const root = createRoot(window.document.querySelector('tbody')!);
  let opened: HTMLButtonElement | undefined;
  try {
    const solved = summarizeFriend([
      { id: 1, index: 'A', createdAt: 1, verdict: 'OK' },
      { id: 2, index: 'A', createdAt: 2, verdict: 'WRONG_ANSWER' },
    ], 'A')!;
    const unsolved = summarizeFriend([
      { id: 3, index: 'A', createdAt: 3, verdict: 'WRONG_ANSWER' },
    ], 'A')!;
    await act(async () => root.render([
      createElement(FriendSubmissionListRow, { key: 'a', row: { handle: 'winner', summary: solved, isSelf: true, rating: 1600 }, dark: true, expanded: false, onOpen: anchor => { opened = anchor; } }),
      createElement(FriendSubmissionListRow, { key: 'b', row: { handle: 'trying', summary: unsolved }, dark: false, expanded: true, onOpen: anchor => { opened = anchor; } }),
    ]));
    const rows = Array.from(window.document.querySelectorAll('tr'));
    assert.equal(rows.length, 2);
    for (const [i, row] of rows.entries()) {
      assert.equal(row.cells.length, 3, 'no separate indicator column');
      assert.equal(row.cells[0].querySelector('[role="img"]'), null);
      assert.equal(row.cells[2].querySelector('[role="img"]'), null);
      const strip = row.cells[1].querySelector<HTMLElement>('.cfpm-fsubs-status-strip')!;
      assert.equal(strip.getAttribute('aria-label'), i === 0 ? 'Solved' : 'Not solved');
      assert.ok(strip.classList.contains(i === 0 ? 'solved' : 'unsolved'));
      assert.equal(strip, row.cells[1].firstElementChild);
      assert.ok(row.cells[1].classList.contains('cfpm-fsubs-status-cell'));
    }
    assert.match(rows[0].cells[1].textContent!, /winner\(self\)/);
    assert.ok(rows[0].cells[0].classList.contains('dark'));
    assert.ok(rows[0].cells[1].classList.contains('dark'));
    assert.ok(rows[0].cells[2].classList.contains('dark'));
    assert.equal(rows[0].cells[2].textContent, '1600');
    assert.equal(rows[1].cells[2].textContent, '—');
    assert.equal(rows[0].cells[0].textContent, '2');
    const count = rows[0].querySelector<HTMLButtonElement>('button')!;
    assert.equal(count.textContent, '2');
    await act(async () => count.click());
    assert.equal(opened, count, 'clickable submission count still anchors the popup');
    assert.equal(rows[1].querySelector('button')?.getAttribute('aria-expanded'), 'true');
  } finally {
    await act(async () => root.unmount());
    window.close();
    for (const [key, value] of old) {
      if (value) Object.defineProperty(globalThis, key, value);
      else Reflect.deleteProperty(globalThis, key);
    }
  }
});


test('compact sidebar headers use distinct accessible icons with equal widths', () => {
  for (const [kind, label, shape] of [
    ['submissions', 'Number of submissions', 'path'],
    ['status', 'Online status', 'circle'],
  ] as const) {
    const markup = renderToStaticMarkup(createElement(FriendColumnHeader, { kind }));
    const { window } = new JSDOM(`<table><tr>${markup}</tr></table>`);
    try {
      const header = window.document.querySelector('th')!;
      assert.equal(header.getAttribute('aria-label'), label);
      assert.equal(header.title, label);
      assert.equal(header.scope, 'col');
      assert.equal(header.style.width, '2.25em');
      assert.equal(header.querySelector('svg')?.getAttribute('aria-hidden'), 'true');
      assert.ok(header.querySelector(`svg ${shape}`));
      assert.equal(header.textContent, '');
    } finally { window.close(); }
  }
});
