/// <reference types="vite/client" />
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { noteMarkets } from "../site/src/core/data/apps.ts";
import { stamp } from "../site/src/core/data/format.ts";
import type { SiteCoin, SiteOffer, SiteRates } from "../src/site/types.ts";
import { allLoops, plainOf } from "../site/src/core/data/strategy.ts";
import { finderView } from "../site/src/core/views/earn/finder.ts";
import { loopModels, loopPageView, type LoopReadyView } from "../site/src/core/views/loop/page.ts";
import {
  depositShare,
  loopShare,
  SHARE_FINE_END,
  sharedSettings,
} from "../site/src/core/views/share.ts";

const rates = JSON.parse(
  readFileSync(resolve(__dirname, "../site/public/rates.json"), "utf8"),
) as SiteRates;
noteMarkets(rates);

/** A loop with a price liquidation and room to lever, at its highest leverage, typed at `amount`. */
function readyLoop(amount: string): { view: LoopReadyView; plain: number } {
  for (const top of allLoops(rates)) {
    const view = loopPageView(loopModels(top.id, rates, 1, amount), {
      id: top.id,
      rates,
      history: undefined,
      past: [],
      range: 180,
      nowMs: null,
    });
    if (
      view.status === "ready" &&
      view.position.leverage.max > 2 &&
      view.position.liquidations.some((risk) => risk.coin !== null)
    ) {
      return { view, plain: plainOf(top, rates) };
    }
  }
  throw new Error("no loop with a price liquidation in the rates");
}

const AT = Date.UTC(2026, 11, 12, 8, 0);

function loopPost(showAmounts: boolean, amount = "9876.5") {
  const { view, plain } = readyLoop(amount);
  const post = loopShare({
    view,
    pathname: "/loop/some-loop",
    plainApr: plain,
    scale: [
      { value: 1, text: "10.40%" },
      { value: 2, text: "15.64%" },
      { value: 3, text: "18.00%" },
      { value: 4, text: "22.02%" },
      { value: 5, text: "24.00%" },
      { value: 6.4, text: "26.60%" },
    ],
    zones: [
      {
        from: view.position.leverage.max - 1,
        to: view.position.leverage.max,
        tone: "tight",
      },
    ],
    atMs: AT,
    showAmounts,
  });
  return { view, plain, post };
}

describe("the share card of a loop", () => {
  it("dates the card, names the pair and its apps, and prints the net APR as the big figure", () => {
    const { view, post } = loopPost(true);
    expect(post.card.day).toBe("Saturday");
    expect(post.card.dateText).toBe("12 Dec 2026 · 08:00 UTC");
    expect(post.card.title).toBe(view.head.title);
    expect(post.card.byline).toBe(view.head.appsText);
    expect(`${post.card.heroText}%`).toBe(
      view.position.netApr.text.replace("-", "−"),
    );
    expect(post.card.fine).toMatch(
      new RegExp(`^Rates of ${stamp(AT)}.*${SHARE_FINE_END}$`),
    );
    expect(post.card.icons.length).toBeGreaterThan(0);
    expect(post.card.icons.length).toBeLessThanOrEqual(3);
  });

  it("shows the amount, the earnings and the nearest liquidation, and links to the same amount and leverage", () => {
    const { view, post } = loopPost(true);
    const facts = Object.fromEntries(
      post.card.facts.map((fact) => [fact.label, fact]),
    );
    expect(facts["I put in"]!.value).toBe(
      `9,876.5 ${view.position.amount.symbol}`,
    );
    expect(facts["Earns a year"]!.value).toBe(view.position.earn.text);
    expect(facts["Liquidated if"]!.value).toMatch(/^\S+ −\d+\.\d\d%$/);
    expect(facts["Liquidated if"]!.risk).toBe(true);
    const leverage = String(Number(view.position.leverage.value.toFixed(2)));
    expect(post.path).toBe(`/loop/some-loop?x=${leverage}&d=9876.5`);
    expect(post.text).toContain(
      `${post.card.heroText}% APR at ${view.position.leverage.text}`,
    );
    expect(post.text).not.toContain("http");
  });

  it("leaves every amount and dollar figure out of the card, the text and the link when amounts are hidden", () => {
    const { view, post } = loopPost(false);
    const everything = JSON.stringify(post);
    expect(everything).not.toContain("9876");
    expect(everything).not.toContain(view.position.earn.text);
    expect(everything).not.toContain("$");
    expect(post.path).not.toContain("d=");
    expect(post.card.facts.map((fact) => fact.label)).toEqual([
      "Leverage",
      "Vs a plain deposit",
      "Opening cost",
      "Liquidated if",
    ]);
  });

  it("keeps the loop id of a page without its own address, and drops a dot left at the end of the amount", () => {
    const { view, plain } = readyLoop("250.");
    const post = loopShare({
      view,
      pathname: "/loop",
      loopParam: "loop:navi.USDC:navi.USDT",
      plainApr: plain,
      scale: [],
      zones: [],
      atMs: AT,
      showAmounts: true,
    });
    expect(post.path).toMatch(
      /^\/loop\?s=loop%3Anavi\.USDC%3Anavi\.USDT&x=[\d.]+&d=250$/,
    );
  });

  it("reads the APR off the rule at four leverages at most, the highest last, and places the position on it", () => {
    const { post } = loopPost(true);
    // Six readings: the first, two spread between, the last.
    expect(post.card.ruler!.marks).toEqual([
      "10.40% at ×1",
      "18.00% at ×3",
      "22.02% at ×4",
      "26.60% at ×6.4",
    ]);
    expect(post.card.ruler!.at).toBe(1);
    expect(post.card.ruler!.zones[0]!.to).toBeCloseTo(1);
  });
});

