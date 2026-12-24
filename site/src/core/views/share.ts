import { amountShown, plainAmount, shortUsd } from "../backend.ts";
import { percent, stamp } from "../data/format.ts";
import { appIconSrc, coinIconSrc } from "../icons.ts";
import type { FinderView } from "./earn/finder.ts";
import type { LoopReadyView } from "./loop/page.ts";

/**
 * The share card: a picture of a position or a deposit to post (Telegram, X), drawn in the browser
 * as the "press clipping" (style A): a masthead with the rates' time, a kicker, the pair as the
 * headline, the apps, the APR as the big figure beside two bars, four facts and, for a loop, the APR
 * along the leverage. Here are its words and figures; `lib/share-card.ts` draws them.
 *
 * "Show my amounts" off: the card is worked out at the page's starting amount (about $1,000, as
 * anyone opening the link sees it) and prints no amount of the visitor's, no coins and no dollars of
 * theirs; the link carries none. Facts of the pool itself (room left in it) stay.
 */

/** One bar beside the big figure: a part of a rate or a rate to compare with. */
export interface ShareBar {
  /** "This loop", "A plain eEARN deposit: 10.40%", "Interest 5.85%". */
  label: string;
  /** How much of the bar is filled, 0 to 1. */
  fill: number;
  /** The ink: blue (the figure itself), sui (rewards, the lighter spot) or grey (the comparison). */
  tone: "blue" | "sui" | "grey";
}

/** One of the four facts under the big figure. */
export interface ShareFact {
  /** "Leverage". */
  label: string;
  /** "×6.42". */
  value: string;
  /** The small line under it: "health 1.05". */
  note: string;
  /** Risk is set in red. */
  risk: boolean;
}

/** The APR along the leverage, for a loop: the slide rule of the page, flattened. */
export interface ShareRuler {
  /** "APR by leverage, today". */
  label: string;
  /** The rule's span: "×1 to ×6.4". */
  rangeText: string;
  /** Where the position sits, 0 (×1) to 1 (the highest leverage). */
  at: number;
  /** The stretches where the health turns watch or tight, 0 to 1. */
  zones: Array<{ from: number; to: number; tone: "watch" | "tight" }>;
  /** The APR read off at a few leverages: "10.40% at ×1". */
  marks: string[];
}

/** Everything the card shows. */
export interface ShareCard {
  /** "Saturday". */
  day: string;
  /** "12 Dec 2026 · 08:00 UTC". */
  dateText: string;
  /** "Stablecoins · my loop". */
  kicker: string;
  /** "eEARN / USDC ⇄ USDT / USDC". */
  title: string;
  /** "on Current · Ember and Current". */
  byline: string;
  /** Logos before the byline, site addresses of 128 px files; at most three. */
  icons: string[];
  /** "Net APR". */
  heroLabel: string;
  /** "25.03", without the % sign; a true minus for a loss. */
  heroText: string;
  /** True for a loss: the figure is set in red. */
  heroRisk: boolean;
  /** One to three bars. */
  bars: ShareBar[];
  /** Four facts, in pairs. */
  facts: ShareFact[];
  /** The APR along the leverage; `null` for a deposit. */
  ruler: ShareRuler | null;
  /** The fine print by the address: the rates' time and that it is not advice. */
  fine: string;
}

/** A card with what goes with it: the post's words and the address it links to. */
export interface SharePost {
  card: ShareCard;
  /** The post's words, without the link (it goes on its own: share sheets and Telegram want it apart). */
  text: string;
  /** The site's address of the same position, from the root: "/loop/…?x=6.42&d=940", "/earn/usdc". */
  path: string;
  /** A file name for the picture: "sui-apr-compass-eearn-loop.png". */
  fileName: string;
}

/** The card's fine print ends with this. */
export const SHARE_FINE_END = "They change every few minutes. Not financial advice.";

const DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

/** The masthead's day and date of the rates' time. */
function masthead(atMs: number): { day: string; dateText: string } {
  return {
    day: DAYS[new Date(atMs).getUTCDay()]!,
    dateText: stamp(atMs).replace(", ", " · "),
  };
}

/** Dollars about: "≈ $1,002" from $10, "≈ $4.35" below. */
function aboutUsd(usd: number): string {
  const shown =
    Math.abs(usd) >= 10
      ? `$${Math.round(Math.abs(usd)).toLocaleString("en-US")}`
      : `$${Math.abs(usd).toFixed(2)}`;
  return `≈ ${usd < 0 ? "−" : ""}${shown}`;
}

