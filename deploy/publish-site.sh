#!/bin/bash
# Builds the site from the collector's latest data files and publishes it to Cloudflare Workers.
# Run by sui-lending-rates-publish.service as lendingrates (every 3 hours). Cloudflare access:
# wrangler's own OAuth login under run/wrangler-home (made once with `wrangler login --device`,
# refreshed by wrangler), or CLOUDFLARE_API_TOKEN from /etc/sui-lending-rates/cloudflare.env.
# Refuses to publish data older than MAX_DATA_AGE_S: a stale page is worse than an old one kept.
set -euo pipefail
umask 022

ROOT=/srv/sui-lending-rates
SITE="$ROOT/app/site"
RUN="$ROOT/run"
MAX_DATA_AGE_S=${MAX_DATA_AGE_S:-1800}
export PATH="$ROOT/node/bin:$PATH"
export SITE_URL=${SITE_URL:-https://suiaprcompass.com}
# Wrangler keeps its settings and logs under HOME; no telemetry.
export HOME="$RUN/wrangler-home" XDG_CONFIG_HOME="$RUN/wrangler-home/.config" WRANGLER_SEND_METRICS=false WRANGLER_HIDE_BANNER=true
mkdir -p "$HOME"

status() { # status <ok|skipped|failed> <message>
  printf '{"atMs":%s,"status":"%s","message":"%s"}\n' "$(date +%s%3N)" "$1" "$2" > "$RUN/publish-last.json.tmp"
  mv "$RUN/publish-last.json.tmp" "$RUN/publish-last.json"
}
trap 'status failed "line $LINENO"' ERR

# publish-rates.sh uploads dist between builds; it waits out a build under this lock.
exec 9>"$RUN/publish.lock"
flock 9

# The collector rewrites its data files in DATA (SITE_RATES_PATH) every minute; the build reads a
# copy taken once, so every page and the sitemap carry the same moment. The collector replaces a
# file by rename, so each copy is a whole file.
DATA="$RUN/site-data"
age=$(( $(date +%s) - $(stat -c %Y "$DATA/rates.json") ))
if (( age > MAX_DATA_AGE_S )); then
  status skipped "rates.json is ${age}s old"
  echo "rates.json is ${age}s old (limit ${MAX_DATA_AGE_S}s): not publishing" >&2
  exit 1
fi
for f in rates.json history.json protocols.json; do
  cp "$DATA/$f" "$SITE/public/$f.tmp"
  mv "$SITE/public/$f.tmp" "$SITE/public/$f"
done

cd "$SITE"
# The build rewrites dist before its check runs: until the check passes, dist is marked unchecked and
# publish-rates.sh leaves it alone (a failed build stays marked until a later build passes).
touch "$RUN/dist-unchecked"
npm run build   # postbuild runs the agent-view check; a failure stops here
rm -f "$RUN/dist-unchecked"
"$ROOT/tools/node_modules/.bin/wrangler" deploy
status ok "published with data ${age}s old"
