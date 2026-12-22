import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CARD_INKS } from '../site/src/lib/share-card.ts';
import { applyTheme, nextChoice, parseTheme, readChoice, storeChoice, THEME_KEY, THEME_PAPER, themeScript, type ThemeChoice } from '../site/src/lib/theme.ts';

const css = readFileSync(new URL('../site/src/styles/tokens.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The declarations of the first rule whose selector is `selector`, as written (braces matched). */
function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no rule ${selector}`);
  let depth = 0;
  let end = start;
  for (let i = css.indexOf('{', start); i < css.length; i++) {
    if (css[i] === '{') depth++;
    if (css[i] === '}' && --depth === 0) {
      end = i;
      break;
    }
  }
  const body = css.slice(css.indexOf('{', start) + 1, end);
  return Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1]!, m[2]!.trim()]));
}

const LIGHT = block('\n:root');
const NIGHT_MEDIA = block(":root:not([data-theme='light'])");
const NIGHT_FORCED = block(":root[data-theme='dark']");
const NIGHT = { ...LIGHT, ...NIGHT_FORCED };

type Rgba = [number, number, number, number];

/** A token as an opaque or translucent colour, following var() to the token it names. */
function colour(tokens: Record<string, string>, name: string): Rgba {
  const value = tokens[name];
  if (value === undefined) throw new Error(`no token ${name}`);
  const ref = /^var\((--[\w-]+)\)$/.exec(value);
  if (ref) return colour(tokens, ref[1]!);
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1]!.slice(i, i + 2), 16)).concat(1) as Rgba;
  const rgb = /^rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\)$/.exec(value);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3]), Number(rgb[4])];
  throw new Error(`${name}: not a colour: ${value}`);
}

function luminance([r, g, b]: Rgba): number {
  const lin = (c: number) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast of `fg` on `bg` (a translucent `fg` blended over `bg` first). */
function contrast(tokens: Record<string, string>, fg: string, bg: string): number {
  const back = colour(tokens, bg);
  const [r, g, b, a] = colour(tokens, fg);
  const seen: Rgba = [r * a + back[0] * (1 - a), g * a + back[1] * (1 - a), b * a + back[2] * (1 - a), 1];
  const [hi, lo] = [luminance(seen), luminance(back)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * The pairs of inks the pages print, each with the contrast it needs (WCAG 2.2): 4.5:1 for text,
 * 3:1 for large type and for marks and rules that carry meaning. Both editions must meet every one.
 */
const PAIRS: Array<[fg: string, bg: string, min: number, use: string]> = [
  ['--ink', '--paper', 4.5, 'body text'],
  ['--ink', '--sheet', 4.5, 'text in tables, panels, the running head'],
  ['--ink-2', '--paper', 4.5, 'secondary text'],
  ['--ink-2', '--sheet', 4.5, 'secondary text in panels'],
  ['--ink-3', '--paper', 3, 'ticks, disabled strokes, large numerals'],
  ['--ink-3', '--sheet', 3, 'ticks in panels'],
  ['--blue', '--paper', 4.5, 'links, key figures'],
  ['--blue', '--sheet', 4.5, 'key figures in panels'],
  ['--blue', '--blue-08', 4.5, 'key figures on the hover wash'],
  ['--blue-deep', '--paper', 4.5, 'blue small type'],
  ['--blue-deep', '--blue-20', 4.5, 'blue small type on the highlighter band'],
  ['--blue-deep', '--blue-08', 4.5, 'a hovered tab'],
  ['--ink', '--blue-20', 4.5, 'text in a selected row'],
  ['--ink', '--blue-08', 4.5, 'text on the hover wash'],
  ['--red', '--paper', 3, 'risk rules, marks, large type'],
  ['--red', '--sheet', 3, 'risk marks in panels'],
  ['--red-deep', '--paper', 4.5, 'risk type at small sizes'],
  ['--red-deep', '--sheet', 4.5, 'risk type in panels'],
  ['--red-deep', '--red-10', 4.5, 'risk type on the risk tint'],
  ['--ink', '--red-10', 4.5, 'text in a risk box'],
  ['--paper', '--blue', 4.5, 'type knocked out of blue (ticker label, step numbers, pills, selection)'],
  ['--paper', '--blue-deep', 4.5, 'knocked-out type on a pressed blue'],
  ['--paper', '--ink', 4.5, 'type knocked out of an ink mark (the ink button, the latest-day tag)'],
  ['--on-reverse', '--reverse', 4.5, 'type on the reverse (ticker, pressed tab, callouts)'],
  ['--on-reverse-2', '--reverse', 4.5, 'secondary type on the reverse'],
  ['--sui', '--reverse', 4.5, 'the APRs on the ticker'],
  ['--on-reverse-blue', '--reverse', 3, 'the blue key on a pressed average'],
];

describe('theme: the two editions of tokens.css', () => {
  it('prints the same night edition for the system setting and for the button', () => {
    expect(Object.keys(NIGHT_MEDIA).length).toBeGreaterThan(15);
    expect(NIGHT_MEDIA).toEqual(NIGHT_FORCED);
  });

  it('gives the night edition only colour tokens the day edition has', () => {
    for (const name of Object.keys(NIGHT_FORCED)) expect(LIGHT, name).toHaveProperty(name);
  });

  it('keeps the reverse the black plate by day, so the day edition is unchanged', () => {
    expect(LIGHT['--reverse']).toBe('var(--ink)');
    expect(LIGHT['--on-reverse']).toBe('var(--paper)');
  });

  for (const [edition, tokens] of [
    ['day', LIGHT],
    ['night', NIGHT],
  ] as const) {
    it.each(PAIRS)(`${edition}: %s on %s at least %s:1 (%s)`, (fg, bg, min) => {
      expect(contrast(tokens, fg, bg)).toBeGreaterThanOrEqual(min);
    });
  }

  it('draws the share card in the day edition’s inks', () => {
    const tokens: Record<keyof typeof CARD_INKS, string> = {
      ink: '--ink',
      ink2: '--ink-2',
      ink3: '--ink-3',
      paper: '--paper',
      blue: '--blue',
      blueDeep: '--blue-deep',
      blue20: '--blue-20',
      sui: '--sui',
      red: '--red',
      redHair: '--red-hair',
    };
    const written = (name: string) => (LIGHT[name]!.startsWith('#') ? LIGHT[name] : `rgba(${colour(LIGHT, name).join(', ')})`);
    for (const [ink, name] of Object.entries(tokens)) expect(CARD_INKS[ink as keyof typeof CARD_INKS], name).toBe(written(name));
  });

  it('colours the browser bar with each edition’s paper', () => {
    expect(THEME_PAPER.light).toBe(LIGHT['--paper']);
    expect(THEME_PAPER.dark).toBe(NIGHT['--paper']);
  });
});

describe('theme: the button', () => {
  it('goes from Auto to the theme the system is not showing, then the other, then back to Auto', () => {
    const cycle = (systemDark: boolean) => {
      const seen: ThemeChoice[] = ['auto'];
      for (let i = 0; i < 3; i++) seen.push(nextChoice(seen.at(-1)!, systemDark));
      return seen;
    };
    expect(cycle(false)).toEqual(['auto', 'dark', 'light', 'auto']);
    expect(cycle(true)).toEqual(['auto', 'light', 'dark', 'auto']);
  });

  it('reads only light and dark from storage', () => {
    expect(parseTheme('dark')).toBe('dark');
    expect(parseTheme('light')).toBe('light');
    expect(parseTheme('auto')).toBeNull();
    expect(parseTheme(null)).toBeNull();
  });

  it('keeps a theme under its key and Auto as no key, and survives blocked storage', () => {
    const map = new Map<string, string>();
    const storage = {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => void map.set(key, value),
      removeItem: (key: string) => void map.delete(key),
    } as unknown as Storage;
    storeChoice('dark', () => storage);
    expect(map.get(THEME_KEY)).toBe('dark');
    expect(readChoice(() => storage)).toBe('dark');
    storeChoice('auto', () => storage);
    expect(map.has(THEME_KEY)).toBe(false);
    expect(readChoice(() => storage)).toBe('auto');
    const blocked = () => {
      throw new Error('SecurityError');
    };
    expect(() => storeChoice('light', blocked)).not.toThrow();
    expect(readChoice(blocked)).toBe('auto');
  });
});

/** Just enough of a document for the head script and applyTheme. */
function fakeDocument() {
  const attrs = new Map<string, string>();
  const metas = (['light', 'dark'] as const).map((scheme) => {
    const meta = { dataset: { scheme }, content: THEME_PAPER[scheme], setAttribute: (name: string, value: string) => void (name === 'content' && (meta.content = value)) };
    return meta;
  });
  const doc = {
    documentElement: {
      setAttribute: (name: string, value: string) => void attrs.set(name, value),
      removeAttribute: (name: string) => void attrs.delete(name),
      getAttribute: (name: string) => attrs.get(name) ?? null,
    },
    querySelectorAll: () => metas,
  };
  return { doc, attrs, metas };
}

describe('theme: before the first paint', () => {
  const run = (getItem: () => string | null) => {
    const { doc, attrs, metas } = fakeDocument();
    new Function('window', themeScript())({ document: doc, localStorage: { getItem } });
    return { theme: attrs.get('data-theme') ?? null, colours: metas.map((meta) => meta.content) };
  };

  it('puts a stored theme on <html> and on both theme-color metas', () => {
    expect(run(() => 'dark')).toEqual({ theme: 'dark', colours: [THEME_PAPER.dark, THEME_PAPER.dark] });
    expect(run(() => 'light')).toEqual({ theme: 'light', colours: [THEME_PAPER.light, THEME_PAPER.light] });
  });

  it('leaves the system’s theme with no key, a foreign value or blocked storage', () => {
    const system = { theme: null, colours: [THEME_PAPER.light, THEME_PAPER.dark] };
    expect(run(() => null)).toEqual(system);
    expect(run(() => 'sepia')).toEqual(system);
    expect(
      run(() => {
        throw new Error('SecurityError');
      }),
    ).toEqual(system);
  });

  it('sets the next page of a navigation, and gives each meta back its own scheme under Auto', () => {
    const { doc, attrs, metas } = fakeDocument();
    applyTheme(doc as unknown as Document, 'dark');
    expect(attrs.get('data-theme')).toBe('dark');
    expect(metas.map((meta) => meta.content)).toEqual([THEME_PAPER.dark, THEME_PAPER.dark]);
    applyTheme(doc as unknown as Document, 'auto');
    expect(attrs.has('data-theme')).toBe(false);
    expect(metas.map((meta) => meta.content)).toEqual([THEME_PAPER.light, THEME_PAPER.dark]);
  });
});
