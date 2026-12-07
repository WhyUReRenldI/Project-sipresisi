#!/bin/sh
# Writes the browser's Supabase config from the container's runtime env.
# Vite bakes VITE_* into the bundle at BUILD time, but Shipyard only injects
# env vars at RUN time (it has no --build-arg support). Serving a tiny
# /env.js generated at boot is what makes "set vars in the dashboard and
# redeploy" actually work without a rebuild.
set -e

APP_ROOT="${APP_ROOT:-$(pwd)}"
DIST_DIR="$APP_ROOT/dist"

: "${VITE_SUPABASE_URL:=}"
: "${VITE_SUPABASE_ANON_KEY:=}"

# JSON-escape via node (always present in the runtime image)
escape() {
  node -e 'process.stdout.write(JSON.stringify(process.argv[1] || ""))' "$1"
}

mkdir -p "$DIST_DIR"
cat > "$DIST_DIR/env.js" <<EOF
window.__APP_ENV__ = {
  VITE_SUPABASE_URL: $(escape "$VITE_SUPABASE_URL"),
  VITE_SUPABASE_ANON_KEY: $(escape "$VITE_SUPABASE_ANON_KEY")
};
EOF

chmod 0644 "$DIST_DIR/env.js"

if [ -n "$VITE_SUPABASE_URL" ] && [ -n "$VITE_SUPABASE_ANON_KEY" ]; then
  echo "[env.js] Supabase runtime config written (url set, key set)"
else
  echo "[env.js] WARNING: VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY not set — app will fall back to localStorage"
fi

exec "$@"
