#!/bin/bash
# Puts the collector's latest rates.json on the published site without rebuilding the pages: the
# pages fetch /rates.json every minute, so their figures stay fresh between the 3-hourly builds.
# Run by sui-lending-rates-publish-rates.service as lendingrates (every 5 minutes). Uses the last
# build in app/site/dist; skips when a full publish holds the lock, when there is no build yet,
# when the last build failed its check (run/dist-unchecked), when the file is older than
# MAX_DATA_AGE_S or when it is what the site already has.
set -euo pipefail
umask 022

ROOT=/srv/sui-lending-rates
SITE="$ROOT/app/site"
RUN="$ROOT/run"
MAX_DATA_AGE_S=${MAX_DATA_AGE_S:-600}
export PATH="$ROOT/node/bin:$PATH"
export HOME="$RUN/wrangler-home" XDG_CONFIG_HOME="$RUN/wrangler-home/.config" WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true

status() { # status <ok|skipped|failed> <message>
  printf '{"atMs":%s,"status":"%s","message":"%s"}\n' "$(date +%s%3N)" "$1" "$2" > "$RUN/publish-rates-last.json.tmp"
  mv "$RUN/publish-rates-last.json.tmp" "$RUN/publish-rates-last.json"
}
trap 'status failed "line $LINENO"' ERR

# publish-site.sh rebuilds dist under the same lock; never upload a half-built folder.
exec 9>"$RUN/publish.lock"
if ! flock -n 9; then status skipped "a full publish is running"; exit 0; fi

src="$RUN/site-data/rates.json"
dist="$SITE/dist/rates.json"
if [[ ! -f "$dist" || ! -f "$SITE/dist/index.html" ]]; then status skipped "no build in dist"; exit 0; fi
# Set by publish-site.sh while dist holds a build that has not passed its check (or failed it):
# uploading it would publish pages the check refused. The site keeps its last good deploy.
if [[ -e "$RUN/dist-unchecked" ]]; then status skipped "the last build failed its check"; exit 0; fi
age=$(( $(date +%s) - $(stat -c %Y "$src") ))
if (( age > MAX_DATA_AGE_S )); then status skipped "rates.json is ${age}s old"; exit 0; fi
if cmp -s "$src" "$dist"; then status skipped "unchanged"; exit 0; fi

cp "$src" "$dist.tmp"
mv "$dist.tmp" "$dist"
cd "$SITE"
"$ROOT/tools/node_modules/.bin/wrangler" deploy --message "rates.json ${age}s old"
status ok "rates.json published, ${age}s old"
