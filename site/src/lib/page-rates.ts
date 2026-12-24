import type { SiteRates } from '../core/backend.ts';

/**
 * The rates a page was built with, shared by all of its islands instead of being serialized into
 * every island's props (the file is about 70 KB; a page has up to eight islands).
 *
 * On the server, the page (and the layout) call `providePageRates` in their frontmatter, before any
 * island renders. In the browser, the layout has written the same rates once into
 * <script type="application/json" id="press-rates"> at the end of <body> (so the page's own text
 * comes first in the HTML), read here on first use. The core's rates store takes over from there
 * (useRates refreshes every minute).
 *
 * Astro may wake an island while the HTML is still arriving, before that script has been parsed:
 * `holdHydrationUntilParsed`, inlined in <head> by the layout, makes every island wait for the end of
 * the HTML before it hydrates.
 */

/** The id of the script tag the layout writes the rates into. */
export const PAGE_RATES_ID = 'press-rates';

let server: SiteRates | null = null;
let browser: SiteRates | null = null;

export function providePageRates(rates: SiteRates): void {
  server = rates;
}

export function pageRates(): SiteRates {
  if (typeof document === 'undefined') {
    if (server === null) throw new Error('pageRates: the page did not call providePageRates in its frontmatter');
    return server;
  }
  if (browser === null) {
    const text = document.getElementById(PAGE_RATES_ID)?.textContent;
    if (!text) throw new Error(`pageRates: #${PAGE_RATES_ID} is missing from the page`);
    browser = JSON.parse(text) as SiteRates;
  }
  return browser;
}

/** The JSON for the layout's script tag, safe inside <script>. */
export function pageRatesJson(rates: SiteRates): string {
  return JSON.stringify(rates).replace(/</g, '\\u003c');
}

/**
 * The inline script for <head> that asks for the published rates while the page still loads: the
 * page is up to three hours old, and its islands would ask only once they are awake, so a visitor
 * saw the build's figures for a second or two longer. The store's first refresh takes this answer
 * (`earlyRates`). Low priority: the page's own styles and fonts go first.
 */
export function earlyRatesScript(): string {
  return `window.pressRates=fetch(${JSON.stringify(`${import.meta.env.BASE_URL}rates.json`)},{cache:'no-store',priority:'low'}).catch(function(){return null});`;
}

type Hydrate = () => Promise<void>;
type Directive = (load: () => Promise<Hydrate>, options: unknown, element: unknown) => unknown;

/**
 * Wraps each client directive Astro sets on `window.Astro` so that an island's component may load at
 * once but hydrates only once the document has been parsed (readyState past 'loading'). After a
 * client-side navigation the document is complete and nothing waits. Runs in <head> as an inline
 * script (the layout prints its source), before Astro's directive scripts: it must stay
 * self-contained, with nothing from outside its body but the browser.
 */
export function holdHydrationUntilParsed(win: { Astro?: Record<string, unknown>; document: Pick<Document, 'readyState' | 'addEventListener'> }): void {
  const astro = (win.Astro ??= {});
  if (astro['pressHeld']) return;
  astro['pressHeld'] = true;
  const doc = win.document;
  const parsed = new Promise<void>((resolve) => {
    if (doc.readyState !== 'loading') resolve();
    else doc.addEventListener('readystatechange', () => resolve(), { once: true });
  });
  const hold =
    (directive: Directive): Directive =>
    (load, options, element) =>
      directive(
        async () => {
          const hydrate = await load();
          await parsed;
          return hydrate;
        },
        options,
        element,
      );
  // Astro's client directives, each set on `window.Astro` by an inline script before its first island.
  for (const name of ['load', 'idle', 'visible', 'media', 'only']) {
    let directive: unknown = astro[name];
    if (typeof directive === 'function') directive = hold(directive as Directive);
    Object.defineProperty(astro, name, {
      configurable: true,
      enumerable: true,
      get: () => directive,
      set: (value: unknown) => {
        directive = typeof value === 'function' ? hold(value as Directive) : value;
      },
    });
  }
}

/** The inline script for <head>: the source of `holdHydrationUntilParsed`, called on `window`. */
export function holdHydrationScript(): string {
  return `(${holdHydrationUntilParsed.toString()})(window);`;
}
