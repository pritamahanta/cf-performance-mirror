import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { mountProblemTitleMask } from '../src/content/problemTitleMask';
import { readContestProblemInfo } from '../src/domain/contestProblemInfo';
import { DEFAULT_PERSONAL_FILTERS, problemsetPreferencesKey } from '../src/services/problemsetPreferences';
import { createToggleableMount } from '../src/content/toggleableMount';

function fixture(path = '/problemset/problem/2303/C', text = 'C. One-Step Shuffle') {
  const dom = new JSDOM(`<style>.problem-statement > .header > .title { font-size: 24px; line-height: 32px; text-align:center; }</style>
    <div class="ttypography"><div class="problem-statement"><div class="header"><div class="title"></div><div class="time-limit">time limit per test: 2 seconds</div></div><p>Statement unchanged.</p></div></div>`,
    { url: 'https://codeforces.com' + path, pretendToBeVisual: true });
  const w = dom.window;
  const doc = w.document;
  const title = doc.querySelector<HTMLElement>('.title')!;
  title.textContent = text;
  let enabled = true;
  let hidePositions = true;
  const read = () => ({ enabled, filters: { ...DEFAULT_PERSONAL_FILTERS, hidePositions } });
  const mask = () => doc.querySelector<HTMLStyleElement>('#cfpm-problem-title-mask');
  const statement = doc.querySelector('.ttypography')!;
  return { w, doc, title, read, statement, mask, enable(value: boolean) { enabled = value; },
    hide(value: boolean) { hidePositions = value; }, close() { w.close(); } };
}

test('regular problem title is visually masked without changing statement markup or breaking title readers', () => {
  for (const path of ['/problemset/problem/2303/C', '/contest/2303/problem/C']) {
    const f = fixture(path);
    const before = f.statement.innerHTML;
    const toggle = createToggleableMount(() => mountProblemTitleMask(f.doc, 'Example', f.read));
    try {
      toggle(true);
      assert.ok(f.mask());
      assert.equal(f.w.getComputedStyle(f.title).fontSize, '0px');
      assert.match(f.mask()!.textContent!, /content: "One-Step Shuffle" !important/);
      assert.match(f.mask()!.textContent!, /font-size: 24px !important/);
      assert.match(f.mask()!.textContent!, /line-height: 32px !important/);
      assert.equal(f.statement.innerHTML, before);
      assert.equal(f.title.textContent, 'C. One-Step Shuffle');
      assert.equal(readContestProblemInfo(f.doc, { contestId: 2303, index: 'C' }).problemName, 'One-Step Shuffle');
      toggle(false);
      assert.equal(f.mask(), null);
      assert.equal(f.w.getComputedStyle(f.title).fontSize, '24px');
      assert.equal(f.statement.innerHTML, before);
      toggle(true);
      assert.ok(f.mask());
    } finally { toggle(false); f.close(); }
  }
});

test('title mask respects account preferences, back navigation, and updated title text', async () => {
  const f = fixture('/contest/2303/problem/D1', 'D1. Monkey on Trees (Easy Version)');
  const stop = mountProblemTitleMask(f.doc, 'Example', f.read)!;
  const storage = (key: string) => f.w.dispatchEvent(new f.w.StorageEvent('storage', { key }));
  try {
    assert.match(f.mask()!.textContent!, /content: "Monkey on Trees \(Easy Version\)"/);
    f.hide(false);
    storage(problemsetPreferencesKey('other'));
    assert.ok(f.mask());
    storage(problemsetPreferencesKey('example'));
    assert.equal(f.mask(), null);
    f.hide(true);
    f.w.dispatchEvent(new f.w.PageTransitionEvent('pageshow', { persisted: true }));
    assert.ok(f.mask());
    // Quotes and backslashes must be escaped as CSS, not interpreted as rules.
    f.title.textContent = 'D1. New "quoted" \\ name';
    const markup = f.statement.innerHTML;
    await setImmediate();
    assert.match(f.mask()!.textContent!, /content: "New \\22 quoted\\22  \\5c  name"/);
    assert.equal(f.statement.innerHTML, markup);
    f.title.textContent = 'D2. Unrelated title';
    await setImmediate();
    assert.equal(f.mask(), null);
    f.title.textContent = 'D1. Restored';
    await setImmediate();
    assert.ok(f.mask());
    f.enable(false);
    storage(problemsetPreferencesKey('example'));
    assert.equal(f.mask(), null);
    stop();
    f.enable(true);
    storage(problemsetPreferencesKey('example'));
    assert.equal(f.mask(), null);
  } finally { stop(); f.close(); }
});

test('no position mask for logged-out, unrelated, mismatched or unsupported headings', () => {
  for (const [path, text, handle] of [
    ['/problemset', 'C. Problem', 'Example'],
    ['/gym/123456/problem/C', 'C. Problem', 'Example'],
    ['/problemset/problem/2303/C', 'C. Problem', null],
    ['/problemset/problem/2303/C', 'B. Problem', 'Example'],
    ['/problemset/problem/2303/C', 'No prefix', 'Example'],
  ] as const) {
    const f = fixture(path, text);
    const before = f.statement.innerHTML;
    const stop = mountProblemTitleMask(f.doc, handle, f.read);
    try {
      assert.equal(f.mask(), null);
      assert.equal(f.statement.innerHTML, before);
    } finally { stop?.(); f.close(); }
  }
});
