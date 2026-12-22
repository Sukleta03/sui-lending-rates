# Third-party notices

## Fonts

The site uses three typefaces, installed from npm as `@fontsource` packages and copied into the
built site. All three are under the SIL Open Font License 1.1 (OFL-1.1); the full text is in the
`LICENSE` file of each package and at <https://openfontlicense.org>.

| Typeface | Package | Copyright |
| --- | --- | --- |
| IBM Plex Mono | `@fontsource/ibm-plex-mono` | Copyright 2017 IBM Corp. |
| Newsreader | `@fontsource-variable/newsreader` | Copyright 2020 The Newsreader Project Authors |
| Sofia Sans Extra Condensed | `@fontsource-variable/sofia-sans-extra-condensed` | Copyright 2019 The Sofia Sans Project Authors |

The wordmark in `site/src/lib/wordmark.ts` is made from outlines of Sofia Sans Extra Condensed,
re-spaced by hand.

## Logos and names

The logos in `site/public/icons` belong to their owners: the issuers of the coins and the teams
of the apps. They are used only to name those coins and apps. They were taken from the address in
a coin's on-chain metadata, from DefiLlama's icon host or from another public gateway. Product,
coin and company names are trademarks of their owners.

This project is not affiliated with, or endorsed by, the Sui Foundation, Mysten Labs or any app,
vault or token issuer it shows.

## Data sources

- **On-chain data** of Sui, read through a full node and Mysten Labs' public GraphQL service:
  rates, limits, risk terms, rewards, prices from the apps' own oracles, admin keys.
- **[DefiLlama](https://defillama.com)**, public API: size, fees, audits and incidents in the app
  profiles.
- **[Merkl](https://merkl.xyz)**, public API: reward campaigns paid off chain.
- **[Cetus](https://www.cetus.zone)** aggregator: swap quotes.
- **[CoinGecko](https://www.coingecko.com)**: the SUI price in the social bot's background.

Figures taken from these sources remain subject to their terms.

## Software

The npm packages this project depends on keep their own licences. See `package.json`,
`site/package.json` and the lock files.
