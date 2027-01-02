# Real Authentication Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Only signed-in users can reach SISBINOPS data, and only admins can manage users and passwords.

**Architecture:** The browser signs in with Supabase Auth and keeps talking to Supabase directly. RLS checks `auth.uid()` against `public.users`. `server.ts` gains admin-only user endpoints that use the service key. Delivery is two PRs: PR 1 works before and after lockdown; PR 2 locks out `anon`.

**Tech Stack:** React 19, Vite 6, Express 4, `@supabase/supabase-js` 2.112.3, Postgres RLS, Supabase CLI, tsx.

**Spec:** `docs/superpowers/specs/2027-01-01-real-authentication-design.md`

## Global Constraints

- Start from `main` after `fix/supabase-egress` merges. Line numbers are omitted because that branch moves them.
- Never run anything against the live project. Scripts that write test data refuse any host other than `localhost` / `127.0.0.1`.
- `SUPABASE_SERVICE_ROLE_KEY` never gets a `VITE_` prefix, never goes into `env.js`, and is never logged.
- New passwords: at least 8 characters. Existing shorter passwords still sign in.
- Session limit stays 8 hours. Internal login domain: `login.sipresisi.com`.
- UI text is Indonesian. SQL is idempotent.
- Never hand-edit `install.sql`, `supabase/migrations/` or `src/lib/sqlText.ts`; run `npm run db:sql`.
- Install with `bun install --frozen-lockfile` (`package-lock.json` is out of sync, so `npm ci` fails).
- Migration names: `20270102000000_auth_prepare.sql` (PR 1), `20270103000000_auth_lockdown.sql` (PR 2).

## Review Focus

- A user deleted or demoted while their tab is open: the next request obeys the new role (Task 6).
- A username with spaces, capitals or `@`: signs in the same way as before (Task 1).
- Network failure while restoring a session: keep the session and offer retry, rather than logging the user out (Task 4).
- A second person signing in on the same browser: sees none of the first person's cached data (Task 4).
- Two admins demoting each other at once: one admin always remains (Task 2).

## Files

| File | Responsibility |
|---|---|
| `src/lib/loginEmail.ts` | Username to internal address; shared by browser, server and scripts |
| `supabase/sql/03_auth_prepare.sql`, `04_auth_lockdown.sql` | Live rollout SQL |
| `supabase/sql/90_auth_rollback.sql` | Emergency rollback; not a migration |
| `server/adminUsers.ts` | Admin user endpoints; mounted by `server.ts` |
| `scripts/migrate-auth-users.ts` | Copies accounts to Supabase Auth |
| `scripts/auth-test-stack.ts` | Local stack helper: `resetDb(stage: 'old' \| 'prepared' \| 'locked')`, `seedActors()`, `clientFor(actor)`, `sql(query)` |
| `scripts/verify-auth-*.ts` | Checks per area: `login`, `server`, `store`, `rls` |

---

# PR 1: new sign-in, old access still open

### Task 1: Login address and local test stack

**Files:** Create `src/lib/loginEmail.ts`, `scripts/auth-test-stack.ts`, `scripts/verify-auth-login.ts`, `supabase/config.toml`. Modify `package.json`.

**Interfaces:** Produces `normalizeLogin(login: string): string`, `loginToAuthEmail(login: string): string`, and the stack helpers above. Actors are `'anon' | 'operator' | 'admin' | 'orphan'` (`orphan` has an Auth account but no profile).

- [ ] **Step 1: Write the failing checks**

```ts
eq(loginToAuthEmail(' Admin1 '), 'admin1@login.sipresisi.com');
eq(loginToAuthEmail('budi santoso'), 'budi_20santoso@login.sipresisi.com');
eq(loginToAuthEmail('a_b'), 'a_5fb@login.sipresisi.com');        // the escape character is escaped
eq(loginToAuthEmail('x@polri.go.id'), 'x_40polri.go.id@login.sipresisi.com');
throws(() => loginToAuthEmail(''));
throws(() => loginToAuthEmail('a'.repeat(65)));                   // local part limit is 64
```

