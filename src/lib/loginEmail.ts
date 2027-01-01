/**
 * Supabase Auth mengharuskan email, sedangkan pengguna masuk dengan username
 * seperti "admin1". Modul ini memetakan username ke alamat internal. Alamatnya
 * tidak pernah ditampilkan dan tidak pernah dikirimi surat.
 *
 * Dipakai bersama oleh browser, server.ts, dan skrip migrasi akun: mengubah
 * aturan di sini berarti akun yang sudah ada tidak bisa masuk lagi.
 */
const AUTH_EMAIL_DOMAIN = 'login.sipresisi.com';
const MAX_LOCAL_PART = 64;

export const normalizeLogin = (login: string): string => String(login ?? '').trim().toLowerCase();

const escapeBytes = (text: string): string =>
  Array.from(new TextEncoder().encode(text), (byte) => `_${byte.toString(16).padStart(2, '0')}`).join('');

export function loginToAuthEmail(login: string): string {
  const name = normalizeLogin(login);
  if (!name) throw new Error('Username wajib diisi.');
  // Titik hanya sah di tengah dan tidak berurutan; sisanya di-escape per byte.
  const local = name.replace(/[^a-z0-9-]/gu, (ch, offset: number) => {
    const single = ch === '.' && /[^.]/.test(name[offset - 1] ?? '.') && /[^.]/.test(name[offset + 1] ?? '.');
    return single ? '.' : escapeBytes(ch);
  });
  if (local.length > MAX_LOCAL_PART) throw new Error('Username terlalu panjang.');
  return `${local}@${AUTH_EMAIL_DOMAIN}`;
}
