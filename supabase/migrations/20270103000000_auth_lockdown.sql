-- ============================================================================
-- SISBINOPS — PENGUNCIAN AKSES: hanya akun yang masuk yang bisa membaca/menulis
-- ----------------------------------------------------------------------------
-- Jalankan SETELAH aplikasi versi login baru terpasang dan semua user sudah
-- bisa masuk. Lihat README-DEPLOY.md. Jalan mundur: 90_auth_rollback.sql.
-- IDEMPOTENT. Semua dalam satu transaksi: gagal berarti tidak ada yang berubah.
-- ============================================================================
begin;

-- 1. Jangan sampai mengunci semua orang di luar -------------------------------
do $$
begin
  if exists (select 1 from public.users where password_hash is not null)
     and not exists (select 1 from public.users where auth_id is not null and upper(role) = 'ADMIN') then
    raise exception 'Belum ada ADMIN yang dipindah ke Supabase Auth. Jalankan migrate-auth-users.ts dulu.';
  end if;
  if exists (select 1 from public.users group by lower(btrim(email)) having count(*) > 1) then
    raise exception 'Ada username ganda (huruf besar/kecil dan spasi diabaikan). Perbaiki dulu.';
  end if;
end $$;

create unique index if not exists users_login_unique on public.users (lower(btrim(email)));

-- 2. Hapus semua policy lama dan cabut semua izin -----------------------------
do $$
declare o record;
begin
  for o in select tablename, policyname from pg_policies where schemaname = 'public' loop
    execute format('drop policy %I on public.%I', o.policyname, o.tablename);
  end loop;
  for o in select p.oid::regprocedure as sig from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p') loop
    execute format('revoke execute on routine %s from public, anon, authenticated', o.sig);
    execute format('grant execute on routine %s to service_role', o.sig);
  end loop;
end $$;

revoke all on all tables in schema public from public, anon, authenticated;
revoke all on all sequences in schema public from public, anon, authenticated;
grant all on all tables in schema public to service_role;
-- Hak per kolom tidak ikut tercabut oleh perintah di atas pada tabel users.
revoke select (id, name, email, role, nrp, department, avatar, created_at, updated_at),
       insert (id, name, email, role, nrp, department, avatar),
       update (name, email, role, nrp, department, avatar)
  on public.users from public, anon, authenticated;

-- Objek yang dibuat nanti juga tertutup sampai izinnya diberikan.
alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
alter default privileges for role postgres revoke execute on functions from public;

-- 3. Izin untuk akun yang masuk; policy menentukan siapa ----------------------
alter table public.users          enable row level security;
alter table public.registers      enable row level security;
alter table public.fields         enable row level security;
alter table public.records        enable row level security;
alter table public.import_batches enable row level security;
alter table public.audit_logs     enable row level security;
alter table public.rekap_configs  enable row level security;

grant select, insert, update, delete
  on public.records, public.registers, public.fields, public.rekap_configs to authenticated;
grant select, insert, update on public.import_batches to authenticated;
grant select, insert on public.audit_logs to authenticated;
grant select (id, name, email, role, nrp, department, avatar, created_at, updated_at)
  on public.users to authenticated;
grant select on public.v_database_stats, public.v_register_stats to authenticated;

-- (select ...) membuat pemeriksaan berjalan sekali per query, bukan per baris.
do $$
declare t text;
begin
  foreach t in array array['users','registers','fields','records','import_batches','audit_logs','rekap_configs'] loop
    execute format('create policy member_read on public.%I for select to authenticated using ((select public.app_is_member()))', t);
  end loop;
  foreach t in array array['records','import_batches','audit_logs'] loop
    execute format('create policy member_insert on public.%I for insert to authenticated with check ((select public.app_is_member()))', t);
  end loop;
  foreach t in array array['registers','fields','rekap_configs'] loop
    execute format('create policy admin_insert on public.%I for insert to authenticated with check ((select public.app_is_admin()))', t);
  end loop;
  foreach t in array array['registers','fields','rekap_configs','import_batches'] loop
    execute format('create policy admin_update on public.%I for update to authenticated using ((select public.app_is_admin())) with check ((select public.app_is_admin()))', t);
  end loop;
  foreach t in array array['registers','fields','rekap_configs','records'] loop
    execute format('create policy admin_delete on public.%I for delete to authenticated using ((select public.app_is_admin()))', t);
  end loop;
end $$;
-- Hapus lunak oleh non-admin ditolak trigger trg_records_delete_admin.
create policy member_update on public.records for update to authenticated
  using ((select public.app_is_member())) with check ((select public.app_is_member()));

-- 4. Fungsi yang dipakai aplikasi ---------------------------------------------
alter function public.app_records_page(text, text, text, text, text, integer, integer) security invoker;
grant execute on function
  public.app_is_member(), public.app_is_admin(), public.app_current_user(), public.app_db_status(),
  public.app_records_page(text, text, text, text, text, integer, integer),
  public.app_js_trim(text),
  public.app_rekap_page(jsonb, text, text, text, text, integer, integer),
  public.app_search_records(text, integer),
  public.app_import_edited_counts()
  to authenticated;

-- 5. Batalkan semuanya bila anon masih punya akses ----------------------------
do $$
declare v_open text;
begin
  select string_agg(x, ', ') into v_open from (
    select c.relname::text as x from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v','m','p','f')
       and (has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger')
            or has_any_column_privilege('anon', c.oid, 'select,insert,update,references'))
    union all
    select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')
    union all
    select tablename || '.' || policyname from pg_policies
     where schemaname = 'public' and roles && '{anon,public}'::name[]
  ) s;
  if v_open is not null then
    raise exception 'Penguncian dibatalkan, anon masih punya akses ke: %', v_open;
  end if;
end $$;

notify pgrst, 'reload schema';
commit;
