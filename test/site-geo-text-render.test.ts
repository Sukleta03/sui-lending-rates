import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { providePageRates } from '../site/src/lib/page-rates.ts';

/**
 * Server markup of the animated figures, as an HTML-to-text tool reads it: tags stripped, text nodes
 * kept, aria-hidden or not. Each figure must be printed once. The components are .tsx (outside the
 * root tsconfig), so they and React are imported by path at run time.
 */

interface ReactApi {
  createElement(type: unknown, props?: Record<string, unknown> | null): unknown;
}
interface ServerApi {
  renderToStaticMarkup(element: unknown): string;
}

const site = new URL('../site/', import.meta.url);
const load = async <T>(path: string): Promise<T> => (await import(/* @vite-ignore */ new URL(path, site).href)) as T;

async function render(component: string, props: Record<string, unknown> = {}, exportName = 'default'): Promise<string> {
  const react = await load<ReactApi>('node_modules/react/index.js');
  const server = await load<ServerApi>('node_modules/react-dom/server.node.js');
  const module = await load<Record<string, unknown>>(component);
  return server.renderToStaticMarkup(react.createElement(module[exportName], props));
}

/** The text a naive extractor gets: every text node, tags dropped, entities for spaces decoded. */
function plainText(html: string): string {
  return html
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;|&#160;|&#xa0;/g, ' ')
    .replace(/&amp;/g, '&');
}

