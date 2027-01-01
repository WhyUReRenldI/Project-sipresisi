/**
 * Cek izin database sebagai anon, operator, admin, dan akun tanpa profil.
 * Memakai Supabase lokal; lihat scripts/auth-test-stack.ts.
 *
 * Jalankan: npx tsx scripts/verify-auth-rls.ts prepared
 */
import {
  ACTORS, clientFor, ensureStack, makeChecker, reloadRest, resetDb, runSqlFile, seedActors, sql, sqlAsync,
} from './auth-test-stack';

const stage = process.argv[2];
if (stage !== 'prepared') {
  console.error('Pemakaian: verify-auth-rls.ts prepared');
  process.exit(1);
}
const { check, finish } = makeChecker();

type Result = { error: { code?: string; message: string } | null; data?: any };
const denied = async (name: string, run: PromiseLike<Result>) => {
  const { error } = await run;
  check(name, error?.code === '42501', error ? `${error.code} ${error.message}` : 'TIDAK ditolak');
};
const allowed = async (name: string, run: PromiseLike<Result>): Promise<any> => {
  const { data, error } = await run;
  check(name, !error, error?.message);
  return data;
};
const rejects = (name: string, query: string, pattern: RegExp) => {
  try {
    sql(query);
    check(name, false, 'TIDAK ditolak');
  } catch (e) {
    check(name, pattern.test(String((e as Error).message)), String((e as Error).message).split('\n').find((l) => l.startsWith('ERROR')));
  }
};

const record = (id: string) => ({ id, register_id: 'B1', values: { no_lp: `LP/${id}` }, deleted_at: null });
const now = () => new Date().toISOString();

async function checkPrepared(round: string) {
  const [anon, operator, admin, orphan] = await Promise.all(
    (['anon', 'operator', 'admin', 'orphan'] as const).map(clientFor)
  );
  const n = (name: string) => `${round}: ${name}`;

  await denied(n('anon tidak bisa app_set_password'), anon.rpc('app_set_password', { p_user_id: 'u_admin1', p_new_password: 'dibajak1' }));
  await denied(n('anon tidak bisa menambah user'), anon.from('users').insert({ id: 'x', name: 'x', email: 'x', role: 'ADMIN' }));
  await denied(n('anon tidak bisa mengubah role'), anon.from('users').update({ role: 'ADMIN' }).eq('id', ACTORS.operator.id));
  await denied(n('anon tidak bisa menghapus user'), anon.from('users').delete().eq('id', ACTORS.operator.id));
  await denied(n('admin tidak bisa menulis user langsung'), admin.from('users').update({ role: 'USER' }).eq('id', ACTORS.operator.id));
  await denied(n('admin tidak bisa app_set_password'), admin.rpc('app_set_password', { p_user_id: 'u_admin1', p_new_password: 'dibajak1' }));
  await denied(n('password_hash tidak bisa dibaca'), admin.from('users').select('password_hash'));

  // Aplikasi versi lama (anon) harus tetap jalan sampai penguncian.
  const old = await allowed(n('login versi lama'), anon.rpc('app_login', { p_login: 'OPERATOR UJI', p_password: 'op1' }));
  check(n('login versi lama mengembalikan profil'), old?.id === ACTORS.operator.id);
  const a = `r_anon_${round}`;
  await allowed(n('anon masih bisa menyimpan data'), anon.from('records').upsert(record(a)));
  await allowed(n('anon masih bisa hapus lunak'), anon.from('records').update({ deleted_at: now() }).eq('id', a));
  check(n('hapus lunak anon tersimpan'), sql(`select deleted_at is not null from records where id='${a}'`) === 't');
  await allowed(n('anon masih bisa menulis audit'), anon.from('audit_logs').upsert(
    { id: `log_anon_${round}`, user_id: 'u1', user_name: 'Lama', user_role: 'USER', action: 'CREATE', details: 'x' }));
  check(n('audit versi lama tidak diubah'), sql(`select user_name from audit_logs where id='log_anon_${round}'`) === 'Lama');

  const me = await allowed(n('app_current_user operator'), operator.rpc('app_current_user'));
  check(n('profil operator sama dengan app_login'), JSON.stringify(me) === JSON.stringify(old), JSON.stringify(me));
  check(n('profil admin'), (await admin.rpc('app_current_user')).data?.role === 'ADMIN');
  const none = await orphan.rpc('app_current_user');
  check(n('akun tanpa profil: null'), !none.error && none.data === null, none.error?.message);
  await denied(n('anon tidak bisa app_current_user'), anon.rpc('app_current_user'));

  const r = `r_op_${round}`;
  await allowed(n('operator menyimpan data'), operator.from('records').upsert(record(r)));
  await denied(n('operator tidak bisa hapus lunak'), operator.from('records').update({ deleted_at: now() }).eq('id', r));
  await allowed(n('operator mengubah isi data'), operator.from('records').update({ values: { no_lp: 'baru' } }).eq('id', r));
  await allowed(n('admin bisa hapus lunak'), admin.from('records').update({ deleted_at: now() }).eq('id', r));
  // Salinan basi di perangkat operator: diabaikan seperti sebelumnya, bukan error.
  await allowed(n('operator menyimpan salinan basi'), operator.from('records').upsert(record(r)));
  check(n('data terhapus tidak hidup lagi'), sql(`select deleted_at is not null from records where id='${r}'`) === 't');

  const forged = { id: `log_op_${round}`, user_id: ACTORS.admin.id, user_name: ACTORS.admin.name, user_role: 'ADMIN', action: 'CREATE', details: 'x' };
  await allowed(n('operator menulis audit'), operator.from('audit_logs').insert(forged));
  check(n('audit memakai identitas asli'),
    sql(`select user_id||'|'||user_name||'|'||user_role from audit_logs where id='log_op_${round}'`) === `${ACTORS.operator.id}|${ACTORS.operator.name}|USER`);
}

async function checkLastAdmin() {
  // Admin yang ada: u_admin1 (bawaan) dan t_admin.
  const demote = (id: string) => sqlAsync(`update public.users set role='USER' where id='${id}'; select pg_sleep(0.5)`);
  const results = await Promise.allSettled([demote('u_admin1'), demote('t_admin')]);
  const admins = sql(`select count(*) from public.users where role='ADMIN'`);
  check('dua admin diturunkan bersamaan: satu tersisa', admins === '1', `${admins} admin, ${results.map((x) => x.status)}`);
  rejects('admin terakhir tidak bisa dihapus', `delete from public.users where role='ADMIN'`, /admin terakhir/i);
  rejects('admin terakhir tidak bisa diturunkan', `update public.users set role='USER'`, /admin terakhir/i);
  sql(`update public.users set role='ADMIN' where id in ('u_admin1','t_admin')`);
  rejects('semua admin sekaligus tidak bisa dihapus', `delete from public.users`, /admin terakhir/i);
}

await ensureStack();
await resetDb('prepared');
await seedActors();
await checkPrepared('1');
runSqlFile('03_auth_prepare.sql');
await reloadRest();
await checkPrepared('2');
await checkLastAdmin();
finish();
