-- PERINGATAN: file ini MEMBUKA LAGI akses publik ke seluruh data register.
-- Hanya untuk keadaan darurat setelah 04_auth_lockdown.sql. Bukan migrasi.
-- Akun dan password tetap tertutup. Jalankan 04 lagi untuk mengunci kembali.
begin;

do $$
declare t text;
begin
  foreach t in array array['users','registers','fields','records','import_batches','audit_logs','rekap_configs'] loop
    execute format('drop policy if exists rollback_open on public.%I', t);
    execute format('create policy rollback_open on public.%I for all to anon, authenticated using (true) with check (true)', t);
  end loop;
end $$;

grant select, insert, update, delete
  on public.registers, public.fields, public.records, public.import_batches, public.audit_logs, public.rekap_configs
  to anon, authenticated;
grant select (id, name, email, role, nrp, department, avatar, created_at, updated_at) on public.users to anon;
grant select on public.v_database_stats, public.v_register_stats to anon;
grant execute on function
  public.app_login(text, text), public.app_db_status(),
  public.app_records_page(text, text, text, text, text, integer, integer),
  public.app_js_trim(text),
  public.app_rekap_page(jsonb, text, text, text, text, integer, integer),
  public.app_search_records(text, integer),
  public.app_import_edited_counts()
  to anon, authenticated;

notify pgrst, 'reload schema';
commit;
