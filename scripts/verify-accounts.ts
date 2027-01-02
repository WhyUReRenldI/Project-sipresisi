/**
 * Uji masuk dan pengelolaan akun lewat store, di Supabase lokal (butuh Docker).
 *
 * Jalankan: npm run verify:login
 */
import { ACTORS, ensureStack, makeChecker, resetDb, seedActors, sql } from './local-stack';

const { check, finish } = makeChecker();
const stack = await ensureStack();
await resetDb();
seedActors();
process.env.VITE_SUPABASE_URL = stack.url;
process.env.VITE_SUPABASE_ANON_KEY = stack.anonKey;
const memory = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, v),
  removeItem: (k: string) => void memory.delete(k),
};
const { store } = await import('../src/services/store');
const db = await import('../src/lib/supabase');
await store.initSupabaseSync();
const { admin, operator } = ACTORS;
const canLogin = async (login: string, password: string) => (await db.loginWithPassword(login, password)).ok;

check('data termuat sebelum masuk', store.isInitialized(), store.getSyncState().lastError ?? '');
check('password salah ditolak', !(await store.login(admin.login, 'salah')).success && !store.isAuthenticated());
check('username tidak dikenal ditolak', !(await store.login('tidak-ada', 'x')).success);
check('operator lama bisa masuk', (await store.login(operator.login, operator.password)).success);
store.logout();
check('keluar mengakhiri sesi', !store.isAuthenticated());
check('huruf besar pada username diabaikan', (await store.login(admin.login.toUpperCase(), admin.password)).success);
check('masuk sebagai admin', store.getCurrentUser()?.role === 'ADMIN');
check('password tidak tersimpan di browser', ![...memory.values()].some((v) => v.includes(admin.password)));

const add = await store.addUser({ name: 'Akun Baru', email: 'baru', role: 'USER', password: 'rahasia-baru' });
const id = store.getUsers().find((u) => u.email === 'baru')?.id ?? '';
check('tambah akun', add.ok && id !== '', add.error);
check('akun baru langsung bisa masuk', await canLogin('baru', 'rahasia-baru'));
const twin = await store.addUser({ name: 'Kembar', email: 'BARU', password: 'rahasia-lain' });
check('username kembar ditolak', !twin.ok && sql(`select count(*) from public.users where lower(email) = 'baru'`) === '1', twin.error);

const edit = await store.updateUser(id, { name: 'Nama Diubah', nrp: '123' });
check('ubah akun tersimpan di database', edit.ok && sql(`select name || nrp from public.users where id = '${id}'`) === 'Nama Diubah123', edit.error);
check('password lama tetap berlaku', await canLogin('baru', 'rahasia-baru'));
const pass = await store.updateUser(id, { password: 'sudah-diganti' });
check('ganti password', pass.ok && (await canLogin('baru', 'sudah-diganti')) && !(await canLogin('baru', 'rahasia-baru')), pass.error);

const short = await store.addUser({ name: 'Pendek', email: 'pendek', password: 'x' });
check('akun tanpa password sah tidak tertinggal', !short.ok && sql(`select count(*) from public.users where email = 'pendek'`) === '0', short.error);

const del = await store.deleteUser(id);
check('hapus akun', del.ok && !store.getUsers().some((u) => u.id === id) && !(await canLogin('baru', 'sudah-diganti')), del.error);

sql('revoke insert, update, delete on public.users from anon; revoke update (name, email, role, nrp, department, avatar) on public.users from anon');
const denied = await store.updateUser(operator.id, { name: 'Tidak Boleh' });
check('kegagalan database dilaporkan, layar tidak berubah', !denied.ok && store.getUsers().find((u) => u.id === operator.id)?.name === operator.name, denied.error);
finish();
