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

`SUPABASE_SERVICE_ROLE_KEY` is different: it bypasses every database rule. Only
`server.ts` uses it, to let admins manage accounts. Never give it a `VITE_`
prefix, never add it to `docker-entrypoint.sh`, and never commit it. Without it
the app runs, but User Management answers "belum dikonfigurasi".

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
in `localStorage`, the app uploads that one-time browser copy (registers,
fields, records, rekap) to Supabase once an admin signs in, and only then
removes the old keys. Accounts are not uploaded; their names are listed in the
audit log so an admin can recreate them. If
Supabase is not configured, or the SQL install has not been run, the legacy
browser data is left untouched so the migration can be retried.

1. Open Supabase Dashboard → SQL Editor → New query.
2. Paste and run `supabase/sql/install.sql` (idempotent: schema, RLS, column
   grants, sign-in functions, rekap table, delete guard
   trigger, realtime publication, then the catalog + initial admin).
   The same file is available inside the app at **Database & SQL** with a
   copy button. The separate files must be run in order: `01_schema.sql`,
   `03_auth_prepare.sql`, `04_auth_lockdown.sql`, `02_seed_catalog.sql`.
3. Create the first login. In Supabase → Authentication, turn off "Allow new
   users to sign up" and "Allow anonymous sign-ins" first, then:

```bash
bun install --frozen-lockfile
read -rs "SUPABASE_SERVICE_ROLE_KEY?Service key: " && export SUPABASE_SERVICE_ROLE_KEY
read -rs "SEED_ADMIN_PASSWORD?Password admin1 (min 8): " && export SEED_ADMIN_PASSWORD
SUPABASE_URL=https://<project-ref>.supabase.co npx tsx scripts/migrate-auth-users.ts --bootstrap-admin --apply
```

### Existing database: switching to real sign-in

Merging to `main` deploys, so **run steps 1 to 3 before merging** the sign-in
pull request. Records stay publicly readable and writable until the later
lockdown release; these steps only close password and account changes.

**1. Prepare**

- Back up the database (Supabase → Database → Backups, or `pg_dump`).
- Supabase → Authentication → Sign In / Providers: keep the Email provider on;
  turn **off** "Allow new users to sign up" and "Allow anonymous sign-ins". Set
  the minimum password length to 8: signed-in users can change their own
  password through Supabase directly.
- Never let `login.sipresisi.com` receive mail, including through a wildcard or
  catch-all. Accounts use internal addresses there, and whoever reads that mail
  could reset passwords.
- Authentication → Rate Limits: raise sign-ins. The limit counts per IP
  address, and a whole office usually shares one. Everyone signs in again on
  release day.
- Shipyard: add `SUPABASE_SERVICE_ROLE_KEY` (Supabase → Project Settings → API
  Keys) to the service environment and restart.

*Way back:* undo the settings.

**2. Run `supabase/sql/03_auth_prepare.sql`** in the SQL Editor.

Login and records keep working in the current app. User Management stops saving
until step 4, so the copied passwords cannot change in between. From here on do
not re-run an older copy of `install.sql` or `01_schema.sql`.

*Way back:*

```sql
grant insert (id, name, email, role, nrp, department, avatar),
      update (name, email, role, nrp, department, avatar), delete
  on public.users to anon, authenticated;
grant execute on function public.app_set_password(text, text) to anon, authenticated;
```

**3. Copy the accounts.** Passwords stay the same. From a checkout of this branch:

```bash
bun install --frozen-lockfile
export SUPABASE_URL=https://<project-ref>.supabase.co
read -rs "SUPABASE_SERVICE_ROLE_KEY?Service key: " && export SUPABASE_SERVICE_ROLE_KEY
```

Check first; this changes nothing:

```bash
npx tsx scripts/migrate-auth-users.ts
```

Review the list before copying. Every admin must be someone you know: until
step 2 anyone could have made themselves an admin. Fix duplicate usernames it
reports. Accounts listed without a password cannot sign in afterwards; for an
admin, set a password in User Management after step 4 or remove the account, so
that it does not count as your last remaining admin.

Then copy one test account:

```bash
npx tsx scripts/migrate-auth-users.ts --apply --only "<test-username>"
```

Confirm that the test account can sign in with its existing password. This
must print `200`:

```bash
read -rs "PW?Password akun uji: "
PW="$PW" node -e 'console.log(JSON.stringify({email: process.argv[1] + "@login.sipresisi.com", password: process.env.PW}))' "<test-username>" | curl -s -o /dev/null -w '%{http_code}\n' "$SUPABASE_URL/auth/v1/token?grant_type=password" -H "apikey: <anon-key>" -H 'content-type: application/json' -d @-
```

(Use a test username made of letters and digits only; other characters are
encoded in the internal address.) Then copy everyone else:

```bash
npx tsx scripts/migrate-auth-users.ts --apply
```

*Way back:*

```sql
delete from auth.users where email like '%@login.sipresisi.com';
```

**4. Merge the pull request.** Everyone signs in once more with the same
username and password. Test one admin and one operator: sign in, edit a record,
see the change appear on the other device, change a password.

*Way back:* redeploy the previous commit. Passwords changed since the merge
return to their old values, because the old login uses the old hash. Accounts
created since the merge cannot sign in to the old app.

**5. Wait at least one working day.** Accounts that have not signed in yet:

```sql
select u.name, u.email, u.role, u.auth_id is not null as copied
  from public.users u left join auth.users a on a.id = u.auth_id
 where a.last_sign_in_at is null
 order by u.name;
```

Replace weak or default passwords in User Management, `admin1` first. Only then
continue with the lockdown release.

**6. Lock the database.** Merge the lockdown pull request, ask everyone to
refresh, then run `supabase/sql/04_auth_lockdown.sql` in the SQL Editor. It
stops without changing anything if no admin account has been copied, if two
usernames are the same, or if anonymous access would remain.

Check it with the public key alone. This must print `42501` ("permission
denied"), never rows:

```bash
curl -s "https://<project-ref>.supabase.co/rest/v1/records?select=id&limit=1" -H "apikey: <anon-key>"
```

Then sign in as an admin and an operator, edit a record on one device and watch
it appear on the other.

*Way back (emergency only):* run `supabase/sql/90_auth_rollback.sql`. It
**reopens public access to every record**; run `04_auth_lockdown.sql` again as
soon as possible.

From now on, new tables and functions are closed until you grant them to
`authenticated`, and tables also need a policy.

**7. After a stable week**, remove the old login in a separate change: drop
`app_login`, `app_set_password` and `users.password_hash`. Step 6 can then no
longer be rolled back to the old app.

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
npm run verify:auth-login
npm run verify:auth-rls prepared
npm run verify:auth-rls locked
npm run verify:auth-rls fresh
npm run verify:auth-server
npm run verify:auth-store prepared
npm run verify:auth-store locked
npx tsx scripts/verify-egress-sql.ts
npm run auth:stop
```

In order: usernames and old password hashes; who may read and write what
at each stage and on a fresh install; account migration and admin endpoints; sign-in, sessions and realtime; Rekap/search SQL
against the browser logic; stop the local Supabase.

`verify:sync`, `verify:cross` and `verify-register-crud.ts` write test rows, so
they accept only a localhost URL. They and the other `verify-*` scripts that
read the database sign in with `VERIFY_LOGIN` and `VERIFY_PASSWORD`.
