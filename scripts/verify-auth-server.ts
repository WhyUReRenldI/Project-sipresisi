/**
 * Cek skrip pemindahan akun dan endpoint admin di server, memakai Supabase
 * lokal (scripts/auth-test-stack.ts).
 *
 * Jalankan: npx tsx scripts/verify-auth-server.ts
 */
import { createServer as createHttpServer } from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { loginToAuthEmail } from '../src/lib/loginEmail';
import {
  ACTORS, anonClient, authIds, clientFor, ensureStack, makeChecker, resetDb, seedActors, serviceClient, sql, stack,
} from './auth-test-stack';

const { check, finish } = makeChecker();
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tsx = resolve(root, 'node_modules/.bin/tsx');
await ensureStack();

const canSignIn = async (login: string, password: string): Promise<boolean> =>
  !(await anonClient().auth.signInWithPassword({ email: loginToAuthEmail(login), password })).error;

// ---------------------------------------------------------------------------
// Skrip pemindahan akun
// ---------------------------------------------------------------------------
const migrate = (args: string[], env: Record<string, string> = {}) => {
  const r = spawnSync(tsx, [resolve(root, 'scripts/migrate-auth-users.ts'), ...args], {
    encoding: 'utf8',
    cwd: root,
    env: { PATH: process.env.PATH!, SUPABASE_URL: stack.url, SUPABASE_SERVICE_ROLE_KEY: stack.serviceKey, ...env },
  });
  return { code: r.status, out: r.stdout + r.stderr };
};
const addUser = (id: string, login: string, password: string | null, role = 'USER') =>
  sql(`insert into public.users (id, name, email, role, password_hash) values ('${id}', 'Nama ${id}', '${login}', '${role}',
       ${password === null ? 'null' : `extensions.crypt('${password}', extensions.gen_salt('bf'))`})`);
const authCount = () => Number(sql('select count(*) from auth.users'));
const linked = () => Number(sql('select count(*) from public.users where auth_id is not null'));

await resetDb('old');
check('sebelum SQL persiapan: berhenti dengan petunjuk', (() => {
  const r = migrate([]);
  return r.code === 1 && /03_auth_prepare\.sql/.test(r.out);
})());

await resetDb('prepared');
addUser('m1', 'Budi Santoso', 'abc');
addUser('m2', 'siti', 'rahasia siti');
addUser('m3', 'tanpa.hash', null);
addUser('m4', ' SITI', 'lain');
let r = migrate([]);
check('dry run tidak menulis apa pun', authCount() === 0 && linked() === 0, `exit ${r.code}`);
check('dry run menyebut duplikat', r.code === 1 && /duplikat/i.test(r.out) && /m2/.test(r.out) && /m4/.test(r.out));
check('dry run menyebut akun tanpa password', /m3/.test(r.out));
check('dry run menyebut admin', /u_admin1/.test(r.out));
r = migrate(['--apply']);
check('--apply berhenti bila ada duplikat', r.code === 1 && authCount() === 0);
r = migrate(['--apply', '--only', 'siti']);
check('--only menolak akun yang duplikat', r.code === 1 && authCount() === 0);
r = migrate(['--apply', '--only', 'Budi santoso']);
check('--only memindah satu akun', r.code === 0 && authCount() === 1 && linked() === 1, r.out);
r = migrate(['--only', 'tidak-ada']);
check('--only akun tak dikenal: gagal', r.code === 1);
sql(`delete from public.users where id = 'm4'`);

// Sisa proses yang terputus: akun Auth ada, belum terhubung, password asing.
await serviceClient().auth.admin.createUser({ email: loginToAuthEmail('siti'), password: 'password-asing', email_confirm: true });
r = migrate(['--apply']);
check('--apply berhasil', r.code === 0, r.out);
check('semua akun ber-password terhubung', linked() === 3 && authCount() === 3, `${linked()} / ${authCount()}`);
check('password lama Budi jalan', await canSignIn('budi santoso', 'abc'));
check('password lama Siti jalan', await canSignIn('siti', 'rahasia siti'));
check('password asing pada akun sisa tidak jalan', !(await canSignIn('siti', 'password-asing')));
const before = sql('select string_agg(id || auth_id::text, \',\' order by id) from public.users');
r = migrate(['--apply']);
check('dijalankan lagi: tidak ada perubahan',
  r.code === 0 && authCount() === 3 && sql('select string_agg(id || auth_id::text, \',\' order by id) from public.users') === before);
