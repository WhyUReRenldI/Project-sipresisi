/**
 * Cek login, sesi, dan realtime memakai store asli melawan Supabase lokal.
 * Browser ditiru seperlunya: localStorage, event window, dan fetch tercatat.
 *
 * Jalankan: npx tsx scripts/verify-auth-store.ts prepared
 */
import express from 'express';
import {
  ACTORS, authIds, clientFor, ensureStack, makeChecker, resetDb, seedActors, serviceClient, sql, type Stage,
} from './auth-test-stack';

const stage = process.argv[2] as Stage;
if (stage !== 'prepared' && stage !== 'locked') {
  console.error('Pemakaian: verify-auth-store.ts prepared|locked');
  process.exit(1);
}
const { check, finish } = makeChecker();
const stack = await ensureStack();
await resetDb(stage);
if (stage === 'prepared') await seedActors();

// --- Browser tiruan ---------------------------------------------------------
const g = globalThis as any;
const memory = new Map<string, string>();
g.localStorage = {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, String(v)),
  removeItem: (k: string) => void memory.delete(k),
  key: (i: number) => [...memory.keys()][i] ?? null,
  get length() { return memory.size; },
};
const events = new EventTarget();
g.window = g;
g.document = { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} };
g.addEventListener = events.addEventListener.bind(events);
g.removeEventListener = events.removeEventListener.bind(events);
g.__APP_ENV__ = { VITE_SUPABASE_URL: stack.url, VITE_SUPABASE_ANON_KEY: stack.anonKey };

const realFetch = globalThis.fetch;
let requests: string[] = [];
let offline = false;
let delayMs = 0;
g.fetch = async (input: any, init?: any) => {
  const url = String(input?.url ?? input);
  requests.push(`${init?.method ?? 'GET'} ${new URL(url).pathname}`);
  if (offline) throw new TypeError('Failed to fetch');
  const res = await realFetch(input, init);
  if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
  return res;
};
const dataRequests = () => requests.filter((r) => r.includes('/rest/'));

const { createAdminUsersRouter } = await import('../server/adminUsers');
const api = express().use('/api/admin/users', createAdminUsersRouter({ url: stack.url, serviceKey: stack.serviceKey }));
const server = api.listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
g.location = { origin: `http://127.0.0.1:${(server.address() as any).port}`, href: 'http://127.0.0.1/', protocol: 'http:' };

const db = await import('../src/lib/supabase');
const first = (await import('../src/services/store')).store as any;
const Store = first.constructor;

const SESSION_KEY = 'app_session_v3';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = async (ok: () => unknown, ms = 8000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (ok()) return true;
  return false;
};
const ready = (s: any) => until(() => s.isInitialized());
const channels = () => db.getSupabaseClient()!.getChannels().length;
const joined = () => until(() => db.getSupabaseClient()!.getChannels().some((c) => c.state === 'joined'));
/** Tab ditutup lalu halaman dibuka lagi: semua memori hilang, localStorage tetap. */
const reload = async (previous: any): Promise<any> => {
  previous.endSession?.({ keepStored: true });
  await db.getSupabaseClient()?.auth.stopAutoRefresh();
  db.saveCustomSupabaseCredentials(stack.url, stack.anonKey);
  const s = new Store();
  await s.initSupabaseSync();
  return s;
};
const cached = (s: any) =>
  s.state.users.length + s.state.registers.length + s.state.fields.length + s.state.records.length +
  s.state.audit.length + s.state.importBatches.length + Object.keys(s.registerCounts).length + s.registerIndexes.size;
const { operator, admin, orphan } = ACTORS;
const record = (id: string) => ({ id, register_id: 'B1', values: { no_lp: id, no_urut: '1' } });
const lastAudit = (userId: string) =>
  sql(`select details from public.audit_logs where user_id='${userId}' order by timestamp desc limit 1`);

