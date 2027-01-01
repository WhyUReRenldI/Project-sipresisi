/**
 * Pindahkan akun dari public.users ke Supabase Auth tanpa mengganti password.
 *
 *   npx tsx scripts/migrate-auth-users.ts                    periksa saja
 *   npx tsx scripts/migrate-auth-users.ts --apply            pindahkan semua
 *   npx tsx scripts/migrate-auth-users.ts --apply --only budi   satu akun
 *   npx tsx scripts/migrate-auth-users.ts --apply --bootstrap-admin
 *       buat admin pertama dari SEED_ADMIN_PASSWORD (database baru)
 *
 * Butuh SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY. Aman dijalankan berulang.
 */
import { createClient } from '@supabase/supabase-js';
import { listAuthAccounts } from '../server/authAccounts';
import { loginToAuthEmail, normalizeLogin } from '../src/lib/loginEmail';
import { SEED_ADMIN } from './seedAdmin';

const fail = (message: string): never => {
  console.error(`GAGAL: ${message}`);
  process.exit(1);
};

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const bootstrap = args.includes('--bootstrap-admin');
const onlyAt = args.indexOf('--only');
const only = onlyAt >= 0 ? args[onlyAt + 1] : undefined;
if (onlyAt >= 0 && (!only || only.startsWith('--'))) fail('--only butuh username.');
const unknown = args.filter((a, i) => a.startsWith('--')
  ? !['--apply', '--bootstrap-admin', '--only'].includes(a)
  : i !== onlyAt + 1 || onlyAt < 0);
if (unknown.length) fail(`argumen tidak dikenal: ${unknown.join(' ')}`);

const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
if (!url || !serviceKey) fail('isi SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY.');
const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

interface Row {
  id: string;
  name: string;
  email: string;
  role: string;
  password_hash: string | null;
  auth_id: string | null;
}

async function loadUsers(): Promise<Row[]> {
  const rows: Row[] = [];
  for (;;) {
    const { data, error } = await service
      .from('users')
      .select('id,name,email,role,password_hash,auth_id')
      .order('id')
      .range(rows.length, rows.length + 999);
    if (error) {
      if (/auth_id/.test(error.message)) fail('kolom auth_id belum ada. Jalankan dulu supabase/sql/03_auth_prepare.sql.');
      fail(error.message);
    }
    rows.push(...(data as Row[]));
    if (data!.length < 1000) return rows;
  }
}

const label = (u: Row) => `${u.id}  "${u.email}"  ${u.name}  [${u.role}]`;
const section = (title: string, rows: Row[]) => {
  if (!rows.length) return;
  console.log(`\n${title} (${rows.length}):`);
  rows.forEach((u) => console.log(`  ${label(u)}`));
};

async function link(user: Row, credentials: { password: string } | { password_hash: string }) {
  const email = loginToAuthEmail(user.email);
  const leftover = accounts.get(email);
  if (leftover) {
    // Sisa proses yang terputus. Dibuat ulang, bukan dipakai, karena password
    // di dalamnya belum tentu milik pengguna ini.
    if (linkedIds.has(leftover.id)) throw new Error('alamatnya sudah dipakai profil lain');
    const { error } = await service.auth.admin.deleteUser(leftover.id);
    if (error) throw error;
  }
  const { data, error } = await service.auth.admin.createUser({ email, email_confirm: true, ...credentials });
  if (error) throw error;
  const saved = await service.from('users').update({ auth_id: data.user.id }).eq('id', user.id).is('auth_id', null).select('id');
  if (saved.error || saved.data.length !== 1) {
    await service.auth.admin.deleteUser(data.user.id);
    throw new Error(saved.error?.message ?? 'profil berubah saat dipindahkan');
  }
}

const users = await loadUsers();
const accounts = await listAuthAccounts(service).catch((e) => fail(`Supabase Auth: ${e.message}`));
const linkedIds = new Set(users.map((u) => u.auth_id).filter(Boolean));

if (bootstrap) {
  const password = process.env.SEED_ADMIN_PASSWORD || '';
  if (password.length < 8) fail('SEED_ADMIN_PASSWORD minimal 8 karakter.');
  if (Buffer.byteLength(password) > 72) fail('SEED_ADMIN_PASSWORD terlalu panjang.');
  const existing = users.find((u) => u.id === SEED_ADMIN.id);
  if (existing?.auth_id) {
    console.log(`Admin "${existing.email}" sudah punya akun masuk. Tidak ada yang diubah.`);
    process.exit(0);
  }
  if (!existing && users.some((u) => normalizeLogin(u.email) === SEED_ADMIN.email)) {
    fail(`username "${SEED_ADMIN.email}" sudah dipakai akun lain.`);
  }
  if (!apply) {
    console.log(`Akan membuat akun masuk admin "${existing?.email ?? SEED_ADMIN.email}". Tambahkan --apply untuk menjalankan.`);
    process.exit(0);
  }
  if (!existing) {
    const { error } = await service.from('users').insert(SEED_ADMIN);
    if (error) fail(error.message);
  }
  await link(existing ?? { ...SEED_ADMIN, password_hash: null, auth_id: null }, { password }).catch((e) => fail(e.message));
  console.log(`Admin "${existing?.email ?? SEED_ADMIN.email}" siap dipakai.`);
  process.exit(0);
}

const selected = only === undefined ? users : users.filter((u) => normalizeLogin(u.email) === normalizeLogin(only));
if (!selected.length && only !== undefined) fail(`username "${only}" tidak ditemukan.`);

const perLogin = new Map<string, number>();
users.forEach((u) => perLogin.set(normalizeLogin(u.email), (perLogin.get(normalizeLogin(u.email)) ?? 0) + 1));
const duplicates = selected.filter((u) => perLogin.get(normalizeLogin(u.email))! > 1);
const invalid = selected.filter((u) => {
  try {
    loginToAuthEmail(u.email);
    return false;
  } catch {
    return true;
  }
});
const done = selected.filter((u) => u.auth_id);
const hasHash = (u: Row) => /^\$2[aby]\$/.test(u.password_hash ?? '');
const noHash = selected.filter((u) => !u.auth_id && !hasHash(u));
const todo = selected.filter((u) => !u.auth_id && hasHash(u));

console.log(`${selected.length} akun diperiksa: ${done.length} sudah pindah, ${todo.length} siap dipindahkan.`);
section('Admin, pastikan semuanya dikenal', selected.filter((u) => u.role.toUpperCase() === 'ADMIN'));
section('Tanpa password, dilewati (admin perlu memberi password baru)', noHash);
section('Siap dipindahkan', todo);
section('MASALAH: username duplikat', duplicates);
section('MASALAH: username kosong atau terlalu panjang', invalid);

if (duplicates.length || invalid.length) fail('perbaiki username di atas dulu. Tidak ada yang dipindahkan.');
if (!apply) {
  console.log('\nBaru pemeriksaan, belum ada yang ditulis. Tambahkan --apply untuk menjalankan.');
  process.exit(0);
}

let failed = 0;
for (const user of todo) {
  try {
    await link(user, { password_hash: user.password_hash! });
    console.log(`  pindah: ${user.email}`);
  } catch (e) {
    failed++;
    console.error(`  GAGAL: ${user.email}: ${(e as Error).message}`);
  }
}
console.log(`\n${todo.length - failed} akun dipindahkan, ${failed} gagal.`);
process.exit(failed ? 1 : 0);