- [ ] **Step 2:** Run `npx tsx scripts/verify-auth-login.ts`. Expected: fails, module not found.
- [ ] **Step 3: Implement.** Normalize with trim + lowercase. Keep `[a-z0-9-]` and single interior dots; encode every other UTF-8 byte as `_` plus two lowercase hex digits.
- [ ] **Step 4:** Add the local stack config with sign-up and anonymous sign-in off, then extend the script: an account created from a `gen_salt('bf')` hash signs in with its original password, a wrong password fails, and public sign-up is refused.
- [ ] **Step 5:** Run it again. Expected: all PASS. Commit `feat(auth): internal login addresses and local test stack`.

### Task 2: Preparation SQL

**Files:** Create `supabase/sql/03_auth_prepare.sql`, `scripts/verify-auth-rls.ts`. Modify `scripts/generate-supabase-sql.ts`; regenerate copies.

**Interfaces:** Produces `users.auth_id uuid`, `app_is_member() returns boolean`, `app_is_admin() returns boolean`, and `app_current_user() returns jsonb` (the same keys as `app_login`, or null).

- [ ] **Step 1: Write failing checks** for stage `prepared`:
  - anon: `app_set_password` is denied; insert, update and delete on `users` are denied; `app_login` and records access still work, including soft delete.
  - `app_current_user()` returns the profile for operator and admin, and null for orphan.
  - operator: setting `deleted_at` fails. admin: it succeeds.
  - operator inserts an audit log claiming to be the admin: the stored id, name and role are the operator's.
  - Removing the last `ADMIN` fails; two concurrent demotions of the only two admins leave one.
- [ ] **Step 2:** Run `npx tsx scripts/verify-auth-rls.ts prepared`. Expected: fails.
- [ ] **Step 3: Write the SQL** in one transaction.

```sql
alter table public.users add column if not exists auth_id uuid unique
  references auth.users(id) on delete set null;

create or replace function public.app_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.users u
                  where u.auth_id = auth.uid() and upper(u.role) = 'ADMIN');
$$;
-- app_is_member(): same, without the role condition.
```

  Both triggers act only when `auth.uid() is not null`, so the old app keeps working: `trg_records_delete_admin` rejects a changed `deleted_at` unless `app_is_admin()`; `trg_audit_stamp` overwrites `user_id`, `user_name` and `user_role`. `trg_users_keep_admin` takes `pg_advisory_xact_lock` before counting the remaining admins. Revoke `app_set_password` and all `users` writes from `PUBLIC`, `anon` and `authenticated`. Revoke helper execution from `PUBLIC`; grant it to `authenticated`. Grant `service_role` full access to `users`. End with `notify pgrst, 'reload schema'`.
- [ ] **Step 4:** Run the check, then apply the SQL a second time and rerun. Expected: all PASS both times.
- [ ] **Step 5:** Run `npm run db:sql`. Commit `feat(auth): preparation SQL`.

### Task 3: Account migration script and admin endpoints

**Files:** Create `scripts/migrate-auth-users.ts`, `server/adminUsers.ts`, `scripts/verify-auth-server.ts`. Modify `server.ts`, `.env.example`, `package.json`.

**Interfaces:**
- Consumes `loginToAuthEmail`, `users.auth_id`.
- Produces `createAdminUsersRouter(opts: { url: string; serviceKey: string }): Router`, mounted at `/api/admin/users`.
- `POST /` and `PATCH /:id` accept `{ name, email, role, nrp?, department?, password? }` (`password` required for POST) and return `{ user: User }`. `DELETE /:id` returns `{ ok: true }`. Errors return `{ error: string }`.

- [ ] **Step 1: Write failing migration checks.** Dry run writes nothing and lists duplicates (case and spaces ignored), missing hashes and admins. `--apply` exits 1 on duplicates. After applying, every hashed user signs in with the old password. A second run changes nothing. An Auth account left unlinked by an interrupted run gets linked. `--only <username>` migrates a single account. `--bootstrap-admin` creates `u_admin1` from `SEED_ADMIN_PASSWORD`, and refuses a password shorter than 8 characters.
- [ ] **Step 2: Write failing endpoint checks.**
  - No token or a bad token: 401. Operator or orphan: 403. Demoted admin with an old token: 403.
  - Password of 7 characters: 400. Duplicate username: 409. Removing the last admin: 409. Unknown role: 400.
  - Create, rename and password change: the new credentials sign in and the old ones fail.
  - Password change: the user's old session cannot refresh, and the endpoints reject its token.
  - Delete: the user's existing token gets null from `app_current_user()`.
  - Forced failure of the second write: the first write is undone.
  - Without the service key the endpoints return 503 and the rest of the app still serves.