describe('geo text once: the split-flap figure', () => {
  it('prints its value once as text; the cells carry their characters in data-c', async () => {
    const html = await render('src/ui/Flap.tsx', { value: '58.60%' });
    expect(plainText(html)).toBe('58.60%');
    expect([...html.matchAll(/data-c="([^"]*)"/g)].map((m) => m[1]).join('')).toBe('58.60%');
  });

  it('prints it once with both plates and the mount rattle too', async () => {
    const html = await render('src/ui/Flap.tsx', { value: '12.7', plates: true, cut: true, mount: true });
    expect(plainText(html)).toBe('12.7');
    // Two rows of cells (blue and ink), each drawn from data-c; the digits carry their drums.
    expect(html.match(/data-c=/g)).toHaveLength(8);
    expect(html).toContain('--d0:&#x27;1&#x27;');
  });

  it('prints the label instead of the value when one is given', async () => {
    const html = await render('src/ui/Flap.tsx', { value: '227', label: '227 loops' });
    expect(plainText(html)).toBe('227 loops');
  });
});

describe('geo text once: other figures with a drawn copy', () => {
  const at = Date.UTC(2026, 11, 10, 20, 2);

  it('the live badge prints the full words once: the extra words sr-only among the short ones', async () => {
    const stale = await render('src/ui/LiveBadge.tsx', { badge: { live: false, updatedAtMs: at, ageSeconds: 9000, text: 'Rates from 10 Dec 2026, 20:02 UTC', shortText: '10 Dec 2026, 20:02 UTC' } }, 'LiveBadgeFace');
    expect(plainText(stale)).toBe('Rates from 10 Dec 2026, 20:02 UTC');
    expect(stale).not.toContain('aria-hidden="true">10 Dec');
    const live = await render('src/ui/LiveBadge.tsx', { badge: { live: true, updatedAtMs: at, ageSeconds: 12, text: 'Rates updated 3 min ago', shortText: '3 min ago' } }, 'LiveBadgeFace');
    expect(plainText(live)).toBe('Rates updated 3 min ago');
    expect(live).not.toMatch(/\d+\s?s\b/);
  });

  it('a notice prints its number once (the big one is drawn from data-n)', async () => {
    const html = await render('src/ui/Notice.tsx', { number: 2, title: 'Liquidation', children: 'Text.' });
    expect(plainText(html)).toBe('2. LiquidationText.');
    expect(html).toContain('data-n="2"');
  });

  it('the family strip prints each rate once: no label doubling the %, short forms drawn from data-text', async () => {
    const rates = JSON.parse(readFileSync(new URL('public/rates.json', site), 'utf8'));
    providePageRates(rates);
    const html = await render('src/ui/family/FamilyStrip.tsx', { current: 'stable', heading: 'Hot picks' });
    const text = plainText(html);
    expect(text).not.toMatch(/\d%%/);
    expect(text).not.toMatch(/(\d+\.\d+)%?\1/);
    expect(html).toMatch(/class="pick__short" aria-hidden="true" data-text="[^"]+"><\/span>/);
  });
});

describe('geo text apart: figures and words a grid or flex row sets side by side', () => {
  const rates = JSON.parse(readFileSync(new URL('public/rates.json', site), 'utf8'));
  const DAY = 86_400_000;

  it('the edition line prints its date once: the short form is drawn from data-text', async () => {
    providePageRates(rates);
    const html = await render('src/ui/EditionBar.tsx', { epoch: 1336 });
    const text = plainText(html);
    expect(text).toMatch(/\w+day \d{1,2} \w+ 20\d\d/);
    expect(text).not.toMatch(/20\d\d\d{1,2} \w{3,4} 20\d\d/);
    // The phones' form, day and month, is drawn from an attribute too.
    expect(html).toMatch(/class="edition__short" aria-hidden="true" data-text="\d{1,2} \w{3,4}"><\/span>/);
  });

  it('a coin table parts the rank from the app name', async () => {
    const { coinTableView } = await load<typeof import('../site/src/core/views/earn/coin-pages.ts')>('src/core/views/earn/coin-pages.ts');
    const usdc = rates.coins.find((coin: { symbol: string }) => coin.symbol === 'USDC');
    const html = await render('src/ui/earn/CoinTable.tsx', { table: coinTableView(rates, usdc) });
    const text = plainText(html);
    const names = coinTableView(rates, usdc)!.rows.map((row) => row.name);
    names.forEach((name, i) => expect(text).toContain(`${i + 1} ${name}`));
    for (const name of names) expect(text).not.toContain(`${names.indexOf(name) + 1}${name}`);
  });

  it('a slide rule parts its scale figures, even two equal APRs side by side', async () => {
    // @ts-expect-error: a plain script without types, run after every build.
    const { doubledFigures, naiveText } = await import('../site/scripts/check-agent-view.mjs');
    const scale = { label: 'APR', marks: [{ value: 1, text: '0.68%' }, { value: 2, text: '0.68%' }, { value: 2.3, text: '0.72%' }] };
    const html = await render('src/ui/RuledSlider.tsx', { label: 'Leverage', min: 1, max: 2.3, step: 0.01, value: 2.3, onChange: () => {}, valueText: '×2.3', scale });
    expect(html).toContain('0.68%');
    expect(doubledFigures(naiveText(html))).toEqual([]);
  });

  it('a small TVL chart prints both ends with their year, parted', async () => {
    const start = Date.UTC(2026, 3, 3);
    const series = Array.from({ length: 30 }, (_, i): [number, number] => [start + i * DAY, 8_200_000 + i * 100_000]);
    const text = plainText(await render('src/viz/TvlSpark.tsx', { series, label: 'Held', emptyText: 'None' }));
    expect(text).toBe('3 Apr 2026: $8.2M to 2 May 2026: $11M');
  });
});

describe('a deposit history in words', () => {
  const DAY = 86_400_000;
  const days = (count: number, apr: (i: number) => number) => Array.from({ length: count }, (_, i): [number, number] => [Date.UTC(2026, 8, 1) + i * DAY, apr(i)]);

  it('averages the last 30 and 90 days the way a loop page does', async () => {
    const { averagesText, depositAverage } = await load<typeof import('../site/src/core/data/history.ts')>('src/core/data/history.ts');
    // 60 days at 10%, then 30 at 13%: 13% over 30 days, 11% over 90.
    expect(averagesText('NAVI', days(90, (i) => (i < 60 ? 0.1 : 0.13)))).toBe('NAVI 13.00% over 30 days and 11.00% over 90');
    expect(averagesText('Fluid', days(12, () => 0.05))).toBe('Fluid 5.00% over 12 days');
    expect(averagesText('Fluid', [])).toBeNull();
    // Epochs do not end at the same time each day: 29 days count as the month.
    expect(depositAverage(days(29, () => 0.05), 30)?.days).toBe(30);
    // A record of 29 days has one average, not the same one twice.
    expect(averagesText('NAVI', days(29, () => 0.05))).toBe('NAVI 5.00% over 30 days');
    expect(depositAverage(days(17, () => 0.05), 30)?.days).toBe(17);
  });

  it("the rate history says that the chart's figure is an average and gives the averages in columns", async () => {
    const rates = JSON.parse(readFileSync(new URL('public/rates.json', site), 'utf8'));
    providePageRates(rates);
    const usdc = rates.coins.find((coin: { symbol: string }) => coin.symbol === 'USDC');
    const [first, second] = usdc.offers.map((offer: { protocol: string }) => offer.protocol) as string[];
    // 96 days, the last at 20% after 95 at 10%; the second app has 17 days.
    const lines = { [first!]: days(96, (i) => (i === 95 ? 0.2 : 0.1)), [second!]: days(96, () => 0.05).slice(-17) };
    const html = await render('src/ui/earn/RateHistory.tsx', { symbol: 'USDC', built: { symbol: 'USDC', lines } });
    const text = plainText(html);
    expect(text).toMatch(/App Last day, 5 Dec 30-day avg 90-day avg/);
    expect(text).toMatch(/20\.00% 10\.33% 10\.11%/);
    expect(text).toMatch(/5\.00% 5\.00% \(17 days\) —/);
    expect(text).toContain('no daily record');
    expect(html).toMatch(/rlines__unit"> (<!-- -->)?7-day avg</);
  });
});

describe('geo text once: the masthead ticker', () => {
  it('prints its lines once, as the static list, with no tape in the server markup', async () => {
    const rates = JSON.parse(readFileSync(new URL('public/rates.json', site), 'utf8'));
    providePageRates(rates);
    const html = await render('src/ui/Ticker.tsx');
    expect(html).not.toContain('ticker__tape');
    expect(html).not.toContain('ticker__copy');
    expect(html).toContain('ticker ticker--still');
    const items = html.match(/class="ticker__item"/g) ?? [];
    expect(items.length).toBeGreaterThan(0);
    // Each line's APR is printed once: "58.60%", never "58.6058.60%".
    const text = plainText(html);
    expect(text).not.toMatch(/(\d+\.\d+)%?\1/);
  });
});
