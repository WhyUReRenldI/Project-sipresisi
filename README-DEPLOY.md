# Deploying on Shipyard

The container reads Supabase config at **runtime**, not build time.

Shipyard injects `service_envs` into the running container only; it passes no
`--build-arg` to `docker build`. So `VITE_SUPABASE_*` cannot be baked into the
Vite bundle.

`docker-entrypoint.sh` writes `dist/env.js` on every boot from the container
environment, and `src/lib/supabase.ts` reads `window.__APP_ENV__` first.

## Changing Supabase credentials

1. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the service env vars
   (Shipyard dashboard → service → Environment).
2. Restart the service. No rebuild needed.
3. Check `curl https://sipresisi.com/env.js` returns the new values.

`VITE_SUPABASE_ANON_KEY` is a public key by design (it ships to the browser);
row-level security is what protects the data.

## Auto-deploy

A GitHub push webhook posts to
`https://server.sipresisi.com/api/webhooks/github/<service_id>/<token>`,
which builds the pushed commit. `main` is the watched branch.
