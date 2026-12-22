import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { holdHydrationScript, holdHydrationUntilParsed } from '../site/src/lib/page-rates.ts';
import { badgeWords } from '../site/src/ui/LiveBadge.words.ts';

type Hydrate = () => Promise<void>;
type Load = () => Promise<Hydrate>;
type Directive = (load: Load, options: unknown, element: unknown) => unknown;

/** A window whose document is still being parsed until `finish()`. */
function fakeWindow(readyState: DocumentReadyState = 'loading') {
  const listeners: Array<() => void> = [];
  const document = {
    readyState,
    addEventListener(type: string, listener: () => void) {
      if (type === 'readystatechange') listeners.push(listener);
    },
  };
  const win = { document, Astro: undefined as Record<string, unknown> | undefined };
  const finish = () => {
    document.readyState = 'interactive';
    for (const listener of listeners.splice(0)) listener();
  };
  return { win, finish };
}

/** Astro's `load` directive, as its inline script defines it. */
const loadDirective: Directive = async (load) => {
  await (await load())();
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('geo text once: islands wait for the end of the HTML', () => {
  it('lets a component load at once but hydrates it only once the document is parsed', async () => {
    const { win, finish } = fakeWindow('loading');
    holdHydrationUntilParsed(win as never);
    win.Astro!['load'] = loadDirective;
    let loaded = false;
    let hydrated = false;
    void (win.Astro!['load'] as Directive)(async () => {
      loaded = true;
      return async () => {
        hydrated = true;
      };
    }, {}, null);
    await flush();
    expect(loaded).toBe(true);
    expect(hydrated).toBe(false);
    finish();
    await flush();
    expect(hydrated).toBe(true);
  });

  it('does not wait once the document is parsed (a client-side navigation)', async () => {
    const { win } = fakeWindow('complete');
    holdHydrationUntilParsed(win as never);
    win.Astro!['visible'] = loadDirective;
    let hydrated = false;
    void (win.Astro!['visible'] as Directive)(async () => async () => {
      hydrated = true;
    }, {}, null);
    await flush();
    expect(hydrated).toBe(true);
  });

  it('wraps every client directive once, also one set before it ran, and leaves other keys alone', async () => {
    const { win, finish } = fakeWindow('loading');
    const order: string[] = [];
    const early: Directive = async (load) => {
      order.push('early');
      await (await load())();
    };
    win.Astro = { idle: early, other: 1 };
    holdHydrationUntilParsed(win as never);
    holdHydrationUntilParsed(win as never);
    win.Astro['only'] = loadDirective;
    for (const name of ['idle', 'only']) {
      void (win.Astro[name] as Directive)(async () => async () => {
        order.push(`${name} hydrated`);
      }, {}, null);
    }
    await flush();
    expect(order).toEqual(['early']);
    finish();
    await flush();
    expect(order).toEqual(['early', 'idle hydrated', 'only hydrated']);
    expect(win.Astro['other']).toBe(1);
    expect(win.Astro['pressHeld']).toBe(true);
  });

  it('works as the inline script the layout prints: its source is self-contained', async () => {
    const { win, finish } = fakeWindow('loading');
    new Function('window', holdHydrationScript())(win);
    win.Astro!['load'] = loadDirective;
    let hydrated = false;
    void (win.Astro!['load'] as Directive)(async () => async () => {
      hydrated = true;
    }, {}, null);
    await flush();
    expect(hydrated).toBe(false);
    finish();
    await flush();
    expect(hydrated).toBe(true);
  });

  it('the layout prints the hold in <head> and the rates JSON last in <body>, after <main>', () => {
    const paper = readFileSync(new URL('../site/src/layouts/Paper.astro', import.meta.url), 'utf8');
    const head = paper.indexOf('</head>');
    expect(paper.indexOf('holdHydrationScript()')).toBeGreaterThan(0);
    expect(paper.indexOf('holdHydrationScript()')).toBeLessThan(head);
    const json = paper.indexOf('id={PAGE_RATES_ID}');
    expect(json).toBeGreaterThan(paper.indexOf('</main>'));
    expect(json).toBeGreaterThan(paper.indexOf('<Colophon'));
    expect(paper.indexOf('</body>')).toBeGreaterThan(json);
    expect(paper.slice(json, paper.indexOf('</body>'))).not.toMatch(/<(?!\/body)[a-z]/i);
  });
});

describe('geo text once: the live badge words', () => {
  it('splits the full text into the short words and the extra words between them', () => {
    expect(badgeWords('Rates from 10 Dec 2026, 20:02 UTC', '10 Dec 2026, 20:02 UTC')).toEqual({ head: '', extra: 'Rates from ', tail: '10 Dec 2026, 20:02 UTC' });
    expect(badgeWords('Rates updated 3 min ago', '3 min ago')).toEqual({ head: '', extra: 'Rates updated ', tail: '3 min ago' });
    expect(badgeWords('Same', 'Same')).toEqual({ head: 'Same', extra: '', tail: '' });
  });

  it('gives null when the short words are not the full text with one run taken out', () => {
    expect(badgeWords('Rates from 10 Dec', '11 Dec')).toBeNull();
    expect(badgeWords('short', 'much longer text')).toBeNull();
  });

  it('always rebuilds both texts', () => {
    const cases: Array<[string, string]> = [
      ['Rates updated 3 min ago', '3 min ago'],
      ['Live · updated 179 s ago', 'Live · 179 s ago'],
      ['Rates from 1 Jan 2027, 00:00 UTC', '1 Jan 2027, 00:00 UTC'],
    ];
    for (const [text, short] of cases) {
      const words = badgeWords(text, short)!;
      expect(words.head + words.extra + words.tail).toBe(text);
      expect(words.head + words.tail).toBe(short);
    }
  });
});
