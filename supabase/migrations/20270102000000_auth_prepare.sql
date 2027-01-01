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
