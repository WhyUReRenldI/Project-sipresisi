# Real authentication for SISBINOPS: design and rollout plan

Status: **design approved 2027-01-01, nothing implemented.** Based on `origin/main` at `7edf150`.
Everything here comes from reading the repository. The live database has not been checked.

## The problem

The anon key is public (`/env.js` serves it to every visitor). With that key alone, and no login, the SQL in this repo lets anyone:

- read, change or physically delete every row in all seven tables (`app_anon_all_*` policies);
- set any account's password (`app_set_password` has no caller check);
- make themselves an admin (`anon` may update `users.role`) or forge and erase audit logs;
- read register pages even if the policies were fixed, because `app_records_page` is `security definer` and bypasses RLS.

The login screen protects nothing: the session is a browser-made object in `localStorage` that the database never sees. The seed also creates `admin1` with the password `admin`.

## Goals

1. The anon key alone cannot read records, change data or set passwords.
2. Only admins can manage users and passwords.
3. Existing users keep their username and password.
4. Users are not locked out during rollout, and each step has a way back.

Not goals: egress work (handled separately), MFA, self-service password reset, per-unit data separation, and server-stamped `created_by` / `updated_by` on records.

## Approaches

| | How it works | Trade-off |
|---|---|---|
| **A. Supabase Auth (recommended)** | Browser signs in through Supabase Auth. RLS checks the signed-in user. `server.ts` handles only user management. | Reads, writes and realtime keep their current path. Adds one server secret. |
| B. Session in `server.ts` | All data goes through new Express endpoints. | Replaces every function in `supabase.ts` and needs a new realtime relay. All traffic passes through the container. |
| C. Custom token in Postgres | `app_login` returns a token sent as a request header and checked by RLS. | Realtime does not carry that header, so live updates break. We would maintain our own session security. |

## Design (approach A)

### Accounts

