-- SISBINOPS (Sistem Informasi Pembinaan Operasi) — INSTALASI LENGKAP (skema + katalog awal)
-- Tempel seluruh file ini di Supabase Dashboard → SQL Editor → Run.
-- Idempotent: aman dijalankan ulang.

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

-- 10. RLS -------------------------------------------------------------------
-- Hanya dinyalakan di sini. Policy dan izin diatur 03_auth_prepare.sql dan
-- 04_auth_lockdown.sql (sudah termasuk di install.sql). Tanpa keduanya tidak
-- ada yang bisa membaca data lewat API pada database baru.
alter table public.users         enable row level security;
alter table public.registers     enable row level security;
alter table public.fields        enable row level security;
alter table public.records       enable row level security;
alter table public.import_batches enable row level security;
alter table public.audit_logs    enable row level security;
alter table public.rekap_configs enable row level security;

-- 10b. Keamanan akun ---------------------------------------------------------
-- Login memakai Supabase Auth. password_hash, app_login, dan app_set_password
-- hanya tersisa untuk memindahkan akun lama dan untuk jalan mundur.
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

-- Ganti / set password versi lama. Tidak bisa dipanggil dari browser.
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

revoke execute on function public.app_set_password(text, text) from public, anon, authenticated;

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
security invoker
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


-- >>> EGRESS-RPC (disalin ke supabase/migrations/20270101000000_egress_rpc.sql)
-- 11b. Rekap, pencarian global & riwayat impor di server ---------------------
-- Halaman Rekap dan Global Search dulu mengunduh SELURUH records ke browser
-- (boros egress). Fungsi di bawah menghitungnya di Postgres dan hanya
-- mengirim baris yang tampil. Semuanya SECURITY INVOKER, jadi otomatis ikut
-- RLS bila policy diperketat.

-- Setara String.trim() di JavaScript (btrim bawaan hanya membuang spasi).
create or replace function public.app_js_trim(t text)
returns text
language sql
immutable
parallel safe
as $$ select btrim(t, E' \t\n\r\f\x0B\u00A0') $$;

-- Satu halaman matriks Rekap. p_columns: [{"id":..., "r":register, "f":field}].
-- Record digabung menjadi satu baris kasus bila terhubung lewat ref_record_id,
-- nomor rujukan, atau no_lp yang sama (lihat store.getDynamicRekapMatrix).
create or replace function public.app_rekap_page(
  p_columns   jsonb,
  p_search    text default null,
  p_date_from text default null,
  p_date_to   text default null,
  p_sort      text default 'default',
  p_limit     integer default 10,
  p_offset    integer default 0
)
returns jsonb
language plpgsql
stable
set search_path = public
set statement_timeout = '20s'
as $$
declare
  v_ids    text[];
  v_parent integer[];
  v_edge   record;
  a        integer;
  b        integer;
  v_result jsonb;
begin
  if p_columns is null or jsonb_typeof(p_columns) <> 'array' or jsonb_array_length(p_columns) = 0 then
    return jsonb_build_object('total', 0, 'max_rows', 0, 'rows', '[]'::jsonb);
  end if;

  select array_agg(id order by id collate "C") into v_ids
    from public.records
   where deleted_at is null and register_id not like '\_sys\_%';

  if v_ids is null then
    return jsonb_build_object('total', 0, 'max_rows', 0, 'rows', '[]'::jsonb);
  end if;

  -- Union-find: tiap record bernomor 1..n, akar = nomor terkecil di kasusnya.
  v_parent := array(select generate_series(1, cardinality(v_ids)));

  for v_edge in
    with main_key as (
      select r.id, r.code,
             case r.code
               when 'B1' then 'no_lp'
               when 'B2' then 'no_tahanan'
               when 'B3' then 'no_spdp'
               when 'B4' then 'no_surat'
               when 'B5' then 'no_penangkapan'
               else coalesce(
                 (select f.field_key from public.fields f
                   where f.register_id = r.id and f.is_active
                     and f.field_key like 'no\_%' and f.field_key <> 'no_urut'
                   order by f.display_order, f.id limit 1),
                 (select f.field_key from public.fields f
                   where f.register_id = r.id and f.is_active and f.field_key <> 'no_urut'
                   order by f.display_order, f.id limit 1),
                 'no_urut')
             end as field_key
        from public.registers r
    ),
    rec as materialized (
      select u.n::integer as n, r.id, r.register_id, r.values as v,
             nullif(app_js_trim(coalesce(nullif(r.ref_record_id, ''), r.values->>'_refRecordId')), '') as ref_id,
             app_js_trim(coalesce(nullif(r.ref_register_code, ''), r.values->>'_refRegisterCode')) as ref_reg,
             nullif(lower(app_js_trim(coalesce(nullif(r.ref_key_value, ''), r.values->>'_refKeyValue'))), '') as ref_key
        from unnest(v_ids) with ordinality u(id, n)
        join public.records r on r.id = u.id
    ),
    ref as (
      select rec.n, m.id as register_id, rec.ref_key as key
        from rec
        join main_key m on m.id = rec.ref_reg or m.code = rec.ref_reg
       where rec.ref_key is not null and rec.ref_key <> '-'
    ),
    keys as (
      select rec.n, rec.register_id, k.key
        from rec
        left join main_key m on m.id = rec.register_id or m.code = rec.register_id
       cross join lateral (values
         (lower(app_js_trim(coalesce(
            nullif(rec.v->>coalesce(m.field_key, 'no_lp'), ''), nullif(rec.v->>'no_lp', ''),
            nullif(rec.v->>'no_surat', ''), nullif(rec.v->>'no_spdp', ''),
            nullif(rec.v->>'no_urut', ''), '-')))),
         (lower(app_js_trim(rec.v->>'no_urut'))),
         (app_js_trim(rec.v->>'_sequence_number')),
         (lower(app_js_trim(rec.v->>coalesce(m.field_key, 'no_lp'))))
       ) k(key)
       where rec.register_id in (select register_id from ref)
         and k.key <> ''
    ),
    hub as (
      select k.register_id, k.key, min(k.n) as n
        from keys k
       where (k.register_id, k.key) in (select register_id, key from ref)
       group by k.register_id, k.key
    ),
    lp as (
      select n, lower(app_js_trim(v->>'no_lp')) as key
        from rec where jsonb_typeof(v->'no_lp') = 'string'
    )
    select rec.n as x, t.n as y from rec join rec t on t.id = rec.ref_id where t.n <> rec.n
    union all
    select ref.n, hub.n from ref join hub using (register_id, key)
    union all
    select k.n, hub.n from keys k join hub using (register_id, key)
    union all
    select lp.n, min(lp.n) over (partition by lp.key)
      from lp where length(lp.key) > 1 and lp.key <> '00'
  loop
    a := v_edge.x;
    while v_parent[a] <> a loop
      v_parent[a] := v_parent[v_parent[a]];
      a := v_parent[a];
    end loop;
    b := v_edge.y;
    while v_parent[b] <> b loop
      v_parent[b] := v_parent[v_parent[b]];
      b := v_parent[b];
    end loop;
    if a < b then
      v_parent[b] := a;
    elsif b < a then
      v_parent[a] := b;
    end if;
  end loop;

  -- Akar selalu <= anaknya, jadi satu lintasan naik sudah meratakan semuanya.
  for i in 1 .. cardinality(v_parent) loop
    v_parent[i] := v_parent[v_parent[i]];
  end loop;

  with cols as (
    select c.ord, c.val->>'id' as id, c.val->>'r' as register_id, c.val->>'f' as field_key
      from jsonb_array_elements(p_columns) with ordinality c(val, ord)
  ),
  rec as materialized (
    select u.n, u.root, r.register_id, r.values as v, r.created_at,
           coalesce(nullif(reg.display_order, 0), 99) as reg_order,
           case
             when (r.values->>'_sequence_number') ~ '^-?[0-9]+(\.[0-9]+)?$'
               then (r.values->>'_sequence_number')::numeric
             when (r.values->>'no_urut') ~ '^\s*[0-9]+'
               then substring(r.values->>'no_urut' from '[0-9]+')::numeric
             else 0
           end as seq
      from unnest(v_ids, v_parent) with ordinality u(id, root, n)
      join public.records r on r.id = u.id
      left join public.registers reg on reg.id = r.register_id
  ),
  ranked as (
    select root, row_number() over (order by reg_order, seq, created_at, root) as row_index
      from (select distinct on (root) root, reg_order, seq, created_at
              from rec order by root, reg_order, seq, created_at, n) first_rec
  ),
  vals as (
    select rec.root, cols.ord, app_js_trim(rec.v->>cols.field_key) as val,
           min(array[rec.seq, extract(epoch from rec.created_at), rec.n]) as pos
      from rec join cols on cols.register_id = rec.register_id
     where app_js_trim(rec.v->>cols.field_key) <> ''
     group by 1, 2, 3
  ),
  cells as (
    select root, ord, string_agg(val, ', ' order by pos) as cell from vals group by root, ord
  ),
  matrix as materialized (
    select r.row_index,
           jsonb_object_agg(cols.id, coalesce(cells.cell, '-')) as cells,
           (array_agg(cells.cell order by cols.ord)
             filter (where cells.cell ~ '[0-9]{4}-[0-9]{2}-[0-9]{2}'))[1] as date_cell,
           bool_or(position(lower(p_search) in lower(coalesce(cells.cell, '-'))) > 0) as is_match
      from ranked r
      join (select distinct root from cells) d on d.root = r.root
     cross join cols
      left join cells on cells.root = r.root and cells.ord = cols.ord
     group by r.row_index
  ),
  filtered as materialized (
    select row_index, cells,
           case when date_cell ~ '^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])'
             then left(date_cell, 10) else '1970-01-01' end as sort_date
      from matrix
     where (coalesce(p_search, '') = '' or is_match)
       and (coalesce(p_date_from, '') = '' or left(date_cell, 10) collate "C" >= p_date_from)
       and (coalesce(p_date_to, '') = '' or left(date_cell, 10) collate "C" <= p_date_to)
  ),
  page as (
    select cells || jsonb_build_object('_rowIndex', row_index::text) as row,
           row_number() over (order by
             case when p_sort = 'date_asc'  then sort_date end asc,
             case when p_sort = 'date_desc' then sort_date end desc,
             case when p_sort = 'seq_desc'  then row_index end desc,
             row_index) as ord
      from filtered
     order by ord
     limit greatest(1, coalesce(p_limit, 10)) offset greatest(0, coalesce(p_offset, 0))
  )
  select jsonb_build_object(
           'total',    (select count(*) from filtered),
           'max_rows', (select count(*) from matrix),
           'rows',     coalesce((select jsonb_agg(row order by ord) from page), '[]'::jsonb))
    into v_result;

  return v_result;
