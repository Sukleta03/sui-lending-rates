/**
 * The reader's theme. The night edition (tokens.css) follows the system's light or dark setting
 * unless the masthead's theme button (ThemeToggle.astro) has fixed one: <html data-theme="light|dark">.
 * That choice is the one thing the site keeps in the browser: localStorage[THEME_KEY] is "light" or
 * "dark"; Auto is no key at all. Storage that is blocked or full simply leaves the system's theme.
 */

export const THEME_KEY = 'theme';

export type Theme = 'light' | 'dark';
/** What the button has set: a theme, or Auto (follow the system). */
export type ThemeChoice = Theme | 'auto';

/** The paper of each edition (tokens.css --paper): the colour of the browser's bar, meta theme-color. */
export const THEME_PAPER: Readonly<Record<Theme, string>> = { light: '#eef2f5', dark: '#0c1522' };

/** Design words of the button: its name says the choice in force. */
export const THEME_WORDS = {
  auto: 'Auto',
  dark: 'Dark',
  light: 'Light',
  label: (choice: ThemeChoice) => `Theme: ${THEME_WORDS[choice]}`,
  said: (choice: ThemeChoice) => (choice === 'auto' ? 'Theme follows your system' : `${THEME_WORDS[choice]} theme`),
} as const;

/** A stored value as a theme, or null for anything else (no key, an old or foreign value). */
export function parseTheme(value: unknown): Theme | null {
  return value === 'light' || value === 'dark' ? value : null;
}

/**
 * The button's next choice. From Auto it goes to the theme the system is not showing, so the first
 * press always changes the page; then to the other theme; then back to Auto.
 *   light system: Auto → Dark → Light → Auto;   dark system: Auto → Light → Dark → Auto.
 */
export function nextChoice(choice: ThemeChoice, systemDark: boolean): ThemeChoice {
  const opposite: Theme = systemDark ? 'light' : 'dark';
  if (choice === 'auto') return opposite;
  if (choice === opposite) return systemDark ? 'dark' : 'light';
  return 'auto';
}

/** The choice a document is showing: its <html data-theme>, Auto without one. */
export function choiceOf(root: Element): ThemeChoice {
  return parseTheme(root.getAttribute('data-theme')) ?? 'auto';
}

/** The stored choice; Auto when there is none or storage cannot be read. */
export function readChoice(storage: () => Storage = () => window.localStorage): ThemeChoice {
  try {
    return parseTheme(storage().getItem(THEME_KEY)) ?? 'auto';
  } catch {
    return 'auto';
  }
}

/** Keeps a choice: a theme under THEME_KEY, Auto as no key. Blocked storage keeps nothing (the page still changes). */
export function storeChoice(choice: ThemeChoice, storage: () => Storage = () => window.localStorage): void {
  try {
    if (choice === 'auto') storage().removeItem(THEME_KEY);
    else storage().setItem(THEME_KEY, choice);
  } catch {
    // Storage blocked or full: the choice lasts as long as the page and its navigations.
  }
}

/**
 * Sets a document to a choice: its <html data-theme> and its theme-color metas (each, marked with
 * data-scheme, carries its own scheme's paper under Auto and the chosen paper otherwise). Used on the
 * page itself and on the next page of a client-side navigation before it is swapped in.
 */
export function applyTheme(doc: Document, choice: ThemeChoice): void {
  const root = doc.documentElement;
  if (choice === 'auto') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', choice);
  for (const meta of doc.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"][data-scheme]')) {
    const scheme = parseTheme(meta.dataset.scheme) ?? 'light';
    meta.content = THEME_PAPER[choice === 'auto' ? scheme : choice];
  }
}

/**
 * Runs in <head> before the first paint (its source is inlined, so it stands alone): a stored theme
 * goes on <html> and on the theme-color metas before anything is drawn, so a fixed choice never
 * flashes the system's theme first. Anything unreadable leaves the page on the system's theme.
 */
function themeAtLoad(win: Window, key: string, papers: Readonly<Record<string, string>>): void {
  let theme: string | null = null;
  try {
    theme = win.localStorage.getItem(key);
  } catch {
    return;
  }
  if (theme !== 'light' && theme !== 'dark') return;
  const doc = win.document;
  doc.documentElement.setAttribute('data-theme', theme);
  const metas = doc.querySelectorAll('meta[name="theme-color"][data-scheme]');
  for (let i = 0; i < metas.length; i++) metas[i]!.setAttribute('content', papers[theme]!);
}

/** The inline script for <head>, after the theme-color metas: the source of `themeAtLoad`, called on `window`. */
export function themeScript(): string {
  return `(${themeAtLoad.toString()})(window, ${JSON.stringify(THEME_KEY)}, ${JSON.stringify(THEME_PAPER)});`;
}
