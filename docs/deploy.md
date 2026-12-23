# Deploy

`deploy/` holds the systemd units, scripts and PostgreSQL settings for one Linux server. The
collector and the database run there; the site is static and served by Cloudflare Workers.

```
collector (every minute) ─► PostgreSQL
        └─► run/site-data/*.json ─► publish-rates (5 min) ─► Cloudflare ─► visitors
                                └─► publish-site (3 h, full build) ─┘
```

The paths and names below are the ones in the files: the root `/srv/sui-lending-rates`, the user
`lendingrates`.

## Server layout

| Path | Holds |
| --- | --- |
| `/srv/sui-lending-rates/app/` | the code, with its revision in `app/REVISION` |
| `/srv/sui-lending-rates/node/` | Node.js 24 from nodejs.org, checksum verified |
| `/srv/sui-lending-rates/tools/` | wrangler |
| `/srv/sui-lending-rates/pgdata/` | the database cluster |
| `/srv/sui-lending-rates/backups/` | the last local copies |
| `/srv/sui-lending-rates/run/` | data files, status files, locks |
| `/etc/sui-lending-rates/` | env files and keys, see `deploy/*.example` |

A volume of its own (50 GB is plenty) keeps a full disk from affecting anything else on the host.

## Database

PostgreSQL 16 with TimescaleDB (2.18 or newer; 2.32 is in use) from Timescale's apt repository, in
a cluster of its own (`16/rates`) with its data on the project's volume. It listens on a unix
socket only, with peer authentication, so no password exists. Settings are in
`deploy/postgresql/`. See [storage.md](storage.md).

## Isolation and limits

The user `lendingrates` has no shell and no sudo. The collector's unit makes the system read-only,
hides home directories, the database directory and the backups, and allows writes only to `app/`
and `run/`. To hide what else lives on a host, add a drop-in like
`deploy/host-isolation.conf.example`; it is not applied automatically. The collector is limited to
1 GB and one core, PostgreSQL to 4 GB and two cores
(`deploy/postgresql/postgresql@16-rates.limits.conf`), both niced.

The collector reads a Sui node named by `SUI_GRPC_URL` (`deploy/collector.env.example`). See
[architecture.md](architecture.md#load-on-the-node) for the load it puts on it.

`collector.env` also sets `SITE_RATES_PATH` under `run/site-data/`: the collector keeps
`rates.json`, `history.json` and `protocols.json` there, outside the code.

## Running the collector

```
npm run migrate             # once, and after every update
npm run collect             # the service: one pass per minute until stopped
npm run collect -- --once   # a single pass, then exit
```

Passes land on round timestamps. A failed pass is logged and the loop goes on. A pass that
overruns skips the ticks it missed. A pass that hangs for 90% of the interval makes the process
exit with an error, so the service manager starts a clean one. The first pass after a start reads
everything cold and gets 5 minutes. The daily history (hourly check) and the app profiles (once a
day) run in the same process, in the background.

## Update

1. Unpack `git archive HEAD src test deploy package.json package-lock.json tsconfig.json site` into
   a folder under `run/`, as `lendingrates`.
2. `rsync -a --delete` it over `app/`, leaving out `/.npm`, `/node_modules`,
   `/site/node_modules`, `/site/dist`, `/site/.astro`, `/site/public/*.json` and `/REVISION`.
3. Write the revision to `app/REVISION`.
4. `npm ci` in `app/` and `app/site/` if the lock files changed, then `npm run migrate`.
5. Restart `sui-lending-rates-collector`. Copy a changed unit file to `/etc/systemd/system/`; any
   drop-ins of the host and `cloudflare.env` have to be there first.

## Publishing the site

The site is Cloudflare Workers static assets; its settings are in `site/wrangler.jsonc` (the
`workers.dev` address is off). The free plan is enough.

**Full build** (`sui-lending-rates-publish.timer`, every 3 hours, `deploy/publish-site.sh`):

- refuses data older than 30 minutes;
- copies the three data files into `site/public/` once, so every page carries the same moment;
- builds with `SITE_URL` set (about 30 seconds of one core and 0.7 GB, plus about 40 seconds for
  the link preview images) and runs `wrangler deploy`, which uploads only changed files;
- does not publish a build that fails the agent-view check or has an unreadable data file: the
  site keeps its last version.

**Rates only** (`sui-lending-rates-publish-rates.timer`, every 5 minutes,
`deploy/publish-rates.sh`): copies the latest `rates.json` into the last build's `dist/` and
deploys. Pages fetch `/rates.json` every minute, so their figures are at most about five minutes
old; the text search engines read is refreshed with each full build. It skips a file older than 10
minutes or unchanged. The two scripts share `run/publish.lock`, so a half-built `dist/` is never
uploaded. `publish-site.sh` marks `dist/` with `run/dist-unchecked` from the start of a build until
the check passes, and `publish-rates.sh` skips while the mark is there.

Results of the last runs are in `run/publish-last.json` and `run/publish-rates-last.json`. To
publish now: `sudo systemctl start sui-lending-rates-publish`.

**Cloudflare access** is either wrangler's own OAuth login (`wrangler login --device`, kept under
`run/wrangler-home/`) or an API token in `/etc/sui-lending-rates/cloudflare.env`, which also names
the account (`deploy/cloudflare.env.example`).

