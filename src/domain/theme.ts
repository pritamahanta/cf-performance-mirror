export interface Theme {
  isDark: boolean;
  bg: string;
  text: string;
  fontFamily: string;
  border: string;
  borderLight: string;
  borderLighter: string;
  muted: string;
  headingText: string;
  tableHeaderText: string;
  tableCellText: string;
  accentBlue: string;
  mutedStrong: string;
  btnBg: string;
  btnText: string;
  btnBorder: string;
  btnActiveBg: string;
  btnActiveText: string;
  btnActiveBorder: string;
  emptyText: string;
  inputBg: string;
  inputText: string;
  inputBorder: string;
  dropdownBg: string;
  dropdownBorder: string;
  dropdownSection: string;
  problemLink: string;
  solvedBadge: string;
  solvedBadgeText: string;
  waBadge: string;
  waBadgeText: string;
  tleBg: string;
  tleFg: string;
  rteBg: string;
  rteFg: string;
  mleBg: string;
  mleFg: string;
  errBg: string;
  errFg: string;
}

type StyleSample = (selector: string) => CSSStyleDeclaration | undefined;

const BACKGROUND_SURFACES = ['.info', '.roundbox', '#pageContent', '.datatable', 'body', 'html'];

// Computed RGB colours are normally opaque rgb()/rgba(); skip transparent
// overlays so a dark translucent stripe cannot be mistaken for a theme.
function backgroundBrightness(color: string | undefined): number | null {
  if (!color || !/^rgba?\(/i.test(color)) return null;
  const rgb = color.match(/[\d.]+/g)?.map(Number);
  if (!rgb || rgb.length < 3 || (rgb.length > 3 && rgb[3] < .95)) return null;
  return (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000;
}

function detectDarkMode(doc: Document, sample: StyleSample): boolean {
  const hasDarkClass =
    doc.documentElement.classList.contains('dark') ||
    doc.documentElement.classList.contains('dark-mode') ||
    doc.body?.classList.contains('dark') ||
    doc.body?.classList.contains('dark-mode');
  if (hasDarkClass) return true;
  for (const selector of [...BACKGROUND_SURFACES, '.second-level-menu-list']) {
    const brightness = backgroundBrightness(sample(selector)?.backgroundColor);
    if (brightness !== null && brightness < 128) return true;
  }
  return false;
}

function getBackground(sample: StyleSample, isDark: boolean): string {
  // A third-party theme may update native regions at different times.
  // Do not return an old light surface together with dark foreground colours.
  for (const selector of BACKGROUND_SURFACES) {
    const background = sample(selector)?.backgroundColor;
    const brightness = backgroundBrightness(background);
    if (background && brightness !== null && (brightness < 128) === isDark) return background;
  }
  return isDark ? '#1a1a1a' : '#ffffff';
}

function getBorderColor(sample: StyleSample, isDark: boolean): string {
  for (const selector of ['.roundbox', '.info', '.datatable']) {
    const border = sample(selector)?.borderColor;
    if (border && border !== 'rgba(0, 0, 0, 0)' && border !== 'transparent') return border;
  }
  return isDark ? '#444' : '#d4d4d4';
}

function getFontFamily(sample: StyleSample): string {
  for (const selector of ['.roundbox', '.info', '#pageContent', 'body']) {
    const fontFamily = sample(selector)?.fontFamily;
    if (fontFamily) return fontFamily;
  }
  return 'Verdana, Arial, sans-serif';
}

export function createTheme(doc: Document = document): Theme {
  const sampled = new Map<string, CSSStyleDeclaration | undefined>();
  const sample: StyleSample = selector => {
    if (!sampled.has(selector)) {
      const element = doc.querySelector(selector);
      sampled.set(selector, element ? doc.defaultView?.getComputedStyle(element) : undefined);
    }
    return sampled.get(selector);
  };
  const isDark = detectDarkMode(doc, sample);
  const active = isDark
    ? { bg: '#323645', text: '#e8e8e8', border: '#6870a0' }
    : { bg: '#e2e6ef', text: '#1a1a2e', border: '#7a84a8' };

  return {
    isDark,
    bg: getBackground(sample, isDark),
    text: isDark ? '#e8e8e8' : '#000000',
    fontFamily: getFontFamily(sample),
    border: getBorderColor(sample, isDark),
    borderLight: isDark ? '#3a3a3a' : '#e8e8e8',
    borderLighter: isDark ? '#2e2e2e' : '#f2f2f2',
    muted: isDark ? '#999' : '#777',
    mutedStrong: isDark ? '#bbb' : '#555',
    headingText: isDark ? '#ddd' : '#222',
    tableHeaderText: isDark ? '#bbb' : '#666',
    tableCellText: isDark ? '#ccc' : '#555',
    accentBlue: isDark ? '#1652d6' : '#0000cc',
    btnBg: isDark ? '#2e2e2e' : '#f4f4f4',
    btnText: isDark ? '#ccc' : '#444',
    btnBorder: isDark ? '#484848' : '#d0d0d0',
    btnActiveBg: active.bg,
    btnActiveText: active.text,
    btnActiveBorder: active.border,
    emptyText: isDark ? '#666' : '#aaa',
    inputBg: isDark ? '#242424' : '#fff',
    inputText: isDark ? '#ddd' : '#333',
    inputBorder: isDark ? '#484848' : '#d0d0d0',
    dropdownBg: isDark ? '#202020' : '#ffffff',
    dropdownBorder: isDark ? '#383838' : '#e0e0e0',
    dropdownSection: isDark ? '#1a1a1a' : '#f9f9f9',
    problemLink: isDark ? '#7aabff' : '#0000cc',
    solvedBadge: isDark ? '#1a3320' : '#e6f4ea',
    solvedBadgeText: isDark ? '#4caf50' : '#276221',
    waBadge: isDark ? '#331a1a' : '#fdecea',
    waBadgeText: isDark ? '#f48080' : '#b71c1c',
    tleBg: isDark ? '#2a2000' : '#fff8e1',
    tleFg: isDark ? '#ffd54f' : '#b45309',
    rteBg: isDark ? '#1a1a2e' : '#ede7f6',
    rteFg: isDark ? '#9fa8da' : '#4527a0',
    mleBg: isDark ? '#002828' : '#e0f2f1',
    mleFg: isDark ? '#4db6ac' : '#00695c',
    errBg: isDark ? '#2a2a2a' : '#f0f0f0',
    errFg: isDark ? '#999' : '#555',
  };
}