/** A percent with a true minus: "−3.20". */
function signedPercent(fraction: number): string {
  return percent(fraction).replace('-', '−');
}

/** A fraction of a bar, kept within 0 and 1. */
function share(part: number, whole: number): number {
  return whole > 0 ? Math.min(1, Math.max(0, part / whole)) : 0;
}

/** A file name from words: "sui-apr-compass-eearn-loop.png". */
function fileNameOf(words: string): string {
  return `sui-apr-compass-${words
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}.png`;
}

/**
 * `href` with the position in its query: the leverage (`x`) and the amount typed (`d`), each left out
 * when `null` (the leverage the page opens at, the starting amount). `sharedSettings` reads them back.
 */
export function withPosition(href: string, leverage: number | null, amountText: string | null): string {
  const url = new URL(href);
  const amount = amountText === null ? "0" : amountParam(amountText);
  if (leverage === null) url.searchParams.delete("x");
  else url.searchParams.set("x", leverageParam(leverage));
  if (Number(amount) > 0) url.searchParams.set("d", amount);
  else url.searchParams.delete("d");
  return url.href;
}

/** An amount as the link carries it: no separators, no dot left at the end ("1000." is 1000). */
function amountParam(text: string): string {
  return (plainAmount(text) || "0").replace(/^\./, "0.").replace(/\.$/, "");
}

/** The leverage as the link carries it: two decimals, no trailing zeros ("6.42", "3"). */
function leverageParam(leverage: number): string {
  return String(Number(leverage.toFixed(2)));
}

/** Where a loop's page is and what the slider and the amount field hold. */
export interface LoopShareInput {
  /** The page's view. */
  view: LoopReadyView;
  /** The page's address without the query: "/loop/…". */
  pathname: string;
  /** The loop's id when the address names it (`/loop?s=<id>`, a loop without a page of its own), else `null`. */
  loopParam?: string | null;
  /** What the start coin pays as a plain deposit in the app the loop starts in, a fraction. */
  plainApr: number;
  /** The APR for `LISTED_LOOP_USD` at whole leverages (the slide rule's lower scale). */
  scale: ReadonlyArray<{ value: number; text: string }>;
  /** The health's stretches along the leverage. */
  zones: ReadonlyArray<{ from: number; to: number; tone: "watch" | "tight" }>;
  /** When the rates were published, ms. */
  atMs: number;
  /** False leaves the visitor's amounts out of the card, the text and the link (pass the view at the starting amount). */
  showAmounts: boolean;
  /** False for the page's own preview, which anyone may share: the card names the loop, not someone's. */
  own?: boolean;
}

