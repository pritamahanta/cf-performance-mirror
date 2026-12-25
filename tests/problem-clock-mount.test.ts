import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { mountProblemClockHost } from '../src/content/mount.ts';

test('clock has its own in-flow row outside native problem text and notices', () => {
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
  globalThis.document = doc;
  try {
    const style = doc.createElement('style');
    style.textContent = readFileSync(new URL('../src/styles/performance-mirror.css', import.meta.url), 'utf8');
    doc.head.append(style);
    // Simulate an older extension injecting its overlay rules after ours.
    const legacyStyle = doc.createElement('style');
    legacyStyle.textContent = '.cfpm-clock-anchor { position: relative; height: 0; } #cfpm-problem-clock { position: absolute; top: 0; inset-inline-end: 0; width: max-content; }';
    doc.head.append(legacyStyle);
    const native = doc.querySelector('.ttypography')!;
    const originalMarkup = native.outerHTML;
    const originalText = native.textContent;
    const notice = doc.querySelector('.diff-notifier')!;
    const host = mountProblemClockHost()!;
    const anchor = host.parentElement!;
    assert.equal(mountProblemClockHost(), host);
    assert.equal(native.contains(host), false);
    assert.equal(anchor.nextElementSibling, native);
    assert.equal(anchor.previousElementSibling, notice);
    assert.equal(native.outerHTML, originalMarkup);
    assert.equal(native.textContent, originalText);
    assert.equal(window.getComputedStyle(host).display, 'none');

    host.innerHTML = '<section>00:25:00 <button>Set</button></section>';
    assert.equal(window.getComputedStyle(anchor).display, 'flex');
    assert.equal(window.getComputedStyle(anchor).justifyContent, 'flex-end');
    assert.equal(window.getComputedStyle(host).position, 'relative');
    assert.notEqual(window.getComputedStyle(host).display, 'none');

    // Native content can change after the timer mounts; no overlay coordinates
    // or measurements are needed, even on a narrow problem column.
    const holder = doc.querySelector<HTMLElement>('.problemindexholder')!;
    holder.style.width = '200px';
    native.querySelector('.title')!.textContent = 'A. ' + 'Very long title '.repeat(20);
    notice.textContent = 'Statement changed. '.repeat(20);
    const newNotice = doc.createElement('div');
    newNotice.textContent = 'Another notice';
    native.before(newNotice);
    assert.equal(anchor.nextElementSibling, newNotice);
    assert.equal(native.contains(host), false);
    assert.equal(window.getComputedStyle(host).position, 'relative');
    assert.equal(host.style.inset, 'auto');
    assert.equal(host.style.insetInlineEnd, 'auto');
    assert.equal(anchor.style.height, 'auto');

    host.replaceChildren();
    assert.equal(window.getComputedStyle(host).display, 'none');
  } finally {
    globalThis.document = originalDocument;
    window.close();
  }
});

test('clock aligns with secondary navigation and reserves expanded width before using the row', () => {
  const { window } = new JSDOM(`
    <div class="second-level-menu" style="position:static">
      <ul class="second-level-menu-list"><li><a href="/contest/123">Problems</a></li><li><a href="/contest/123/submit">Submit</a></li></ul>
    </div>
    <div class="problemindexholder">
      <div class="ttypography"><div class="problem-statement"><div class="header"><div class="title">A. Test</div></div></div></div>
    </div>
  `);
  const doc = window.document;
  const originalDocument = globalThis.document;
  const originalObserver = globalThis.ResizeObserver;
  let reposition = () => {};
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
    const host = mountProblemClockHost()!;
    const anchor = host.parentElement!;
    const menu = doc.querySelector<HTMLElement>('.second-level-menu')!;
    const holder = doc.querySelector('.problemindexholder')!;
    host.innerHTML = '<section class="cfpm-clock"><button>Toggle</button><div class="cfpm-clock-reveal"><div class="cfpm-clock-controls">Clock</div></div></section>';
    const clock = host.querySelector('.cfpm-clock')!;
    const controls = host.querySelector('.cfpm-clock-controls')!;
    const reveal = host.querySelector('.cfpm-clock-reveal')!;
    const rect = (x: number, y: number, w: number, h: number) => new window.DOMRect(x, y, w, h);
    let nativeLinkRight = 190;
    let revealWidth = 134;
    const fallbackHeight = () => anchor.style.display === 'none' ? 0 : 34;
    menu.getBoundingClientRect = () => rect(10, 100, 900, 26);
    holder.getBoundingClientRect = () => rect(10, 140, 700, 400);
    native.getBoundingClientRect = () => rect(10, 145 + fallbackHeight(), 700, 400);
    anchor.getBoundingClientRect = () => rect(10, 145, 700, fallbackHeight());
    clock.getBoundingClientRect = () => rect(0, 0, 30 + revealWidth, 26);
    controls.getBoundingClientRect = () => rect(0, 0, 134, 20);
    reveal.getBoundingClientRect = () => rect(0, 0, revealWidth, 20);
    Array.from(menu.querySelectorAll('li, a')).forEach(el => {
      el.getBoundingClientRect = () => rect(10, 103, nativeLinkRight - 10, 20);
    });
    window.Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

    reposition();
    assert.equal(host.parentElement, menu);
    assert.equal(host.dataset.placement, 'menu');
    assert.equal(anchor.style.display, 'none');
    assert.equal(host.style.position, 'absolute');
    assert.equal(host.style.left, '700px');
    assert.equal(host.style.top, '13px');
    assert.equal(native.outerHTML, originalMarkup);

    nativeLinkRight = 600;
    reposition();
    assert.equal(host.parentElement, menu);
    assert.equal(host.style.left, '900px'); // Use the entire menu before adding a row.

    nativeLinkRight = 850;
    reposition();
    assert.equal(host.parentElement, anchor);
    assert.equal(host.dataset.placement, 'fallback');
    assert.equal(anchor.style.display, 'flex');

    // A collapsed icon alone would fit, but reopening would collide.
    revealWidth = 0;
    reposition();
    assert.equal(host.parentElement, anchor);
    assert.equal(host.querySelector('.cfpm-clock'), clock);

    nativeLinkRight = 190;
    reposition();
    assert.equal(host.parentElement, menu);
    assert.equal(host.querySelector('.cfpm-clock'), clock);
    assert.equal(native.outerHTML, originalMarkup);
  } finally {
    globalThis.document = originalDocument;
    globalThis.ResizeObserver = originalObserver;
    window.close();
  }
});