- [ ] **Step 3:** Run `npx tsx scripts/verify-auth-server.ts`. Expected: fails.
- [ ] **Step 4: Implement.** Verify tokens with `auth.getUser(token)`, then read the role from `users`. Write order: create = Auth, then profile; update and delete = profile, then Auth, restoring the saved row on failure. New ids are `usr_<uuid>`. `server.ts` loads `dotenv/config` for local development.
- [ ] **Step 5:** Run the checks and `npm run lint`. Expected: all PASS. Commit `feat(auth): account migration and admin endpoints`.

### Task 4: Client sign-in, session and realtime

**Files:** Modify `src/lib/supabase.ts`, `src/services/store.ts`, `src/lib/legacyMigration.ts`, `src/App.tsx`. Create `scripts/verify-auth-store.ts`.

**Interfaces:**
- `supabase.ts` produces `signIn(login, password): Promise<AuthResult>`, `restoreUser(): Promise<{ status: 'ok'; user: User } | { status: 'none' } | { status: 'offline' }>`, `signOut(): Promise<void>`, and `createUser(u)`, `updateUser(id, changes)`, `deleteUser(id)`, each returning `Promise<{ ok: boolean; user?: User; error?: string }>`.
- `store.ts` changes `logout(): Promise<void>`. `updateUser`, `addUser` and `deleteUser` return the same result promise as above.

- [ ] **Step 1: Write failing checks**, run at stages `prepared` and `locked` (the latter after Task 6):
  - Before sign-in the store makes no table request and opens no channel.
  - Right and wrong passwords behave as today. Orphan gets `Akun tidak terdaftar. Hubungi administrator.` and no session remains.
  - Reload restores the session. An old-version `localStorage` session shows the login form. After 8 hours the session ends.
  - Offline restore keeps the session and the existing retry screen.
  - A change by another client arrives by realtime, including after a token refresh.
  - Logout writes its audit entry, closes the channel and empties cached data; signing in as another user shows only fresh data.
- [ ] **Step 2:** Run `npx tsx scripts/verify-auth-store.ts prepared`. Expected: fails.
- [ ] **Step 3: Implement.**
  - Client options: `persistSession: true, autoRefreshToken: true`. Sign out with `scope: 'local'`.
  - Use a new `SESSION_KEY` holding only identity and expiry. Delete `legacyLogin`, `loginWithPassword`, `setPasswordInSupabase` and `randomToken`.
  - Split startup: `initSupabaseSync()` registers listeners once; `startSession()` loads and subscribes; `endSession()` cancels timers, unsubscribes and resets state. Every loader, including `online`, tab-visible and refresh handlers, first checks for a session.
  - Discard results that arrive after the session that requested them has ended.
  - Do not call Supabase inside the `onAuthStateChange` callback; defer it, because it can deadlock.
  - Audit logs use `insert`.
  - Legacy browser import runs only for an admin and skips accounts; it lists skipped names so the admin can recreate them.
- [ ] **Step 4:** Run the checks, `npm run lint`, `npm run build` and `npm run verify:egress`. Expected: all PASS.
- [ ] **Step 5:** Commit `feat(auth): sign in with Supabase Auth`.

### Task 5: Screens, existing scripts and rollout guide

**Files:** Modify `src/components/UserManagementView.tsx`, `src/components/ImportExportModal.tsx`, `src/utils/i18n.ts`, `README-DEPLOY.md`, and the `verify-*` scripts that use the anon key.

