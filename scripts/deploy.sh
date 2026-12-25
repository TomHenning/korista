#!/usr/bin/env bash
# Builds the app and deploys it to Cloudflare: the site to Pages and the files Worker.
# Used by .github/workflows/ci.yml and by deploy/action.yml, which installation repositories
# call (see docs/RELEASES.md). Run it from the repository root after `npm install`.
#
# Required environment:
#   CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID
#   VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, VITE_FILES_API_URL, VITE_VAPID_PUBLIC_KEY
#   APP_ORIGIN, VAPID_SUBJECT
# Optional:
#   VITE_CHOIR_NAME, VITE_CHOIR_SHORT_NAME   the choir's name in the app and the calendar feed (default: Koret)
#   VITE_BRAND_COLOR, VITE_BRAND_COLOR_DARK  brand colour #rrggbb, light and dark mode (docs/DESIGN-SYSTEM.md)
#   VITE_DEFAULT_LANGUAGE                    nb or en, when the browser asks for neither (default: en)
#   PAGES_PROJECT                            Cloudflare Pages project (default: korista)
#   BRANDING_DIR                             folder whose *.png files replace the defaults in public/
#   WORKER_NAME, R2_BUCKET                   files Worker and R2 bucket names (default: wrangler.toml)
#   VITE_DEMO_PASSWORD                       only for the public demo (docs/DEMO.md); also makes the Worker read-only
#   VITE_TURNSTILE_SITE_KEY                  only for the public demo: Cloudflare Turnstile before its logins
#   SUPABASE_ACCESS_TOKEN                    deploys the send-push Edge Function too (needs the Supabase CLI)
#
# Database migrations are NOT applied here: run them by hand (docs/SETUP.md).
set -euo pipefail

fail() { echo "::error::$*" >&2; exit 1; }

for name in CLOUDFLARE_API_TOKEN CLOUDFLARE_ACCOUNT_ID VITE_SUPABASE_URL VITE_SUPABASE_PUBLISHABLE_KEY \
  VITE_FILES_API_URL VITE_VAPID_PUBLIC_KEY APP_ORIGIN VAPID_SUBJECT; do
  [ -n "${!name:-}" ] || fail "$name is not set"
done
PAGES_PROJECT="${PAGES_PROJECT:-korista}"
[[ "$PAGES_PROJECT" =~ ^[a-z0-9-]+$ ]] || fail "PAGES_PROJECT may only contain a-z, 0-9 and -"

