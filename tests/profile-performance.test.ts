import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { mountPerformanceMenuItem } from '../src/content/mount.ts';
import { loadPerformanceView, savePerformanceView } from '../src/services/storage.ts';

test('mounting Performance removes an older card even if the menu item already exists', () => {
  const { window } = new JSDOM('<div id="pageContent"><div id="cfpm-compact"></div><div class="userbox"></div></div>');
  try {
    const doc = window.document;
    const item = mountPerformanceMenuItem('Example', doc);
    assert.ok(item);
    assert.equal(doc.getElementById('cfpm-compact'), null);
    const oldCard = doc.createElement('div');
    oldCard.id = 'cfpm-compact';
    doc.getElementById('pageContent')?.append(oldCard);
    assert.equal(mountPerformanceMenuItem('Example', doc), null);
    assert.equal(doc.getElementById('cfpm-compact'), null);
    assert.equal(doc.getElementById('cfpm-performance-menu'), item);
    assert.ok(doc.querySelector('.userbox'));
  } finally {
    window.close();
  }
});

test('Performance goes after Contests in the profile menu, independently of the page language', () => {
  const { window } = new JSDOM(`
    <ul class="second-level-menu-list"><li><a href="/contest/123">Other menu</a></li></ul>
    <div class="second-level-menu">
      <ul class="second-level-menu-list">
        <li><a href="/profile/Example">Example</a></li>
        <li><a href="/submissions/Example">Посылки</a></li>
        <li><a href="/contests/with/Example?locale=ru">Соревнования</a></li>
        <li><a href="/streams/Example">Трансляции</a></li>
      </ul>
    </div>`, { url: 'https://codeforces.com/profile/Example' });
  try {
    const item = mountPerformanceMenuItem('Example', window.document);
    assert.equal(item?.tagName, 'LI');
    assert.equal(item?.previousElementSibling?.querySelector('a')?.pathname, '/contests/with/Example');
    assert.equal(item?.nextElementSibling?.querySelector('a')?.pathname, '/streams/Example');
    assert.equal(mountPerformanceMenuItem('Example', window.document), null);
  } finally {
    window.close();
  }
});

test('a profile without a secondary menu gets one compact entry and remembers its last tab', () => {
  const { window } = new JSDOM('<div id="pageContent"></div>', { url: 'https://codeforces.com/profile/Example' });
  try {
    const item = mountPerformanceMenuItem('Example', window.document);
    assert.equal(item?.parentElement?.id, 'pageContent');
    assert.equal(item?.className, 'cfpm-performance-menu-fallback');
    assert.equal(loadPerformanceView(window.localStorage), 'timings');
    savePerformanceView('problems', window.localStorage);
    assert.equal(loadPerformanceView(window.localStorage), 'problems');
    savePerformanceView('timings', window.localStorage);
    assert.equal(loadPerformanceView(window.localStorage), 'timings');
  } finally {
    window.close();
  }
});