/** The card, the post and the link of a loop position. */
export function loopShare({
  view,
  pathname,
  loopParam = null,
  plainApr,
  scale,
  zones,
  atMs,
  showAmounts,
  own = true,
}: LoopShareInput): SharePost {
  const { head, position } = view;
  const { leverage, amount } = position;
  const net = position.netAprValue;
  const first = amount.symbol;
  const group = view.group?.name ?? null;

  // The nearest liquidation by price, the one the card names; none when no loan falls with a price.
  const nearest = position.liquidations
    .filter((risk) => risk.buffer !== null && risk.coin !== null)
    .reduce<(typeof position.liquidations)[number] | null>(
      (least, risk) =>
        least === null || risk.buffer! < least.buffer! ? risk : least,
      null,
    );
  const liquidation: ShareFact =
    nearest === null
      ? {
          label: "Liquidated if",
          value: "Not by price",
          note: position.plainText !== null ? "there is no loan" : "only if the debt outgrows the deposit",
          risk: false,
        }
      : {
          label: "Liquidated if",
          value: `${nearest.coin} −${percent(Math.max(0, nearest.buffer!))}%`,
          note: `${nearest.note ?? ""}, on ${nearest.app}`.replace(/^, /, ""),
          risk: true,
        };
  const leverageFact: ShareFact = {
    label: "Leverage",
    value: leverage.text,
    note: `health ${position.health.text}`,
    risk: false,
  };
  const cost = position.openingCost;
  const facts: ShareFact[] = showAmounts
    ? [
        leverageFact,
        {
          label: "I put in",
          value: `${amount.shown} ${first}`,
          note: aboutUsd(amount.usd),
          risk: false,
        },
        {
          label: "Earns a year",
          value: position.earn.text,
          note:
            position.earn.usdText === null
              ? "at today’s rates"
              : `${aboutUsd(position.earn.usd)}, at today’s rates`,
          risk: net < 0,
        },
        liquidation,
      ]
    : [
        leverageFact,
        {
          label: "Vs a plain deposit",
          value: `${net - plainApr < 0 ? "−" : "+"}${percent(Math.abs(net - plainApr))} pts`,
          note:
            plainApr > 0 && net > 0
              ? `${(net / plainApr).toFixed(1)} times the rate`
              : `a plain deposit pays ${signedPercent(plainApr)}%`,
          risk: net < plainApr,
        },
        {
          label: "Opening cost",
          value: cost === null ? "None" : cost.text,
          note: cost?.closingText ?? "once, when it is opened",
          risk: false,
        },
        liquidation,
      ];

  // The rule: four readings at most, spread along it, the last at the highest leverage.
  const span = leverage.max - leverage.min || 1;
  const picks =
    scale.length <= 4
      ? scale
      : [0, 1, 2, 3].map(
          (i) => scale[Math.round((i * (scale.length - 1)) / 3)]!,
        );
  const ruler: ShareRuler = {
    label: "APR by leverage, today",
    rangeText: `×1 to ${leverage.maxText}`,
    at: Math.min(1, Math.max(0, (leverage.value - leverage.min) / span)),
    zones: zones.map((zone) => ({
      from: (zone.from - leverage.min) / span,
      to: (zone.to - leverage.min) / span,
      tone: zone.tone,
    })),
    marks: picks.map(
      (mark) =>
        `${mark.text} at ×${Number.isInteger(mark.value) ? mark.value : mark.value.toFixed(1)}`,
    ),
  };

  const icons = [
    ...new Set(
      head.apps
        .map((app) => app.iconSrc)
        .filter((src): src is string => src !== null),
    ),
  ].slice(0, 3);
  const apps = [...new Set(head.apps.map((app) => app.name))].join(" + ");
  const swaps = cost !== null && cost.closingText !== null;
  const query = new URLSearchParams({
    ...(loopParam ? { s: loopParam } : {}),
    x: leverageParam(leverage.value),
    ...(showAmounts ? { d: amountParam(amount.text) } : {}),
  });
  return {
    card: {
      ...masthead(atMs),
      kicker: `${group ?? "Loop"} · ${own ? "my " : ""}${group ? "loop" : "position"}`,
      title: head.title,
      byline: head.appsText,
      icons,
      heroLabel: "Net APR",
      heroText: signedPercent(net),
      heroRisk: net < 0,
      bars: [
        {
          label: position.plainText !== null ? "No loan, at ×1" : "This loop",
          fill: net > 0 ? share(net, Math.max(net, plainApr)) : 0,
          tone: "blue",
        },
        {
          label: `A plain ${first} deposit: ${signedPercent(plainApr)}%`,
          fill: plainApr > 0 ? share(plainApr, Math.max(net, plainApr)) : 0,
          tone: "grey",
        },
      ],
      facts,
      ruler,
      fine: `Rates of ${stamp(atMs)}${swaps ? ", before swap costs" : ""}. ${SHARE_FINE_END}`,
    },
    text: `My ${position.plainText !== null ? `plain ${first} deposit` : `${first} loop`} on Sui: ${signedPercent(net)}% APR ${position.plainText !== null ? "" : `at ${leverage.text} `}on ${position.plainText !== null ? position.spread[0]!.name : apps}. Rates of ${stamp(atMs)}. Today’s figures:`,
    path: `${pathname}?${query}`,
    fileName: fileNameOf(`${first} loop`),
  };
}

