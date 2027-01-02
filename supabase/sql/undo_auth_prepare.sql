-- Hanya untuk database yang pernah menjalankan 03_auth_prepare.sql (atau
-- install.sql dari versi login Supabase Auth). File itu mencabut izin mengubah
-- akun dari browser; aplikasi dengan login lama membutuhkannya kembali.
--
-- Akun, password, dan data register tidak diubah. Aman dijalankan berulang.
begin;

grant insert (id, name, email, role, nrp, department, avatar),
      update (name, email, role, nrp, department, avatar),
      delete
  on public.users to anon, authenticated;
grant execute on function public.app_set_password(text, text) to anon, authenticated;

notify pgrst, 'reload schema';
commit;