- [ ] **Step 1:** User form waits for the result, disables its button while saving, shows the server's error and stays open on failure. Success appears only after confirmation. Minimum-length text: `Password minimal 8 karakter.`
- [ ] **Step 2:** `store.restoreBackup` rejects non-admins with `Hanya ADMIN yang dapat memulihkan backup.`, and the screen does not offer it to them. Add this to `verify-auth-store.ts`.
- [ ] **Step 3:** Existing database scripts sign in with `VERIFY_LOGIN` and `VERIFY_PASSWORD`, and stop with a clear message if either is missing.
- [ ] **Step 4:** Put the spec's rollout steps 1 to 5 in `README-DEPLOY.md` with exact commands, dashboard settings, the query for users who have not signed in, and the way back.
- [ ] **Step 5:** In the browser against the local stack, check login, a failed user save, adding a user, a role change and logout, as admin and operator. Commit and open PR 1, stating that SQL and account migration **must run before merging**.

---

# PR 2: lockdown

### Task 6: Lockdown SQL

**Files:** Create `supabase/sql/04_auth_lockdown.sql`, `supabase/sql/90_auth_rollback.sql`. Modify `scripts/verify-auth-rls.ts`, `scripts/generate-supabase-sql.ts`.

- [ ] **Step 1: Write failing checks** for stage `locked`:
  - anon and orphan: no read or write on any table or view, and no data from any function. anon cannot execute any `app_*` function or receive realtime changes.
  - operator and admin: exactly the spec's permission table, with each forbidden action tested as well as each allowed one.
  - `app_records_page`, `app_rekap_page`, `app_search_records`, `app_import_edited_counts` and both views work for operators.
  - Batch undo: rejected for operator with no row changed; succeeds for admin.
  - Demoting or deleting a user changes what their existing token can do on the next request.
  - A hand-made `using (true)` policy added beforehand is gone afterwards.
  - A table or function created later is not open to anon.
- [ ] **Step 2:** Run `npx tsx scripts/verify-auth-rls.ts locked`. Expected: fails.
- [ ] **Step 3: Write the SQL** in one transaction, in this order:
  1. Stop if no admin has an `auth_id`, or if duplicate usernames exist.
  2. Drop every policy on the seven tables, found through `pg_policies`.
  3. Revoke everything in `public` from `PUBLIC` and `anon`, looping over the catalog for functions; revoke the matching default privileges.
  4. Recreate grants and policies for `authenticated` from the spec's table. Write conditions as `(select public.app_is_member())` so they run once per query.
  5. Make `app_records_page` `security invoker`. Remove client access to `app_login` and `app_set_password`. Add the unique index on `lower(btrim(email))`.
  6. Raise an exception if `anon` or `PUBLIC` still has any table, column or app-function privilege, or any policy names them.
- [ ] **Step 4: Write the rollback**, which restores the old grants and policies but leaves `app_set_password` and `users` writes closed. Its first line warns that it reopens public access to records.
- [ ] **Step 5:** Run `locked` twice, then roll back and confirm the old client can log in and read. Run `verify-auth-store.ts locked`. Expected: all PASS. Commit `feat(auth): lock out the anon key`.

### Task 7: Fresh installs, regenerated SQL and final rehearsal

**Files:** Modify `supabase/sql/01_schema.sql`, `scripts/generate-supabase-sql.ts`, `README-DEPLOY.md`; regenerate copies.

- [ ] **Step 1: Write failing checks:** a fresh `install.sql` passes every `locked` check; running it over a locked database leaves it locked; no generated file contains `app_anon_all` or the default `admin` password; `--bootstrap-admin` then allows the first login.
- [ ] **Step 2:** Move the prepared and locked state into `01_schema.sql` and remove the old section 10 and 10b access. The seed creates `u_admin1` without a hash.
- [ ] **Step 3:** Run `npm run db:sql` twice. Expected: the second run produces no diff.
- [ ] **Step 4:** Rehearse the full rollout locally on the old schema with sample users: old client, prepare, migrate, new client, lockdown, rollback, lockdown again. Record the results in the PR.
- [ ] **Step 5:** Document rollout steps 6 and 7, including an anon-key `curl` check that must return a permission error. Commit and open PR 2 as a draft, marked **do not merge until PR 1 is live and sign-ins are confirmed**.

Removing `password_hash` and `app_login` (rollout step 7) is a later change, after a stable week.
