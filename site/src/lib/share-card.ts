import type { ShareCard } from "../core/views/share.ts";

/**
 * Draws a share card (`core/views/share.ts`) as the "press clipping", 1080 by 1350 px (4:5, what
 * Telegram and X show whole in a feed): light paper whatever the site's theme, the site's three
 * faces, its ink, blue and red. In the browser: a canvas, the page's own fonts (waited for) and the
 * logos from the site itself, so the canvas stays readable and nothing leaves the page. The build
 * draws the same card in Node (`lib/og-card.ts`) on a surface of its own.
 *
 *   const canvas = await drawShareCard(card, location.host);
 *   canvas.toBlob((blob) => …, 'image/png');
 */

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350;

/**
 * The card's inks: the day edition's tokens (styles/tokens.css) written out, because a canvas reads
 * no stylesheet. A test keeps the two the same.
 */
export const CARD_INKS = {
  ink: "#0a1524",
  ink2: "#44546a",
  ink3: "#7c8a9c",
  paper: "#eef2f5",
  blue: "#1463db",
  blueDeep: "#0d4fb8",
  blue20: "#d5e5fb",
  sui: "#4da2ff",
  red: "#e03a24",
  redHair: "rgba(224, 58, 36, 0.35)",
} as const;

const {
  ink: INK,
  ink2: INK_2,
  ink3: INK_3,
  paper: PAPER,
  blue: BLUE,
  blueDeep: BLUE_DEEP,
  blue20: BLUE_20,
  sui: SUI,
  red: RED,
} = CARD_INKS;
const RULE = "rgba(10, 21, 36, 0.3)";

const HEAD =
  "'Sofia Sans Extra Condensed Variable', 'Arial Narrow', sans-serif";
const TEXT = "'Newsreader Variable', Georgia, serif";
const DATA = "'IBM Plex Mono', Consolas, monospace";

const LEFT = 72;
const RIGHT = CARD_WIDTH - 72;
const WIDTH = RIGHT - LEFT;

type Ctx = CanvasRenderingContext2D;

/** The faces the card is set in, as `document.fonts.load` takes them. */
const FACES = [
  `800 92px ${HEAD}`,
  `italic 400 34px ${TEXT}`,
  `400 24px ${DATA}`,
  `500 24px ${DATA}`,
  `600 24px ${DATA}`,
];

/**
 * What the card is drawn with: a canvas, the logos and the faces. The browser's is the default; the
 * build passes its own (Node's canvas, the logos and fonts from disk).
 */
export interface CardSurface<C> {
  /** A new canvas for a card `width` by `height` px and its context, set to draw the card. */
  canvas(width: number, height: number): { canvas: C; ctx: Ctx };
  /** A logo by its address on the site; `null` when it does not load (the card then goes without it). */
  logo(src: string): Promise<CanvasImageSource | null>;
  /** Waits until the faces (as `document.fonts.load` takes them) can be drawn. */
  facesReady(faces: readonly string[]): Promise<void>;
}

/** Sets a face and, where the browser can, the spacing between letters (in em of the size). */
function face(ctx: Ctx, font: string, size: number, spacing = 0): void {
  ctx.font = font.replace("SIZE", `${size}px`);
  if ("letterSpacing" in ctx)
    (ctx as Ctx & { letterSpacing: string }).letterSpacing =
      `${(spacing * size).toFixed(2)}px`;
}

/** Words broken into lines no wider than `width` in the face set. */
function wrap(ctx: Ctx, text: string, width: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (line && ctx.measureText(next).width > width) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/**
 * Sets `font` at `size`, smaller step by step down to `least` until `text` fits `width`; still too
 * wide at `least`, the text is cut with an ellipsis. Returns the text to set.
 */
function fit(
  ctx: Ctx,
  text: string,
  font: string,
  size: number,
  least: number,
  width: number,
  spacing = 0,
): string {
  let at = size;
  face(ctx, font, at, spacing);
  while (at > least && ctx.measureText(text).width > width)
    face(ctx, font, (at -= 1), spacing);
  return fitLine(ctx, text, width);
}

/** `text` cut with an ellipsis to fit `width` in the face set. */
function fitLine(ctx: Ctx, text: string, width: number): string {
  let shown = text;
  while (shown.length > 1 && ctx.measureText(shown).width > width)
    shown = `${shown.slice(0, -2).trimEnd()}…`;
  return shown;
}

/** Waits for the faces the card is set in (the page loads them; the card may come first). */
async function facesReady(faces: readonly string[]): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  await Promise.all(
    faces.map((font) =>
      document.fonts.load(font, "0aA×⇄").catch(() => []),
    ),
  );
}

