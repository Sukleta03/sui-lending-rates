import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, normalize, resolve, sep } from 'node:path';
import type { Canvas, FontFaceDescriptors } from '@napi-rs/canvas';
import type { ShareCard } from '../core/views/share.ts';
import { CARD_INKS, drawCardOn, type CardSurface } from './share-card.ts';
import { OG_WIDE_HEIGHT, OG_WIDE_WIDTH, SITE_OG_IMAGE } from './og-image.ts';

/**
 * A share card drawn at build time as a page's link preview, for the page endpoints under
 * pages/og/ only (it reads the disk). The same drawing as the Share button's (share-card.ts) on
 * Node's canvas (@napi-rs/canvas): the faces from the same font packages the pages load, the logos
 * from public/. `siteDir` is the site's folder (the build runs there; tests pass it).
 */

/** The font files the pages load (latin), each with its @font-face descriptors as the package's CSS has them. */
const FACES: Array<[file: string, family: string, descriptors: FontFaceDescriptors]> = [
  ['@fontsource-variable/sofia-sans-extra-condensed/files/sofia-sans-extra-condensed-latin-wght-normal.woff2', 'Sofia Sans Extra Condensed Variable', { weight: '1 1000', style: 'normal' }],
  ['@fontsource-variable/newsreader/files/newsreader-latin-opsz-normal.woff2', 'Newsreader Variable', { weight: '200 800', style: 'normal' }],
  ['@fontsource-variable/newsreader/files/newsreader-latin-opsz-italic.woff2', 'Newsreader Variable', { weight: '200 800', style: 'italic' }],
  ['@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2', 'IBM Plex Mono', { weight: 400, style: 'normal' }],
  ['@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2', 'IBM Plex Mono', { weight: 500, style: 'normal' }],
  ['@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-600-normal.woff2', 'IBM Plex Mono', { weight: 600, style: 'normal' }],
];

/** The canvas package, loaded on first use: a missing or broken install is a failed card, not a failed build. */
type CanvasPackage = typeof import('@napi-rs/canvas');
let loaded: Promise<CanvasPackage> | null = null;
function canvasPackage(): Promise<CanvasPackage> {
  loaded ??= import('@napi-rs/canvas');
  return loaded;
}

let registered = false;

/** Registers the faces once per process; throws when a file is missing or unreadable. */
function registerFaces({ GlobalFonts }: CanvasPackage, siteDir: string): void {
  if (registered) return;
  const require = createRequire(join(siteDir, 'package.json'));
  for (const [file, family, descriptors] of FACES) {
    if (GlobalFonts.registerFromPath(require.resolve(file), family, descriptors) === null) throw new Error(`cannot read the font ${file}`);
  }
  registered = true;
}

/** Node's surface: a canvas of the card's own size. */
function surface(pkg: CanvasPackage, siteDir: string): CardSurface<Canvas> {
  const { createCanvas, loadImage } = pkg;
  const publicDir = resolve(siteDir, 'public');
  return {
    canvas(width, height) {
      const canvas = createCanvas(width, height);
      // Node's context draws what the card asks of a browser's; the types differ in name only.
      return { canvas, ctx: canvas.getContext('2d') as unknown as CanvasRenderingContext2D };
    },
    // A logo's site address is a file under public/; anything outside it, or unreadable, is no logo.
    async logo(src) {
      const file = normalize(join(publicDir, src));
      if (!file.startsWith(publicDir + sep)) return null;
      try {
        return (await loadImage(readFileSync(file))) as unknown as CanvasImageSource;
      } catch {
        return null;
      }
    },
    async facesReady() {
      registerFaces(pkg, siteDir);
    },
  };
}

/** The two pictures of a card: as drawn (`tall`, 4:5) and in the middle of X's 1200 by 630 sheet (`wide`). */
export interface OgCardPngs {
  tall: Buffer;
  wide: Buffer;
}

/** The card drawn once, as both pictures; `host` is the address printed at its foot. */
export async function ogCardPngs(card: ShareCard, host: string, siteDir: string = process.cwd()): Promise<OgCardPngs> {
  const pkg = await canvasPackage();
  const drawn = await drawCardOn(surface(pkg, siteDir), card, host);
  const wide = pkg.createCanvas(OG_WIDE_WIDTH, OG_WIDE_HEIGHT);
  const ctx = wide.getContext('2d');
  ctx.fillStyle = CARD_INKS.paper;
  ctx.fillRect(0, 0, OG_WIDE_WIDTH, OG_WIDE_HEIGHT);
  const scale = Math.min(OG_WIDE_WIDTH / drawn.width, OG_WIDE_HEIGHT / drawn.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(drawn, (OG_WIDE_WIDTH - drawn.width * scale) / 2, (OG_WIDE_HEIGHT - drawn.height * scale) / 2, drawn.width * scale, drawn.height * scale);
  return { tall: await drawn.encode('png'), wide: await wide.encode('png') };
}

/**
 * The pictures of each page, drawn by whichever of its two endpoints comes first and kept until
 * the other has taken its own (the build serves each once).
 */
const drawing = new Map<string, { pngs: Promise<OgCardPngs>; left: number }>();

function pngsOf(card: ShareCard, host: string, page: string): Promise<OgCardPngs> {
  let entry = drawing.get(page);
  if (!entry) {
    entry = { pngs: ogCardPngs(card, host), left: 2 };
    drawing.set(page, entry);
  }
  if (--entry.left === 0) drawing.delete(page);
  return entry.pngs;
}

/**
 * The response of a card's endpoint, `which` of its two pictures: the card's PNG, or the site's
 * picture when the card cannot be drawn, with a line in the build's log; a failed card never stops
 * the build.
 */
export async function ogCardResponse(card: ShareCard, site: URL | undefined, page: string, which: keyof OgCardPngs): Promise<Response> {
  let png: Buffer;
  try {
    if (!site) throw new Error('the build has no site address to print');
    png = (await pngsOf(card, site.host, page))[which];
  } catch (error) {
    console.warn(`[og] the card of ${page} could not be drawn (${error instanceof Error ? error.message : String(error)}): ${SITE_OG_IMAGE.path} instead`);
    png = readFileSync(resolve(process.cwd(), 'public', SITE_OG_IMAGE.path.slice(1)));
  }
  return new Response(new Uint8Array(png), { headers: { 'Content-Type': 'image/png' } });
}
