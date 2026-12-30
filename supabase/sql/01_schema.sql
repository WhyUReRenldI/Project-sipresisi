-- ============================================================================
-- SISBINOPS (Sistem Informasi Pembinaan Operasi) — SKEMA DATABASE SUPABASE (POSTGRES)
-- ----------------------------------------------------------------------------
-- Cara pakai:
--   1. Buka Supabase Dashboard → SQL Editor → New query.
--   2. Copy seluruh isi file ini (atau tombol "Copy SQL" di aplikasi pada menu
--      Database & SQL), lalu Run.
--   3. Jalankan juga 02_seed_catalog.sql (katalog register/kolom/rekap + akun
--      admin awal) bila database masih kosong.
--
-- File ini IDEMPOTENT: aman dijalankan berulang pada database yang sudah ada.
-- ============================================================================

-- 0. Ekstensi (dipakai untuk hash password & UUID di masa depan)
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- 1. Helper updated_at -------------------------------------------------------
create or replace function public.app_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- 2. TABEL: users ------------------------------------------------------------
create table if not exists public.users (
  id          text primary key,
  name        text not null,
  email       text not null,
  role        text not null default 'USER',
  nrp         text,
  department  text,
  password    text,
  avatar      text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table public.users add column if not exists avatar     text;
alter table public.users add column if not exists updated_at timestamptz not null default now();
alter table public.users add column if not exists created_at timestamptz not null default now();

create index if not exists users_email_idx on public.users (lower(email));

-- 3. TABEL: registers (katalog buku register B1-B19, R20-R37, dst.) ----------
create table if not exists public.registers (
  id            text primary key,
  code          text not null,
  name          text not null,
  category      text not null default 'Register Tambahan',
  description   text,
  display_order integer not null default 0,
  is_active     boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

alter table public.registers add column if not exists created_at timestamptz not null default now();
alter table public.registers add column if not exists updated_at timestamptz not null default now();

create unique index if not exists registers_code_idx on public.registers (code);
create index if not exists registers_order_idx on public.registers (display_order);

-- 4. TABEL: fields (struktur kolom dinamis tiap register) --------------------
create table if not exists public.fields (
  id              text primary key,
  register_id     text not null,
  parent_field_id text,
  group_header    text,
  field_key       text not null,
  field_label     text not null,
  field_type      text not null default 'text',
  options         jsonb,
  display_order   integer not null default 0,
  is_required     boolean not null default false,
  is_searchable   boolean not null default true,
  is_rekap_source boolean not null default true,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

alter table public.fields add column if not exists created_at timestamptz not null default now();
alter table public.fields add column if not exists updated_at timestamptz not null default now();

create index if not exists fields_register_idx on public.fields (register_id, display_order);
create index if not exists fields_register_key_idx on public.fields (register_id, field_key);

-- 5. TABEL: records (SELURUH data entri CRUD register) -----------------------
create table if not exists public.records (
  id                text primary key,
  register_id       text not null,
  values            jsonb not null default '{}'::jsonb,
  created_by        text,
  created_at        timestamptz not null default now(),
  updated_by        text,
  updated_at        timestamptz not null default now(),
  deleted_at        timestamptz,
  ref_register_code text,
  ref_record_id     text,
  ref_key_value     text,
  dedup_key         text,
  import_batch_id   text
);

alter table public.records add column if not exists updated_at timestamptz not null default now();
alter table public.records add column if not exists values     jsonb not null default '{}'::jsonb;
alter table public.records add column if not exists dedup_key       text;
alter table public.records add column if not exists import_batch_id text;

create index if not exists records_register_idx on public.records (register_id) where deleted_at is null;
create index if not exists records_updated_idx  on public.records (updated_at desc);
create index if not exists records_ref_idx      on public.records (ref_record_id);
create index if not exists records_values_gin   on public.records using gin (values jsonb_path_ops);
create index if not exists records_import_batch_idx on public.records (import_batch_id) where import_batch_id is not null;

-- 5b. TABEL: import_batches (riwayat impor massal untuk fitur UNDO) ----------
create table if not exists public.import_batches (
  id            text primary key,
  register_id   text not null,
  register_code text,
  file_name     text,
  row_count     integer not null default 0,
  skipped_count integer not null default 0,
  imported_by   text,
  imported_by_id text,
  created_at    timestamptz not null default now(),
  status        text not null default 'ACTIVE',
  undone_by     text,
  undone_at     timestamptz
);

create index if not exists import_batches_time_idx on public.import_batches (created_at desc);
create index if not exists import_batches_register_idx on public.import_batches (register_id);

-- 6. TABEL: audit_logs (jejak aktivitas seluruh akun) ------------------------
create table if not exists public.audit_logs (
  id            text primary key,
  user_id       text not null,
  user_name     text not null,
  user_role     text not null,
  action        text not null,
  register_code text,
  record_id     text,
  details       text not null,
  timestamp     timestamptz not null default now()
);

create index if not exists audit_logs_time_idx   on public.audit_logs (timestamp desc);
create index if not exists audit_logs_user_idx   on public.audit_logs (user_id);
create index if not exists audit_logs_record_idx on public.audit_logs (record_id);

-- 7. TABEL: rekap_configs (kolom rekapitulasi dinamis) -----------------------
create table if not exists public.rekap_configs (
  id                 text primary key,
  label              text not null,
  source_register_id text not null,
  source_field_key   text not null,
  display_order      integer not null default 0,
  is_active          boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

alter table public.rekap_configs add column if not exists updated_at timestamptz not null default now();

create index if not exists rekap_configs_order_idx on public.rekap_configs (display_order);

-- 8. Trigger updated_at ------------------------------------------------------
drop trigger if exists trg_users_touch on public.users;
create trigger trg_users_touch before update on public.users
  for each row execute function public.app_touch_updated_at();

drop trigger if exists trg_registers_touch on public.registers;
create trigger trg_registers_touch before update on public.registers
  for each row execute function public.app_touch_updated_at();

drop trigger if exists trg_fields_touch on public.fields;
create trigger trg_fields_touch before update on public.fields
  for each row execute function public.app_touch_updated_at();

drop trigger if exists trg_records_touch on public.records;
create trigger trg_records_touch before update on public.records
  for each row execute function public.app_touch_updated_at();

drop trigger if exists trg_rekap_configs_touch on public.rekap_configs;
create trigger trg_rekap_configs_touch before update on public.rekap_configs
  for each row execute function public.app_touch_updated_at();

-- 8b. Hapus harus "lengket" di semua perangkat ------------------------------
-- Baris yang dihapus ditandai deleted_at (bukan dihapus fisik), sehingga
-- perangkat lain melihat perubahannya. Trigger ini mencegah klien lama yang
-- masih memegang salinan menimpa balik deleted_at menjadi NULL.
create or replace function public.app_records_keep_deleted()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' and old.deleted_at is not null and new.deleted_at is null then
    new.deleted_at := old.deleted_at;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_records_keep_deleted on public.records;
create trigger trg_records_keep_deleted before update on public.records
  for each row execute function public.app_records_keep_deleted();

-- 8c. Realtime multi-perangkat ----------------------------------------------
-- Tanpa ini Supabase tidak mengirim event perubahan ke browser.
alter table public.records replica identity full;

do $$
declare
  t text;
begin
  foreach t in array array['records','registers','fields','users','audit_logs','rekap_configs','import_batches']
  loop
    if to_regclass('public.' || t) is not null then
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception
        when duplicate_object then null;  -- sudah terdaftar
        when undefined_object then null;  -- publication tidak ada (non-Supabase)
      end;
    end if;
  end loop;
end;
$$;

-- 8d. Dedup key + undo import ----------------------------------------------
-- dedup_key = nomor identitas utama (No. LP / No. Surat / No. SPDP / dst.)
-- yang dinormalisasi (uppercase, spasi dirapatkan). Dipakai untuk mencegah
-- impor ganda. Aturan pemilihan kolom sama dengan src/utils/dedup.ts.
create or replace function public.app_identity_value(v jsonb)
returns text
language sql
immutable
as $$
  select nullif(upper(btrim(regexp_replace(
    coalesce(
      nullif(btrim(v->>'no_lp'), ''),
      nullif(btrim(v->>'nomor_laporan_polisi'), ''),
      nullif(btrim(v->>'no_laporan_polisi_2'), ''),
      nullif(btrim(v->>'no_spdp'), ''),
      nullif(btrim(v->>'no_tahanan'), ''),
      nullif(btrim(v->>'no_penangkapan'), ''),
      nullif(btrim(v->>'no_surat'), ''),
      nullif(btrim(v->>'penerimaan_no_surat'), ''),
      nullif(btrim(v->>'nomor'), '')
    ), '\s+', ' ', 'g'
  ))), '');
$$;

update public.records
   set dedup_key = public.app_identity_value(values)
 where dedup_key is null
   and deleted_at is null
   and public.app_identity_value(values) is not null;

-- Unique index hanya dibuat bila data yang ada tidak mengandung duplikat.
-- Bila masih ada duplikat (mis. import ganda yang belum dibersihkan), index
-- dilewati dan aplikasi tetap mendeteksi duplikat di sisi klien.
do $$
begin
  if not exists (
    select 1
      from public.records
     where deleted_at is null
       and dedup_key is not null
     group by register_id, dedup_key
    having count(*) > 1
  ) then
    execute 'create unique index if not exists records_dedup_unique
               on public.records (register_id, dedup_key)
               where deleted_at is null and dedup_key is not null';
  else
    raise notice 'records_dedup_unique dilewati: masih ada data duplikat. Bersihkan duplikat lalu jalankan ulang SQL ini.';
  end if;
end
$$;

-- 9. Bersihkan baris "mirror" lama ------------------------------------------
-- Versi sebelumnya menyimpan salinan register/field ke dalam tabel records
-- (register_id = '_sys_registers' / '_sys_fields'). Sekarang register dan
-- fields punya tabelnya sendiri, jadi baris cermin ini hanya sampah.
delete from public.records
 where register_id in ('_sys_registers', '_sys_fields')
    or id like 'sys_field_%'
    or id like 'sys_reg_%'
    or id like 'sys_regfields_%';

-- 10. RLS + policy ----------------------------------------------------------
-- Aplikasi ini memakai login internal (bukan Supabase Auth) dengan anon key,
-- sehingga akses penuh dibuka untuk role anon/authenticated. Perketat policy
-- ini bila nanti aplikasi dipindah ke Supabase Auth.
alter table public.users         enable row level security;
alter table public.registers     enable row level security;
alter table public.fields        enable row level security;
alter table public.records       enable row level security;
alter table public.import_batches enable row level security;
alter table public.audit_logs    enable row level security;
alter table public.rekap_configs enable row level security;

drop policy if exists "app_anon_all_users" on public.users;
create policy "app_anon_all_users" on public.users
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "app_anon_all_registers" on public.registers;
create policy "app_anon_all_registers" on public.registers
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "app_anon_all_fields" on public.fields;
create policy "app_anon_all_fields" on public.fields
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "app_anon_all_records" on public.records;
create policy "app_anon_all_records" on public.records
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "app_anon_all_import_batches" on public.import_batches;
create policy "app_anon_all_import_batches" on public.import_batches
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "app_anon_all_audit_logs" on public.audit_logs;
create policy "app_anon_all_audit_logs" on public.audit_logs
  for all to anon, authenticated using (true) with check (true);

drop policy if exists "app_anon_all_rekap_configs" on public.rekap_configs;
create policy "app_anon_all_rekap_configs" on public.rekap_configs
  for all to anon, authenticated using (true) with check (true);

grant usage on schema public to anon, authenticated;
grant select, insert, update, delete on all tables in schema public to anon, authenticated;

-- 10b. Keamanan akun ---------------------------------------------------------
-- Password TIDAK disimpan plaintext dan TIDAK bisa dibaca anon key.
alter table public.users add column if not exists password_hash text;

-- Backfill hash dari kolom password lama (plaintext) bila masih ada.
do $$
begin
  if exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'users' and column_name = 'password'
  ) then
    execute $sql$
      update public.users
         set password_hash = extensions.crypt(password, extensions.gen_salt('bf'))
       where password_hash is null and password is not null and length(password) > 0
    $sql$;
  end if;
end
$$;

-- Login diverifikasi di server; klien tidak pernah menerima hash/password.
create or replace function public.app_login(p_login text, p_password text)
returns jsonb
language sql
stable
security definer
set search_path = public, extensions
as $$
  select jsonb_build_object(
           'id', u.id,
           'name', u.name,
           'email', u.email,
           'role', u.role,
           'nrp', u.nrp,
           'department', u.department,
           'avatar', u.avatar
         )
    from public.users u
   where lower(u.email) = lower(trim(p_login))
     and u.password_hash is not null
     and u.password_hash = extensions.crypt(p_password, u.password_hash)
   limit 1;
$$;

grant execute on function public.app_login(text, text) to anon, authenticated;

-- Ganti / set password (hash dibuat di server). Dipakai saat admin membuat
-- akun baru atau mengganti password dari menu User Management.
create or replace function public.app_set_password(p_user_id text, p_new_password text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if p_new_password is null or length(p_new_password) < 3 then
    return false;
  end if;
  update public.users
     set password_hash = extensions.crypt(p_new_password, extensions.gen_salt('bf')),
         updated_at = now()
   where id = p_user_id;
  return found;
end;
$$;

grant execute on function public.app_set_password(text, text) to anon, authenticated;

-- Kolom rahasia dicabut dari anon/authenticated: hash tidak bisa dibaca,
-- dan password tidak bisa diubah lewat REST biasa (harus lewat RPC di atas).
revoke select on public.users from anon, authenticated;
revoke insert, update on public.users from anon, authenticated;
grant select (id, name, email, role, nrp, department, avatar, created_at, updated_at)
  on public.users to anon, authenticated;
grant insert (id, name, email, role, nrp, department, avatar)
  on public.users to anon, authenticated;
grant update (name, email, role, nrp, department, avatar)
  on public.users to anon, authenticated;
grant delete on public.users to anon, authenticated;

-- Hapus kolom password lama (plaintext) setelah hash terisi.
alter table public.users drop column if exists password;

-- 10d. Query records berhalaman (pagination server-side) ---------------------
-- RegisterView tidak lagi menarik semua baris records ke browser. Fungsi ini
-- memfilter, mengurutkan, dan memotong baris di database lalu mengembalikan
-- satu halaman + jumlah total. Aturan filter & urutan mengikuti perilaku
-- aplikasi sebelumnya (lihat store.queryRecordsPage).
create or replace function public.app_records_page(
  p_register_id text,
  p_search      text default null,
  p_date_from   text default null,
  p_date_to     text default null,
  p_sort        text default 'seq_asc',
  p_limit       integer default 10,
  p_offset      integer default 0
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_where  text;
  v_order  text;
  v_seq    text;
  v_date   text;
  v_total  bigint;
  v_rows   jsonb;
  v_limit  integer := greatest(1, least(coalesce(p_limit, 10), 500));
  v_offset integer := greatest(0, coalesce(p_offset, 0));
begin
  -- Nomor urut numerik: _sequence_number, lalu no_urut (digit awal), lalu 0.
  v_seq := $e$case
      when (rec.values->>'_sequence_number') ~ '^-?[0-9]+(\.[0-9]+)?$'
        then (rec.values->>'_sequence_number')::numeric
      when (rec.values->>'no_urut') ~ '^[0-9]+'
        then substring(rec.values->>'no_urut' from '^[0-9]+')::numeric
      else 0
    end$e$;

  -- Tanggal efektif (YYYY-MM-DD): values.tanggal, lalu nilai pertama yang
  -- berbentuk tanggal ISO, lalu created_at (UTC) — sama seperti filter lama.
  v_date := $e$coalesce(
      case when left(coalesce(rec.values->>'tanggal', ''), 10) ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'
        then left(rec.values->>'tanggal', 10) end,
      (select left(kv.value, 10) from jsonb_each_text(rec.values) kv
        where kv.value ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])'
        limit 1),
      to_char(rec.created_at at time zone 'UTC', 'YYYY-MM-DD')
    )$e$;

  v_where := 'rec.register_id = $1 and rec.deleted_at is null';
  if p_search is not null and btrim(p_search) <> '' then
    v_where := v_where || format(
      ' and exists (select 1 from jsonb_each_text(rec.values) kv where position(lower(%L) in lower(coalesce(kv.value, ''''))) > 0)',
      btrim(p_search)
    );
  end if;
  if p_date_from is not null and btrim(p_date_from) <> '' then
    v_where := v_where || format(' and (%s) >= %L', v_date, btrim(p_date_from));
  end if;
  if p_date_to is not null and btrim(p_date_to) <> '' then
    v_where := v_where || format(' and (%s) <= %L', v_date, btrim(p_date_to));
  end if;

  if p_sort = 'seq_desc' then
    v_order := v_seq || ' desc, rec.created_at asc, rec.id asc';
  elsif p_sort = 'date_desc' then
    v_order := v_date || ' desc, rec.created_at desc, rec.id asc';
  elsif p_sort = 'date_asc' then
    v_order := v_date || ' asc, rec.created_at asc, rec.id asc';
  else
    v_order := v_seq || ' asc, rec.created_at asc, rec.id asc';
  end if;

  execute 'select count(*) from public.records rec where ' || v_where
    into v_total
    using p_register_id;

  execute format(
    'select coalesce(jsonb_agg(to_jsonb(t.rec) order by t.ord), ''[]''::jsonb)
       from (
         select rec, row_number() over (order by %s) as ord
           from public.records rec
          where %s
          order by %s
          limit %s offset %s
       ) t',
    v_order, v_where, v_order, v_limit, v_offset
  )
    into v_rows
    using p_register_id;

  return jsonb_build_object('total', v_total, 'rows', coalesce(v_rows, '[]'::jsonb));
end;
$$;

grant execute on function public.app_records_page(text, text, text, text, text, integer, integer)
  to anon, authenticated;

-- 11. Statistik database (dipakai halaman "Database & SQL") -----------------
create or replace view public.v_database_stats
with (security_invoker = true) as
select 'users'::text         as table_name, count(*)::bigint as row_count from public.users
union all
select 'registers',  count(*) from public.registers
union all
select 'fields',     count(*) from public.fields
union all
select 'records',    count(*) from public.records
 where deleted_at is null
   and register_id not in ('_sys_registers', '_sys_fields')
union all
select 'import_batches', count(*) from public.import_batches
union all
select 'audit_logs', count(*) from public.audit_logs
union all
select 'rekap_configs', count(*) from public.rekap_configs;

create or replace view public.v_register_stats
with (security_invoker = true) as
select r.code,
       r.name,
       r.category,
       r.display_order,
       count(rec.id) filter (where rec.deleted_at is null) as active_records,
       max(rec.created_at) filter (where rec.deleted_at is null) as last_entry_at
  from public.registers r
  left join public.records rec on rec.register_id = r.code
 group by r.code, r.name, r.category, r.display_order
 order by r.display_order;

grant select on public.v_database_stats, public.v_register_stats to anon, authenticated;

-- 12. Status kesiapan database (satu panggilan RPC) -------------------------
create or replace function public.app_db_status()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'users',         to_regclass('public.users')         is not null,
    'registers',     to_regclass('public.registers')     is not null,
    'fields',        to_regclass('public.fields')        is not null,
    'records',       to_regclass('public.records')       is not null,
    'audit_logs',    to_regclass('public.audit_logs')    is not null,
    'rekap_configs', to_regclass('public.rekap_configs') is not null,
    'import_batches', to_regclass('public.import_batches') is not null,
    'dedup_columns',
      exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'records' and column_name = 'dedup_key')
      and exists (select 1 from information_schema.columns
               where table_schema = 'public' and table_name = 'records' and column_name = 'import_batch_id'),
    'auth_rpc',      to_regprocedure('public.app_login(text,text)') is not null,
    'records_page_rpc',
      to_regprocedure('public.app_records_page(text,text,text,text,text,integer,integer)') is not null
  );
$$;

grant execute on function public.app_db_status() to anon, authenticated;

-- Selesai. Lanjutkan dengan 02_seed_catalog.sql (katalog awal + akun admin).