- `public.users` stays the profile and role table, with the same ids. It gains `auth_id uuid unique`, pointing to `auth.users(id)`.
- Supabase Auth needs an email, but users log in with names like `admin1`. A shared function, `loginToAuthEmail()`, turns the trimmed, lowercased username into an internal address such as `admin1@login.sipresisi.com`, escaping unusual characters. Users never see it and no mail is sent.
- `scripts/migrate-auth-users.ts` creates the Auth accounts through the Admin API, passing the existing bcrypt hash as `password_hash`. The pinned `auth-js` 2.112.3 types include this field. It is dry-run by default and safe to rerun.
- The dry run lists duplicate usernames (today's index is not unique), accounts without a hash and all admins. It stops on duplicates.

### Database rules

Two `security definer` helpers look up `auth.uid()` in `public.users`: `app_is_member()` and `app_is_admin()`. Roles are read from the table, not the token, so deleting or demoting someone takes effect on their next request. An Auth account with no matching `users` row gets nothing.

| Table | Signed-in user | Admin also |
|---|---|---|
| `records` | read, insert, update | set `deleted_at`, physical delete |
| `registers`, `fields`, `rekap_configs` | read | insert, update, delete |
| `import_batches` | read, insert | update (undo) |
| `audit_logs` | read, insert | nothing; nobody can edit or delete |
| `users` | read safe columns | nothing directly; changes go through the server |

`anon` gets no access to any table, view or app function. Details that matter:

- Postgres grants function execution to `PUBLIC` by default, so the lockdown revokes from `PUBLIC` as well as `anon`.
- `app_records_page` becomes `security invoker`, so RLS applies to it.
- A trigger rejects `deleted_at` changes by non-admins. Soft-deleted rows stay readable because other devices need that realtime update.
- A trigger fills the audit log's user id, name and role from the signed-in account.
- `app_login` and `app_set_password` are removed from client access.
- The lockdown drops **every** policy on these tables before creating the new ones, in case some were added by hand. It ends with a check that aborts the transaction if `anon` still has access.

### User management (`server.ts`)

- New endpoints: `POST /api/admin/users`, `PATCH /api/admin/users/:id`, `DELETE /api/admin/users/:id`. Password changes use `PATCH`.
- Each request verifies the caller's token with Supabase, then checks for `ADMIN` in `public.users`.
- They use a new container variable, `SUPABASE_SERVICE_ROLE_KEY`. It must never have a `VITE_` prefix or be written to `env.js`.
- Auth and profile changes are kept together: if the second write fails, the first is undone. The last admin cannot be deleted or demoted.
- New passwords need at least 8 characters (currently 3). Existing shorter passwords continue to work.

### Client

- **`src/lib/supabase.ts`**: turn on session persistence and token refresh; sign in with `signInWithPassword`; send user changes to the endpoints; insert audit logs instead of upserting them, since upsert needs update rights.
- **`src/services/store.ts`**:
  - Take identity from the Supabase session plus the matching `users` row. Keep the 8-hour limit.
  - Remove `legacyLogin` and the random token. An old `localStorage` session does not count as signed in.
  - Load data and subscribe to realtime only after sign-in. On logout, write the audit entry, unsubscribe, sign out and clear cached data.
  - Run the old browser-data import only for a signed-in admin.
  - Wait for user-management results, so the screen no longer reports success before the server confirms it.
- **Realtime**: the client passes the session token and its refreshes to the socket, and RLS filters inserts and updates. RLS does not filter physical `DELETE` events, which expose only the row id. Revoking table access stops `anon` subscribing at all.
- **UI**: update password messages, and hide full-backup restore from non-admins.

### SQL files

| File | Change |
|---|---|
| `supabase/sql/03_auth_prepare.sql`, plus migration | PR 1. Step 2 below. |
| `supabase/sql/04_auth_lockdown.sql`, plus migration | PR 2. Step 6 below. |
| `supabase/sql/01_schema.sql` | PR 2. Contains the locked-down end state, so rerunning it cannot reopen access. |
| `02_seed_catalog.sql` | PR 2. No default password; the migration script creates the first admin from `SEED_ADMIN_PASSWORD`. |
| `install.sql`, `supabase/migrations/`, `src/lib/sqlText.ts` | Regenerated with `npm run db:sql`; the generator is extended for the new files. |

The lockdown must be in a separate PR. `supabase db push` applies every pending migration, so shipping both together would lock out the old app.

## Rollout

Merging to `main` deploys automatically, so the order matters. The project owner runs every live step.

| # | Step | Effect on users | Way back |
|---|---|---|---|
| 1 | Back up the database. In Supabase Auth, keep email login on; turn off public sign-ups and anonymous sign-ins. Add the service key to the container. | None | Undo settings |
| 2 | Run `03_auth_prepare.sql`. It adds `auth_id`, the helpers and audit stamping, and **blocks browser changes to users and passwords**. | Login and records work. User management pauses until step 4. | Restore the old grants |
| 3 | Review the account list, especially admins. Dry-run the migration script, fix what it reports, then migrate one test account, confirm it signs in, and migrate the rest. | None | Delete the new Auth accounts |
| 4 | Merge PR 1. Test one admin and one operator: login, edit, live update, password change. | Everyone logs in once more with the same password | Redeploy the previous commit |
| 5 | Wait at least one working day. Check who has not signed in through the new system, and replace weak or default passwords, `admin1` first. | None | Not needed |
| 6 | Merge PR 2, then run `04_auth_lockdown.sql`. Run the anon-key check. | Tabs still on the old version need a refresh | Run the documented emergency rollback, which **reopens public access** |
| 7 | After a stable week, drop `password_hash` and `app_login`. | None | Backup only |

Step 2 pauses account changes so passwords cannot change between copying the hashes and switching the app. It also closes the password and admin-takeover holes first. **Records remain public until step 6.**

If the app is rolled back after step 4, passwords changed since then return to their old values, because the old login uses the old hash.

## Testing

All tests use a local Supabase stack (Docker and the Supabase CLI are installed), never the live project.

1. **Password import: passed on 2027-01-01** against a local Supabase login server (GoTrue v2.174.0). Hashes made by this schema's `crypt(..., gen_salt('bf'))` sign in with the original password, including 3-character and non-ASCII ones. Wrong passwords and public sign-up are refused, and the internal address format is accepted. The live project's version may differ, so rollout step 3 signs in with one migrated test account first.
2. `verify:auth` runs as anon, operator, admin, and an Auth account with no profile. It covers every table, view and function, including direct password setting, self-promotion and realtime.
3. Run the new client against the database both before and after lockdown, since it must work in both states.
4. Rehearse the rollout on a copy of the old schema, including rollback and a fresh install.
5. Update the existing `verify:*` scripts to sign in; they currently rely on anonymous access.

## Behaviour changes to approve

- Everyone logs in again once.
- User management is unavailable between steps 2 and 4.
- Full-backup restore becomes admin-only. Today the screen does not check.
- New passwords need at least 8 characters.
- Resetting a password ends that user's sessions: they cannot be renewed, and the admin endpoints reject them at once. Direct database access can last until the current access token expires, up to 1 hour. Deleting the account cuts off access on the next request.

## Assume past exposure

These permissions may have been live for some time. Locking them down does not show whether someone already used them. Review the accounts in step 3 and check Supabase API logs for unfamiliar access while they are retained. Treat old audit entries as unproven, since anyone could have written them.

## Coordination

The egress work (`fix/supabase-egress`, not yet committed when this was written) edits `store.ts`, `supabase.ts`, `01_schema.sql` and the generated SQL copies. Implementation starts from `main` after that work merges. It affects this plan as follows:

- It adds `app_rekap_page`, `app_search_records`, `app_import_edited_counts` and `app_js_trim`, granted to `anon`. They run as `security invoker`, so RLS applies to them. The lockdown still revokes them from `PUBLIC` and `anon` and grants them to `authenticated`.
- The lockdown covers every app function in `public`, found from the database catalog rather than a fixed list, so functions added later are not missed. Its final check does the same.
- Undoing an import becomes one `UPDATE` on `records` filtered by `import_batch_id`. The `records` update policy and the admin-only `deleted_at` trigger cover it: an admin can undo a batch, and an operator's attempt is rejected as a whole.
- `verify:auth` adds the new functions as anon, operator and admin, plus batch undo as operator (rejected) and admin (succeeds).
