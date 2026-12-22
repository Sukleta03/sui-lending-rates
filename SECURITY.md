# Security

Report a vulnerability by e-mail to **dima.suklieta@gmail.com**. Please do not open a public
issue for it. Say what you found, how to reproduce it and what it lets someone do.

## In scope

- The code in this repository: the collector, the site, the Worker that receives problem reports
  (`site/worker/`), the social bot and the files in `deploy/`.
- The live site, [suiaprcompass.com](https://suiaprcompass.com): for example a way to inject
  content into a page, to abuse the report form, or to read something that should not be public.
- Wrong figures that could lead someone to lose money, if they come from a fault an attacker can
  cause.

## Out of scope

- The lending apps, vaults and tokens the site describes, and their contracts. Report those to
  their own teams.
- Sui, the public nodes and services the collector reads, and Cloudflare.
- Denial of service by volume, automated scanner output without a shown effect, and missing
  headers without a shown effect.

The project holds no funds, asks for no wallet and sends no transactions.

Please test against your own copy where you can, and do not load the live site or the public
services with automated requests. There is no bug bounty.