// --- Sebelum masuk ----------------------------------------------------------
memory.set('app_session_v2', JSON.stringify({ userId: 'u_admin1', role: 'ADMIN', token: 'x', expiresAt: Date.now() + 1e7 }));
let s = await reload(first);
g.dispatchEvent = events.dispatchEvent.bind(events);
requests = [];
s = await reload(s);
events.dispatchEvent(new Event('online'));
s.handleVisible();
await s.refreshAll();
await sleep(300);
check('sesi versi lama dianggap belum masuk', !s.isAuthenticated() && s.getCurrentUser() === null);
check('sesi versi lama dibersihkan', !memory.has('app_session_v2'));
check('sebelum masuk: tidak ada permintaan data', dataRequests().length === 0, dataRequests().join());
check('sebelum masuk: tidak ada channel realtime', channels() === 0);

// --- Masuk ------------------------------------------------------------------
let res = await s.login(operator.login, 'salah');
check('password salah ditolak', !res.success && res.message === 'Username atau password salah.', res.message);
res = await s.login('x'.repeat(200), 'apa saja');
check('username mustahil ditolak dengan pesan biasa', !res.success && res.message === 'Username atau password salah.', res.message);
res = await s.login(orphan.login, orphan.password);
check('akun tanpa profil ditolak', !res.success && res.message === 'Akun tidak terdaftar. Hubungi administrator.', res.message);
check('akun tanpa profil: tidak ada sesi tersisa',
  !s.isAuthenticated() && !(await db.getSupabaseClient()!.auth.getSession()).data.session);
offline = true;
res = await s.login(operator.login, operator.password);
check('tanpa jaringan: pesan koneksi, bukan password salah', !res.success && /koneksi/i.test(res.message), res.message);
offline = false;

res = await s.login(' OPERATOR uji ', operator.password);
check('masuk dengan huruf besar dan spasi', res.success && s.getCurrentUser()?.id === operator.id, res.message);
check('data termuat setelah masuk', await ready(s), s.getSyncState().lastError ?? '');
check('katalog terisi', s.getRegisters().length > 0 && s.getUsers().length === 3);
check('login tercatat di audit', await until(() => /berhasil masuk/.test(lastAudit(operator.id))));
check('localStorage tidak memuat password', ![...memory.values()].some((v) => v.includes(`"${operator.password}"`)));
check('realtime tersambung', await joined());

// --- Realtime ---------------------------------------------------------------
const other = await clientFor('admin');
let version = s.getRegisterVersion('B1');
await sleep(1500); // langganan di server aktif sesaat setelah "joined"
await other.from('records').insert(record('rt_1'));
check('perubahan perangkat lain masuk lewat realtime', await until(() => s.getRegisterVersion('B1') > version, 12000));
const refreshed = await db.getSupabaseClient()!.auth.refreshSession();
check('token diperbarui', !refreshed.error);
await sleep(500);
version = s.getRegisterVersion('B1');
await other.from('records').insert(record('rt_2'));
check('realtime tetap jalan setelah token diperbarui', await until(() => s.getRegisterVersion('B1') > version, 12000));

// --- Muat ulang halaman -----------------------------------------------------
s = await reload(s);
check('muat ulang: tetap masuk', s.isAuthenticated() && (await ready(s)) && s.getCurrentUser()?.id === operator.id);

offline = true;
s = await reload(s);
check('muat ulang tanpa jaringan: sesi dipertahankan', s.isAuthenticated() && !s.isInitialized());
check('muat ulang tanpa jaringan: ada pesan untuk layar coba lagi', !!s.getSyncState().lastError, s.getSyncState().lastError);
offline = false;
await s.refreshAll();
check('Coba Lagi memulihkan sesi', s.isAuthenticated() && (await ready(s)));

// --- Keluar lalu orang lain masuk -------------------------------------------
await s.ensureRegisterIndex('B1');
await s.ensureRegisterRecords('B1');
check('persiapan: cache terisi', s.getRecords('B1').length > 0);
delayMs = 400;
const late = Promise.all([s.hydrate(), s.ensureRegisterRecords('B2'), s.ensureAllRecords(), s.ensureRegisterIndex('B3')]);
await sleep(20);
const leaving = s.logout();
check('keluar: layar login langsung tampil', !s.isAuthenticated());
await leaving;
await late.catch(() => {});
delayMs = 0;
check('keluar: semua data di memori kosong, termasuk yang datang terlambat', cached(s) === 0 && !s.isInitialized(), String(cached(s)));
check('keluar: channel ditutup', await until(() => channels() === 0));
check('keluar: sesi Supabase dihapus', ![...memory.keys()].some((k) => /auth/.test(k)), [...memory.keys()].join());
check('keluar tercatat di audit', /keluar dari sistem/.test(lastAudit(operator.id)), lastAudit(operator.id));
requests = [];
await s.refreshAll();
check('setelah keluar: tidak ada permintaan data', dataRequests().length === 0, dataRequests().join());