check('keluaran tidak memuat rahasia', !r.out.includes(stack.serviceKey) && !/\$2[aby]\$/.test(r.out));

await resetDb('prepared');
sql(`alter table public.users disable trigger trg_users_keep_admin; delete from public.users; alter table public.users enable trigger trg_users_keep_admin`);
r = migrate(['--bootstrap-admin', '--apply'], { SEED_ADMIN_PASSWORD: '1234567' });
check('--bootstrap-admin menolak password 7 karakter', r.code === 1 && authCount() === 0);
r = migrate(['--bootstrap-admin', '--apply'], { SEED_ADMIN_PASSWORD: 'admin-pertama' });
check('--bootstrap-admin membuat admin pertama', r.code === 0 && await canSignIn('admin1', 'admin-pertama'), r.out);
check('--bootstrap-admin tidak menampilkan password', !r.out.includes('admin-pertama'));
r = migrate(['--bootstrap-admin', '--apply'], { SEED_ADMIN_PASSWORD: 'password-lain' });
check('--bootstrap-admin tidak menimpa admin yang ada', !(await canSignIn('admin1', 'password-lain')) && await canSignIn('admin1', 'admin-pertama'));

// ---------------------------------------------------------------------------
// Endpoint admin
// ---------------------------------------------------------------------------
await resetDb('prepared');
await seedActors();
const { createAdminUsersRouter } = await import('../server/adminUsers');
const app = express();
app.use('/api/admin/users', createAdminUsersRouter({ url: stack.url, serviceKey: stack.serviceKey }));
app.use('/kosong', createAdminUsersRouter({ url: stack.url, serviceKey: '' }));
const server = app.listen(0, '127.0.0.1');
await new Promise((ok) => server.once('listening', ok));
const base = `http://127.0.0.1:${(server.address() as any).port}`;

