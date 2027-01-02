/**
 * Cek izin database sebagai anon, operator, admin, dan akun tanpa profil.
 * Memakai Supabase lokal; lihat scripts/auth-test-stack.ts.
 *
 * Jalankan: npx tsx scripts/verify-auth-rls.ts prepared|locked|fresh
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { loginToAuthEmail } from '../src/lib/loginEmail';
import {
  ACTORS, clientFor, ensureStack, makeChecker, reloadRest, resetDb, runSqlFile, seedActors, sql, sqlAsync, stack, wipe,
} from './auth-test-stack';

const stage = process.argv[2];
if (!['prepared', 'locked', 'fresh'].includes(stage)) {
  console.error('Pemakaian: verify-auth-rls.ts prepared|locked|fresh');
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

// ---------------------------------------------------------------------------
// Tahap locked
// ---------------------------------------------------------------------------
type Actor = 'anon' | 'orphan' | 'operator' | 'admin';
type Op = 'select' | 'insert' | 'update' | 'delete';

/** Tabel izin dari spesifikasi. Yang tidak disebut harus ditolak. */
const MATRIX: Record<string, { operator: Op[]; admin: Op[]; row: (id: string) => any; change: any }> = {
  records: {
    operator: ['select', 'insert', 'update'], admin: ['select', 'insert', 'update', 'delete'],
    row: record, change: { values: { keterangan: 'diubah' } },
  },
  registers: {
    operator: ['select'], admin: ['select', 'insert', 'update', 'delete'],
    row: (id) => ({ id, code: id, name: id, category: 'Uji' }), change: { name: 'diubah' },
  },
  fields: {
    operator: ['select'], admin: ['select', 'insert', 'update', 'delete'],
    row: (id) => ({ id, register_id: 'B1', field_key: id, field_label: id, field_type: 'text' }), change: { field_label: 'diubah' },
  },
  rekap_configs: {
    operator: ['select'], admin: ['select', 'insert', 'update', 'delete'],
    row: (id) => ({ id, label: id, source_register_id: 'B1', source_field_key: 'no_lp' }), change: { label: 'diubah' },
  },
  import_batches: {
    operator: ['select', 'insert'], admin: ['select', 'insert', 'update'],
    row: (id) => ({ id, register_id: 'B1' }), change: { status: 'UNDONE' },
  },
  audit_logs: {
    operator: ['select', 'insert'], admin: ['select', 'insert'],
    row: (id) => ({ id, user_id: 'u', user_name: 'u', user_role: 'USER', action: 'CREATE', details: 'x' }), change: { details: 'diubah' },
  },
  users: {
    operator: ['select'], admin: ['select'],
    row: (id) => ({ id, name: id, email: id, role: 'USER' }), change: { role: 'ADMIN' },
  },
};

/** True bila perintah benar-benar membaca/mengubah baris. RLS menolak diam-diam dengan nol baris. */
async function works(client: any, table: string, op: Op, id: string): Promise<boolean> {
  const t = client.from(table);
  const res: Result =
    op === 'select' ? await t.select('id').limit(1)
    : op === 'insert' ? await t.insert(MATRIX[table].row(id))
    : op === 'update' ? await t.update(MATRIX[table].change).eq('id', id).select('id')
    : await t.delete().eq('id', id).select('id');
  if (res.error && !/^(42501|PGRST)/.test(res.error.code || '')) throw new Error(`${table} ${op}: ${res.error.message}`);
  return !res.error && (op === 'insert' || res.data.length > 0);
}

/** Baris uji dibuat oleh pemilik database, supaya setiap peran menghadapi baris yang ada. */
function plant(table: string, id: string) {
  const row = MATRIX[table].row(id);
  const columns = Object.keys(row).filter((k) => row[k] !== null);
  const q = (v: any) => `'${(typeof v === 'object' ? JSON.stringify(v) : String(v)).replace(/'/g, "''")}'`;
  sql(`insert into public.${table} (${columns.join(',')}) values (${columns.map((c) => q(row[c])).join(',')})`);
}

