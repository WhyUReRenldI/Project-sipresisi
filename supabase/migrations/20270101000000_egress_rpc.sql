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

grant execute on function public.app_js_trim(text) to anon, authenticated;
grant execute on function public.app_rekap_page(jsonb, text, text, text, text, integer, integer) to anon, authenticated;
grant execute on function public.app_search_records(text, integer) to anon, authenticated;
grant execute on function public.app_import_edited_counts() to anon, authenticated;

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
      to_regprocedure('public.app_records_page(text,text,text,text,text,integer,integer)') is not null,
    'egress_rpc',
      to_regprocedure('public.app_rekap_page(jsonb,text,text,text,text,integer,integer)') is not null
      and to_regprocedure('public.app_search_records(text,integer)') is not null
      and to_regprocedure('public.app_import_edited_counts()') is not null
  );
$$;

grant execute on function public.app_db_status() to anon, authenticated;
-- <<< EGRESS-RPC

-- Minta PostgREST memuat ulang daftar fungsi.
notify pgrst, 'reload schema';