end;
$$;

-- Pencarian lintas register: satu hasil per kolom aktif yang cocok.
create or replace function public.app_search_records(p_query text, p_limit integer default 100)
returns jsonb
language sql
stable
set search_path = public
set statement_timeout = '20s'
as $$
  with hit as materialized (
    select rec.id, rec.register_id, f.field_key, f.display_order, f.id as field_id,
           rec.values->>f.field_key as value
      from public.records rec
      join public.registers reg on reg.id = rec.register_id and reg.is_active
      join public.fields f on f.register_id = rec.register_id and f.is_active
     where rec.deleted_at is null
       and app_js_trim(coalesce(p_query, '')) <> ''
       and position(lower(app_js_trim(p_query)) in lower(rec.values->>f.field_key)) > 0
  ),
  page as (
    select * from hit
     order by id collate "C", display_order, field_id
     limit greatest(1, least(coalesce(p_limit, 100), 500))
  )
  select jsonb_build_object(
    'total', (select count(*) from hit),
    'hits', coalesce((select jsonb_agg(jsonb_build_object(
                'id', id, 'register_id', register_id, 'field_key', field_key, 'value', value)
                order by id collate "C", display_order, field_id) from page), '[]'::jsonb),
    'records', coalesce((select jsonb_object_agg(rec.id, rec.values)
                from public.records rec where rec.id in (select id from page)), '{}'::jsonb)
  );
$$;

-- Jumlah data yang sudah diedit manual per batch impor (label riwayat impor).
create or replace function public.app_import_edited_counts()
returns jsonb
language sql
stable
set search_path = public
as $$
  select coalesce(jsonb_object_agg(import_batch_id, n), '{}'::jsonb)
    from (select import_batch_id, count(*) as n
            from public.records
           where import_batch_id is not null and deleted_at is null
             and updated_at - created_at > interval '60 seconds'
           group by import_batch_id) t;
$$;

grant execute on function public.app_js_trim(text) to authenticated;
grant execute on function public.app_rekap_page(jsonb, text, text, text, text, integer, integer) to authenticated;
grant execute on function public.app_search_records(text, integer) to authenticated;
grant execute on function public.app_import_edited_counts() to authenticated;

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
    'auth_rpc',      to_regprocedure('public.app_current_user()') is not null,
    'records_page_rpc',
      to_regprocedure('public.app_records_page(text,text,text,text,text,integer,integer)') is not null,
    'egress_rpc',
      to_regprocedure('public.app_rekap_page(jsonb,text,text,text,text,integer,integer)') is not null
      and to_regprocedure('public.app_search_records(text,integer)') is not null
      and to_regprocedure('public.app_import_edited_counts()') is not null
  );
$$;

grant execute on function public.app_db_status() to authenticated;
-- <<< EGRESS-RPC

-- Selesai. Lanjutkan dengan 02_seed_catalog.sql (katalog awal + akun admin).

-- ============================================================================
-- SISBINOPS — PERSIAPAN LOGIN BARU (Supabase Auth)
-- ----------------------------------------------------------------------------
-- Dijalankan SEBELUM aplikasi versi login baru dipasang. Lihat README-DEPLOY.md.
--
-- Setelah file ini dijalankan:
--   * login dan data register di aplikasi versi lama tetap jalan;
--   * akun dan password tidak bisa lagi diubah dari browser. Menu User
--     Management baru berfungsi lagi setelah aplikasi versi baru terpasang.
--
-- BELUM menutup akses publik ke data register: itu tugas 04_auth_lockdown.sql.
-- IDEMPOTENT: aman dijalankan berulang.
-- ============================================================================
begin;

-- 1. Hubungan profil -> akun Supabase Auth -----------------------------------
alter table public.users add column if not exists auth_id uuid unique
  references auth.users(id) on delete set null;

-- 2. Siapa yang sedang memanggil? --------------------------------------------
-- Role dibaca dari tabel, bukan dari token, sehingga menurunkan atau menghapus
-- akun berlaku pada permintaan berikutnya.
create or replace function public.app_is_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.users u where u.auth_id = auth.uid());
$$;

create or replace function public.app_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.users u
     where u.auth_id = auth.uid() and upper(u.role) = 'ADMIN'
  );
$$;

-- Profil akun yang sedang masuk; null bila akun tidak terdaftar.
create or replace function public.app_current_user()
returns jsonb
language sql
stable
security definer
set search_path = ''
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
   where u.auth_id = auth.uid();
$$;

-- 3. Hanya admin yang boleh menghapus data -----------------------------------
-- auth.uid() kosong berarti aplikasi versi lama atau SQL Editor: dibiarkan.
-- Mengosongkan deleted_at tidak ditolak karena trg_records_keep_deleted sudah
-- mengembalikannya (salinan basi di perangkat lain bukan percobaan hapus).
create or replace function public.app_records_delete_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null
     and new.deleted_at is not null
     and new.deleted_at is distinct from old.deleted_at
     and not public.app_is_admin() then
    raise exception 'Hanya ADMIN yang dapat menghapus data.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_records_delete_admin on public.records;
create trigger trg_records_delete_admin before update on public.records
  for each row execute function public.app_records_delete_admin();

-- 4. Identitas di audit log berasal dari akun yang masuk ----------------------
create or replace function public.app_audit_stamp()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    select u.id, u.name, u.role into new.user_id, new.user_name, new.user_role
      from public.users u where u.auth_id = auth.uid();
    if not found then
      raise exception 'Akun tidak terdaftar.' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_stamp on public.audit_logs;
create trigger trg_audit_stamp before insert on public.audit_logs
  for each row execute function public.app_audit_stamp();

-- 5. Selalu ada minimal satu admin -------------------------------------------
-- Kunci dulu, baru menghitung: dua admin yang saling menurunkan pada saat
-- bersamaan diproses bergantian.
create or replace function public.app_users_keep_admin()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if upper(old.role) = 'ADMIN' and (tg_op = 'DELETE' or upper(new.role) <> 'ADMIN') then
    perform pg_advisory_xact_lock(hashtext('public.users.keep_admin'));
    if not exists (
      select 1 from public.users u where upper(u.role) = 'ADMIN' and u.id <> old.id
    ) then
      raise exception 'Admin terakhir tidak dapat dihapus atau diturunkan.' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_users_keep_admin on public.users;
create trigger trg_users_keep_admin before update or delete on public.users
  for each row execute function public.app_users_keep_admin();

-- 6. Akun dan password tidak bisa lagi diubah dari browser --------------------
revoke all on public.users from public, anon, authenticated;
grant select (id, name, email, role, nrp, department, avatar, created_at, updated_at)
  on public.users to anon, authenticated;
grant all on public.users to service_role;
revoke execute on function public.app_set_password(text, text) from public, anon, authenticated;

-- 7. Izin fungsi baru --------------------------------------------------------
-- Postgres memberi EXECUTE ke PUBLIC secara bawaan, jadi dicabut dulu.
revoke execute on function
  public.app_is_member(), public.app_is_admin(), public.app_current_user(),
  public.app_records_delete_admin(), public.app_audit_stamp(), public.app_users_keep_admin()
  from public, anon, authenticated;
grant execute on function
  public.app_is_member(), public.app_is_admin(), public.app_current_user()
  to authenticated, service_role;

notify pgrst, 'reload schema';
commit;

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


