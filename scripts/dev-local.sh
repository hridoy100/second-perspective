#!/bin/sh
# Called by web's dev:local npm script with the Supabase CLI on PATH.
set -eu
cd "$(dirname "$0")/.."

if [ ! -f supabase/functions/.env ]; then
  echo 'Copy supabase/functions/.env.example to supabase/functions/.env and fill in the study code and provider keys.' >&2
  exit 1
fi

if ! supabase start >/dev/null; then
  echo 'Could not start local Supabase. Check that Docker is running. Run npx supabase@3.4.0 start from the repository root for details.' >&2
  exit 1
fi
# Only the public gateway URL and browser key belong in the Vite process.
public_env=$(supabase status --output env | sed -nE '/^(API_URL|PUBLISHABLE_KEY|ANON_KEY)=/p')
public_value() {
  printf '%s\n' "$public_env" | sed -nE "s/^${1}=\"?([^\"]+)\"?$/\\1/p"
}

VITE_SUPABASE_URL=$(public_value API_URL)
VITE_SUPABASE_ANON_KEY=$(public_value PUBLISHABLE_KEY)
if [ -z "$VITE_SUPABASE_ANON_KEY" ]; then
  VITE_SUPABASE_ANON_KEY=$(public_value ANON_KEY)
fi
if [ -z "$VITE_SUPABASE_URL" ] || [ -z "$VITE_SUPABASE_ANON_KEY" ]; then
  echo 'Could not read the local Supabase URL and browser key. Check supabase status.' >&2
  exit 1
fi

export VITE_SUPABASE_URL VITE_SUPABASE_ANON_KEY
cd web
exec ./node_modules/.bin/vite "$@"
