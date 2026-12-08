#!/bin/sh
set -eu

# Render provides RENDER_EXTERNAL_URL automatically on every Web Service.
# Use it for BETTER_AUTH_URL unless an explicit custom domain was configured.
if [ -z "${BETTER_AUTH_URL:-}" ] && [ -n "${RENDER_EXTERNAL_URL:-}" ]; then
  export BETTER_AUTH_URL="$RENDER_EXTERNAL_URL"
fi

export STORAGE_DIR="${STORAGE_DIR:-/var/data/aura/private}"
export QUARANTINE_DIR="${QUARANTINE_DIR:-/var/data/aura/quarantine}"
mkdir -p "$STORAGE_DIR" "$QUARANTINE_DIR"

echo "[aura] Running Prisma database migrations..."
npx prisma migrate deploy

# Optional initial demo seed when running a public demo environment (APP_ENV=development).
# prisma/seed.ts checks APP_ENV and exits cleanly if HospitalSetting#1 already exists.
if [ "${AUTO_SEED_DEMO:-false}" = "true" ] && [ "${APP_ENV:-production}" = "development" ]; then
  echo "[aura] Ensuring demo seed data is initialized..."
  npm run db:seed
fi

echo "[aura] Starting Aura Multi Hospitality on port ${PORT:-3000}..."
exec npm run start