-- ============================================================================
-- SISBINOPS (Sistem Informasi Pembinaan Operasi) — SEED KATALOG AWAL (GENERATED, JANGAN EDIT MANUAL)
-- ----------------------------------------------------------------------------
-- Sumber   : src/data/initialData.ts
-- Regenerate: npm run db:sql
--
-- Berisi HANYA katalog struktural + akun admin awal:
--   38 register, 315 kolom, 5 kolom rekap, 1 akun.
-- Tidak ada data entri register yang di-seed. Aman dijalankan berulang
-- (on conflict do nothing) sehingga tidak menimpa data yang sudah ada.
--
-- Akun admin awal belum punya password. Buat loginnya dengan:
--   npx tsx scripts/migrate-auth-users.ts --bootstrap-admin --apply
-- (lihat README-DEPLOY.md).
-- ============================================================================

-- 1. Akun awal -------------------------------------------------------------
insert into public.users (id, name, email, role, nrp, department) values
  ('u_admin1', 'Administrator Utama Reskrim', 'admin1', 'ADMIN', '80010001', 'Mabes / Bag Binopsnal Ditreskrimum')
on conflict do nothing;

-- 2. Katalog register ------------------------------------------------------
insert into public.registers (id, code, name, category, description, display_order, is_active) values
  ('B1', 'B1', 'Buku Register Laporan Polisi', 'B1-B19', null, 1, true),
  ('B2', 'B2', 'Buku Register Tahanan', 'B1-B19', null, 2, true),
  ('B3', 'B3', 'Register SPDP (Surat Pemberitahuan Dimulainya Penyidikan)', 'B1-B19', null, 3, true),
  ('B4', 'B4', 'Register Panggilan & Surat Perintah Membawa', 'B1-B19', null, 4, true),
  ('B5', 'B5', 'Register Surat Perintah Penangkapan', 'B1-B19', null, 5, true),
  ('B6', 'B6', 'Register Surat Perintah Penggeledahan', 'B1-B19', null, 6, true),
  ('B7', 'B7', 'Register Surat Perintah Penyitaan', 'B1-B19', null, 7, true),
  ('B8', 'B8', 'Register Surat Perintah Penyidikan & Surat Perintah Tugas', 'B1-B19', null, 8, true),
  ('B9', 'B9', 'Register Penangguhan Penahanan / SKIP', 'B1-B19', null, 9, true),
  ('B10', 'B10', 'Register Berkas Perkara', 'B1-B19', null, 10, true),
  ('B11', 'B11', 'Register Penerimaan & Ekspedisi Berkas Perkara PPNS', 'B1-B19', null, 11, true),
  ('B12', 'B12', 'Register Berkas Perkara serta Penyerahan TSK & BB (Tahap II)', 'B1-B19', null, 12, true),
  ('B13', 'B13', 'Register Barang Bukti', 'B1-B19', null, 13, true),
  ('B14', 'B14', 'Register Barang Temuan', 'B1-B19', null, 14, true),
  ('B15', 'B15', 'Register Pencarian Orang & Barang (DPO / DPB)', 'B1-B19', null, 15, true),
  ('B16', 'B16', 'Register Permintaan Visum Et Repertum', 'B1-B19', null, 16, true),
  ('B17', 'B17', 'Register Permintaan / Izin Pemeriksaan', 'B1-B19', null, 17, true),
  ('B18', 'B18', 'Register SP2HP', 'B1-B19', null, 18, true),
  ('B19', 'B19', 'Register Keadilan Restoratif (Restorative Justice)', 'B1-B19', null, 19, true),
  ('R20', 'R20', 'Buku Undangan Clarifikasi / Pemeriksaan', 'Register Tambahan', null, 20, true),
  ('R21', 'R21', 'Register Blokir Nomor Kendaraan', 'Register Tambahan', null, 21, true),
  ('R22', 'R22', 'Register SPRIN Lidik LP Gangguan', 'Register Tambahan', null, 22, true),
  ('R23', 'R23', 'Register Nota Dinas Intern', 'Register Tambahan', null, 23, true),
  ('R24', 'R24', 'Register Surat Limpah Keluar', 'Register Tambahan', null, 24, true),
  ('R25', 'R25', 'Register Penetapan Status Tersangka', 'Register Tambahan', null, 25, true)
on conflict do nothing;

insert into public.registers (id, code, name, category, description, display_order, is_active) values
  ('R26', 'R26', 'Register Surat Keterangan (SKET)', 'Register Tambahan', null, 26, true),
  ('R27', 'R27', 'Register Surat Perintah Membawa Saksi', 'Register Tambahan', null, 27, true),
  ('R28', 'R28', 'Register Surat Perintah Penyidikan Intern', 'Register Tambahan', null, 28, true),
  ('R29', 'R29', 'Register Surat Keluar Reskrim', 'Register Tambahan', null, 29, true),
  ('R30', 'R30', 'Register Penunjuk Penasehat Hukum / Advokat', 'Register Tambahan', null, 30, true),
  ('R31', 'R31', 'Register Perpanjangan Penahanan', 'Register Tambahan', null, 31, true),
  ('R32', 'R32', 'Register Laporan Informasi (LI)', 'Register Tambahan', null, 32, true),
  ('R33', 'R33', 'Register Wajib Lapor Tersangka', 'Register Tambahan', null, 33, true),
  ('R34', 'R34', 'Register Pengeluaran Tahanan', 'Register Tambahan', null, 34, true),
  ('R35', 'R35', 'Register SPRIN KASAT / Perintah Khusus', 'Register Tambahan', null, 35, true),
  ('R36', 'R36', 'Register Surat Masuk Instansi Lain', 'Register Tambahan', null, 36, true),
  ('R37', 'R37', 'Register Surat Masuk Interen / Mako', 'Register Tambahan', null, 37, true),
  ('R38', 'R38', 'Register SP2HP LANJUTAN', 'Register Tambahan', null, 38, true)
on conflict do nothing;

-- 3. Katalog kolom per register -------------------------------------------
insert into public.fields (id, register_id, parent_field_id, group_header, field_key, field_label, field_type, options, display_order, is_required, is_searchable, is_rekap_source, is_active) values
  ('f_b1_1', 'B1', null, null, 'no_urut', 'NO', 'text', null, 1, true, true, true, true),
  ('f_b1_2', 'B1', null, null, 'no_lp', 'LAPORAN POLISI', 'text', null, 2, true, true, true, true),
  ('f_b1_3', 'B1', null, null, 'tgl_jam_kejadian', 'TGL, JAM KEJADIAN', 'text', null, 3, false, true, true, true),
  ('f_b1_4', 'B1', null, null, 'perkara', 'PERKARA', 'text', null, 4, false, true, true, true),
  ('f_b1_5', 'B1', null, null, 'tkp', 'TEMPAT KEJADIAN PERKARA', 'text', null, 5, false, true, true, true),
  ('f_b1_6', 'B1', null, 'IDENTITAS (NAMA, ALAMAT, USIA, DLL)', 'pelapor', 'PELAPOR', 'text', null, 6, false, true, true, true),
  ('f_b1_7', 'B1', null, 'IDENTITAS (NAMA, ALAMAT, USIA, DLL)', 'korban', 'KORBAN', 'text', null, 7, false, true, true, true),
  ('f_b1_8', 'B1', null, 'IDENTITAS (NAMA, ALAMAT, USIA, DLL)', 'tersangka', 'TERSANGKA', 'text', null, 8, false, true, true, true),
  ('f_b1_9', 'B1', null, null, 'bb_kerugian', 'BB/KERUGIAN', 'text', null, 9, false, true, true, true),
  ('f_b1_10', 'B1', null, null, 'modus_operandi', 'MODUS OPERANDI', 'text', null, 10, false, true, true, true),
  ('f_b1_11', 'B1', null, null, 'keterangan', 'KET.', 'textarea', null, 11, false, true, true, true),
  ('f_b3_1', 'B3', null, null, 'no_urut', 'NO URUT', 'text', null, 1, true, true, true, true),
  ('f_b3_2', 'B3', null, null, 'tanggal', 'TANGGAL', 'date', null, 2, true, true, true, true),
  ('f_b3_3', 'B3', null, null, 'perkara', 'URAIAN SINGKAT TINDAK PIDANA DAN PASAL PIDANA YANG DIPERSANGKAKAN', 'textarea', null, 3, false, true, true, true),
  ('f_b3_4a', 'B3', null, 'NO. POL', 'no_spdp', 'SPDP', 'text', null, 4, true, true, true, true),
  ('f_b3_4b', 'B3', null, 'NO. POL', 'tgl_spdp', 'SPDP', 'date', null, 5, false, true, true, true),
  ('f_b3_5a', 'B3', null, 'TERSANGKA', 'nama_tersangka', 'IDENTITAS TERSANGKA', 'text', null, 6, true, true, true, true),
  ('f_b3_5b', 'B3', null, 'TERSANGKA', 'penasehat_hukum', 'PENASEHAT HUKUM', 'text', null, 7, false, true, true, true),
  ('f_b3_6', 'B3', null, null, 'dasar_penyidikan', 'DASAR PENYIDIKAN/PENGHENTIAN PENYIDIKAN', 'text', null, 8, false, true, true, true),
  ('f_b3_7', 'B3', null, null, 'keterangan', 'KETERANGAN', 'textarea', null, 9, false, true, true, true),
  ('f_b4_1', 'B4', null, null, 'no_urut', 'NO URUT', 'text', null, 1, true, true, true, true),
  ('f_b4_2', 'B4', null, null, 'tanggal', 'TANGGAL', 'date', null, 2, true, true, true, true),
  ('f_b4_3', 'B4', null, null, 'dasar_panggilan', 'DASAR PANGGILAN/ PERINTAH MEMBAWA', 'text', null, 3, true, true, true, true),
  ('f_b4_4', 'B4', null, null, 'tgl_jam_menghadap', 'TANGGAL DAN JAM MENGHADAP', 'text', null, 4, false, true, true, true),
  ('f_b4_5', 'B4', null, null, 'nama', 'NAMA, ALAMAT & PEKERJAAN ORANG YANG DIPANGGIL', 'text', null, 5, true, true, true, true)