async function checkAnonClosed(n: (s: string) => string) {
  const open = (query: string) => sql(query);
  check(n('anon: tidak ada izin tabel, kolom, atau view'), open(`
    select coalesce(string_agg(c.relname, ','), '') from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v','m','p','f')
       and (has_table_privilege('anon', c.oid, 'select,insert,update,delete,truncate,references,trigger')
            or has_any_column_privilege('anon', c.oid, 'select,insert,update,references'))`) === '', 'cek katalog');
  const functions = open(`select coalesce(string_agg(p.proname, ','), '') from pg_proc p
     where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')`);
  check(n('anon: tidak bisa menjalankan satu pun fungsi'), functions === '', functions);
  const policies = open(`select coalesce(string_agg(tablename || '.' || policyname, ','), '') from pg_policies
     where schemaname = 'public' and roles && '{anon,public}'::name[]`);
  check(n('tidak ada policy untuk anon atau public'), policies === '', policies);
}

async function checkLocked(round: string) {
  const n = (name: string) => `${round}: ${name}`;
  const actors = ['anon', 'orphan', 'operator', 'admin'] as const;
  const clients = Object.fromEntries(
    await Promise.all(actors.map(async (a) => [a, await clientFor(a)] as const))
  ) as Record<Actor, Awaited<ReturnType<typeof clientFor>>>;
  const { anon, orphan, operator, admin } = clients;

  await checkAnonClosed(n);

  await Promise.all(Object.keys(MATRIX).map(async (table) => {
    for (const actor of actors) {
      const expected: Op[] = actor === 'operator' || actor === 'admin' ? MATRIX[table][actor] : [];
      const id = `z_${round}_${actor}_${table}`;
      plant(table, id);
      const wrong: string[] = [];
      for (const op of ['select', 'insert', 'update', 'delete'] as Op[]) {
        const ok = await works(clients[actor], table, op, op === 'insert' ? `${id}_baru` : id);
        if (ok !== expected.includes(op)) wrong.push(`${op}=${ok ? 'boleh' : 'ditolak'}`);
      }
      check(n(`${actor} pada ${table}: ${expected.join(', ') || 'tidak ada'}`), wrong.length === 0, wrong.join(' '));
    }
  }));

  // Operator tetap bisa menyimpan dengan upsert, tetapi tidak menghapus.
  const r = `r_lock_${round}`;
  await allowed(n('operator menyimpan lewat upsert'), operator.from('records').upsert(record(r)));
  await denied(n('operator tidak bisa hapus lunak'), operator.from('records').update({ deleted_at: now() }).eq('id', r));
  await denied(n('operator tidak bisa membaca password_hash'), operator.from('users').select('password_hash'));
  await denied(n('admin tidak bisa membaca password_hash'), admin.from('users').select('password_hash'));
  for (const [name, client] of [['anon', anon], ['orphan', orphan], ['operator', operator], ['admin', admin]] as const) {
    await denied(n(`${name} tidak bisa app_set_password`), client.rpc('app_set_password', { p_user_id: 'u_admin1', p_new_password: 'dibajak1' }));
    await denied(n(`${name} tidak bisa app_login`), client.rpc('app_login', { p_login: 'admin1', p_password: 'admin' }));
  }

  // Fungsi baca: operator mendapat data, akun tanpa profil tidak.
  const reads: Array<[string, any, (d: any) => boolean]> = [
    ['app_records_page', { p_register_id: 'B1' }, (d) => d.total > 0],
    ['app_rekap_page', { p_columns: [{ id: 'k', r: 'B1', f: 'no_lp' }] }, (d) => d.total > 0 || d.max_rows > 0],
    ['app_search_records', { p_query: 'LP/' }, (d) => d.total > 0],
    ['app_import_edited_counts', {}, (d) => Object.keys(d).length > 0],
  ];
  sql(`insert into public.records (id, register_id, values, import_batch_id, created_at)
       values ('r_edit_${round}', 'B1', '{"no_lp":"LP/edit/${round}"}', 'b_edit', now() - interval '1 hour')`);
  for (const [fn, args, hasData] of reads) {
    const op = await allowed(n(`operator: ${fn} jalan`), operator.rpc(fn, args));
    check(n(`operator: ${fn} berisi data`), !!op && hasData(op), JSON.stringify(op)?.slice(0, 100));
    const none = await orphan.rpc(fn, args);
    check(n(`akun tanpa profil: ${fn} kosong`), !!none.error || !hasData(none.data), JSON.stringify(none.data)?.slice(0, 100));
  }
  for (const [view, sum] of [['v_database_stats', 'row_count'], ['v_register_stats', 'active_records']] as const) {
    const total = (rows: any[] | null) => (rows || []).reduce((t, x) => t + Number(x[sum]), 0);
    check(n(`operator: ${view} berisi data`), total((await operator.from(view).select('*')).data) > 0);
    check(n(`akun tanpa profil: ${view} kosong`), total((await orphan.from(view).select('*')).data) === 0);
  }

  // Undo impor.
  const batch = `b_undo_${round}`;
  sql(`insert into public.records (id, register_id, values, import_batch_id)
       select '${batch}_' || g, 'B1', jsonb_build_object('no_lp', '${batch}' || g), '${batch}' from generate_series(1,3) g`);
  const undo = (c: typeof admin) => c.from('records').update({ deleted_at: now() }).eq('import_batch_id', batch).is('deleted_at', null).select('id');
  const left = () => sql(`select count(*) from public.records where import_batch_id = '${batch}' and deleted_at is null`);
  await denied(n('operator tidak bisa undo impor'), undo(operator));
  check(n('undo operator tidak mengubah satu baris pun'), left() === '3', left());
  check(n('admin bisa undo impor'), (await undo(admin)).data?.length === 3 && left() === '0', left());
}