test('clock uses free space beyond the absolutely positioned shrink-wrapped Codeforces menu', () => {
  const { window } = new JSDOM(`
    <div class="second-level-menu" style="position:absolute;overflow:visible">
      <ul class="second-level-menu-list" style="overflow:hidden">
        <li class="backLava"></li><li><a href="/contest/123">Problems</a></li>
        <li><a href="/contest/123/submit">Submit</a></li><li><a href="/contest/123/status">Status</a></li>
        <li><a href="/contest/123/standings">Standings</a></li><li><a href="/contest/123/customtest">Custom test</a></li>
      </ul>
    </div>
    <div class="problemindexholder"><button id="native-extra">Extra native action</button>
      <div class="ttypography"><div class="problem-statement"><div class="header"><div class="title">A. Test</div></div></div></div>
    </div>
  `);
  const doc = window.document;
  const originalDocument = globalThis.document;
  const originalObserver = globalThis.ResizeObserver;
  let reposition = () => {};
  globalThis.document = doc;
  globalThis.ResizeObserver = class {
    constructor(callback: () => void) { reposition = callback; }
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  try {
    const host = mountProblemClockHost()!;
    const anchor = host.parentElement!;
    const menu = doc.querySelector<HTMLElement>('.second-level-menu')!;
    const holder = doc.querySelector('.problemindexholder')!;
    const native = doc.querySelector('.ttypography')!;
    const extra = doc.getElementById('native-extra')!;
    host.innerHTML = '<section class="cfpm-clock"><button>Toggle</button><div class="cfpm-clock-reveal"><div class="cfpm-clock-controls">Clock</div></div></section>';
    const clock = host.querySelector('.cfpm-clock')!;
    const rect = (x: number, y: number, w: number, h: number) => new window.DOMRect(x, y, w, h);
    let extraVisible = false;
    let revealWidth = 134;
    const fallbackHeight = () => anchor.style.display === 'none' ? 0 : 34;
    // Real dimensions supplied from the user's Codeforces DevTools.
    menu.getBoundingClientRect = () => rect(15, 145.5, 304.328125, 32);
    holder.getBoundingClientRect = () => rect(15, 130, 605, 1600);
    native.getBoundingClientRect = () => rect(22, 171.5 + fallbackHeight(), 598, 1464);
    anchor.getBoundingClientRect = () => rect(22, 171.5, 598, fallbackHeight());
    clock.getBoundingClientRect = () => rect(0, 0, 30 + revealWidth, 26);
    host.querySelector('.cfpm-clock-controls')!.getBoundingClientRect = () => rect(0, 0, 134, 20);
    host.querySelector('.cfpm-clock-reveal')!.getBoundingClientRect = () => rect(0, 0, revealWidth, 20);
    extra.getBoundingClientRect = () => extraVisible ? rect(480, 145.5, 80, 20) : rect(0, 0, 0, 0);
    const itemRects = [[15, 63], [15, 63.453125], [78.453125, 49.84375],
      [128.296875, 48.53125], [176.828125, 65.71875], [242.546875, 76.78125]];
    Array.from(menu.querySelectorAll('li')).forEach((el, i) => {
      const [x, width] = itemRects[i];
      el.getBoundingClientRect = () => rect(x, 145.5, width, 20);
      const link = el.querySelector('a');
      if (link) link.getBoundingClientRect = el.getBoundingClientRect;
    });
    window.Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

    reposition();
    assert.equal(host.parentElement, menu);
    assert.equal(host.dataset.placement, 'menu');
    assert.equal(host.style.left, '605px'); // right edge = 15 + 605 = 620
    assert.equal(host.style.top, '10px'); // center = 145.5 + 10 = 155.5
    assert.equal(anchor.style.display, 'none');
    assert.equal(native.getBoundingClientRect().top, 171.5);

    extraVisible = true;
    reposition();
    assert.equal(host.parentElement, anchor);
    revealWidth = 0;
    reposition();
    assert.equal(host.parentElement, anchor); // Reserve the expanded width.
    extraVisible = false;
    reposition();
    assert.equal(host.parentElement, menu);
    assert.equal(host.querySelector('.cfpm-clock'), clock);
  } finally {
    globalThis.document = originalDocument;
    globalThis.ResizeObserver = originalObserver;
    window.close();
  }
});
