import { parseProblemPage } from '../domain/friendSubmissions';
import { problemsetPreferencesKey, readProblemsetPreferences } from '../services/problemsetPreferences';

const TITLE = '.problem-statement > .header > .title';
const STYLE_ID = 'cfpm-problem-title-mask';

/** Escape a CSS string, not an HTML string. Titles may contain quotes or slashes. */
function cssString(text: string): string {
  return '"' + text.replace(/[\u0000-\u001f\u007f"\\]/g, character =>
    '\\' + character.codePointAt(0)!.toString(16) + ' ') + '"';
}

/**
 * Only mask a prefix that matches the actual regular-contest problem URL.
 * No text, attributes or children in .ttypography are changed: Codeforces
 * checks its statement markup for changes, and other widgets read the title.
 */
export function mountProblemTitleMask(
  doc: Document,
  handle: string | null,
  readPreferences = readProblemsetPreferences,
): (() => void) | undefined {
  const problem = parseProblemPage(doc.location?.pathname ?? '');
  const view = doc.defaultView;
  const headings = doc.querySelectorAll<HTMLElement>(TITLE);
  if (!problem || !handle || !view || headings.length !== 1) return;
  const header = headings[0].parentElement!;
  const style = doc.createElement('style');
  style.id = STYLE_ID;

  function sync() {
    // Measure native typography, not our own zero-size rule. Both operations
    // are synchronous, so this doesn't reveal the prefix between paints.
    style.remove();
    const preferences = readPreferences(handle);
    if (!preferences.enabled || !preferences.filters.hidePositions) return;
    const titles = doc.querySelectorAll<HTMLElement>(TITLE);
    if (titles.length !== 1) return;
    const title = titles[0];
    const text = title.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    const match = /^([a-z][a-z0-9]*)\.\s+(.+)$/i.exec(text);
    if (!match || match[1].toUpperCase() !== problem!.index) return;

    const native = view!.getComputedStyle(title);
    const fontSize = native.fontSize;
    const lineHeight = native.lineHeight || 'normal';
    // Computed font sizes are absolute pixels in real browsers. Fail open
    // for an unfamiliar/incomplete stylesheet rather than hiding the name.
    if (!/^\d+(?:\.\d+)?px$/.test(fontSize) || parseFloat(fontSize) <= 0 ||
        !/^(?:normal|\d+(?:\.\d+)?px)$/.test(lineHeight)) return;

    // Generated content is visually centered and wraps like the native
    // title. The original DOM text remains available to Codeforces and
    // other widgets.
    style.textContent = `
      ${TITLE}, ${TITLE} * {
        font-size: 0 !important;
        line-height: 0 !important;
        letter-spacing: 0 !important;
        word-spacing: 0 !important;
      }
      ${TITLE}::after {
        content: ${cssString(match[2])} !important;
        display: inline !important;
        font-size: ${fontSize} !important;
        line-height: ${lineHeight} !important;
      }`;
    doc.head.append(style);
  }

  const key = problemsetPreferencesKey(handle);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === key) sync();
  };
  // Title/translation updates and back-forward-cache restores can occur
  // without a full content-script reload.
  const observer = new view.MutationObserver(sync);
  observer.observe(header, { childList: true, characterData: true, subtree: true });
  view.addEventListener('storage', onStorage);
  view.addEventListener('pageshow', sync);
  view.addEventListener('resize', sync);
  sync();

  return () => {
    observer.disconnect();
    view.removeEventListener('storage', onStorage);
    view.removeEventListener('pageshow', sync);
    view.removeEventListener('resize', sync);
    style.remove();
  };
}