/** A logo from the site; `null` when it does not load (the card then goes without it). */
function logo(src: string): Promise<HTMLImageElement | null> {
  return new Promise((done) => {
    const image = new Image();
    image.onload = () => done(image);
    image.onerror = () => done(null);
    image.src = src;
  });
}

/** The browser's surface: a canvas element, the page's fonts and the site's logos. */
const BROWSER: CardSurface<HTMLCanvasElement> = {
  canvas(width, height) {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return { canvas, ctx: canvas.getContext("2d")! };
  },
  logo,
  facesReady,
};

/** The site's mark: two ink and two blue triangles, `size` px square at (x, y). */
function mark(ctx: Ctx, x: number, y: number, size: number): void {
  const s = size / 32;
  const path = (d: Array<[number, number]>, fill: string) => {
    ctx.beginPath();
    d.forEach(([px, py], i) =>
      i === 0
        ? ctx.moveTo(x + px * s, y + py * s)
        : ctx.lineTo(x + px * s, y + py * s),
    );
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  path(
    [
      [15.25, 4.25],
      [15.25, 15.25],
      [4.25, 15.25],
    ],
    INK,
  );
  path(
    [
      [16.75, 16.75],
      [27.75, 16.75],
      [16.75, 27.75],
    ],
    INK,
  );
  path(
    [
      [16.75, 4.25],
      [27.75, 15.25],
      [16.75, 15.25],
    ],
    BLUE,
  );
  path(
    [
      [15.25, 16.75],
      [15.25, 27.75],
      [4.25, 16.75],
    ],
    BLUE,
  );
}

/**
 * The loop's arrow ⇄ at (x, baseline y) for type of `size` px, drawn: the card's faces have no
 * such sign, and the machine that draws the pages' pictures may have no face with one either.
 * Returns its width.
 */
function loopArrow(ctx: Ctx, x: number, y: number, size: number): number {
  const width = size * 0.9;
  const gap = size * 0.07;
  const left = x + gap;
  const right = x + width - gap;
  const head = size * 0.16;
  const upper = y - size * 0.47;
  const lower = y - size * 0.2;
  ctx.save();
  ctx.strokeStyle = BLUE;
  ctx.lineWidth = size * 0.075;
  ctx.lineCap = "butt";
  ctx.lineJoin = "miter";
  ctx.beginPath();
  ctx.moveTo(left, upper);
  ctx.lineTo(right, upper);
  ctx.moveTo(right - head, upper - head);
  ctx.lineTo(right, upper);
  ctx.lineTo(right - head, upper + head);
  ctx.moveTo(right, lower);
  ctx.lineTo(left, lower);
  ctx.moveTo(left + head, lower - head);
  ctx.lineTo(left, lower);
  ctx.lineTo(left + head, lower + head);
  ctx.stroke();
  ctx.restore();
  return width;
}

/** Text in runs of ink: each run its own colour, set one after the other from (x, y). */
function runs(
  ctx: Ctx,
  parts: Array<[string, string]>,
  x: number,
  y: number,
): number {
  let at = x;
  for (const [text, colour] of parts) {
    ctx.fillStyle = colour;
    ctx.fillText(text, at, y);
    at += ctx.measureText(text).width;
  }
  return at;
}

/** The card on a new canvas. `host` is printed as the address at its foot ("suiaprcompass.com"). */
export function drawShareCard(
  card: ShareCard,
  host: string,
): Promise<HTMLCanvasElement> {
  return drawCardOn(BROWSER, card, host);
}

/** The card on a new canvas of `surface`. */
export async function drawCardOn<C>(
  surface: CardSurface<C>,
  card: ShareCard,
  host: string,
): Promise<C> {
  const [, ...icons] = await Promise.all([
    surface.facesReady(FACES),
    ...card.icons.map((src) => surface.logo(src)),
  ]);
  const { canvas, ctx } = surface.canvas(CARD_WIDTH, CARD_HEIGHT);
  ctx.textBaseline = "alphabetic";

  // Paper with a fine dot screen.
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  ctx.fillStyle = "rgba(10, 21, 36, 0.035)";
  for (let y = 0; y < CARD_HEIGHT; y += 6)
    for (let x = 0; x < CARD_WIDTH; x += 6) ctx.fillRect(x, y, 1, 1);

  // ---- masthead: the mark, the name, the day and the rates' time; a double rule under it.
  mark(ctx, LEFT, 70, 52);
  face(ctx, `800 SIZE ${HEAD}`, 64, 0.01);
  runs(
    ctx,
    [
      ["SUI", BLUE],
      [" APR COMPASS", INK],
    ],
    LEFT + 70,
    118,
  );
  face(ctx, `500 SIZE ${DATA}`, 22, 0.06);
  ctx.textAlign = "right";
  ctx.fillStyle = INK_2;
  ctx.fillText(card.day.toUpperCase(), RIGHT, 90);
  ctx.fillText(card.dateText.toUpperCase(), RIGHT, 120);
  ctx.textAlign = "left";
  ctx.fillStyle = INK;
  ctx.fillRect(LEFT, 146, WIDTH, 2);
  ctx.fillRect(LEFT, 150, WIDTH, 2);

  // ---- kicker and the headline: one line, set smaller until it fits, two lines below 64 px.
  ctx.fillStyle = BLUE;
  ctx.fillRect(LEFT, 194, 18, 18);
  face(ctx, `600 SIZE ${DATA}`, 24, 0.1);
  ctx.fillStyle = INK_2;
  ctx.fillText(card.kicker.toUpperCase(), LEFT + 32, 212);

  let size = 92;
  face(ctx, `800 SIZE ${HEAD}`, size);
  while (size > 64 && ctx.measureText(card.title).width > WIDTH)
    face(ctx, `800 SIZE ${HEAD}`, (size -= 2));
  const wrapped =
    ctx.measureText(card.title).width > WIDTH
      ? wrap(ctx, card.title, WIDTH)
      : [card.title];
  // Two lines at most: a third is folded into the second, cut with an ellipsis.
  const titleLines =
    wrapped.length > 2
      ? [wrapped[0]!, fitLine(ctx, wrapped.slice(1).join(" "), WIDTH)]
      : wrapped;
  let y = 236 + size * 0.78;
  for (const line of titleLines) {
    // The loop's arrow in blue, the coins in ink.
    let at = LEFT;
    for (const part of line.split(/(⇄)/).filter(Boolean)) {
      at = part === "⇄" ? at + loopArrow(ctx, at, y, size) : runs(ctx, [[part, INK]], at, y);
    }
    y += size * 0.95;
  }
  y -= size * 0.95;

  // ---- the apps or the coin: logos and an italic line.
  const bylineY = y + 64;
  let x = LEFT;
  for (const icon of icons) {
    if (!icon) continue;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x + 20, bylineY - 12, 20, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(icon, x, bylineY - 32, 40, 40);
    ctx.restore();
    x += 54;
  }
  const bylineX = x + (x > LEFT ? 6 : 0);
  const byline = fit(
    ctx,
    card.byline,
    `italic 400 SIZE ${TEXT}`,
    34,
    26,
    RIGHT - bylineX,
  );
  ctx.fillStyle = INK_2;
  ctx.fillText(byline, bylineX, bylineY);

  // ---- the big figure beside its bars, between two rules.
  const heroTop = bylineY + 46;
  ctx.fillStyle = INK;
  ctx.fillRect(LEFT, heroTop, WIDTH, 2);
  face(ctx, `600 SIZE ${DATA}`, 24, 0.1);
  ctx.fillText(card.heroLabel.toUpperCase(), LEFT, heroTop + 54);
  let bigSize = 220;
  face(ctx, `800 SIZE ${HEAD}`, bigSize, -0.01);
  while (bigSize > 140 && ctx.measureText(card.heroText).width > 440)
    face(ctx, `800 SIZE ${HEAD}`, (bigSize -= 10), -0.01);
  const bigBase = heroTop + 70 + bigSize * 0.72;
  ctx.fillStyle = card.heroRisk ? RED : BLUE;
  ctx.fillText(card.heroText, LEFT - 4, bigBase);
  const bigRight = LEFT - 4 + ctx.measureText(card.heroText).width;
  face(ctx, `800 SIZE ${HEAD}`, bigSize * 0.42);
  ctx.fillText("%", bigRight + 6, bigBase - bigSize * 0.38);
  const barsLeft = Math.max(bigRight + bigSize * 0.42 * 0.5 + 40, LEFT + 480);
  const barsWidth = RIGHT - barsLeft;
  const barsTop = bigBase - bigSize * 0.72 + 8;
  const step = card.bars.length > 2 ? 54 : 80;
  card.bars.forEach((bar, i) => {
    const top = barsTop + i * step;
    const label = fit(
      ctx,
      bar.label,
      `400 SIZE ${DATA}`,
      card.bars.length > 2 ? 22 : 25,
      18,
      barsWidth,
    );
    ctx.fillStyle = INK_2;
    ctx.fillText(label, barsLeft, top + 22);
    ctx.fillStyle = BLUE_20;
    ctx.fillRect(barsLeft, top + 36, barsWidth, 16);
    ctx.fillStyle =
      bar.tone === "blue" ? BLUE : bar.tone === "sui" ? SUI : INK_3;
    ctx.fillRect(barsLeft, top + 36, barsWidth * bar.fill, 16);
  });
  const heroBottom = bigBase + 46;
  ctx.fillStyle = INK;
  ctx.fillRect(LEFT, heroBottom, WIDTH, 2);

  // ---- four facts in two rows, ruled.
  const half = WIDTH / 2;
  const rowHeight = 172;
  card.facts.slice(0, 4).forEach((fact, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const fx = LEFT + col * half + (col === 1 ? 30 : 0);
    const top = heroBottom + 2 + row * rowHeight;
    const width = half - 30;
    face(ctx, `600 SIZE ${DATA}`, 21, 0.1);
    ctx.fillStyle = INK_2;
    ctx.fillText(fact.label.toUpperCase(), fx, top + 44);
    let factSize = 60;
    face(ctx, `800 SIZE ${HEAD}`, factSize);
    while (factSize > 38 && ctx.measureText(fact.value).width > width)
      face(ctx, `800 SIZE ${HEAD}`, (factSize -= 2));
    ctx.fillStyle = fact.risk ? RED : INK;
    ctx.fillText(fact.value, fx, top + 110);
    face(ctx, `400 SIZE ${DATA}`, 23);
    ctx.fillStyle = INK_2;
    let note = fact.note;
    while (note.length > 1 && ctx.measureText(note).width > width)
      note = `${note.slice(0, -2)}…`;
    ctx.fillText(note, fx, top + 150);
    ctx.fillStyle = RULE;
    ctx.fillRect(LEFT, top + rowHeight - 1, WIDTH, 1);
  });
  const factsTop = heroBottom + 2;
  ctx.fillStyle = RULE;
  ctx.fillRect(LEFT + half, factsTop, 1, rowHeight * 2 - 1);
  const factsBottom = factsTop + rowHeight * 2;

  // ---- the APR along the leverage (a loop).
  if (card.ruler) {
    const r = card.ruler;
    const top = factsBottom + 46;
    face(ctx, `600 SIZE ${DATA}`, 19, 0.1);
    ctx.fillStyle = INK_2;
    ctx.fillText(r.label.toUpperCase(), LEFT, top);
    ctx.textAlign = "right";
    ctx.fillText(r.rangeText.toUpperCase(), RIGHT, top);
    ctx.textAlign = "left";
    const base = top + 70;
    for (const zone of r.zones) {
      const from = LEFT + WIDTH * Math.max(0, zone.from);
      const to = LEFT + WIDTH * Math.min(1, zone.to);
      ctx.save();
      ctx.beginPath();
      ctx.rect(from, base - 46, to - from, 46);
      ctx.clip();
      ctx.strokeStyle =
        zone.tone === "tight"
          ? CARD_INKS.redHair
          : "rgba(224, 58, 36, 0.16)";
      ctx.lineWidth = 6;
      for (let d = from - 60; d < to + 60; d += 12) {
        ctx.beginPath();
        ctx.moveTo(d, base);
        ctx.lineTo(d + 46, base - 46);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.fillStyle = INK;
    ctx.fillRect(LEFT, base - 30, 2, 30);
    ctx.fillRect(LEFT, base - 3, WIDTH, 3);
    ctx.fillStyle = BLUE;
    ctx.fillRect(LEFT, base - 6, WIDTH * r.at, 9);
    ctx.fillRect(
      Math.min(RIGHT - 18, Math.max(LEFT, LEFT + WIDTH * r.at - 9)),
      base - 17,
      18,
      30,
    );
    face(ctx, `500 SIZE ${DATA}`, 22);
    ctx.fillStyle = BLUE_DEEP;
    r.marks.forEach((text, i) => {
      const n = r.marks.length;
      ctx.textAlign =
        n === 1 ? "left" : i === 0 ? "left" : i === n - 1 ? "right" : "center";
      const at = n === 1 ? LEFT : LEFT + (WIDTH * i) / (n - 1);
      ctx.fillText(text, at, base + 44);
    });
    ctx.textAlign = "left";
  }

  // ---- the foot: the address, the rates' time and that it is not advice.
  const footY = CARD_HEIGHT - 58;
  face(ctx, `800 SIZE ${HEAD}`, 50, 0.01);
  const name = host.toUpperCase();
  const dot = name.indexOf(".");
  const urlRight = runs(
    ctx,
    dot > 0
      ? [
          [name.slice(0, dot), BLUE],
          [name.slice(dot), INK],
        ]
      : [[name, BLUE]],
    LEFT,
    footY,
  );
  face(ctx, `400 SIZE ${DATA}`, 18);
  ctx.fillStyle = INK_2;
  ctx.textAlign = "right";
  const fine = wrap(ctx, card.fine, Math.min(500, RIGHT - urlRight - 30));
  fine.forEach((line, i) =>
    ctx.fillText(line, RIGHT, footY - (fine.length - 1 - i) * 26),
  );
  ctx.textAlign = "left";
  return canvas;
}
