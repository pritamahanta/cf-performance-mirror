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