const call = async (token: string | null, method: string, path = '', body?: unknown, prefix = '/api/admin/users') => {
  const res = await fetch(`${base}${prefix}${path}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json().catch(() => null)) as any };
};
const status = async (name: string, want: number, req: Promise<{ status: number; body: any }>) => {
  const got = await req;
  check(name, got.status === want && (want < 400 || typeof got.body?.error === 'string'), `${got.status} ${JSON.stringify(got.body)}`);
  return got.body;
};
const tokenOf = async (c: Awaited<ReturnType<typeof clientFor>>) => (await c.auth.getSession()).data.session!.access_token;
const signIn = async (login: string, password: string) => {
  const c = anonClient();
  const { error } = await c.auth.signInWithPassword({ email: loginToAuthEmail(login), password });
  if (error) throw error;
  return c;
};

const admin = await tokenOf(await clientFor('admin'));
const operator = await tokenOf(await clientFor('operator'));
const orphan = await tokenOf(await clientFor('orphan'));
const baru = { name: 'User Baru', email: 'User Baru', role: 'USER', nrp: '123', department: 'Unit 1', password: 'sandi-baru' };

await status('tanpa token: 401', 401, call(null, 'POST', '', baru));
await status('token ngawur: 401', 401, call('ngawur', 'POST', '', baru));
await status('anon key sebagai token: 401', 401, call(stack.anonKey, 'POST', '', baru));
await status('operator: 403', 403, call(operator, 'POST', '', baru));
await status('operator tidak bisa menghapus: 403', 403, call(operator, 'DELETE', '/u_admin1'));
await status('operator tidak bisa menaikkan diri: 403', 403, call(operator, 'PATCH', `/${ACTORS.operator.id}`, { role: 'ADMIN' }));
await status('akun tanpa profil: 403', 403, call(orphan, 'POST', '', baru));
await status('tanpa service key: 503', 503, call(admin, 'POST', '', baru, '/kosong'));

await status('password 7 karakter: 400', 400, call(admin, 'POST', '', { ...baru, password: '1234567' }));
await status('password lebih dari 72 byte: 400', 400, call(admin, 'POST', '', { ...baru, password: 'x'.repeat(73) }));
await status('tanpa password: 400', 400, call(admin, 'POST', '', { ...baru, password: undefined }));
await status('role tak dikenal: 400', 400, call(admin, 'POST', '', { ...baru, role: 'SUPER' }));
await status('nama kosong: 400', 400, call(admin, 'POST', '', { ...baru, name: ' ' }));
await status('username kosong: 400', 400, call(admin, 'POST', '', { ...baru, email: '' }));
await status('username duplikat: 409', 409, call(admin, 'POST', '', { ...baru, email: ' OPERATOR uji ' }));
await status('user tidak ada: 404', 404, call(admin, 'PATCH', '/tidak-ada', { name: 'x' }));

const made = (await status('membuat user', 201, call(admin, 'POST', '', baru)))?.user;
check('user baru lengkap', made?.id?.startsWith('usr_') && made.nrp === '123' && made.department === 'Unit 1' && !('password' in made) && !('password_hash' in made), JSON.stringify(made));
check('user baru bisa masuk', await canSignIn('user baru', 'sandi-baru'));

const session = await signIn('user baru', 'sandi-baru');
const oldToken = await tokenOf(session);
await status('mengganti username', 200, call(admin, 'PATCH', `/${made.id}`, { email: 'user.ganti' }));
check('username baru jalan, yang lama tidak', (await canSignIn('user.ganti', 'sandi-baru')) && !(await canSignIn('user baru', 'sandi-baru')));
const kept = sql(`select name||'|'||nrp||'|'||department from public.users where id='${made.id}'`);
check('kolom yang tidak dikirim tetap', kept === 'User Baru|123|Unit 1', kept);
await status('username milik orang lain: 409', 409, call(admin, 'PATCH', `/${made.id}`, { email: 'operator uji' }));
await status('mengganti password: 7 karakter ditolak', 400, call(admin, 'PATCH', `/${made.id}`, { password: '1234567' }));
await status('mengganti password', 200, call(admin, 'PATCH', `/${made.id}`, { password: 'sandi-kedua' }));
check('password baru jalan, yang lama tidak', (await canSignIn('user.ganti', 'sandi-kedua')) && !(await canSignIn('user.ganti', 'sandi-baru')));
check('sesi lama tidak bisa diperpanjang', !!(await session.auth.refreshSession()).error);
await status('menaikkan jadi admin', 200, call(admin, 'PATCH', `/${made.id}`, { role: 'ADMIN' }));
await status('token sebelum ganti password ditolak: 401', 401, call(oldToken, 'POST', '', baru));
const promoted = await tokenOf(await signIn('user.ganti', 'sandi-kedua'));
await status('admin baru bisa mengelola', 200, call(promoted, 'PATCH', `/${ACTORS.operator.id}`, { department: 'Unit 2' }));
await status('menurunkan admin', 200, call(admin, 'PATCH', `/${made.id}`, { role: 'USER' }));
await status('admin yang diturunkan, token lama: 403', 403, call(promoted, 'PATCH', `/${ACTORS.operator.id}`, { department: 'Unit 3' }));

// Profil lama tanpa password: akun masuk dibuat saat admin mengisi password.
addUser('tanpa_auth', 'belum.pindah', null);
await status('mengubah profil yang belum punya akun masuk', 200, call(admin, 'PATCH', '/tanpa_auth', { department: 'X' }));
await status('memberi password pada profil itu', 200, call(admin, 'PATCH', '/tanpa_auth', { password: 'sandi-pertama' }));
check('profil itu bisa masuk', await canSignIn('belum.pindah', 'sandi-pertama'));

// Auth menyimpan username baru tetapi jawabannya hilang di jalan.
let dropped = 0;
const proxy = createHttpServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const { host, connection, 'content-length': _length, ...headers } = req.headers as Record<string, string>;
  const upstream = await fetch(`${stack.url}${req.url}`, {
    method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined,
  });
  const body = await upstream.text();
  if (req.method === 'PUT' && dropped++ === 0) return void req.socket.destroy();
  res.writeHead(upstream.status, { 'content-type': upstream.headers.get('content-type') ?? 'application/json' }).end(body);
}).listen(0, '127.0.0.1');
await new Promise((ok) => proxy.once('listening', ok));
app.use('/putus', createAdminUsersRouter({ url: `http://127.0.0.1:${(proxy.address() as any).port}`, serviceKey: stack.serviceKey }));
const operatorPath = `/${ACTORS.operator.id}`;
const lost = await status('mengganti username, jawaban Auth hilang: 502', 502, call(admin, 'PATCH', operatorPath, { email: 'ganti' }, '/putus'));
check('pesannya meminta simpan sekali lagi', /sekali lagi/.test(lost?.error), lost?.error);
await status('disimpan lagi dengan username yang tampil', 200, call(admin, 'PATCH', operatorPath, { email: ACTORS.operator.login }, '/putus'));
check('username yang tampil bisa dipakai masuk', await canSignIn(ACTORS.operator.login, ACTORS.operator.password));
check('username yang batal tidak bisa dipakai', !(await canSignIn('ganti', ACTORS.operator.password)));
const steady = await clientFor('operator');
await status('menyimpan tanpa mengganti username', 200, call(admin, 'PATCH', operatorPath, { email: ACTORS.operator.login, department: 'Unit 4' }));
check('sesi user tetap berlaku bila username tidak berubah', !(await steady.auth.refreshSession()).error);
proxy.close();

// Gagal pada penulisan kedua: penulisan pertama dibatalkan.
sql(`alter table public.users add constraint uji_gagal check (name <> 'GAGAL')`);
let accounts = authCount();
await status('membuat: profil gagal', 500, call(admin, 'POST', '', { ...baru, name: 'GAGAL', email: 'gagal1' }));
check('akun Auth ikut dibatalkan', authCount() === accounts && !(await canSignIn('gagal1', 'sandi-baru')));
sql(`create function public.uji_auth_gagal() returns trigger language plpgsql as $$ begin
       if old.id = '${authIds.operator}' then raise exception 'uji'; end if; return coalesce(new, old); end $$;
     grant execute on function public.uji_auth_gagal() to public;
     create trigger uji_auth_gagal before update or delete on auth.users for each row execute function public.uji_auth_gagal()`);
const opBefore = sql(`select to_jsonb(u) - 'updated_at' from public.users u where id='${ACTORS.operator.id}'`);
await status('mengubah: Auth gagal', 502, call(admin, 'PATCH', `/${ACTORS.operator.id}`, { name: 'Lain', email: 'lain', password: 'sandi-lain' }));
check('profil kembali seperti semula', sql(`select to_jsonb(u) - 'updated_at' from public.users u where id='${ACTORS.operator.id}'`) === opBefore);
await status('menghapus: Auth gagal', 502, call(admin, 'DELETE', `/${ACTORS.operator.id}`));
check('profil yang dihapus dikembalikan', sql(`select to_jsonb(u) - 'updated_at' from public.users u where id='${ACTORS.operator.id}'`) === opBefore);
sql(`drop function public.uji_auth_gagal() cascade`);

const victim = await clientFor('operator');
accounts = authCount();
await status('menghapus user', 200, call(admin, 'DELETE', `/${ACTORS.operator.id}`));
const gone = await victim.rpc('app_current_user');
check('token user terhapus tidak punya profil', !gone.error && gone.data === null, gone.error?.message);
check('akun masuknya ikut terhapus', authCount() === accounts - 1);
await status('username bekas bisa dipakai lagi', 201, call(admin, 'POST', '', { ...baru, email: 'operator uji' }));

await status('menurunkan u_admin1', 200, call(admin, 'PATCH', '/u_admin1', { role: 'USER' }));
await status('admin terakhir tidak bisa diturunkan: 409', 409, call(admin, 'PATCH', `/${ACTORS.admin.id}`, { role: 'USER' }));
await status('admin terakhir tidak bisa dihapus: 409', 409, call(admin, 'DELETE', `/${ACTORS.admin.id}`));
check('admin terakhir masih bisa masuk', await canSignIn(ACTORS.admin.login, ACTORS.admin.password));
server.close();

// ---------------------------------------------------------------------------
// server.ts tanpa service key
// ---------------------------------------------------------------------------
const port = 34567;
const child = spawn(tsx, ['server.ts'], {
  cwd: root,
  stdio: 'ignore',
  env: { PATH: process.env.PATH!, PORT: String(port), DISABLE_HMR: 'true', SUPABASE_SERVICE_ROLE_KEY: '', VITE_SUPABASE_URL: stack.url, VITE_SUPABASE_ANON_KEY: stack.anonKey },
});
let home = 0;
for (let i = 0; i < 100 && home !== 200; i++) {
  await new Promise((ok) => setTimeout(ok, 100));
  home = await fetch(`http://127.0.0.1:${port}/`).then((x) => x.status, () => 0);
}
check('tanpa service key aplikasi tetap tampil', home === 200, String(home));
const off = await fetch(`http://127.0.0.1:${port}/api/admin/users`, { method: 'POST' });
check('tanpa service key endpoint menjawab 503', off.status === 503, String(off.status));
child.kill();
finish();