Turn "Always Use HTTPS" on for the zone, or search engines list `http://` copies.

## The report form

The same deploy carries a small Worker (`site/worker/`) that answers `POST /api/report` and hands
everything else to the static files. It checks a report (JSON only, at most 8 KB, an origin in
`REPORT_ORIGINS`, a honeypot field, at least 3 seconds after the dialog opened) and mails it as
plain text through Cloudflare Email Sending from the address in `REPORT_FROM` to the one in
`REPORT_TO` (binding `EMAIL`). The free plan sends only to verified addresses, so Email Routing
must be on for the domain with that address verified. The Worker logs and keeps nothing.

Because `wrangler deploy` bundles the Worker, the 5-minute upload redeploys it too, and a Worker
that fails to bundle would also stop the rates. Kill switch: the variable `REPORTS_OFF="1"`; the
dialog then offers a mail link instead.

## Backups

`deploy/backup.sh`, daily at about 03:17 UTC: `pg_dump -Fc`, a `pg_restore -l` check, encryption
with [age](https://age-encryption.org) to a public key
(`/etc/sui-lending-rates/backup-recipient.txt`), then an upload with rclone when
`/etc/sui-lending-rates/rclone.conf` exists. Keep the private key off the server, so the server
cannot read its own backups.

Every copy goes to `daily/`, Sunday's also to `weekly/`, the 1st of a month's also to `monthly/`.
Retention is set by the bucket's lifecycle rules per prefix. Note that a storage key that may only
write can still be allowed to delete (Backblaze B2's "Write Only" keys are); object lock on the
bucket prevents that. The last three copies also stay in `backups/`; `run/backup-last.json` says
how the last run went.

Restore:

```
age -d -i backup-age-key.txt lending_rates-<time>.dump.age > db.dump
createdb -O lendingrates lending_rates_restored
psql -d lending_rates_restored -c "CREATE EXTENSION timescaledb" -c "SELECT timescaledb_pre_restore()"
pg_restore -d lending_rates_restored --no-owner db.dump      # never with -j
psql -d lending_rates_restored -c "SELECT timescaledb_post_restore()"
```

## What a fork must change

The files name this project's own domain, addresses and accounts. Change them before you deploy:

| What | Where |
| --- | --- |
| Domain | `site/wrangler.jsonc` (`routes`, `REPORT_ORIGINS`, `REPORT_FROM`, `allowed_sender_addresses`), `deploy/publish-site.sh` (`SITE_URL` default), `src/cli/social.ts` (`SITE_URL` default), the comment in `deploy/cloudflare.env.example` |
| Contact e-mail | `site/src/core/data/seo.ts` (`SITE_CONTACT_EMAIL`), `site/wrangler.jsonc` (`REPORT_TO`, `destination_address`), `SECURITY.md` |
| X handle | `site/src/core/data/seo.ts` (`SITE_X`) |
| Link to the source code | `site/src/core/data/seo.ts` (`SOURCE_URL`) |
| Worker name | `site/wrangler.jsonc` (`name`) |
| Site name, logo and icons | `site/src/core/data/seo.ts` (`SITE_NAME`) and every other place `git grep "Sui APR Compass"` finds, the wordmark (`site/src/lib/wordmark.ts`), `site/public/favicon.*`, `apple-touch-icon.png`, `og.png`, the file names in `site/src/core/views/share.ts` |
| Privacy policy and terms | `site/src/core/views/legal.ts`: they describe this site and its operator |
| Server paths and user | `deploy/` (`/srv/sui-lending-rates`, `lendingrates`) |
| Backup bucket | `deploy/backup.sh` (`BACKUP_REMOTE`) |

A check: `git grep -nE "suiaprcompass|suklieta|sui-apr-compass|Sui APR Compass"`.

`SITE_URL` also controls indexing: a build without it asks search engines to stay away
([site.md](site.md#search-engines-and-answer-engines)).

## Watching the live site

`.github/workflows/freshness.yml` asks the live site every three hours, from GitHub, how old its
rates and pages are, and fails when the rates are over 40 minutes old or the pages over 8 hours.
GitHub mails about a failed run. It only runs in this repository; a fork changes the address in it.