on conflict do nothing;

insert into public.fields (id, register_id, parent_field_id, group_header, field_key, field_label, field_type, options, display_order, is_required, is_searchable, is_rekap_source, is_active) values
  ('f_b4_6', 'B4', null, null, 'keperluan', 'SEBAGAI: SAKSI/TERSANGKA', 'text', null, 6, false, true, true, true),
  ('f_b4_7', 'B4', null, null, 'penyidik', 'PENYIDIK / PENYIDIK PEMBANTU', 'text', null, 7, false, true, true, true),
  ('f_b4_8', 'B4', null, null, 'pasal', 'PASAL', 'text', null, 8, false, true, true, true),
  ('f_b4_9', 'B4', null, null, 'keterangan', 'KETERANGAN', 'textarea', null, 9, false, true, true, true),
  ('f_b5_1', 'B5', null, null, 'no_urut', 'NO URUT', 'text', null, 1, true, true, true, true),
  ('f_b5_2', 'B5', null, null, 'tanggal', 'TANGGAL', 'date', null, 2, true, true, true, true),
  ('f_b5_3', 'B5', null, null, 'petugas', 'PETUGAS YANG MELAKSANAKAN', 'text', null, 3, false, true, true, true),
  ('f_b5_4', 'B5', null, null, 'nama', 'NAMA, TEMPAT / TGL LAHIR, PEKERJAAN KEWARGANEGARAAN DAN ALAMAT ORANG YANG DITANGKAP', 'text', null, 4, true, true, true, true),
  ('f_b5_5', 'B5', null, null, 'no_penangkapan', 'DASAR PENANGKAPAN', 'text', null, 5, true, true, true, true),
  ('f_b5_6', 'B5', null, null, 'yang_memerintahkan', 'YANG MEMERINTAHKAN', 'text', null, 6, false, true, true, true),
  ('f_b5_7', 'B5', null, null, 'pasal', 'PASAL', 'text', null, 7, false, true, true, true),
  ('f_b5_8', 'B5', null, null, 'keterangan', 'KETERANGAN', 'textarea', null, 8, false, true, true, true),
  ('f_B9_1', 'B9', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_B9_2', 'B9', null, null, 'no_surat', 'No. Surat / Registrasi (B9)', 'text', null, 2, true, true, true, true),
  ('f_B9_3', 'B9', null, null, 'tanggal', 'Tanggal', 'date', null, 3, true, true, true, true),
  ('f_B9_4', 'B9', null, null, 'nama_pihak', 'Nama Pihak / Tersangka / Petugas', 'text', null, 4, false, true, true, true),
  ('f_B9_5', 'B9', null, null, 'hal_perihal', 'Perihal / Subjek', 'text', null, 5, false, true, true, true),
  ('f_B9_6', 'B9', null, null, 'keterangan', 'Keterangan', 'textarea', null, 6, false, true, true, true),
  ('f_b2_1', 'B2', null, null, 'no_urut', 'NO URUT', 'text', null, 1, true, true, true, true),
  ('f_b2_6', 'B2', null, null, 'sp_penahanan', 'SURAT PERINTAH PENANGGUHAN PENAHANAN', 'text', null, 2, false, true, true, true),
  ('f_b2_10', 'B2', null, null, 'sp_pengalihan', 'NO. SURAT PERINTAH PENGALIHAN JENIS PENAHANAN', 'text', null, 3, false, true, true, true),
  ('f_b2_11', 'B2', null, null, 'sp_pengeluaran', 'NO. SURAT PERINTAH PENGELUARAN TAHANAN', 'text', null, 4, false, true, true, true),
  ('f_b2_12', 'B2', null, null, 'pasal', 'TINDAKAN PIDANA & PASAL YANG DIPERSANGKAKAN', 'text', null, 5, false, true, true, true),
  ('f_b2_13a', 'B2', null, 'TANGGAL', 'tgl_masuk', 'MASUK', 'date', null, 6, false, true, true, true),
  ('f_b2_13b', 'B2', null, 'TANGGAL', 'tgl_keluar', 'KELUAR', 'date', null, 7, false, true, true, true)
on conflict do nothing;

insert into public.fields (id, register_id, parent_field_id, group_header, field_key, field_label, field_type, options, display_order, is_required, is_searchable, is_rekap_source, is_active) values
  ('f_b2_14', 'B2', null, null, 'rumus_sidik_jari', 'RUMUS SIDIK JARI', 'text', null, 8, false, true, true, true),
  ('f_b2_15', 'B2', null, null, 'keterangan', 'KETERANGAN', 'textarea', null, 9, false, true, true, true),
  ('f_B7_1', 'B7', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_B7_3', 'B7', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_B7_4', 'B7', null, 'NOMOR & TANGGAL', 'nama_pihak', 'SURAT PERMINTAAN IZIN / IZIN KHUSUS PENYITAAN', 'text', null, 3, false, true, true, true),
  ('f_B7_5', 'B7', null, 'NOMOR & TANGGAL', 'hal_perihal', 'SURAT PERINTAH PERMINTAAN', 'text', null, 4, false, true, true, true),
  ('f_B7_1786610720875', 'B7', null, 'NOMOR & TANGGAL', 'surat_tanda_permintaan', 'SURAT TANDA  PERMINTAAN', 'text', null, 5, false, true, true, true),
  ('f_B7_1786610749731', 'B7', null, null, 'petugas_yang_melaksanakan', 'PETUGAS YANG MELAKSANAKAN', 'text', null, 6, false, true, true, true),
  ('f_B7_1786610758403', 'B7', null, null, 'nama_tempat_alamat_penyitaan', 'NAMA TEMPAT / ALAMAT PENYITAAN', 'text', null, 7, false, true, true, true),
  ('f_B7_1786610770459', 'B7', null, 'DASAR PENYITAAN', 'nomor_laporan_polisi', 'NOMOR LAPORAN  POLISI', 'text', null, 8, false, true, true, true),
  ('f_B7_1786610785355', 'B7', null, 'DASAR PENYITAAN', 'nomor_surat_penetapan_izin_penyitaan', 'NOMOR SURAT PENETAPAN IZIN PENYITAAN', 'text', null, 9, false, true, true, true),
  ('f_B7_6', 'B7', null, null, 'keterangan', 'Keterangan', 'textarea', null, 10, false, true, true, true),
  ('f_B8_1', 'B8', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_B8_3', 'B8', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_B8_4', 'B8', null, 'NOMOR & TANGGAL', 'nama_pihak', 'SURAT PERINTAH PENYIDIKAN', 'text', null, 3, false, true, true, true),
  ('f_B8_5', 'B8', null, 'NOMOR & TANGGAL', 'hal_perihal', 'SURAT PERINTAH TUGAS', 'text', null, 4, false, true, true, true),
  ('f_B8_1786610910531', 'B8', null, null, 'nama_pangkat_nrp', 'NAMA , PANGKAT & NRP', 'text', null, 5, false, true, true, true),
  ('f_B8_1786610925811', 'B8', null, null, 'keperluan', 'KEPERLUAN', 'text', null, 6, false, true, true, true),
  ('f_B8_1786610971443', 'B8', null, null, 'lamanya_bertugas', 'LAMANYA BERTUGAS', 'text', null, 7, false, true, true, true),
  ('f_B8_6', 'B8', null, null, 'keterangan', 'Keterangan', 'textarea', null, 8, false, true, true, true),
  ('f_B10_1', 'B10', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_B10_2', 'B10', null, null, 'no_surat', 'TANGGAL PENCATATAN', 'text', null, 2, true, true, true, true),
  ('f_B10_3', 'B10', null, null, 'tanggal', 'NOMOR & TANGGAL LAPORAN POLISI', 'date', null, 3, true, true, true, true),
  ('f_B10_4', 'B10', null, null, 'nama_pihak', 'URAIAN SINGKAT PERISTIWA DAN PASAL YANG DILANGGAR', 'text', null, 4, false, true, true, true),
  ('f_B10_5', 'B10', null, 'NAMA, TGL LAHIR/UMUR, PEKERJAAN DAN ALAMAT', 'hal_perihal', 'KOBAN/SAKSI', 'text', null, 5, false, true, true, true)
on conflict do nothing;

insert into public.fields (id, register_id, parent_field_id, group_header, field_key, field_label, field_type, options, display_order, is_required, is_searchable, is_rekap_source, is_active) values
  ('f_B10_1786612644365', 'B10', null, 'NAMA, TGL LAHIR/UMUR, PEKERJAAN DAN ALAMAT', 'tersangka', 'TERSANGKA', 'text', null, 6, false, true, true, true),
  ('f_B10_6', 'B10', null, null, 'keterangan', 'PENYIDIK/ PENYIDIK PEMBANTU', 'textarea', null, 7, false, true, true, true),
  ('f_B11_1', 'B11', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_B11_2', 'B11', null, null, 'no_surat', 'TANGGAL PENERIMAAN BP', 'date', null, 2, true, true, true, true),
  ('f_B11_3', 'B11', null, null, 'tanggal', 'NOMOR & TANGGAL BP SERTA NOMOR & TANGGAL SURAT PENYITAAN DARI PPNS', 'text', null, 3, true, true, true, true),
  ('f_B11_4', 'B11', null, null, 'nama_pihak', 'URAIAN SINGKAT TP & PASAL YANG DILANGGAR', 'text', null, 4, false, true, true, true),
  ('f_B11_5', 'B11', null, null, 'hal_perihal', 'TERSANGKA', 'text', null, 5, false, true, true, true),
  ('f_B11_1786612728624', 'B11', null, null, 'penyidik_pns', 'PENYIDIK PNS', 'text', null, 6, false, true, true, true),
  ('f_B11_1786612735916', 'B11', null, null, 'nomor_tanggal_penerimaan_bp_dari_penyidik_polri_ke_kejaksaan', 'NOMOR & TANGGAL PENERIMAAN BP DARI PENYIDIK POLRI KE KEJAKSAAN', 'text', null, 7, false, true, true, true),
  ('f_B11_1786612743444', 'B11', null, null, 'tgl_nama_terang_cap_tanda_tangan_dinas_instansi_yang_berwenang', 'TGL NAMA TERANG CAP & TANDA TANGAN DINAS INSTANSI YANG BERWENANG', 'text', null, 8, false, true, true, true),
  ('f_B11_6', 'B11', null, null, 'keterangan', 'Keterangan', 'textarea', null, 9, false, true, true, true),
  ('f_B12_1', 'B12', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_B12_2', 'B12', null, null, 'no_surat', 'NOMOR & TANGGAL BERKAS PERKARA', 'text', null, 2, true, true, true, true),
  ('f_B12_3', 'B12', null, null, 'tanggal', 'TERSANGKA', 'text', null, 3, true, true, true, true),
  ('f_B12_4', 'B12', null, null, 'nama_pihak', 'BARANG BUKTI', 'text', null, 4, false, true, true, true),
  ('f_B12_5', 'B12', null, null, 'hal_perihal', 'TANGGAL, NAMA ORANG TANDA TANGAN DAN CAP DINAS INSTANSI YANG MENERIMA', 'boolean', null, 5, false, true, true, true),
  ('f_B12_6', 'B12', null, null, 'keterangan', 'PENYIDIK/UNIT', 'textarea', null, 6, false, true, true, true),
  ('f_b13_1', 'B13', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_b13_2', 'B13', null, 'PENERIMAAN BARANG BUKTI', 'penerimaan_jenis_bb', 'JENIS DAN JUMLAH BARANG BUKTI', 'text', null, 2, true, true, true, true),
  ('f_b13_3', 'B13', null, 'PENERIMAAN BARANG BUKTI', 'penerimaan_no_surat', 'NO & TGL  SURAT TANDA PENERIMAAN', 'text', null, 3, false, true, true, true),
  ('f_b13_4', 'B13', null, 'PENERIMAAN BARANG BUKTI', 'penerimaan_nama_tsk', 'Nama Tersangka', 'text', null, 4, false, true, true, true),
  ('f_B13_1786612917157', 'B13', null, 'PENERIMAAN BARANG BUKTI', 'nama_pemilik', 'NAMA PEMILIK', 'text', null, 5, false, true, true, true),
  ('f_b13_5', 'B13', null, 'PENGIRIMAN BARANG BUKTI', 'penyimpanan_lokasi', 'TANGGAL', 'date', null, 6, false, true, true, true),
  ('f_b13_6', 'B13', null, 'PENGIRIMAN BARANG BUKTI', 'status_bb', 'KEPADA SIAPA', 'text', '["Di Simpan","Dikembalikan","Pemusnahan","Dilimpahkan"]'::jsonb, 7, false, true, true, true),
  ('f_B13_1786612989101', 'B13', null, 'PENGIRIMAN BARANG BUKTI', 'oleh_siapa', 'OLEH SIAPA', 'text', null, 8, false, true, true, true)
on conflict do nothing;

insert into public.fields (id, register_id, parent_field_id, group_header, field_key, field_label, field_type, options, display_order, is_required, is_searchable, is_rekap_source, is_active) values
  ('f_B13_1786613064173', 'B13', null, 'PENITIPAN / PENYIMPANAN', 'tanggal', 'TANGGAL', 'date', null, 9, false, true, true, true),
  ('f_B13_1786613073942', 'B13', null, 'PENITIPAN / PENYIMPANAN', 'yang_menerima_penitipan_penyimpanan', 'YANG MENERIMA PENITIPAN/ PENYIMPANAN', 'text', null, 10, false, true, true, true),
  ('f_B13_1786613080733', 'B13', null, 'PENITIPAN / PENYIMPANAN', 'dasar_penitipan_penyimpanan', 'DASAR PENITIPAN/ PENYIMPANAN', 'text', null, 11, false, true, true, true),
  ('f_B13_1786613088300', 'B13', null, 'PENITIPAN / PENYIMPANAN', 'yang_menitipkan', 'YANG  MENITIPKAN', 'text', null, 12, false, true, true, true),
  ('f_b13_7', 'B13', null, null, 'keterangan', 'Keterangan', 'textarea', null, 13, false, true, true, true),
  ('f_B14_1', 'B14', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_B14_2', 'B14', null, null, 'no_surat', 'NOMOR & TANGGAL LAPORAN POLISI', 'text', null, 2, true, true, true, true),
  ('f_B14_3', 'B14', null, null, 'tanggal', 'TANGGAL / JAM / TEMPAT DITEMUKAN BARANG', 'text', null, 3, true, true, true, true),
  ('f_B14_4', 'B14', null, null, 'nama_pihak', 'DISERAHKAN OLEH SIAPA', 'text', null, 4, false, true, true, true),
  ('f_B14_5', 'B14', null, null, 'hal_perihal', 'MACAM DAN JUMLAH BARANG TEMUAN', 'text', null, 5, false, true, true, true),
  ('f_B14_1786613213781', 'B14', null, null, 'petugas_yang_menerima', 'PETUGAS YANG  MENERIMA', 'text', null, 6, false, true, true, true),
  ('f_B14_1786613221303', 'B14', null, null, 'tempat_penyimpanan', 'TEMPAT PENYIMPANAN', 'text', null, 7, false, true, true, true),
  ('f_B14_1786613232837', 'B14', null, null, 'diserahkan_kembali_kepada_siapa_berdasarkan_tanggal_berita_acara_penyerahan_kembali_barang_temuan', 'DISERAHKAN KEMBALI KEPADA SIAPA BERDASARKAN TANGGAL BERITA ACARA  PENYERAHAN KEMBALI BARANG TEMUAN', 'text', null, 8, false, true, true, true),
  ('f_B14_6', 'B14', null, null, 'keterangan', 'Keterangan', 'textarea', null, 9, false, true, true, true),
  ('f_B15_1', 'B15', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_B15_2', 'B15', null, null, 'no_surat', 'PELAPOR NO. & TANGGAL LAPOR POLISI', 'text', null, 2, true, true, true, true),
  ('f_B15_3', 'B15', null, null, 'tanggal', 'URAIAN SINGKAT KEJADIAN', 'text', null, 3, true, true, true, true),
  ('f_B15_4', 'B15', null, null, 'nama_pihak', 'PASAL YANG DILANGGAR', 'text', null, 4, false, true, true, true),
  ('f_B15_5', 'B15', null, 'CIRI - CIRI IDENTITAS', 'hal_perihal', 'ORANG YANG DICARI', 'text', null, 5, false, true, true, true),
  ('f_B15_1786613331637', 'B15', null, 'CIRI - CIRI IDENTITAS', 'barang_yang_dicari', 'BARANG YANG DICARI', 'text', null, 6, false, true, true, true),
  ('f_B15_6', 'B15', null, null, 'keterangan', 'Keterangan', 'textarea', null, 7, false, true, true, true),
  ('f_B16_1', 'B16', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_B16_2', 'B16', null, null, 'no_surat', 'TANGGAL SURAT PERMINTAAN', 'date', null, 2, true, true, true, true),
  ('f_B16_3', 'B16', null, null, 'tanggal', 'IDENTITAS KORBAN', 'date', null, 3, true, true, true, true),
  ('f_B16_4', 'B16', null, null, 'nama_pihak', 'NO DAN TANGGAL', 'text', null, 4, false, true, true, true)
on conflict do nothing;

insert into public.fields (id, register_id, parent_field_id, group_header, field_key, field_label, field_type, options, display_order, is_required, is_searchable, is_rekap_source, is_active) values
  ('f_B16_5', 'B16', null, null, 'hal_perihal', 'URAIAN SINGKAT KEJADIAN', 'text', null, 5, false, true, true, true),
  ('f_B16_1786613399741', 'B16', null, 'PERMINTAAN PEMERIKSAAN', 'luka', 'LUKA', 'text', null, 6, false, true, true, true),
  ('f_B16_1786613419965', 'B16', null, 'PERMINTAAN PEMERIKSAAN', 'korban_perkosaan_zinah', 'KORBAN PERKOSAAN / ZINAH', 'text', null, 7, false, true, true, true),
  ('f_B16_1786613431357', 'B16', null, 'PERMINTAAN PEMERIKSAAN', 'mayat', 'MAYAT', 'text', null, 8, false, true, true, true),
  ('f_B16_6', 'B16', null, null, 'keterangan', 'Keterangan', 'textarea', null, 9, false, true, true, true),
  ('f_B17_1', 'B17', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_B17_2', 'B17', null, null, 'no_surat', 'TANGGAL SURAT PERMINTAAN', 'date', null, 2, true, true, true, true),
  ('f_B17_3', 'B17', null, null, 'tanggal', 'IDENTITAS TERSANGKA / SAKSI', 'date', null, 3, true, true, true, true),
  ('f_B17_4', 'B17', null, null, 'nama_pihak', 'NO DAN TANGGAL', 'text', null, 4, false, true, true, true),
  ('f_B17_5', 'B17', null, null, 'hal_perihal', 'URAIAN SINGKAT KEJADIAN', 'text', null, 5, false, true, true, true),
  ('f_B17_1786613545757', 'B17', null, 'PENERIMAAN', 'no', 'NO', 'text', null, 6, false, true, true, true),
  ('f_B17_1786613563613', 'B17', null, 'PENERIMAAN', 'tanggal_surat', 'TANGGAL SURAT', 'date', null, 7, false, true, true, true),
  ('f_B17_6', 'B17', null, null, 'keterangan', 'Keterangan', 'textarea', null, 8, false, true, true, true),
  ('f_B18_1', 'B18', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_B18_2', 'B18', null, null, 'no_surat', 'TANGGAL SURAT PEMBERITAHUAN', 'date', null, 2, true, true, true, true),
  ('f_B18_3', 'B18', null, null, 'tanggal', 'IDENTITAS KORBAN', 'date', null, 3, true, true, true, true),
  ('f_B18_4', 'B18', null, null, 'nama_pihak', 'NO DAN TANGGAL', 'text', null, 4, false, true, true, true),
  ('f_B18_5', 'B18', null, null, 'hal_perihal', 'URAIAN SINGKAT KEJADIAN', 'text', null, 5, false, true, true, true),
  ('f_B18_6', 'B18', null, null, 'keterangan', 'Keterangan', 'textarea', null, 6, false, true, true, true),
  ('f_B19_1', 'B19', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_B19_2', 'B19', null, null, 'no_surat', 'LAPORAN INFORMASI/ LAPORAN POLISI', 'text', null, 2, true, true, true, true),
  ('f_B19_3', 'B19', null, null, 'tanggal', 'KORBAN', 'text', null, 3, true, true, true, true),
  ('f_B19_4', 'B19', null, null, 'nama_pihak', 'TERLAPOR / TERSANGKA', 'text', null, 4, false, true, true, true),
  ('f_B19_5', 'B19', null, null, 'hal_perihal', 'PARA PIHAK YANG TERKAIT', 'text', null, 5, false, true, true, true),
  ('f_B19_1786613743517', 'B19', null, null, 'surat_perintah_lidik_sidik', 'SURAT PERINTAH LIDIK / SIDIK', 'text', null, 6, false, true, true, true)
on conflict do nothing;

insert into public.fields (id, register_id, parent_field_id, group_header, field_key, field_label, field_type, options, display_order, is_required, is_searchable, is_rekap_source, is_active) values
  ('f_B19_1786613754325', 'B19', null, null, 'spdp', 'SPDP', 'text', null, 7, false, true, true, true),
  ('f_B19_1786613762389', 'B19', null, null, 'sp3_sp2lid', 'SP3/SP2LID', 'text', null, 8, false, true, true, true),
  ('f_B19_1786613770253', 'B19', null, null, 'syarat_keadilan_restoratif', 'SYARAT KEADILAN RESTORATIF', 'text', null, 9, false, true, true, true),
  ('f_B19_6', 'B19', null, null, 'keterangan', 'Keterangan', 'textarea', null, 10, false, true, true, true),
  ('f_R20_1', 'R20', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_R20_3', 'R20', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_R20_4', 'R20', null, null, 'nama_pihak', 'NOMOR SURAT', 'text', null, 3, false, true, true, true),
  ('f_R20_5', 'R20', null, null, 'hal_perihal', 'KEPADA', 'text', null, 4, false, true, true, true),
  ('f_R20_1786613825629', 'R20', null, null, 'tanggal_jam_menghadap', 'TANGGAL & JAM MENGHADAP', 'datetime', null, 5, false, true, true, true),
  ('f_R20_1786613832701', 'R20', null, null, 'tanggal_no_laporan_polisi', 'TANGGAL / NO. LAPORAN POLISI', 'text', null, 6, false, true, true, true),
  ('f_R20_1786613840741', 'R20', null, null, 'pasal', 'PASAL', 'text', null, 7, false, true, true, true),
  ('f_R20_6', 'R20', null, null, 'keterangan', 'Keterangan', 'textarea', null, 8, false, true, true, true),
  ('f_R21_1', 'R21', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_R21_3', 'R21', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_R21_2', 'R21', null, null, 'no_surat', 'NOMOR SURAT', 'text', null, 3, true, true, true, true),
  ('f_R21_4', 'R21', null, null, 'nama_pihak', 'NOMOR PLAT YANG DI BLOKIR & NAMA PEMILIK', 'text', null, 4, false, true, true, true),
  ('f_R21_6', 'R21', null, null, 'keterangan', 'Keterangan', 'textarea', null, 5, false, true, true, true),
  ('f_R22_1', 'R22', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_R22_3', 'R22', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_R22_2', 'R22', null, null, 'no_surat', 'SURAT PERINTAH PENYIDIKAN', 'text', null, 3, true, true, true, true),
  ('f_R22_4', 'R22', null, null, 'nama_pihak', 'SURAT PERINTAH TUGAS', 'text', null, 4, false, true, true, true),
  ('f_R22_5', 'R22', null, null, 'hal_perihal', 'NAMA, PANGKAT, & NRP', 'text', null, 5, false, true, true, true),
  ('f_R22_1786614191613', 'R22', null, null, 'keperluan', 'KEPERLUAN', 'text', null, 6, false, true, true, true),
  ('f_R22_1786614198037', 'R22', null, null, 'lamanya_bertugas', 'LAMANYA BERTUGAS', 'text', null, 7, false, true, true, true),
  ('f_R22_6', 'R22', null, null, 'keterangan', 'Keterangan', 'textarea', null, 8, false, true, true, true)
on conflict do nothing;

insert into public.fields (id, register_id, parent_field_id, group_header, field_key, field_label, field_type, options, display_order, is_required, is_searchable, is_rekap_source, is_active) values
  ('f_R23_1', 'R23', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_R23_2', 'R23', null, null, 'no_surat', 'NO & TANGGAL ND', 'text', null, 2, true, true, true, true),
  ('f_R23_3', 'R23', null, null, 'tanggal', 'DARI', 'text', null, 3, true, true, true, true),
  ('f_R23_4', 'R23', null, null, 'nama_pihak', 'KEPADA', 'text', null, 4, false, true, true, true),
  ('f_R23_5', 'R23', null, null, 'hal_perihal', 'ISI SURAT', 'text', null, 5, false, true, true, true),
  ('f_R23_6', 'R23', null, null, 'keterangan', 'Keterangan', 'textarea', null, 6, false, true, true, true),
  ('f_R24_1', 'R24', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_R24_3', 'R24', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_R24_2', 'R24', null, null, 'no_surat', 'NOMOR SURAT', 'text', null, 3, true, true, true, true),
  ('f_R24_4', 'R24', null, null, 'nama_pihak', 'URAIAN', 'text', null, 4, false, true, true, true),
  ('f_R24_5', 'R24', null, null, 'hal_perihal', 'TEMPAT PELIMPAHAN', 'text', null, 5, false, true, true, true),
  ('f_R24_6', 'R24', null, null, 'keterangan', 'Keterangan', 'textarea', null, 6, false, true, true, true),
  ('f_R25_1', 'R25', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_R25_3', 'R25', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_R25_2', 'R25', null, null, 'no_surat', 'NO. SURAT', 'text', null, 3, true, true, true, true),
  ('f_R25_4', 'R25', null, null, 'nama_pihak', 'Nama Pihak / Tersangka / Petugas', 'text', null, 4, false, true, true, true),
  ('f_R25_5', 'R25', null, 'NO LAPORAN POLISI', 'hal_perihal', 'NO LAPORAN POLISI 1', 'text', null, 5, false, true, true, true),
  ('f_R25_1786614363278', 'R25', null, 'NO LAPORAN POLISI', 'no_laporan_polisi_2', 'NO LAPORAN POLISI 2', 'text', null, 6, false, true, true, true),
  ('f_R25_1786614370981', 'R25', null, 'NO LAPORAN POLISI', 'nama', 'NAMA', 'text', null, 7, false, true, true, true),
  ('f_R25_1786614382861', 'R25', null, null, 'pasal', 'PASAL', 'text', null, 8, false, true, true, true),
  ('f_R25_6', 'R25', null, null, 'keterangan', 'Keterangan', 'textarea', null, 9, false, true, true, true),
  ('f_R26_1', 'R26', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_R26_3', 'R26', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_R26_2', 'R26', null, null, 'no_surat', 'NO. SURAT ', 'text', null, 3, true, true, true, true),
  ('f_R26_4', 'R26', null, null, 'nama_pihak', 'URAIAN', 'text', null, 4, false, true, true, true)
on conflict do nothing;

insert into public.fields (id, register_id, parent_field_id, group_header, field_key, field_label, field_type, options, display_order, is_required, is_searchable, is_rekap_source, is_active) values
  ('f_R26_5', 'R26', null, null, 'hal_perihal', 'TEMPAT', 'text', null, 5, false, true, true, true),
  ('f_R26_1786614430302', 'R26', null, null, 'nama_pelapor', 'NAMA PELAPOR', 'text', null, 6, false, true, true, true),
  ('f_R26_6', 'R26', null, null, 'keterangan', 'PENYIDIK/UNIT', 'text', null, 7, false, true, true, true),
  ('f_R27_1', 'R27', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_R27_3', 'R27', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_R27_2', 'R27', null, null, 'no_surat', 'NOMOR & TANGGAL LP', 'text', null, 3, true, true, true, true),
  ('f_R27_4', 'R27', null, null, 'nama_pihak', 'NO. PANGGILAN', 'text', null, 4, false, true, true, true),
  ('f_R27_5', 'R27', null, null, 'hal_perihal', 'SAKSI / TERSANGKA', 'text', null, 5, false, true, true, true),
  ('f_R27_1786614507343', 'R27', null, null, 'nama', 'NAMA', 'text', null, 6, false, true, true, true),
  ('f_R27_1786614512613', 'R27', null, null, 'pasal', 'PASAL', 'text', null, 7, false, true, true, true),
  ('f_R27_6', 'R27', null, null, 'keterangan', 'PENYIDIK/UNIT', 'text', null, 8, false, true, true, true),
  ('f_R28_1', 'R28', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_R28_3', 'R28', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_R28_2', 'R28', null, 'NOMOR & TANGGAL', 'no_surat', 'SURAT PERINTAH PENYIDIKAN', 'text', null, 3, true, true, true, true),
  ('f_R28_4', 'R28', null, 'SURAT PERINTAH TUGAS', 'nama_pihak', 'SURAT PERINTAH TUGAS', 'text', null, 4, false, true, true, true),
  ('f_R28_5', 'R28', null, null, 'hal_perihal', 'NAMA , PANGKAT & NRP', 'text', null, 5, false, true, true, true),
  ('f_R28_1786614609654', 'R28', null, null, 'keperluan', 'KEPERLUAN', 'text', null, 6, false, true, true, true),
  ('f_R28_1786614618910', 'R28', null, null, 'lamanya_bertugas', 'LAMANYA BERTUGAS', 'text', null, 7, false, true, true, true),
  ('f_R28_1786614624645', 'R28', null, null, 'pasal', 'PASAL', 'text', null, 8, false, true, true, true),
  ('f_R29_1', 'R29', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_R29_3', 'R29', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_R29_2', 'R29', null, null, 'no_surat', 'NOMOR SURAT', 'text', null, 3, true, true, true, true),
  ('f_R29_4', 'R29', null, null, 'nama_pihak', 'ISI SURAT', 'text', null, 4, false, true, true, true),
  ('f_R29_5', 'R29', null, null, 'hal_perihal', 'KEPADA', 'text', null, 5, false, true, true, true),
  ('f_R29_6', 'R29', null, null, 'keterangan', 'PENYIDIK/UNIT', 'text', null, 6, false, true, true, true)
on conflict do nothing;

insert into public.fields (id, register_id, parent_field_id, group_header, field_key, field_label, field_type, options, display_order, is_required, is_searchable, is_rekap_source, is_active) values
  ('f_R30_1', 'R30', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_R30_3', 'R30', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_R30_2', 'R30', null, null, 'no_surat', 'NO. SURAT ', 'text', null, 3, true, true, true, true),
  ('f_R30_4', 'R30', null, null, 'nama_pihak', 'PASAL', 'text', null, 4, false, true, true, true),
  ('f_R30_5', 'R30', null, null, 'hal_perihal', 'NO LP', 'text', null, 5, false, true, true, true),
  ('f_R30_1786614851942', 'R30', null, null, 'penasehat_hukum', 'PENASEHAT HUKUM', 'text', null, 6, false, true, true, true),
  ('f_R30_1786614857982', 'R30', null, null, 'tersangka', 'TERSANGKA', 'text', null, 7, false, true, true, true),
  ('f_R30_6', 'R30', null, null, 'keterangan', 'PENYIDIK/UNIT', 'textarea', null, 8, false, true, true, true),
  ('f_R31_1', 'R31', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_R31_3', 'R31', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_R31_2', 'R31', null, null, 'no_surat', 'SP PERPANJANGAN PENAHANAN', 'text', null, 3, true, true, true, true),
  ('f_R31_4', 'R31', null, null, 'nama_pihak', 'PENAHANAN', 'text', null, 4, false, true, true, true),
  ('f_R31_5', 'R31', null, null, 'hal_perihal', 'PETUGAS/PENYIDIK', 'text', null, 5, false, true, true, true),
  ('f_R31_1786614975408', 'R31', null, null, 'nomor_laporan_polisi', 'NOMOR LAPORAN POLISI', 'text', null, 6, false, true, true, true),
  ('f_R31_1786614981447', 'R31', null, null, 'tersangka', 'TERSANGKA', 'text', null, 7, false, true, true, true),
  ('f_R31_6', 'R31', null, null, 'keterangan', 'UNIT', 'text', null, 8, false, true, true, true),
  ('f_B6_1', 'B6', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_B6_2', 'B6', null, null, 'no_surat', 'TANGGAL', 'date', null, 2, true, true, true, true),
  ('f_B6_3', 'B6', null, 'NOMOR & TANGGAL', 'tanggal', 'SURAT PERMINTAAN IZIN PENGGELEDAHAN', 'text', null, 3, true, true, true, true),
  ('f_B6_4', 'B6', null, 'NOMOR & TANGGAL', 'nama_pihak', 'SURAT PERMINTAAN PENGGELEDAHAN', 'text', null, 4, false, true, true, true),
  ('f_B6_5', 'B6', null, null, 'hal_perihal', 'PETUGAS YANG MELAKSANAKAN', 'text', null, 5, false, true, true, true),
  ('f_B6_1786610503307', 'B6', null, null, 'nama_tempat_alamat_yang_digeledah', 'NAMA TEMPAT / ALAMAT YANG DIGELEDAH', 'text', null, 6, false, true, true, true),
  ('f_B6_1786610534371', 'B6', null, 'DASAR PENGGELEDAHAN', 'nomor_laporan_polisi', 'NOMOR LAPORAN POLISI', 'text', null, 7, false, true, true, true),
  ('f_B6_1786610547819', 'B6', null, 'DASAR PENGGELEDAHAN', 'nomor_surat_penetapan_izin_penggeledahan', 'NOMOR SURAT PENETAPAN IZIN PENGGELEDAHAN', 'text', null, 8, false, true, true, true),
  ('f_B6_6', 'B6', null, null, 'keterangan', 'Keterangan', 'textarea', null, 9, false, true, true, true)
on conflict do nothing;

insert into public.fields (id, register_id, parent_field_id, group_header, field_key, field_label, field_type, options, display_order, is_required, is_searchable, is_rekap_source, is_active) values
  ('f_R32_1', 'R32', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_R32_3', 'R32', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_R32_2', 'R32', null, null, 'no_surat', 'NO & TANGGAL LI', 'text', null, 3, true, true, true, true),
  ('f_R32_4', 'R32', null, null, 'nama_pihak', 'WAKTU KEJADIAN', 'datetime', null, 4, false, true, true, true),
  ('f_R32_5', 'R32', null, null, 'hal_perihal', 'PELAPOR', 'text', null, 5, false, true, true, true),
  ('f_R32_1786778703144', 'R32', null, null, 'uraian', 'URAIAN', 'text', null, 6, false, true, true, true),
  ('f_R32_1786778715432', 'R32', null, null, 'pelaku', 'PELAKU', 'text', null, 7, false, true, true, true),
  ('f_R32_6', 'R32', null, null, 'keterangan', 'UNIT/PENYIDIK', 'text', null, 8, false, true, true, true),
  ('f_R33_1', 'R33', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_R33_3', 'R33', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_R33_2', 'R33', null, null, 'no_surat', 'NOMOR & TANGGAL SURAT', 'text', null, 3, true, true, true, true),
  ('f_R33_4', 'R33', null, null, 'nama_pihak', 'NAMA TERSANGKA', 'text', null, 4, false, true, true, true),
  ('f_R33_5', 'R33', null, null, 'hal_perihal', 'HARI WL', 'text', null, 5, false, true, true, true),
  ('f_R33_1786778918408', 'R33', null, null, 'no_lp', 'NO LP', 'text', null, 6, false, true, true, true),
  ('f_R33_1786778927223', 'R33', null, null, 'pasal', 'PASAL', 'text', null, 7, false, true, true, true),
  ('f_R33_6', 'R33', null, null, 'keterangan', 'PENYIDIK/UNIT', 'textarea', null, 8, false, true, true, true),
  ('f_R34_1', 'R34', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_R34_3', 'R34', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_R34_2', 'R34', null, null, 'no_surat', 'NO. SURAT ', 'text', null, 3, true, true, true, true),
  ('f_R34_4', 'R34', null, null, 'nama_pihak', 'NAMA TERSANGKA', 'text', null, 4, false, true, true, true),
  ('f_R34_5', 'R34', null, null, 'hal_perihal', 'PASAL', 'text', null, 5, false, true, true, true),
  ('f_R34_1786779087597', 'R34', null, null, 'no_lp', 'NO LP', 'text', null, 6, false, true, true, true),
  ('f_R34_1786779093239', 'R34', null, null, 'kepada', 'KEPADA', 'text', null, 7, false, true, true, true),
  ('f_R34_6', 'R34', null, null, 'keterangan', 'PENYIDIK/UNIT', 'text', null, 8, false, true, true, true),
  ('f_R35_1', 'R35', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true)
on conflict do nothing;

insert into public.fields (id, register_id, parent_field_id, group_header, field_key, field_label, field_type, options, display_order, is_required, is_searchable, is_rekap_source, is_active) values
  ('f_R35_3', 'R35', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_R35_2', 'R35', null, null, 'no_surat', 'NAMA PETUGAS', 'text', null, 3, true, true, true, true),
  ('f_R35_4', 'R35', null, null, 'nama_pihak', 'URAIAN', 'text', null, 4, false, true, true, true),
  ('f_R35_5', 'R35', null, null, 'hal_perihal', 'TANGGAL DAN JAM', 'text', null, 5, false, true, true, true),
  ('f_R36_1', 'R36', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_R36_3', 'R36', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_R36_2', 'R36', null, null, 'no_surat', 'NOMOR SURAT', 'text', null, 3, true, true, true, true),
  ('f_R36_4', 'R36', null, null, 'nama_pihak', 'ISI SURAT', 'text', null, 4, false, true, true, true),
  ('f_R36_5', 'R36', null, null, 'hal_perihal', 'ASAL SURAT', 'text', null, 5, false, true, true, true),
  ('f_R36_1786779199913', 'R36', null, null, 'nomor', 'NOMOR', 'number', null, 6, false, true, true, true),
  ('f_R36_1786779213872', 'R36', null, null, 'disposisi_ka', 'DISPOSISI KA', 'text', null, 7, false, true, true, true),
  ('f_R36_1786779222551', 'R36', null, null, 'disposisi_kasat', 'DISPOSISI KASAT', 'text', null, 8, false, true, true, true),
  ('f_R36_6', 'R36', null, null, 'keterangan', 'PENYIDIK/UNIT', 'textarea', null, 9, false, true, true, true),
  ('f_R37_1', 'R37', null, null, 'no_urut', 'No. Urut', 'text', null, 1, true, true, true, true),
  ('f_R37_3', 'R37', null, null, 'tanggal', 'Tanggal', 'date', null, 2, true, true, true, true),
  ('f_R37_2', 'R37', null, null, 'no_surat', 'NO. SURAT', 'text', null, 3, true, true, true, true),
  ('f_R37_4', 'R37', null, null, 'nama_pihak', 'ISI SURAT', 'text', null, 4, false, true, true, true),
  ('f_R37_5', 'R37', null, null, 'hal_perihal', 'NO RES', 'number', null, 5, false, true, true, true),
  ('f_R37_1786779268275', 'R37', null, null, 'disposisi_ka', 'DISPOSISI KA', 'text', null, 6, false, true, true, true),
  ('f_R37_1786779274015', 'R37', null, null, 'disposisi_kasat', 'DISPOSISI KASAT', 'text', null, 7, false, true, true, true),
  ('f_R37_6', 'R37', null, null, 'keterangan', 'PENYIDIK/UNIT', 'textarea', null, 8, false, true, true, true),
  ('f_b2_2', 'B2', null, null, 'no_tahanan', 'NO. TAHANAN', 'text', null, 2, true, true, true, true),
  ('f_b2_3', 'B2', null, null, 'nama_tahanan', 'NAMA & IDENTITAS TAHANAN', 'text', null, 3, true, true, true, true),
  ('f_b2_4', 'B2', null, null, 'umur_jk', 'UMUR / JENIS KELAMIN', 'text', null, 4, false, true, true, true),
  ('f_b2_5', 'B2', null, null, 'pekerjaan_alamat', 'PEKERJAAN & ALAMAT', 'text', null, 5, false, true, true, true)
on conflict do nothing;

insert into public.fields (id, register_id, parent_field_id, group_header, field_key, field_label, field_type, options, display_order, is_required, is_searchable, is_rekap_source, is_active) values
  ('f_b2_7', 'B2', null, null, 'tgl_penahanan', 'TANGGAL PENAHANAN', 'text', null, 7, false, true, true, true),
  ('f_b2_8', 'B2', null, null, 'sp_perpanjangan', 'SURAT PERINTAH PERPANJANGAN PENAHANAN', 'text', null, 8, false, true, true, true),
  ('f_b2_9', 'B2', null, null, 'sp_penangguhan', 'SURAT PERINTAH PENANGGUHAN PENAHANAN', 'text', null, 9, false, true, true, true),
  ('f_B7_2', 'B7', null, null, 'no_surat', 'No. Surat / Registrasi (B7)', 'text', null, 2, true, true, true, true),
  ('f_B8_2', 'B8', null, null, 'no_surat', 'No. Surat / Registrasi (B8)', 'text', null, 2, true, true, true, true),
  ('f_R20_2', 'R20', null, null, 'no_surat', 'No. Surat / Registrasi (R20)', 'text', null, 2, true, true, true, true),
  ('f_R21_5', 'R21', null, null, 'hal_perihal', 'Perihal / Subjek', 'text', null, 5, false, true, true, true),
  ('f_R28_6', 'R28', null, null, 'keterangan', 'Keterangan', 'textarea', null, 6, false, true, true, true),
  ('f_R35_6', 'R35', null, null, 'keterangan', 'Keterangan', 'textarea', null, 6, false, true, true, true),
  ('f_R38_1', 'R38', null, null, 'no_urut', 'NO URUT', 'text', null, 1, true, true, true, true),
  ('f_R38_2', 'R38', null, null, 'no_surat', 'TANGGAL SURAT PEMBERITAHUAN', 'text', null, 2, true, true, true, true),
  ('f_R38_3', 'R38', null, null, 'tanggal', 'IDENTITAS KORBAN', 'date', null, 3, true, true, true, true),
  ('f_R38_4', 'R38', null, null, 'nama_subjek', 'NO DAN TANGGAL', 'text', null, 4, true, true, true, true),
  ('f_R38_1787038964506', 'R38', null, null, 'uraian_singkat_kejadian', 'URAIAN SINGKAT KEJADIAN', 'text', null, 5, false, true, true, true),
  ('f_R38_5', 'R38', null, null, 'keterangan', 'KETERANGAN', 'textarea', null, 6, false, true, true, true)
on conflict do nothing;

-- 4. Konfigurasi kolom rekapitulasi ---------------------------------------
insert into public.rekap_configs (id, label, source_register_id, source_field_key, display_order, is_active) values
  ('rk_col_1786713188006', 'B1 - NO LP', 'B1', 'no_lp', 1, true),
  ('rk_col_1786713214298', 'B2- NO SURAT RESTER', 'B2', 'sp_pengalihan', 2, true),
  ('rk_col_1786779479416', 'b3 - tes', 'B3', 'no_spdp', 3, true),
  ('rk_col_1786713238185', 'B4 -  DASAT PANGGILAN', 'B4', 'dasar_panggilan', 4, true),
  ('rk_col_1786713255240', 'B6 - SURAT', 'B6', 'tanggal', 5, true)
on conflict do nothing;

-- Selesai. Database siap dipakai aplikasi.