const out = s.logout();
res = await s.login(admin.login, admin.password);
await out;
check('masuk sebagai orang lain tepat setelah keluar', res.success && (await ready(s)) && s.getCurrentUser()?.id === admin.id);
check('tidak ada data record milik sesi sebelumnya', s.state.records.length === 0);

// --- Pengelolaan user -------------------------------------------------------
let u = await s.addUser({ name: 'Baru', email: 'operator uji', role: 'USER', password: 'sandi-baru' });
check('tambah user duplikat: gagal dengan pesan server', !u.ok && u.error === 'Username sudah dipakai.', u.error);
u = await s.addUser({ name: 'Baru', email: 'baru', role: 'USER', password: 'sandi-baru' });
check('tambah user', u.ok && s.getUsers().some((x: any) => x.id === u.user.id && x.email === 'baru'), u.error);
const baruId = u.user?.id;
u = await s.updateUser(baruId, { name: 'Baru Sekali', password: '1234567' });
check('ubah user: password pendek ditolak, data tidak berubah',
  !u.ok && u.error === 'Password minimal 8 karakter.' && s.getUsers().find((x: any) => x.id === baruId)?.name === 'Baru');
u = await s.updateUser(baruId, { name: 'Baru Sekali' });
check('ubah user', u.ok && s.getUsers().find((x: any) => x.id === baruId)?.name === 'Baru Sekali', u.error);
offline = true;
u = await s.deleteUser(baruId);
check('hapus user tanpa jaringan: gagal, user tetap ada', !u.ok && !!u.error && s.getUsers().some((x: any) => x.id === baruId), u.error);
offline = false;
u = await s.deleteUser(baruId);
check('hapus user', u.ok && !s.getUsers().some((x: any) => x.id === baruId), u.error);
u = await s.updateUser(admin.id, { password: 'sandi-admin-baru' });
const mine = await s.addUser({ name: 'Lagi', email: 'lagi', role: 'USER', password: 'sandi-lagi' });
check('admin mengganti password sendiri: tetap bisa bekerja', u.ok && s.isAuthenticated() && mine.ok, mine.error);

// --- Pemulihan backup hanya untuk admin ----------------------------------------
const backup = { registers: [{ ...s.getRegisterByCode('B1'), name: 'Dari Backup' }] };
let restored = await s.restoreBackup(backup);
check('admin bisa memulihkan backup', restored.success && sql(`select name from public.registers where id='B1'`) === 'Dari Backup', restored.message);
await s.logout();
await s.login(operator.login, operator.password);
await ready(s);
requests = [];
restored = await s.restoreBackup({ registers: [{ ...s.getRegisterByCode('B1'), name: 'Operator' }] });
check('operator tidak bisa memulihkan backup',
  !restored.success && restored.message === 'Hanya ADMIN yang dapat memulihkan backup.' && dataRequests().length === 0, restored.message);
await s.logout();
await s.login(admin.login, 'sandi-admin-baru');
await ready(s);

// --- Import: riwayat batch tetap tercatat -------------------------------------
const batchOk = await db.insertImportBatchToSupabase({
  id: 'b_uji', registerId: 'B1', rowCount: 1, skippedCount: 0, createdAt: new Date().toISOString(), status: 'ACTIVE',
} as any);
check('riwayat impor tersimpan', batchOk);

// --- Tab lain ---------------------------------------------------------------
const stored = memory.get(SESSION_KEY)!;
memory.delete(SESSION_KEY);
events.dispatchEvent(Object.assign(new Event('storage'), { key: SESSION_KEY }));
check('keluar di tab lain: tab ini ikut keluar', await until(() => !s.isAuthenticated() && cached(s) === 0 && channels() === 0));
memory.set(SESSION_KEY, stored);
events.dispatchEvent(Object.assign(new Event('storage'), { key: SESSION_KEY }));
check('masuk di tab lain: tab ini ikut masuk', (await ready(s)) && s.getCurrentUser()?.id === admin.id);