if [ -n "${BRANDING_DIR:-}" ]; then
  [ -d "$BRANDING_DIR" ] || fail "BRANDING_DIR $BRANDING_DIR does not exist"
  shopt -s nullglob
  files=("$BRANDING_DIR"/*.png)
  shopt -u nullglob
  [ "${#files[@]}" -gt 0 ] || fail "no .png files in $BRANDING_DIR"
  cp -- "${files[@]}" public/
  echo "Branding: copied ${#files[@]} files from $BRANDING_DIR"
fi

# Dependencies' and the build's code must never see the deploy tokens; only wrangler and the
# Supabase CLI need them, each its own.
env -u CLOUDFLARE_API_TOKEN -u CLOUDFLARE_ACCOUNT_ID -u SUPABASE_ACCESS_TOKEN npm run build

# The security headers name this installation's own Supabase host and Worker origin.
host() { node -e 'console.log(new URL(process.argv[1]).host)' "$1"; }
origin=$(node -e 'console.log(new URL(process.argv[1]).origin)' "$VITE_FILES_API_URL")
sed -i -e "s#SUPABASE_HOST#$(host "$VITE_SUPABASE_URL")#g" -e "s#https://FILES_WORKER_ORIGIN#${origin}#g" dist/_headers
# The demo's login loads Cloudflare Turnstile's script, which runs the check in a frame.
if [ -n "${VITE_TURNSTILE_SITE_KEY:-}" ]; then
  turnstile=https://challenges.cloudflare.com
  sed -i -e "s#script-src 'self'#script-src 'self' $turnstile#" -e "s#form-action 'self'#form-action 'self'; frame-src $turnstile#" dist/_headers
fi
if grep -qE 'SUPABASE_HOST|FILES_WORKER_ORIGIN' dist/_headers; then fail "placeholder left in _headers"; fi

# The wrangler version in package-lock.json, not whatever npx would download.
wrangler() { env -u SUPABASE_ACCESS_TOKEN npx --no-install wrangler "$@"; }

if ! wrangler pages project list | grep -qw "$PAGES_PROJECT"; then
  wrangler pages project create "$PAGES_PROJECT" --production-branch main
fi
wrangler pages deploy dist --project-name "$PAGES_PROJECT" --branch main --commit-dirty=true

# The [vars] in wrangler.toml are placeholders; the real values come from the environment.
# The Worker's secrets are set once with `wrangler secret put` (docs/SETUP.md).
# WORKER_NAME / R2_BUCKET override the names in wrangler.toml (for installations that chose
# other names) through a temporary copy of the config next to the original.
config=wrangler.toml
if [ -n "${WORKER_NAME:-}" ] || [ -n "${R2_BUCKET:-}" ]; then
  for value in "${WORKER_NAME:-}" "${R2_BUCKET:-}"; do
    [ -z "$value" ] || [[ "$value" =~ ^[a-z0-9-]+$ ]] || fail "WORKER_NAME and R2_BUCKET may only contain a-z, 0-9 and -"
  done
  config=wrangler.deploy.toml
  cp wrangler.toml "$config"
  [ -z "${WORKER_NAME:-}" ] || sed -i "s/^name = .*/name = \"$WORKER_NAME\"/" "$config"
  [ -z "${R2_BUCKET:-}" ] || sed -i "s/^bucket_name = .*/bucket_name = \"$R2_BUCKET\"/" "$config"
fi

demo=false
[ -z "${VITE_DEMO_PASSWORD:-}" ] || demo=true

wrangler deploy --config "$config" \
  --var "DEMO:$demo" \
  --var "SUPABASE_URL:$VITE_SUPABASE_URL" \
  --var "SUPABASE_PUBLISHABLE_KEY:$VITE_SUPABASE_PUBLISHABLE_KEY" \
  --var "VAPID_PUBLIC_KEY:$VITE_VAPID_PUBLIC_KEY" \
  --var "APP_ORIGIN:$APP_ORIGIN" \
  --var "VAPID_SUBJECT:$VAPID_SUBJECT" \
  --var "CHOIR_NAME:${VITE_CHOIR_NAME:-Koret}"

# Push notifications are encrypted and sent by the send-push Edge Function, which has the CPU
# time a free Worker lacks (docs/DESIGN.md). It is deployed when SUPABASE_ACCESS_TOKEN is set;
# its secrets are set once by hand (docs/SETUP.md). The project ref is the URL's first label.
if [ -n "${SUPABASE_ACCESS_TOKEN:-}" ]; then
  command -v supabase > /dev/null || fail "SUPABASE_ACCESS_TOKEN is set, but the Supabase CLI is not installed"
  ref=$(node -e 'console.log(new URL(process.argv[1]).hostname.split(".")[0])' "$VITE_SUPABASE_URL")
  [[ "$ref" =~ ^[a-z]{20}$ ]] || fail "cannot read the Supabase project ref from VITE_SUPABASE_URL"
  env -u CLOUDFLARE_API_TOKEN -u CLOUDFLARE_ACCOUNT_ID \
    supabase functions deploy send-push --remote="$ref" --no-verify-jwt --use-api --yes
else
  echo "::notice::SUPABASE_ACCESS_TOKEN is not set, so the send-push Edge Function was not deployed (docs/SETUP.md)."
fi
