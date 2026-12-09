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
row-level security and column grants are what protect the data.

## Auto-deploy

A GitHub push webhook posts to
`https://server.sipresisi.com/api/webhooks/github/<service_id>/<token>`,
which builds the pushed commit. `main` is the watched branch.

## Database schema / migration

All application data lives in Supabase (users, registers, fields, records,
audit_logs, rekap_configs). Nothing is seeded from application code at runtime;
the register/field catalog is written to the database once, only when the
`registers` table is empty.

The app no longer seeds anything from the browser: once the tables exist the
client only reads and writes rows. The catalog is delivered by
`supabase/sql/install.sql` (schema + seed in one file).

1. Open Supabase Dashboard → SQL Editor → New query.
2. Paste and run `supabase/sql/install.sql` (idempotent: schema, RLS, column
   grants, `app_login` / `app_set_password` RPCs, rekap table, delete guard
   trigger, realtime publication, then the catalog + initial admin).
   The same file is available inside the app at **Database & SQL** with a
   copy button, and as separate `01_schema.sql` / `02_seed_catalog.sql`.
3. Change the seeded admin password immediately:
   `select public.app_set_password('u_admin1', 'PasswordBaruYangKuat');`

Ordering is safe in both directions: before the SQL runs the app logs in
through the legacy `password` column; after it runs, `app_login` verifies a
bcrypt hash and the plaintext column no longer exists.

Regenerate the SQL + `src/lib/sqlText.ts` after editing the catalog:

```bash
npm run db:sql
```

## Verification

```bash
# read/write round-trip against the real database (creates and deletes one
# synthetic R37 row; no user data touched)
VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... npm run verify:sync
```