describe("the share card of a deposit", () => {
  const offer = (overrides: Partial<SiteOffer>): SiteOffer => ({
    protocol: "navi",
    interestApr: 0.01,
    rewardApr: 0,
    totalApr: 0.01,
    roomUsd: null,
    suppliedUsd: 1_000_000,
    ...overrides,
  });
  const usdc: SiteCoin = {
    coinType: "0x1::usdc::USDC",
    symbol: "USDC",
    kind: "token",
    priceUsd: 1,
    suppliedUsd: 10_000_000,
    offers: [
      offer({
        protocol: "current",
        interestApr: 0.0585,
        rewardApr: 0.0447,
        totalApr: 0.1032,
        roomUsd: 2_100_000,
      }),
      offer({
        protocol: "navi",
        interestApr: 0.0793,
        totalApr: 0.0793,
        roomUsd: 34_000_000,
      }),
      offer({
        protocol: "suilend",
        interestApr: 0.0306,
        rewardApr: 0.002,
        totalApr: 0.0326,
        roomUsd: null,
      }),
    ],
  };
  const deposit = {
    updatedAtMs: AT,
    coins: [usdc],
    legs: [],
    pairs: [],
  } as unknown as SiteRates;

  it("prints the best rate split into interest and rewards, the next best and the room left", () => {
    const post = depositShare(finderView(deposit, "USDC", "1000")!, true);
    expect(post.card.heroText).toBe("10.32");
    expect(post.card.title).toBe("USDC on Current");
    expect(post.card.byline).toBe("the best of 3 places to deposit it on Sui");
    expect(post.card.bars.map((bar) => bar.label)).toEqual([
      "Interest 5.85%",
      "Bonus rewards 4.47%",
    ]);
    expect(
      post.card.facts.map((fact) => `${fact.label}: ${fact.value}`),
    ).toEqual([
      "I deposit: 1,000 USDC",
      "Earns a year: 103.20 USDC",
      "Next best: 7.93%",
      "Room left there: $2.1M",
    ]);
    expect(post.path).toBe("/earn?coin=USDC&d=1000");
    expect(post.text).toBe(
      `USDC pays 10.32% a year on Current, the best of 3 places on Sui. Rates of ${stamp(AT)}. Compare:`,
    );
    expect(post.card.ruler).toBeNull();
  });

  it("names the next offer down the ranking as the next best, never the fuller pool that pays more", () => {
    const post = depositShare(finderView(deposit, "USDC", "3000000")!, true);
    expect(post.card.title).toBe("USDC on NAVI");
    expect(
      post.card.facts.find((fact) => fact.label === "Next best")!.value,
    ).toBe("3.26%");
    expect(
      post.card.facts.find((fact) => fact.label === "Room left there")!.value,
    ).toBe("$34M");
  });

  it("keeps the amount out when amounts are hidden, and links to the coin's own page", () => {
    const post = depositShare(finderView(deposit, "USDC", "1000")!, false);
    const everything = JSON.stringify(post);
    expect(everything).not.toContain("1000");
    expect(everything).not.toContain("103.2");
    expect(post.path).toBe("/earn/usdc");
    expect(post.card.kicker).toBe("Deposit · best place for USDC");
  });

  it("links to the finder set to the coin when the coin has no page, or when the amounts are shown", () => {
    const view = finderView(deposit, "USDC", "1000")!;
    expect(depositShare({ ...view, pageHref: null }, false).path).toBe(
      "/earn?coin=USDC",
    );
    expect(depositShare(view, true).path).toBe("/earn?coin=USDC&d=1000");
  });
});

describe("a shared address", () => {
  it("reads the leverage, the amount and the coin, and drops anything that is not a positive number", () => {
    expect(sharedSettings("?x=6.42&d=940")).toEqual({
      leverage: 6.42,
      amount: "940",
      coin: null,
    });
    expect(sharedSettings("?coin=USDC&d=1000.5")).toEqual({
      leverage: null,
      amount: "1000.5",
      coin: "USDC",
    });
    expect(sharedSettings("?x=-2&d=1e9&coin=<b>")).toEqual({
      leverage: null,
      amount: null,
      coin: null,
    });
    expect(sharedSettings("?x=0&d=0")).toEqual({
      leverage: null,
      amount: null,
      coin: null,
    });
    expect(sharedSettings("")).toEqual({
      leverage: null,
      amount: null,
      coin: null,
    });
  });
});
