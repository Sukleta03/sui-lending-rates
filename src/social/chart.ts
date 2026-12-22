import { Resvg } from '@resvg/resvg-js';
import type { Chart } from './types.ts';

/**
 * The picture under a post: a bar chart on the site's light paper, 1200 by 675 (16:9, shown whole
 * on X). Drawn as SVG and turned into PNG by resvg; the text uses fonts found on the machine
 * (DejaVu on the server), so nothing is fetched.
 */

const CHART_WIDTH = 1200;
const CHART_HEIGHT = 675;

const INK = '#0a1524';
const INK_2 = '#44546a';
const INK_3 = '#7c8a9c';
const PAPER = '#eef2f5';
const BLUE = '#1463db';
const BLUE_20 = '#b9d2f6';
const RULE = '#c3ccd6';

const SANS = "'DejaVu Sans', 'Segoe UI', Arial, sans-serif";

function escape(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

/** `text` cut to `most` characters, with an ellipsis when cut. */
function clip(text: string, most: number): string {
  return text.length <= most ? text : `${text.slice(0, most - 1)}…`;
}

/** The chart as SVG. */
export function chartSvg(chart: Chart, host: string): string {
  const left = 64;
  const right = CHART_WIDTH - 64;
  const labelWidth = 420;
  const barLeft = left + labelWidth;
  const barMost = right - barLeft - 120;
  const top = 170;
  const bottom = CHART_HEIGHT - 90;
  const bars = chart.bars.slice(0, 12);
  const step = Math.min(64, (bottom - top) / Math.max(bars.length, 1));
  const barHeight = Math.max(10, step * 0.62);
  const most = Math.max(...bars.map((bar) => bar.value), 0) || 1;
  const fontSize = Math.min(24, Math.max(15, step * 0.42));
  const rows = bars
    .map((bar, i) => {
      const y = top + i * step;
      const width = Math.max(3, (Math.max(bar.value, 0) / most) * barMost);
      const fill = bar.accent ? BLUE : BLUE_20;
      const weight = bar.accent ? 700 : 400;
      return [
        `<text x="${barLeft - 16}" y="${y + barHeight / 2}" font-size="${fontSize}" font-weight="${weight}" fill="${INK}" text-anchor="end" dominant-baseline="central">${escape(clip(bar.label, 34))}</text>`,
        `<rect x="${barLeft}" y="${y}" width="${width.toFixed(1)}" height="${barHeight.toFixed(1)}" fill="${fill}"/>`,
        `<text x="${(barLeft + width + 12).toFixed(1)}" y="${y + barHeight / 2}" font-size="${fontSize}" font-weight="${weight}" fill="${INK}" dominant-baseline="central">${escape(bar.valueText)}</text>`,
      ].join('');
    })
    .join('\n');
  const note = chart.note ? `<text x="${left}" y="${CHART_HEIGHT - 64}" font-size="18" fill="${INK_2}">${escape(clip(chart.note, 100))}</text>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CHART_WIDTH}" height="${CHART_HEIGHT}" viewBox="0 0 ${CHART_WIDTH} ${CHART_HEIGHT}" font-family="${SANS}">
<rect width="100%" height="100%" fill="${PAPER}"/>
<rect x="0" y="0" width="${CHART_WIDTH}" height="8" fill="${BLUE}"/>
<text x="${left}" y="82" font-size="40" font-weight="700" fill="${INK}">${escape(clip(chart.title, 52))}</text>
<text x="${left}" y="124" font-size="21" fill="${INK_2}">${escape(clip(chart.subtitle, 90))}</text>
<line x1="${left}" y1="146" x2="${right}" y2="146" stroke="${RULE}" stroke-width="2"/>
${rows}
${note}
<line x1="${left}" y1="${CHART_HEIGHT - 44}" x2="${right}" y2="${CHART_HEIGHT - 44}" stroke="${RULE}" stroke-width="2"/>
<text x="${left}" y="${CHART_HEIGHT - 18}" font-size="19" font-weight="700" fill="${BLUE}">${escape(host)}</text>
<text x="${right}" y="${CHART_HEIGHT - 18}" font-size="17" fill="${INK_3}" text-anchor="end">Not financial advice</text>
</svg>`;
}

/** The chart as PNG bytes. */
export function chartPng(chart: Chart, host: string): Buffer {
  const resvg = new Resvg(chartSvg(chart, host), { font: { loadSystemFonts: true, defaultFontFamily: 'DejaVu Sans' }, fitTo: { mode: 'original' } });
  return resvg.render().asPng();
}
