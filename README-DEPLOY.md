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
audit_logs, rekap_configs). The register/field catalog is delivered by
`supabase/sql/install.sql` (schema + seed in one file).

The client never stores business data in the browser. On first run, if the
database has no register catalog yet and legacy `app_data_*` keys still exist
in `localStorage`, the app uploads that one-time browser copy (users, registers,
fields, records, rekap) to Supabase and only then removes the old keys. If
Supabase is not configured, or the SQL install has not been run, the legacy
browser data is left untouched so the migration can be retried.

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

If a database has already run `03_auth_prepare.sql` from the Supabase Auth
version, run `supabase/sql/undo_auth_prepare.sql` once. Sign-in works without
it, but User Management cannot save.

Sign-in checks the password in the database, but the database does not know who
is calling afterwards: anyone with the site's public key can read and change
records and accounts. Keep the database reachable only from trusted networks if
you can. The Supabase Auth version that closes this is kept on
`claude/frosty-sanderson-3f18bf` and `claude/auth-lockdown`.

### Existing database: egress update

Databases that are already running only need
`supabase/migrations/20270101000000_egress_rpc.sql` (paste it in the SQL
Editor, or run `supabase db push`). It only adds functions; no data is changed.
Until it runs, the app still works, but Rekap and Global Search fall back to
downloading every record.

### Option B — Supabase CLI (`supabase db push`)

The same schema + catalog also live in `supabase/migrations/`, so the CLI
route works without pasting anything:

```bash
supabase link --project-ref <project-ref>
supabase db push            # CLI >= 2 memakai proyek yang di-link; versi lama: --remote
```

The first two migration files are idempotent and identical to `01_schema.sql` /
`02_seed_catalog.sql`, so re-running is safe on a database that already has
them. If the CLI complains about Docker / `127.0.0.1:54322`, it is trying the
local stack — that is why the linked project needs `--linked` (v2) or
`--remote` (v1).

Regenerate the SQL, the migrations, and `src/lib/sqlText.ts` after editing the
catalog:

```bash
npm run db:sql
```

## Verification

`npm run verify:egress` checks, without a database, that bursts of realtime
changes do not trigger repeated downloads.

The checks below start a local Supabase (Docker and the Supabase CLI) and never
touch the real project. Run them one at a time, since they share one database:

```bash
npm run verify:login
npx tsx scripts/verify-egress-sql.ts
npm run local:stop
```

`verify:sync`, `verify:cross` and `verify-register-crud.ts` write test rows, so
they accept only a localhost URL. They read `VITE_SUPABASE_URL`,
`VITE_SUPABASE_ANON_KEY`, `VERIFY_LOGIN` and `VERIFY_PASSWORD`.