/** The card, the post and the link of the best deposit for a coin, as the finder shows it. */
export function depositShare(
  view: FinderView,
  showAmounts: boolean,
): SharePost {
  const { symbol, split, offers } = view;
  const bestAt = offers.findIndex(
    (offer) => offer.protocol === view.bestProtocol,
  );
  const best = offers[bestAt];
  // The next offer down the ranking: never a higher rate, even when the top pool has no room.
  const next = offers[bestAt + 1] ?? null;
  const topFits = offers[0]?.protocol === view.bestProtocol;
  const count = offers.length;
  const atMs = view.updatedAtMs;

  const bars: ShareBar[] = [
    {
      label: `Interest ${split.interestAprText}%`,
      fill: share(split.interestApr, view.apr),
      tone: "blue",
    },
    ...(split.hasRewards
      ? [
          {
            label: `Bonus rewards ${split.rewardAprText}%`,
            fill: share(split.rewardApr, view.apr),
            tone: "sui" as const,
          },
        ]
      : []),
    ...(split.hasGrowth
      ? [
          {
            label: `Price growth ${split.tokenAprText}%`,
            fill: share(split.tokenApr, view.apr),
            tone: "grey" as const,
          },
        ]
      : []),
  ];
  const nextFact: ShareFact = next
    ? {
        label: "Next best",
        value: `${next.aprText}%`,
        note: next.name,
        risk: false,
      }
    : {
        label: "Next best",
        value: "None",
        note: "no other app pays it",
        risk: false,
      };
  const roomFact: ShareFact =
    view.roomUsd === null
      ? {
          label: "Room left there",
          value: "No cap",
          note: "no deposit limit",
          risk: false,
        }
      : {
          label: "Room left there",
          value: shortUsd(view.roomUsd, "down"),
          note: "before the deposit cap",
          risk: !view.fits,
        };
  const facts: ShareFact[] = showAmounts
    ? [
        {
          label: "I deposit",
          value: `${amountShown(view.amount)} ${symbol}`,
          note: aboutUsd(view.heldUsd),
          risk: false,
        },
        {
          label: "Earns a year",
          value: `${view.earnings.earnedText} ${symbol}`,
          note: `${aboutUsd(view.earnings.earnedUsd)}, at today’s rates`,
          risk: false,
        },
        nextFact,
        roomFact,
      ]
    : [
        {
          label: "Places compared",
          value: String(count),
          note: `every app on Sui that pays ${symbol}`,
          risk: false,
        },
        nextFact,
        roomFact,
        split.hasRewards
          ? {
              label: "Bonus share",
              value: `${Math.round(share(split.rewardApr, view.apr) * 100)}%`,
              note: "of the rate, and bonuses end",
              risk: false,
            }
          : {
              label: "Bonus share",
              value: "None",
              note: "all of it is interest",
              risk: false,
            },
      ];

  // Without the amounts, a coin with a page of its own links there; else the finder, set to the coin.
  const query = new URLSearchParams({
    coin: symbol,
    ...(showAmounts ? { d: amountParam(view.amount) } : {}),
  });
  const path =
    !showAmounts && view.pageHref !== null ? view.pageHref : `/earn?${query}`;
  return {
    card: {
      ...masthead(atMs),
      kicker: `Deposit · best place for ${showAmounts ? "my " : ""}${symbol}`,
      title: `${symbol} on ${view.appName}`,
      byline: topFits
        ? `the best of ${count} places to deposit it on Sui`
        : `the best with room for this amount, of ${count} places on Sui`,
      icons: [
        coinIconSrc(symbol),
        best ? appIconSrc(best.protocol) : null,
      ].filter((src): src is string => src !== null),
      heroLabel: "APR",
      heroText: view.aprText,
      heroRisk: false,
      bars,
      facts,
      ruler: null,
      fine: `Rates of ${stamp(atMs)}. ${SHARE_FINE_END}`,
    },
    text: `${symbol} pays ${view.aprText}% a year on ${view.appName}, the best of ${count} places on Sui. Rates of ${stamp(atMs)}. Compare:`,
    path,
    fileName: fileNameOf(`${symbol} deposit`),
  };
}

/**
 * What a shared address asks the page to show, read once in the browser: the leverage (`x`) and the
 * amount (`d`) of a loop, the coin and the amount of a deposit. Anything that does not read as a
 * positive number is left out; the page then starts as it would anyway.
 */
export function sharedSettings(search: string): {
  leverage: number | null;
  amount: string | null;
  coin: string | null;
} {
  const query = new URLSearchParams(search);
  const number = (key: string) => {
    const raw = query.get(key);
    if (raw === null || !/^\d{1,9}(\.\d{1,8})?$/.test(raw)) return null;
    return Number(raw) > 0 ? raw : null;
  };
  const leverage = number("x");
  const coin = query.get("coin");
  return {
    leverage: leverage === null ? null : Number(leverage),
    amount: number("d"),
    coin: coin && /^[A-Za-z0-9.]{1,20}$/.test(coin) ? coin : null,
  };
}