// --- Batas 8 jam --------------------------------------------------------------
const info = JSON.parse(memory.get(SESSION_KEY)!);
check('batas sesi 8 jam', Math.abs(info.expiresAt - Date.now() - 8 * 3600_000) < 120_000);
memory.set(SESSION_KEY, JSON.stringify({ ...info, expiresAt: Date.now() - 1000 }));
check('lewat 8 jam: tidak lagi masuk', !s.isAuthenticated());
check('lewat 8 jam: data dan sesi dibersihkan',
  await until(() => cached(s) === 0 && channels() === 0 && ![...memory.keys()].some((k) => /auth|session/.test(k))), [...memory.keys()].join());
check('lewat 8 jam: ada pemberitahuan', /sesi/i.test(s.getSessionNotice() ?? ''), s.getSessionNotice());
await s.login(operator.login, operator.password);
await ready(s);
memory.set(SESSION_KEY, JSON.stringify({ ...JSON.parse(memory.get(SESSION_KEY)!), expiresAt: Date.now() - 1000 }));
s = await reload(s);
check('dibuka lagi setelah 8 jam: harus masuk ulang', !s.isAuthenticated() && ![...memory.keys()].some((k) => /auth/.test(k)));

// --- Akun dihapus atau sesi dicabut saat tab terbuka --------------------------
await s.login(operator.login, operator.password);
await ready(s);
await joined();
await sleep(1500);
await serviceClient().auth.admin.updateUserById(authIds.operator!, { password: 'dicabut-admin' });
// supabase-js memakai token akses sampai habis (maks. 1 jam); tiru saat habis.
const token = JSON.parse(memory.get('app_auth_v1')!);
memory.set('app_auth_v1', JSON.stringify({ ...token, expires_at: Math.floor(Date.now() / 1000) - 10 }));
await db.getSupabaseClient()!.auth.getSession();
check('sesi dicabut: kembali ke layar login', await until(() => !s.isAuthenticated() && cached(s) === 0));
await s.login(operator.login, 'dicabut-admin');
await ready(s);
await joined();
await sleep(1500);
sql(`delete from public.users where id='${operator.id}'`);
check('profil dihapus: kembali ke layar login', await until(() => !s.isAuthenticated() && cached(s) === 0, 12000));

// --- Data lama di browser -----------------------------------------------------
sql('delete from public.registers; delete from public.fields');
const legacy = () => {
  memory.set('app_data_registers_v1', JSON.stringify([{ id: 'B1', code: 'B1', name: 'Lama', category: 'B1-B19', displayOrder: 1, isActive: true }]));
  memory.set('app_data_users_v4', JSON.stringify([{ id: 'u_lama', name: 'Orang Lama', email: 'orang.lama', role: 'ADMIN', password: 'rahasia' }]));
  memory.set('app_data_audit_logs_v1', JSON.stringify([{ id: 'log_lama', userId: 'u_lama', userName: 'Orang Lama', userRole: 'ADMIN', action: 'CREATE', registerCode: 'B1', details: 'dulu', timestamp: '2026-01-01T00:00:00Z' }]));
};
legacy();
s = await reload(s);
await s.login('lagi', 'sandi-lagi');
await until(() => s.getSyncState().lastError);
check('data lama: operator tidak mengunggah, data tidak dibuang',
  sql('select count(*) from public.registers') === '0' && memory.has('app_data_registers_v1'));
await s.logout();
await s.login(admin.login, 'sandi-admin-baru');
check('data lama: admin mengunggah', (await ready(s)) && sql(`select name from public.registers where id='B1'`) === 'Lama');
check('data lama: akun tidak ikut, disebutkan di audit',
  sql(`select count(*) from public.users where id='u_lama'`) === '0' &&
  (await until(() => /orang\.lama/.test(sql(`select coalesce(string_agg(details, '|'), '') from public.audit_logs where user_id='${admin.id}'`)))));
check('data lama: audit lama menyebut pelaku aslinya', /Orang Lama.*dulu/.test(sql(`select details from public.audit_logs where id='log_lama'`)));
check('data lama: dibuang setelah berhasil (termasuk password)', !memory.has('app_data_users_v4'));

server.close();
finish();