async function checkTokenFollowsRole() {
  const [operator, admin] = await Promise.all([clientFor('operator'), clientFor('admin')]);
  const edit = async () => works(admin, 'registers', 'update', 'B1');
  check('sebelum diturunkan: admin bisa mengubah register', await edit());
  sql(`update public.users set role='USER' where id='${ACTORS.admin.id}'`);
  check('admin diturunkan: token lama langsung kehilangan hak', !(await edit()));
  sql(`update public.users set role='ADMIN' where id='${ACTORS.admin.id}'`);
  sql(`delete from public.users where id='${ACTORS.operator.id}'`);
  check('user dihapus: token lama langsung tidak bisa membaca', !(await works(operator, 'records', 'select', '')));
  check('user dihapus: token lama tidak bisa menulis', !(await works(operator, 'records', 'insert', 'r_hantu')));
}

async function checkRealtime() {
  const events: Record<string, any[]> = {};
  const clients = await Promise.all((['anon', 'orphan', 'operator'] as const).map(async (actor) => {
    const client = await clientFor(actor);
    events[actor] = [];
    client.channel(`uji-${actor}`)
      .on('postgres_changes', { event: '*', schema: 'public' }, (p) => void events[actor].push(p))
      .subscribe();
    return client;
  }));
  const seen = (actor: string, table: string) => events[actor].some((e) => e.table === table);
  for (let i = 0; i < 60 && !(seen('operator', 'records') && seen('operator', 'users')); i++) {
    sql(`insert into public.records (id, register_id, values) values ('r_rt_${i}', 'B1', '{}');
         update public.users set password_hash = 'rahasia-${i}', department = 'rt ${i}' where id = 'u_admin1'`);
    await new Promise((r) => setTimeout(r, 400));
  }
  await new Promise((r) => setTimeout(r, 1500));
  check('realtime: operator menerima perubahan data', seen('operator', 'records'), `${events.operator.length} pesan`);
  check('realtime: operator menerima perubahan user', seen('operator', 'users'));
  check('realtime: password_hash tidak pernah dikirim',
    seen('operator', 'users') && !/rahasia-|password_hash"/.test(JSON.stringify(events.operator.map((e) => [e.new, e.old]))));
  check('realtime: anon tidak menerima apa pun', events.anon.length === 0, `${events.anon.length} pesan`);
  check('realtime: akun tanpa profil tidak menerima apa pun', events.orphan.length === 0, `${events.orphan.length} pesan`);
  await Promise.all(clients.map((c) => c.removeAllChannels()));
}

const lock = () => runSqlFile('04_auth_lockdown.sql');
const lockRejects = (name: string, pattern: RegExp) => {
  try {
    lock();
    check(name, false, 'TIDAK ditolak');
  } catch (e) {
    const message = String((e as Error).message);
    check(name, pattern.test(message), message.split('\n').find((l) => l.includes('ERROR')));
  }
};

async function runLocked() {
  await resetDb('prepared');
  lockRejects('penguncian menolak jalan sebelum akun admin dipindah', /admin/i);
  await seedActors();
  sql(`insert into public.users (id, name, email, role) values ('t_ganda', 'x', ' OPERATOR UJI ', 'USER')`);
  lockRejects('penguncian menolak username ganda', /ganda/i);
  sql(`delete from public.users where id = 't_ganda'`);
  const anon = await clientFor('anon');
  check('penguncian yang gagal tidak mengubah apa pun', !(await anon.from('records').select('id')).error);

  sql(`create policy "buatan tangan" on public.records for select using (true);
       create policy "buatan tangan 2" on public.users for select to public using (true)`);
  lock();
  await reloadRest();
  check('policy buatan tangan hilang', sql(`select count(*) from pg_policies where policyname like 'buatan tangan%'`) === '0');
  await checkLocked('1');
  lock();
  await reloadRest();
  await checkLocked('2');

  sql(`create table public.zz_nanti (id int); create function public.zz_nanti_fn() returns int language sql as 'select 1'`);
  await checkAnonClosed((s) => `objek baru: ${s}`);
  check('objek baru: tabel tidak terbuka untuk akun biasa', sql(`select has_table_privilege('authenticated', 'public.zz_nanti', 'select')`) === 'f');
  sql('drop table public.zz_nanti; drop function public.zz_nanti_fn()');

  await checkRealtime();
  await checkTokenFollowsRole();

  // Jalan mundur: aplikasi versi lama hidup lagi, tetapi akun tetap tertutup.
  runSqlFile('90_auth_rollback.sql');
  await reloadRest();
  const old = await allowed('rollback: login versi lama', anon.rpc('app_login', { p_login: 'admin.uji', p_password: 'adminuji' }));
  check('rollback: login mengembalikan profil', old?.role === 'ADMIN');
  for (const table of Object.keys(MATRIX)) await allowed(`rollback: anon membaca ${table}`, anon.from(table).select('id').limit(1));
  await allowed('rollback: anon menyimpan data', anon.from('records').upsert(record('r_rollback')));
  check('rollback: app_records_page berisi data', (await anon.rpc('app_records_page', { p_register_id: 'B1' })).data?.total > 0);
  check('rollback: app_db_status jalan', !(await anon.rpc('app_db_status')).error);
  const admin = await clientFor('admin');
  check('rollback: versi baru tetap bisa menyimpan', await works(admin, 'registers', 'update', 'B1'));
  await denied('rollback: app_set_password tetap tertutup', anon.rpc('app_set_password', { p_user_id: 'u_admin1', p_new_password: 'dibajak1' }));
  await denied('rollback: anon tidak bisa mengubah role', anon.from('users').update({ role: 'ADMIN' }).eq('id', 'u_admin1'));
  await denied('rollback: password_hash tidak bisa dibaca', anon.from('users').select('password_hash'));

  lock();
  await reloadRest();
  await checkAnonClosed((s) => `dikunci lagi: ${s}`);
  check('dikunci lagi: anon tidak bisa membaca data', !(await works(anon, 'records', 'select', '')));
}

// ---------------------------------------------------------------------------
// Instalasi baru: install.sql dan migrasi langsung menghasilkan keadaan terkunci
// ---------------------------------------------------------------------------
async function runFresh() {
  const migrations = readdirSync('supabase/migrations').sort();
  const generated = ['supabase/sql/01_schema.sql', 'supabase/sql/02_seed_catalog.sql', 'supabase/sql/install.sql', 'src/lib/sqlText.ts',
    ...migrations.map((f) => `supabase/migrations/${f}`)];
  const bad = generated.filter((f) => /app_anon_all|crypt\('admin'/.test(readFileSync(f, 'utf8')));
  check('tidak ada akses publik lama atau password bawaan di file SQL', bad.length === 0, bad.join(', '));

  // Database lama yang belum siap: berhenti, dan versi lama tetap bisa masuk.
  await resetDb('old');
  try {
    runSqlFile('install.sql');
    check('install.sql di database lama yang belum dipindah: berhenti', false, 'TIDAK ditolak');
  } catch (e) {
    check('install.sql di database lama yang belum dipindah: berhenti', /Belum ada ADMIN/.test(String((e as Error).message)));
  }
  await reloadRest();
  const anon = await clientFor('anon');
  const old = await anon.rpc('app_login', { p_login: 'admin1', p_password: 'admin' });
  check('versi lama tetap bisa masuk dan membaca', old.data?.role === 'ADMIN' && !(await anon.from('records').select('id')).error, old.error?.message);

  wipe();
  for (const file of migrations) runSqlFile(`../migrations/${file}`);
  await checkAnonClosed((s) => `migrasi berurutan: ${s}`);

  wipe();
  runSqlFile('install.sql');
  await reloadRest();
  await checkAnonClosed((s) => `instalasi baru: ${s}`);
  check('admin awal tanpa password', sql(`select count(*) from public.users where password_hash is not null`) === '0');

  const boot = spawnSync('npx', ['tsx', 'scripts/migrate-auth-users.ts', '--bootstrap-admin', '--apply'], {
    encoding: 'utf8',
    env: { ...process.env, SUPABASE_URL: stack.url, SUPABASE_SERVICE_ROLE_KEY: stack.serviceKey, SEED_ADMIN_PASSWORD: 'admin-pertama' },
  });
  check('membuat login admin pertama', boot.status === 0, boot.stderr?.slice(0, 200));
  const first = await clientFor('anon');
  await first.auth.signInWithPassword({ email: loginToAuthEmail('admin1'), password: 'admin-pertama' });
  check('admin pertama bisa masuk', (await first.rpc('app_current_user')).data?.role === 'ADMIN');
  check('status database: login aktif', (await first.rpc('app_db_status')).data?.auth_rpc === true);

  await seedActors();
  await checkLocked('baru');
  runSqlFile('install.sql');
  await reloadRest();
  await checkLocked('ulang');
  for (const file of ['01_schema.sql', '../migrations/20270101000000_egress_rpc.sql']) {
    runSqlFile(file);
    await checkAnonClosed((s) => `setelah menjalankan ulang ${file}: ${s}`);
  }
  await reloadRest();
  await checkLocked('akhir');
}

await ensureStack();
if (stage === 'fresh') {
  await runFresh();
} else if (stage === 'locked') {
  await runLocked();
} else {
  await resetDb('prepared');
  await seedActors();
  await checkPrepared('1');
  runSqlFile('03_auth_prepare.sql');
  await reloadRest();
  await checkPrepared('2');
  await checkLastAdmin();
}
finish();
