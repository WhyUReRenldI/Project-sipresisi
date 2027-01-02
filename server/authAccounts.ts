import type { SupabaseClient, User as AuthUser } from '@supabase/supabase-js';

/**
 * Akun Supabase Auth untuk sebuah username. Dipakai endpoint admin dan skrip
 * pemindahan akun; `service` harus klien dengan service key.
 */

/** Semua akun Auth, dipetakan menurut alamat internalnya. */
export async function listAuthAccounts(service: SupabaseClient): Promise<Map<string, AuthUser>> {
  const out = new Map<string, AuthUser>();
  const perPage = 1000;
  for (let page = 1; ; page++) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage });
    if (error) throw error;
    (data.users as AuthUser[]).forEach((u) => u.email && out.set(u.email.toLowerCase(), u));
    if (data.users.length < perPage) return out;
  }
}

/**
 * Hapus akun Auth sisa proses yang terputus: alamatnya terpakai tetapi tidak
 * ada profil yang menunjuk ke sana. Mengembalikan true bila ada yang dihapus.
 * Akun yang baru saja dibuat dilewati karena profilnya mungkin sedang ditulis.
 */
export async function removeLeftoverAccount(
  service: SupabaseClient,
  email: string,
  minAgeMs: number
): Promise<boolean> {
  const account = (await listAuthAccounts(service)).get(email);
  if (!account || Date.now() - Date.parse(account.created_at) < minAgeMs) return false;
  const { data, error } = await service.from('users').select('id').eq('auth_id', account.id);
  if (error) throw error;
  if (data.length > 0) return false;
  const removed = await service.auth.admin.deleteUser(account.id);
  if (removed.error) throw removed.error;
  return true;
}

export const isEmailTaken = (error: unknown): boolean =>
  ['email_exists', 'user_already_exists'].includes(String((error as { code?: string })?.code));
