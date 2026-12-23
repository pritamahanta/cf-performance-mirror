import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountProblemClockHost } from '../src/content/mount.ts';

test('clock stays outside Codeforces statement comparison, including on narrow layouts', () => {
  const { window } = new JSDOM(`
    <div class="problemindexholder" problemindex="A" data-uuid="ps_test">
      <div class="diff-notifier"><a class="view-changes">View the changes.</a></div>
      <div class="ttypography">
        <div class="problem-statement">
          <div class="header"><div class="title">A. Test</div></div>
          <p>Native problem statement.</p>
        </div>
      </div>
    </div>
  `);
  const doc = window.document;
  const originalDocument = globalThis.document;
  const originalObserver = globalThis.ResizeObserver;
  let reposition: () => void = () => {};
  globalThis.document = doc;
  globalThis.ResizeObserver = class {
    constructor(callback: () => void) { reposition = callback; }
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  try {
    const native = doc.querySelector('.ttypography')!;
    const originalMarkup = native.outerHTML;
    const originalText = native.textContent;
    const host = mountProblemClockHost()!;
    host.innerHTML = '<section>00:25:00 <button>Set</button></section>';
    assert.equal(native.contains(host), false);
    assert.equal(host.parentElement?.nextElementSibling, native);
    assert.equal(native.outerHTML, originalMarkup);
    assert.equal(native.textContent, originalText);

    // jsdom does not perform layout, so supply deterministic rectangles.
    const anchor = host.parentElement!;
    const header = native.querySelector('.header')!;
    const row = native.querySelector('.title')!;
    const rect = (x: number, y: number, w: number, h: number) =>
      new window.DOMRect(x, y, w, h);
    const headerTop = () => 120 + (parseFloat(anchor.style.height) || 0);
    let textWidth = 60;
    let toolbarWidth = 120;
    let toolbarHeight = 24;
    anchor.getBoundingClientRect = () => rect(20, 100, 500, parseFloat(anchor.style.height) || 0);
    header.getBoundingClientRect = () => rect(30, headerTop(), 480, 30);
    row.getBoundingClientRect = () => rect(30, headerTop(), 480, 30);
    host.getBoundingClientRect = () => rect(390, 123, toolbarWidth, toolbarHeight);
    window.Range.prototype.getClientRects = () => [rect(230, headerTop(), textWidth, 30)] as unknown as DOMRectList;

    reposition();
    assert.equal(anchor.style.height, '0px');
    assert.equal(host.style.top, '23px');
    assert.equal(host.style.insetInlineEnd, '10px');

    textWidth = 250;
    reposition();
    assert.equal(anchor.style.height, '32px');
    assert.equal(host.style.top, '0px');
    assert.equal(native.outerHTML, originalMarkup);

    textWidth = 60;
    reposition();
    assert.equal(anchor.style.height, '0px');
    assert.equal(host.style.top, '23px');

    textWidth = 250;
    reposition();
    assert.equal(anchor.style.height, '32px');
    // A collapsed clock fits where the expanded toolbar needed a separate row.
    textWidth = 230;
    toolbarWidth = 26;
    reposition();
    assert.equal(anchor.style.height, '0px');
    assert.equal(host.style.top, '23px');
    toolbarWidth = 120;
    reposition();
    assert.equal(anchor.style.height, '32px');
    toolbarWidth = toolbarHeight = 0;
    reposition();
    assert.equal(anchor.style.height, '0px');
    assert.equal(native.textContent, originalText);
  } finally {
    globalThis.document = originalDocument;
    globalThis.ResizeObserver = originalObserver;
    window.close();
  }
});
