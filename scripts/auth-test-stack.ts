/**
 * Supabase lokal (Docker) untuk skrip verify-auth-*. Tidak pernah menyentuh
 * proyek asli: alamatnya dibaca dari CLI dan ditolak bila bukan localhost.
 *
 * Matikan dengan: npm run auth:stop
 */
import { execFile, execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import ws from 'ws';
import { loginToAuthEmail } from '../src/lib/loginEmail';

export type Stage = 'old' | 'prepared' | 'locked';
export type Actor = 'anon' | 'operator' | 'admin' | 'orphan';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const workdir = resolve(here, 'auth-stack');
/** Commit terakhir sebelum login baru: skema "lama" untuk uji peralihan. */
const OLD_SCHEMA_COMMIT = 'e592a0c';

export const stack = { url: '', dbUrl: '', anonKey: '', serviceKey: '' };

const assertLocal = (url: string) => {
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) {
    throw new Error(`DITOLAK: tes hanya boleh ke localhost, bukan ${new URL(url).hostname}`);
  }
};

const readStatus = (): boolean => {
  try {
    const out = execFileSync('supabase', ['status', '-o', 'env', '--workdir', workdir], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const env = Object.fromEntries(
      [...out.matchAll(/^([A-Z_0-9]+)="?(.*?)"?$/gm)].map((m) => [m[1], m[2]])
    );
    if (!env.API_URL || !env.DB_URL || !env.ANON_KEY || !env.SERVICE_ROLE_KEY) return false;
    Object.assign(stack, {
      url: env.API_URL,
      dbUrl: env.DB_URL,
      anonKey: env.ANON_KEY,
      serviceKey: env.SERVICE_ROLE_KEY,
    });
    return true;
  } catch {
    return false;
  }
};

/** Nyalakan stack bila belum jalan, lalu isi `stack`. */
export async function ensureStack(): Promise<typeof stack> {
  if (!readStatus()) {
    console.log('Menyalakan Supabase lokal…');
    execFileSync(
      'supabase',
      ['start', '--workdir', workdir, '-x',
        'studio,imgproxy,vector,logflare,edge-runtime,storage-api,postgres-meta,mailpit,supavisor'],
      { stdio: ['ignore', 'ignore', 'inherit'] }
    );
    if (!readStatus()) throw new Error('Supabase lokal tidak menyala. Cek Docker, lalu coba lagi.');
  }
  assertLocal(stack.url);
  assertLocal(stack.dbUrl.replace(/^postgres(ql)?:/, 'http:'));
  return stack;
}

/** Tanpa alamat, psql diam-diam memakai Postgres bawaan komputer ini. */
const dbUrl = (): string => {
  if (!stack.dbUrl) throw new Error('Panggil ensureStack() lebih dulu.');
  return stack.dbUrl;
};

const psqlArgs = (query: string) => [dbUrl(), '-v', 'ON_ERROR_STOP=1', '-qAt', '-c', query];

/** Jalankan SQL sebagai pemilik database. Melempar error bila gagal. */
export const sql = (query: string): string =>
  execFileSync('psql', psqlArgs(query), { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

/** Sama dengan `sql`, tetapi tidak menunggu (untuk uji bersamaan). */
export const sqlAsync = async (query: string): Promise<string> =>
  (await promisify(execFile)('psql', psqlArgs(query), { encoding: 'utf8' })).stdout.trim();

/** Jalankan satu skrip SQL utuh, seperti menempelnya di SQL Editor. */
export const runSqlText = (text: string): void => {
  execFileSync('psql', [dbUrl(), '-v', 'ON_ERROR_STOP=1', '-q', '-f', '-'], {
    input: text,
    stdio: ['pipe', 'ignore', 'pipe'],
    env: { ...process.env, PGOPTIONS: '-c client_min_messages=warning' },
  });
};

export const runSqlFile = (name: string): void =>
  runSqlText(readFileSync(resolve(root, 'supabase/sql', name), 'utf8'));

const oldFile = (name: string): string =>
  execFileSync('git', ['show', `${OLD_SCHEMA_COMMIT}:supabase/sql/${name}`], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1 << 26,
  });

/** Tunggu sampai PostgREST memuat ulang skema (ditandai fungsi sekali pakai). */
export async function reloadRest(): Promise<void> {
  const marker = `zz_marker_${Date.now().toString(36)}`;
  sql(`create function public.${marker}() returns int language sql as 'select 1';
       grant execute on function public.${marker}() to service_role;
       notify pgrst, 'reload schema';`);
  const client = serviceClient();
  for (let i = 0; i < 100; i++) {
    const { error } = await client.rpc(marker);
    if (!error) {
      sql(`drop function public.${marker}()`);
      return;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('PostgREST tidak memuat ulang skema.');
}

/** Kosongkan skema public dan seluruh akun; izin bawaan Supabase dipulihkan. */
export function wipe(): void {
  sql(`
    do $$
    declare o record;
    begin
      for o in select c.relname, c.relkind from pg_class c
                where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v') order by c.relkind desc
      loop
        execute format('drop %s if exists public.%I cascade',
                       case o.relkind when 'v' then 'view' else 'table' end, o.relname);
      end loop;
      for o in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace
      loop
        execute format('drop function if exists %s cascade', o.sig);
      end loop;
    end $$;
    delete from auth.users;
    grant usage on schema public to anon, authenticated, service_role;
    alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
    alter default privileges for role postgres grant execute on functions to public;
  `);
}

/** Bangun ulang database sampai tahap peralihan tertentu. */
export async function resetDb(stage: Stage): Promise<void> {
  wipe();
  runSqlText(oldFile('01_schema.sql'));
  runSqlText(oldFile('02_seed_catalog.sql'));
  const steps = { old: [], prepared: ['03_auth_prepare.sql'], locked: ['03_auth_prepare.sql', '04_auth_lockdown.sql'] };
  for (const file of steps[stage]) {
    // Penguncian menolak jalan sebelum ada admin yang sudah dipindah.
    if (file.startsWith('04')) await seedActors();
    runSqlFile(file);
  }
  await reloadRest();
}

const options = { auth: { persistSession: false, autoRefreshToken: false }, realtime: { transport: ws as any } };
export const anonClient = (): SupabaseClient => createClient(stack.url, stack.anonKey, options);
export const serviceClient = (): SupabaseClient => createClient(stack.url, stack.serviceKey, options);

/** Akun uji buatan; hanya ada di database lokal. */
export const ACTORS = {
  operator: { id: 't_operator', name: 'Operator Uji', login: 'Operator Uji', role: 'USER', password: 'op1' },
  admin: { id: 't_admin', name: 'Admin Uji', login: 'admin.uji', role: 'ADMIN', password: 'adminuji' },
  orphan: { id: '', name: '', login: 'orphan', role: '', password: 'orphan-uji' },
} as const;

export const authIds: Partial<Record<Actor, string>> = {};

const quote = (v: string) => `'${v.replace(/'/g, "''")}'`;

export async function seedActors(): Promise<void> {
  const auth = serviceClient().auth.admin;
  for (const [actor, a] of Object.entries(ACTORS) as Array<[keyof typeof ACTORS, (typeof ACTORS)[keyof typeof ACTORS]]>) {
    const hash = sql(`select extensions.crypt(${quote(a.password)}, extensions.gen_salt('bf'))`);
    const { data, error } = await auth.createUser({
      email: loginToAuthEmail(a.login),
      password_hash: hash,
      email_confirm: true,
    });
    if (error) throw error;
    authIds[actor] = data.user.id;
    if (a.id) {
      sql(`insert into public.users (id, name, email, role, password_hash, auth_id)
           values (${[a.id, a.name, a.login, a.role, hash, data.user.id].map(quote).join(',')})`);
    }
  }
}

/** Klien baru yang sudah masuk sebagai pelaku tertentu. */
export async function clientFor(actor: Actor): Promise<SupabaseClient> {
  const client = anonClient();
  if (actor === 'anon') return client;
  const a = ACTORS[actor];
  const { error } = await client.auth.signInWithPassword({
    email: loginToAuthEmail(a.login),
    password: a.password,
  });
  if (error) throw error;
  return client;
}

/** Pencatat hasil yang dipakai semua skrip verify-auth-*. */
export function makeChecker() {
  let failures = 0;
  return {
    check: (name: string, ok: boolean, extra = '') => {
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
      if (!ok) failures++;
    },
    finish: (): never => {
      console.log(failures ? `\n${failures} TES GAGAL` : '\nSEMUA TES LULUS');
      process.exit(failures ? 1 : 0);
    },
  };
}
