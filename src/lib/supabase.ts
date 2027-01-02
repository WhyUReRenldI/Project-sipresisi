import { AuthError, createClient, isAuthRetryableFetchError, SupabaseClient } from '@supabase/supabase-js';
import { RecordItem, AuditLog, User, Register, RegisterField, RekapColumnConfig, ImportBatch } from '../types';
import { loginToAuthEmail } from './loginEmail';
import { SUPABASE_SQL_SCHEMA as schemaSql, SUPABASE_SQL_SEED as seedSql } from './sqlText';

// ---------------------------------------------------------------------------
// Kredensial
// ---------------------------------------------------------------------------
// Shipyard menyuntikkan env saat container BOOT (bukan build), jadi
// VITE_SUPABASE_* tidak ikut ter-bundle. docker-entrypoint.sh menulis
// window.__APP_ENV__; itu sumber utama, env build hanya fallback.
const env = (import.meta as any).env || {};

const runtimeEnv = (): Record<string, string> => {
  if (typeof window !== 'undefined') {
    const w = window as any;
    if (w.__APP_ENV__ && typeof w.__APP_ENV__ === 'object') return w.__APP_ENV__;
  }
  return {};
};

const readEnv = (key: string): string => {
  const rt = runtimeEnv()[key];
  if (typeof rt === 'string' && rt.trim()) return rt.trim();
  const build = (env as any)[key] || (typeof process !== 'undefined' ? process.env?.[key] : '');
  return typeof build === 'string' ? build : '';
};

const cleanUrl = (raw: string): string => {
  if (!raw) return '';
  let url = raw.trim();
  url = url.replace(/\/rest\/v1\/?$/i, '');
  url = url.replace(/\/+$/, '');
  return url;
};

export const getSupabaseUrl = (): string => {
  const envUrl = readEnv('VITE_SUPABASE_URL');
  if (envUrl && envUrl.trim() && !envUrl.includes('YOUR_')) return cleanUrl(envUrl);

  if (typeof localStorage !== 'undefined') {
    const saved = localStorage.getItem('app_supabase_url');
    if (saved && saved.trim()) return cleanUrl(saved);
  }
  return '';
};

export const getSupabaseAnonKey = (): string => {
  const envKey = readEnv('VITE_SUPABASE_ANON_KEY');
  if (envKey && envKey.trim() && !envKey.includes('YOUR_')) return envKey.trim();

  if (typeof localStorage !== 'undefined') {
    const saved = localStorage.getItem('app_supabase_anon_key');
    if (saved && saved.trim()) return saved.trim();
  }
  return '';
};

export const isSupabaseConfigured = (): boolean =>
  getSupabaseUrl().length > 0 && getSupabaseAnonKey().length > 0;

export const getSupabaseProjectRef = (): string => {
  const m = getSupabaseUrl().match(/^https?:\/\/([a-z0-9-]+)\.supabase\./i);
  return m ? m[1] : '';
};

export const saveCustomSupabaseCredentials = (url: string, anonKey: string): void => {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('app_supabase_url', cleanUrl(url));
    localStorage.setItem('app_supabase_anon_key', anonKey.trim());
  }
  supabaseInstance = null;
  supabaseInstanceKey = '';
};

/** Tempat supabase-js menyimpan token sesi di localStorage. */
const AUTH_STORAGE_KEY = 'app_auth_v1';

let supabaseInstance: SupabaseClient | null = null;
let supabaseInstanceKey = '';

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  const url = getSupabaseUrl();
  const key = getSupabaseAnonKey();
  const identity = `${url}::${key}`;
  if (!supabaseInstance || supabaseInstanceKey !== identity) {
    try {
      supabaseInstance = createClient(url, key, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: false,
          storageKey: AUTH_STORAGE_KEY,
        },
      });
      supabaseInstanceKey = identity;
    } catch (e) {
      console.error('Failed to initialize Supabase client:', e);
      return null;
    }
  }
  return supabaseInstance;
}

// ---------------------------------------------------------------------------
// Metadata tabel + deteksi skema
// ---------------------------------------------------------------------------
export const SUPABASE_TABLES = [
  'users',
  'registers',
  'fields',
  'records',
  'audit_logs',
  'rekap_configs',
  'import_batches',
] as const;

export type SupabaseTable = (typeof SUPABASE_TABLES)[number];
export type TableStatus = Record<SupabaseTable, boolean>;

export interface DatabaseHealth {
  configured: boolean;
  reachable: boolean;
  tables: TableStatus;
  missing: SupabaseTable[];
  counts: Record<string, number>;
  authReady: boolean;
  /** Fitur skema yang butuh migrasi SQL tambahan (mundur-kompatibel). */
  features: {
    dedupColumns: boolean;
    importBatches: boolean;
    recordsPage: boolean; egressRpc: boolean;
  };
  error?: string;
  checkedAt: string;
}

const emptyStatus = (): TableStatus => ({
  users: false,
  registers: false,
  fields: false,
  records: false,
  audit_logs: false,
  rekap_configs: false,
  import_batches: false,
});

let dedupColumnsSupported = false;
let importBatchesSupported = false;
let recordsPageSupported = false;
let egressRpcSupported = false;

export function getSchemaFeatures(): {
  dedupColumns: boolean;
  importBatches: boolean;
  recordsPage: boolean;
  /** RPC rekap, pencarian global, dan hitungan impor di server. */
  egressRpc: boolean;
} {
  return {
    dedupColumns: dedupColumnsSupported,
    importBatches: importBatchesSupported,
    recordsPage: recordsPageSupported,
    egressRpc: egressRpcSupported,
  };
}

const errorText = (err: any): string =>
  String(err?.message || err?.details || err?.hint || err || 'Unknown error');

export const isMissingTableError = (err: any): boolean => {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || err.details || '');
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    /could not find the table|does not exist|relation .* does not exist/i.test(msg)
  );
};

const sleepMs = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Error sementara (timeout DB / jaringan) yang layak dicoba ulang. */
const isTransientError = (err: any): boolean => {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || err.details || err || '').toLowerCase();
  return (
    code === '57014' ||
    code === 'PGRST003' ||
    msg.includes('statement timeout') ||
    msg.includes('timeout') ||
    msg.includes('failed to fetch') ||
    msg.includes('network')
  );
};

/**
 * Jalankan satu halaman query dengan retry + pengecilan limit bila database
 * lambat (statement timeout). Supabase sesekali membatalkan query berat;
 * tanpa retry, aplikasi mengira register kosong / data hilang.
 */
async function fetchWithRetry<T extends { error: any }>(
  run: (limit: number) => Promise<T>,
  initialLimit = 1000
): Promise<T> {
  let limit = Math.max(50, initialLimit);
  let last: T | null = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    last = await run(limit);
    if (!last.error) return last;
    if (!isTransientError(last.error)) return last;
    limit = Math.max(100, Math.floor(limit / 2));
    await sleepMs(400 * (attempt + 1));
  }
  return last as T;
}

export const isMissingFunctionError = (err: any): boolean => {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || err.details || '');
  return (
    code === 'PGRST202' ||
    code === '42883' ||
    /could not find the function|function .* does not exist/i.test(msg)
  );
};

/** Cek kesiapan database: satu RPC `app_db_status()` bila sudah terpasang. */
export async function checkDatabaseHealth(): Promise<DatabaseHealth> {
  const client = getSupabaseClient();
  const base: DatabaseHealth = {
    configured: !!client,
    reachable: false,
    tables: emptyStatus(),
    missing: [...SUPABASE_TABLES],
    counts: {},
    authReady: false,
    features: { dedupColumns: false, importBatches: false, recordsPage: false, egressRpc: false },
    checkedAt: new Date().toISOString(),
  };
  if (!client) return { ...base, error: 'Kredensial Supabase belum diatur.' };

  try {
    const { data, error } = await client.rpc('app_db_status');
    if (!error && data && typeof data === 'object') {
      const tables = { ...emptyStatus() };
      SUPABASE_TABLES.forEach((t) => {
        tables[t] = Boolean((data as any)[t]);
      });
      const features = {
        dedupColumns: Boolean((data as any).dedup_columns),
        importBatches: Boolean((data as any).import_batches),
        recordsPage: Boolean((data as any).records_page_rpc),
        egressRpc: Boolean((data as any).egress_rpc),
      };
      dedupColumnsSupported = features.dedupColumns;
      importBatchesSupported = features.importBatches;
      recordsPageSupported = features.recordsPage;
      egressRpcSupported = features.egressRpc;
      const health: DatabaseHealth = {
        ...base,
        reachable: true,
        tables,
        missing: SUPABASE_TABLES.filter((t) => !tables[t]),
        authReady: Boolean((data as any).auth_rpc),
        features,
      };
      if (health.missing.length === 0) health.counts = (await fetchTableCounts()) || {};
      return health;
    }
  } catch {
    /* RPC belum ada — lanjut fallback */
  }

  const tables = { ...emptyStatus() };
  let reachable = false;
  let lastError = '';
  for (const table of SUPABASE_TABLES) {
    // HEAD bisa mengembalikan 204 tanpa error untuk tabel yang tidak ada,
    // jadi pakai GET + Range 0-0 agar error PGRST205 benar-benar terlihat.
    const { error } = await client
      .from(table)
      .select('id', { count: 'exact' })
      .range(0, 0);
    if (!error) {
      tables[table] = true;
      reachable = true;
    } else if (!isMissingTableError(error)) {
      reachable = true;
      lastError = errorText(error);
    }
  }

  const probeDedup = await client.from('records').select('dedup_key').range(0, 0);
  // RPC app_records_page (pagination server-side) belum ada di skema lama:
  // probe ringan, kalau gagal aplikasi memakai fallback memuat per register.
  const probePage = await client.rpc('app_records_page', {
    p_register_id: '__probe__',
    p_limit: 1,
  });
  const features = {
    dedupColumns: !probeDedup.error,
    importBatches: tables.import_batches,
    recordsPage: !probePage.error,
    // Hanya dilaporkan oleh app_db_status() versi baru.
    egressRpc: false,
  };
  dedupColumnsSupported = features.dedupColumns;
  importBatchesSupported = features.importBatches;
  recordsPageSupported = features.recordsPage;
  egressRpcSupported = features.egressRpc;

  const health: DatabaseHealth = {
    ...base,
    reachable,
    tables,
    missing: SUPABASE_TABLES.filter((t) => !tables[t]),
    features,
    error: lastError || undefined,
  };
  if (health.missing.length === 0) health.counts = (await fetchTableCounts()) || {};
  return health;
}

/** Jumlah baris per tabel (view v_database_stats, fallback head-count). */
export async function fetchTableCounts(): Promise<Record<string, number> | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client.from('v_database_stats').select('table_name,row_count');
    if (!error && data && data.length) {
      const out: Record<string, number> = {};
      data.forEach((row: any) => {
        out[row.table_name] = Number(row.row_count) || 0;
      });
      return out;
    }
  } catch {
    /* view belum ada */
  }

  const out: Record<string, number> = {};
  for (const table of SUPABASE_TABLES) {
    const { count, error } = await client
      .from(table)
      .select('id', { count: 'exact' })
      .range(0, 0);
    if (!error) out[table] = count ?? 0;
  }
  return Object.keys(out).length ? out : null;
}

// ---------------------------------------------------------------------------
// SQL untuk SQL Editor Supabase
// ---------------------------------------------------------------------------
export const SUPABASE_SQL_SCHEMA = schemaSql;
export const SUPABASE_SQL_SEED = seedSql;
export const SUPABASE_SQL_ALL = `${schemaSql}\n\n${seedSql}`;

// ---------------------------------------------------------------------------
// Autentikasi
// ---------------------------------------------------------------------------
export interface AuthResult {
  ok: boolean;
  user?: User;
  error?: string;
  needsMigration?: boolean;
}

const MAINTENANCE = 'Sistem sedang dalam pemeliharaan. Silakan hubungi administrator unit.';
const NO_CONNECTION = 'Tidak dapat terhubung ke server. Periksa koneksi lalu coba lagi.';
const WRONG_LOGIN = 'Username atau password salah.';

/** Profil (public.users) milik akun yang sedang masuk; null bila tidak terdaftar. */
async function fetchOwnProfile(client: SupabaseClient): Promise<{ user: User | null; error: any }> {
  const { data, error } = await client.rpc('app_current_user');
  if (error || !data) return { user: null, error };
  const u = data as any;
  return {
    error: null,
    user: {
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      nrp: u.nrp || undefined,
      department: u.department || undefined,
      avatar: u.avatar || undefined,
    },
  };
}

/** Masuk lewat Supabase Auth. Gagal di langkah mana pun = tidak ada sesi tersisa. */
export async function signIn(login: string, password: string): Promise<AuthResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: 'Database Supabase belum terhubung.' };

  let email: string;
  try {
    email = loginToAuthEmail(login);
  } catch {
    return { ok: false, error: WRONG_LOGIN };
  }

  const { error }: { error: AuthError | null } = await client.auth.signInWithPassword({ email, password });
  if (error) {
    const { code, status } = error;
    if (isAuthRetryableFetchError(error)) return { ok: false, error: NO_CONNECTION };
    if (code === 'invalid_credentials') return { ok: false, error: WRONG_LOGIN };
    if (status === 429) {
      return { ok: false, error: 'Terlalu banyak percobaan masuk. Tunggu beberapa menit lalu coba lagi.' };
    }
    console.warn('Supabase sign in:', errorText(error));
    return { ok: false, error: 'Login gagal. Silakan coba lagi atau hubungi administrator unit.' };
  }

  const profile = await fetchOwnProfile(client);
  if (profile.user) return { ok: true, user: profile.user };
  await signOut();
  if (!profile.error) return { ok: false, error: 'Akun tidak terdaftar. Hubungi administrator.' };
  if (isMissingFunctionError(profile.error)) return { ok: false, needsMigration: true, error: MAINTENANCE };
  return { ok: false, error: NO_CONNECTION };
}

export type RestoreResult = { status: 'ok'; user: User } | { status: 'none' } | { status: 'offline' };

/** Periksa sesi yang tersimpan. 'offline' = belum bisa dipastikan, jangan dibuang. */
export async function restoreUser(): Promise<RestoreResult> {
  const client = getSupabaseClient();
  if (!client) return { status: 'none' };
  const { data, error } = await client.auth.getSession();
  if (error && isAuthRetryableFetchError(error)) return { status: 'offline' };
  if (!data.session) return { status: 'none' };
  const profile = await fetchOwnProfile(client);
  if (profile.user) return { status: 'ok', user: profile.user };
  // PGRST30x = token ditolak database; selain itu dianggap gangguan sementara.
  if (profile.error && !/^PGRST30/.test(String(profile.error.code))) return { status: 'offline' };
  return { status: 'none' };
}

/** Akhiri sesi di browser ini saja; perangkat lain tidak terpengaruh. */
export async function signOut(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  const { error } = await client.auth.signOut({ scope: 'local' });
  // Tanpa jaringan supabase-js bisa menyisakan token; jangan ditinggal di
  // komputer yang dipakai bersama.
  if (error && typeof localStorage !== 'undefined') localStorage.removeItem(AUTH_STORAGE_KEY);
}

/**
 * Panggil `callback` saat sesi dicabut (password direset, akun dihapus).
 * Ditunda karena memanggil Supabase di dalam onAuthStateChange bisa deadlock.
 */
export function onSignedOut(callback: () => void): void {
  getSupabaseClient()?.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') setTimeout(callback, 0);
  });
}

/** Apakah layanan login bisa dihubungi (untuk status di layar login). */
export async function isLoginServiceReachable(): Promise<boolean> {
  try {
    const res = await fetch(`${getSupabaseUrl()}/auth/v1/health`, { headers: { apikey: getSupabaseAnonKey() } });
    return res.ok;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
/** Hanya kolom aman — password/hash tidak pernah dibaca klien. */
export async function fetchUsersFromSupabase(): Promise<User[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const base = 'id,name,email,role,nrp,department';
  let result: any = await client
    .from('users')
    .select(`${base},avatar`)
    .order('name', { ascending: true });

  // Database lama belum punya kolom avatar (SQL belum dijalankan).
  if (result.error && /avatar/i.test(String(result.error.message || ''))) {
    result = await client.from('users').select(base).order('name', { ascending: true });
  }

  const { data, error } = result;
  if (error || !data) {
    console.warn('Supabase fetch users:', errorText(error));
    return null;
  }
  return data.map((item: any) => ({
    id: item.id,
    name: item.name,
    email: item.email,
    role: item.role,
    nrp: item.nrp || undefined,
    department: item.department || undefined,
    avatar: item.avatar || undefined,
  }));
}

export interface UserResult {
  ok: boolean;
  user?: User;
  error?: string;
}

/** Perubahan akun hanya lewat server; browser tidak punya izin menulis users. */
async function callUserApi(method: string, path: string, body?: unknown): Promise<UserResult> {
  const client = getSupabaseClient();
  const session = (await client?.auth.getSession())?.data.session;
  if (!session) return { ok: false, error: 'Silakan masuk kembali.' };
  try {
    const origin = typeof location === 'undefined' ? '' : location.origin;
    const res = await fetch(`${origin}/api/admin/users${path}`, {
      method,
      headers: { authorization: `Bearer ${session.access_token}`, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) return { ok: false, error: data?.error || 'Server gagal memproses permintaan.' };
    return { ok: true, user: data.user };
  } catch {
    return { ok: false, error: NO_CONNECTION };
  }
}

export const createUser = (user: Partial<User>): Promise<UserResult> => callUserApi('POST', '', user);
export const updateUser = (id: string, changes: Partial<User>): Promise<UserResult> =>
  callUserApi('PATCH', `/${encodeURIComponent(id)}`, changes);
export const deleteUser = (id: string): Promise<UserResult> =>
  callUserApi('DELETE', `/${encodeURIComponent(id)}`);

// ---------------------------------------------------------------------------
// Registers
// ---------------------------------------------------------------------------
export async function fetchRegistersFromSupabase(): Promise<Register[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client
    .from('registers')
    .select('*')
    .order('display_order', { ascending: true });
  if (error || !data) {
    console.warn('Supabase fetch registers:', errorText(error));
    return null;
  }
  return data.map((item: any) => ({
    id: item.id,
    code: item.code,
    name: item.name,
    category: item.category,
    description: item.description || undefined,
    displayOrder: item.display_order ?? 0,
    isActive: item.is_active ?? true,
  }));
}

export async function upsertRegistersToSupabase(registers: Register[]): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || registers.length === 0) return false;
  const { error } = await client.from('registers').upsert(
    registers.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      category: r.category,
      description: r.description ?? null,
      display_order: r.displayOrder,
      is_active: r.isActive,
    })),
    { onConflict: 'id' }
  );
  if (error) console.warn('Supabase upsert registers:', errorText(error));
  return !error;
}

/** Hapus register beserta kolom-kolomnya (tidak menyisakan baris yatim). */
export async function deleteRegisterFromSupabase(registerId: string): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  const { error } = await client.from('registers').delete().eq('id', registerId);
  if (error) {
    console.warn('Supabase delete register:', errorText(error));
    return false;
  }
  const { error: fieldError } = await client
    .from('fields')
    .delete()
    .eq('register_id', registerId);
  if (fieldError) console.warn('Supabase delete register fields:', errorText(fieldError));
  return true;
}

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------
export async function fetchFieldsFromSupabase(): Promise<RegisterField[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client
    .from('fields')
    .select('*')
    .order('display_order', { ascending: true });
  if (error || !data) {
    console.warn('Supabase fetch fields:', errorText(error));
    return null;
  }
  return data.map((item: any) => ({
    id: item.id,
    registerId: item.register_id,
    parentFieldId: item.parent_field_id || undefined,
    groupHeader: item.group_header || undefined,
    fieldKey: item.field_key,
    fieldLabel: item.field_label,
    fieldType: item.field_type,
    options: Array.isArray(item.options) ? item.options : undefined,
    displayOrder: item.display_order ?? 0,
    isRequired: item.is_required ?? false,
    isSearchable: item.is_searchable ?? true,
    isRekapSource: item.is_rekap_source ?? true,
    isActive: item.is_active ?? true,
  }));
}

export async function upsertFieldsToSupabase(fields: RegisterField[]): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || fields.length === 0) return false;
  const { error } = await client.from('fields').upsert(
    fields.map((f) => ({
      id: f.id,
      register_id: f.registerId,
      parent_field_id: f.parentFieldId ?? null,
      group_header: f.groupHeader ? f.groupHeader.trim() : null,
      field_key: f.fieldKey,
      field_label: f.fieldLabel,
      field_type: f.fieldType,
      options: f.options && f.options.length ? f.options : null,
      display_order: f.displayOrder,
      is_required: f.isRequired,
      is_searchable: f.isSearchable,
      is_rekap_source: f.isRekapSource,
      is_active: f.isActive,
    })),
    { onConflict: 'id' }
  );
  if (error) console.warn('Supabase upsert fields:', errorText(error));
  return !error;
}

export async function deleteFieldFromSupabase(fieldId: string): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;
  const { error } = await client.from('fields').delete().eq('id', fieldId);
  if (error) console.warn('Supabase delete field:', errorText(error));
  return !error;
}

// ---------------------------------------------------------------------------
// Rekap configs
// ---------------------------------------------------------------------------
export async function fetchRekapConfigsFromSupabase(): Promise<RekapColumnConfig[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client
    .from('rekap_configs')
    .select('*')
    .order('display_order', { ascending: true });
  if (error || !data) {
    if (!isMissingTableError(error))
      console.warn('Supabase fetch rekap_configs:', errorText(error));
    return null;
  }
  return data.map((item: any) => ({
    id: item.id,
    label: item.label,
    sourceRegisterId: item.source_register_id,
    sourceFieldKey: item.source_field_key,
    displayOrder: item.display_order ?? 0,
    isActive: item.is_active ?? true,
  }));
}

export async function upsertRekapConfigsToSupabase(
  configs: RekapColumnConfig[]
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || configs.length === 0) return false;
  const { error } = await client.from('rekap_configs').upsert(
    configs.map((c) => ({
      id: c.id,
      label: c.label,
      source_register_id: c.sourceRegisterId,
      source_field_key: c.sourceFieldKey,
      display_order: c.displayOrder,
      is_active: c.isActive,
    })),
    { onConflict: 'id' }
  );
  if (error) {
    if (!isMissingTableError(error))
      console.warn('Supabase upsert rekap_configs:', errorText(error));
    return false;
  }
  return true;
}

export async function deleteRekapConfigFromSupabase(configId: string): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;
  const { error } = await client.from('rekap_configs').delete().eq('id', configId);
  return !error;
}

// ---------------------------------------------------------------------------
// Records
// ---------------------------------------------------------------------------
// select('*') agar tetap jalan sebelum/sesudah kolom baru (dedup_key,
// import_batch_id) ditambahkan lewat migrasi SQL.
const RECORD_COLUMNS = '*';

const recordToRow = (record: RecordItem) => {
  const row: Record<string, any> = {
    id: record.id,
    register_id: record.registerId,
    values: record.values ?? {},
    created_by: record.createdBy ?? null,
    created_at: record.createdAt || new Date().toISOString(),
    updated_by: record.updatedBy ?? null,
    // updated_at TIDAK dikirim: database memakai jam server (DEFAULT now() saat
    // insert, trigger saat update). Ini menjaga polling "berubah sejak kapan"
    // tetap benar walau jam perangkat pengguna tidak akurat.
    deleted_at: record.deletedAt || null,
    ref_register_code: record.refRegisterCode ?? null,
    ref_record_id: record.refRecordId ?? null,
    ref_key_value: record.refKeyValue ?? null,
  };
  if (dedupColumnsSupported) {
    row.dedup_key = record.dedupKey ?? null;
    row.import_batch_id = record.importBatchId ?? null;
  }
  return row;
};

export async function upsertRecordToSupabase(record: RecordItem): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;
  const { error } = await client.from('records').upsert(recordToRow(record), { onConflict: 'id' });
  if (error) console.warn('Supabase upsert record:', errorText(error));
  return !error;
}

export async function upsertRecordsToSupabase(
  records: RecordItem[],
  onProgress?: (done: number, total: number) => void
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || records.length === 0) return false;
  // Batch 200 baris per request agar impor ribuan baris tidak membanjiri API
  // (1 request/baris membuat browser mengantre ribuan fetch dan gagal di tengah).
  const chunkSize = 200;
  for (let i = 0; i < records.length; i += chunkSize) {
    const batch = records.slice(i, i + chunkSize).map(recordToRow);
    let lastError: any = null;
    let ok = false;
    for (let attempt = 0; attempt < 3 && !ok; attempt++) {
      const { error } = await client.from('records').upsert(batch, { onConflict: 'id' });
      if (!error) {
        ok = true;
      } else {
        lastError = error;
        if (attempt < 2) await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
      }
    }
    if (!ok) {
      console.warn('Supabase bulk upsert records:', errorText(lastError));
      return false;
    }
    if (onProgress) onProgress(Math.min(i + chunkSize, records.length), records.length);
  }
  return true;
}

export async function deleteRecordFromSupabase(recordId: string): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;
  const { error } = await client.from('records').delete().eq('id', recordId);
  if (error) console.warn('Supabase delete record:', errorText(error));
  return !error;
}

// ---------------------------------------------------------------------------
// Import batches (riwayat impor massal -> undo)
// ---------------------------------------------------------------------------
const mapImportBatch = (item: any): ImportBatch => ({
  id: item.id,
  registerId: item.register_id,
  registerCode: item.register_code || undefined,
  fileName: item.file_name || undefined,
  rowCount: Number(item.row_count) || 0,
  skippedCount: Number(item.skipped_count) || 0,
  importedBy: item.imported_by || undefined,
  importedById: item.imported_by_id || undefined,
  createdAt: item.created_at,
  status: item.status || 'ACTIVE',
  undoneBy: item.undone_by || undefined,
  undoneAt: item.undone_at || null,
});

export async function fetchImportBatchesFromSupabase(limit = 100): Promise<ImportBatch[] | null> {
  if (!importBatchesSupported) return null;
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client
    .from('import_batches')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) {
    if (!isMissingTableError(error)) console.warn('Supabase fetch import_batches:', errorText(error));
    return null;
  }
  return (data || []).map(mapImportBatch);
}

export async function insertImportBatchToSupabase(batch: ImportBatch): Promise<boolean> {
  if (!importBatchesSupported) return false;
  const client = getSupabaseClient();
  if (!client) return false;
  const { error } = await client.from('import_batches').insert({
    id: batch.id,
    register_id: batch.registerId,
    register_code: batch.registerCode ?? null,
    file_name: batch.fileName ?? null,
    row_count: batch.rowCount,
    skipped_count: batch.skippedCount,
    imported_by: batch.importedBy ?? null,
    imported_by_id: batch.importedById ?? null,
    created_at: batch.createdAt,
    status: batch.status || 'ACTIVE',
    undone_by: batch.undoneBy ?? null,
    undone_at: batch.undoneAt ?? null,
  });
  if (error) console.warn('Supabase insert import_batch:', errorText(error));
  return !error;
}

export async function markImportBatchUndoneInSupabase(
  batchId: string,
  undoneBy: string
): Promise<boolean> {
  if (!importBatchesSupported) return false;
  const client = getSupabaseClient();
  if (!client) return false;
  const { error } = await client
    .from('import_batches')
    .update({ status: 'UNDONE', undone_by: undoneBy, undone_at: new Date().toISOString() })
    .eq('id', batchId);
  if (error) console.warn('Supabase undo import_batch:', errorText(error));
  return !error;
}

const mapRecord = (item: any): RecordItem => ({
  id: item.id,
  registerId: item.register_id,
  values: item.values || {},
  createdBy: item.created_by || '',
  createdAt: item.created_at,
  updatedBy: item.updated_by || '',
  updatedAt: item.updated_at,
  deletedAt: item.deleted_at || undefined,
  refRegisterCode: item.ref_register_code || undefined,
  refRecordId: item.ref_record_id || undefined,
  refKeyValue: item.ref_key_value || undefined,
  dedupKey: item.dedup_key || null,
  importBatchId: item.import_batch_id || null,
  _synced: true,
});

export const mapRecordRow = mapRecord;

/** Baris cermin lama (register_id = _sys_*) bukan data register. */
const isUserRecordRow = (row: any): boolean =>
  !String(row?.register_id || '').startsWith('_sys_');

/**
 * Ambil satu halaman records untuk satu register langsung di database
 * (RPC app_records_page): filter, urut, potong, dan hitung total di Postgres
 * sehingga browser tidak perlu menarik seluruh baris register.
 */
export interface RecordsPageQueryParams {
  registerId: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  sort?: 'seq_asc' | 'seq_desc' | 'date_desc' | 'date_asc';
  limit: number;
  offset: number;
}

export async function fetchRecordsPageFromSupabase(
  params: RecordsPageQueryParams
): Promise<{ rows: RecordItem[]; total: number } | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    // Coba ulang dulu saat timeout: fallback-nya mengunduh satu register penuh.
    const { data, error } = await fetchWithRetry(
      async () =>
        (await client.rpc('app_records_page', {
          p_register_id: params.registerId,
          p_search: params.search?.trim() || null,
          p_date_from: params.dateFrom || null,
          p_date_to: params.dateTo || null,
          p_sort: params.sort || 'seq_asc',
          p_limit: params.limit,
          p_offset: params.offset,
        })) as any
    );
    if (error) {
      if (isMissingFunctionError(error)) recordsPageSupported = false;
      else console.warn('Supabase records page:', errorText(error));
      return null;
    }
    const payload = data as any;
    if (!payload || typeof payload !== 'object') return null;
    const rows = Array.isArray(payload.rows) ? payload.rows.map(mapRecord) : [];
    return { rows, total: Number(payload.total) || 0 };
  } catch (err) {
    console.warn('Failed to fetch records page from Supabase:', err);
    return null;
  }
}

/** Semua record aktif milik satu register (dipakai saat register dibuka/diedit). */
export async function fetchRecordsByRegisterFromSupabase(
  registerId: string
): Promise<RecordItem[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const pageSize = 1000;
  const rows: any[] = [];
  let lastId: string | null = null;
  try {
    // Keyset pagination (id > lastId) memakai primary key, menghindari OFFSET
    // dalam dan sorting besar yang bisa kena statement timeout di DB lambat.
    for (;;) {
      let usedLimit = pageSize;
      const { data, error } = await fetchWithRetry(async (limit) => {
        usedLimit = limit;
        let query = client
          .from('records')
          .select(RECORD_COLUMNS)
          .eq('register_id', registerId)
          .is('deleted_at', null)
          .order('id', { ascending: true })
          .limit(limit);
        if (lastId) query = query.gt('id', lastId);
        return (await query) as any;
      }, pageSize);
      if (error) {
        console.warn('Supabase fetch records by register:', errorText(error));
        return rows.length ? rows.map(mapRecord) : null;
      }
      if (!data || data.length === 0) break;
      rows.push(...data.filter(isUserRecordRow));
      if (data.length < usedLimit) break;
      lastId = String((data[data.length - 1] as any).id);
    }
  } catch (err) {
    console.error('Failed to fetch register records from Supabase:', err);
    return null;
  }
  return rows.map(mapRecord);
}

/**
 * Kolom minimum per record untuk nomor urut dan deteksi duplikat. Jauh lebih
 * kecil daripada menarik seluruh `values`.
 */
export async function fetchRegisterIndexFromSupabase(
  registerId: string,
  identityKey: string | null
): Promise<RecordItem[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const columns = ['id', 'seq:values->_sequence_number', 'no_urut:values->no_urut'];
  const safeKey = !identityKey || /^[A-Za-z0-9_]+$/.test(identityKey);
  if (!safeKey) columns.push('values');
  else if (identityKey) columns.push(`identity:values->${identityKey}`);

  const out: RecordItem[] = [];
  let lastId: string | null = null;
  for (;;) {
    let usedLimit = 1000;
    const { data, error } = await fetchWithRetry(async (limit) => {
      usedLimit = limit;
      let query = client
        .from('records')
        .select(columns.join(','))
        .eq('register_id', registerId)
        .is('deleted_at', null)
        .order('id', { ascending: true })
        .limit(limit);
      if (lastId) query = query.gt('id', lastId);
      return (await query) as any;
    });
    // Indeks separuh jalan berbahaya (nomor ganda), jadi gagal = null.
    if (error || !data) {
      console.warn('Supabase fetch register index:', errorText(error));
      return null;
    }
    data.forEach((row: any) => {
      const values: Record<string, any> = row.values || {};
      if (!row.values) {
        if (row.seq !== null) values._sequence_number = row.seq;
        if (row.no_urut !== null) values.no_urut = row.no_urut;
        if (identityKey && row.identity !== null) values[identityKey] = row.identity;
      }
      out.push({ id: row.id, registerId, values, createdBy: '', createdAt: '', updatedBy: '', updatedAt: '' });
    });
    if (data.length < usedLimit) return out;
    lastId = String(data[data.length - 1].id);
  }
}

export interface RekapPageParams {
  columns: RekapColumnConfig[];
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  sort?: string;
  limit: number;
  offset: number;
}

const rpcOrThrow = async (fn: string, args: Record<string, any>): Promise<any> => {
  const client = getSupabaseClient();
  if (!client) throw new Error('Database belum terhubung.');
  const { data, error } = await fetchWithRetry(async () => (await client.rpc(fn, args)) as any);
  if (error) {
    if (isMissingFunctionError(error)) egressRpcSupported = false;
    throw new Error(errorText(error));
  }
  return data;
};

/** Satu halaman matriks rekap, dihitung di database. */
export async function fetchRekapPageFromSupabase(
  p: RekapPageParams
): Promise<{ rows: Array<Record<string, string>>; total: number; maxRows: number }> {
  const data = await rpcOrThrow('app_rekap_page', {
    p_columns: p.columns.map((c) => ({ id: c.id, r: c.sourceRegisterId, f: c.sourceFieldKey })),
    p_search: p.search || null,
    p_date_from: p.dateFrom || null,
    p_date_to: p.dateTo || null,
    p_sort: p.sort || 'default',
    p_limit: p.limit,
    p_offset: p.offset,
  });
  return { rows: data?.rows || [], total: Number(data?.total) || 0, maxRows: Number(data?.max_rows) || 0 };
}

export interface SearchHit {
  id: string;
  register_id: string;
  field_key: string;
  value: string;
}

/** Pencarian lintas register di database. */
export async function searchRecordsInSupabase(
  query: string,
  limit: number
): Promise<{ hits: SearchHit[]; records: Record<string, Record<string, any>>; total: number }> {
  const data = await rpcOrThrow('app_search_records', { p_query: query, p_limit: limit });
  return { hits: data?.hits || [], records: data?.records || {}, total: Number(data?.total) || 0 };
}

/** Jumlah data yang sudah diedit per batch impor. */
export async function fetchImportEditedCounts(): Promise<Record<string, number>> {
  return (await rpcOrThrow('app_import_edited_counts', {})) || {};
}

/** Jumlah data satu batch yang diubah setelah `sinceIso` (tanpa mengunduh baris). */
export async function countEditedInBatch(batchId: string, sinceIso: string): Promise<number | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { count, error } = await client
    .from('records')
    .select('id', { count: 'exact' })
    .eq('import_batch_id', batchId)
    .is('deleted_at', null)
    .gt('updated_at', sinceIso)
    .limit(1);
  return error ? null : count ?? 0;
}

/** Soft-delete seluruh data aktif satu batch langsung di database. */
export async function softDeleteBatchInSupabase(batchId: string, userName: string): Promise<number | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { count, error } = await client
    .from('records')
    .update({ deleted_at: new Date().toISOString(), updated_by: userName }, { count: 'exact' })
    .eq('import_batch_id', batchId)
    .is('deleted_at', null);
  if (error) {
    console.warn('Supabase undo batch:', errorText(error));
    return null;
  }
  return count ?? 0;
}

/** Jumlah record aktif per register (view v_register_stats, satu request ringan). */
export async function fetchRegisterCountsFromSupabase(): Promise<Record<string, number> | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data, error } = await fetchWithRetry(
      async () => (await client.from('v_register_stats').select('code,active_records')) as any,
      1000
    );
    if (error || !data || data.length === 0) return null;
    const out: Record<string, number> = {};
    data.forEach((row: any) => {
      out[row.code] = Number(row.active_records) || 0;
    });
    return out;
  } catch {
    return null;
  }
}

/**
 * Ambil SEMUA record dengan pagination. PostgREST membatasi 1000 baris per
 * request; tanpa loop ini data di atas 1000 baris hilang diam-diam.
 */
export async function fetchRecordsFromSupabase(): Promise<RecordItem[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const pageSize = 1000;
  const rows: any[] = [];
  let lastId: string | null = null;
  try {
    // Keyset pagination berbasis primary key: tiap halaman hanya scan rentang
    // id kecil, tanpa OFFSET/sort yang berat di database yang lambat.
    for (;;) {
      let usedLimit = pageSize;
      const { data, error } = await fetchWithRetry(async (limit) => {
        usedLimit = limit;
        let query = client
          .from('records')
          .select(RECORD_COLUMNS)
          .order('id', { ascending: true })
          .limit(limit);
        if (lastId) query = query.gt('id', lastId);
        return (await query) as any;
      }, pageSize);
      if (error) {
        console.warn('Supabase fetch records:', errorText(error));
        return rows.length ? rows.map(mapRecord) : null;
      }
      if (!data || data.length === 0) break;
      rows.push(...data.filter(isUserRecordRow));
      if (data.length < usedLimit) break;
      lastId = String((data[data.length - 1] as any).id);
    }
  } catch (err) {
    console.error('Failed to fetch records from Supabase:', err);
    return null;
  }
  return rows.map(mapRecord);
}

// ---------------------------------------------------------------------------
// Audit logs
// ---------------------------------------------------------------------------
export const mapAuditLog = (item: any): AuditLog => ({
  id: item.id,
  userId: item.user_id,
  userName: item.user_name,
  userRole: item.user_role,
  action: item.action,
  registerCode: item.register_code || '',
  recordId: item.record_id || undefined,
  details: item.details,
  timestamp: item.timestamp,
});

export async function fetchAuditLogsFromSupabase(limit = 500): Promise<AuditLog[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data, error } = await client
    .from('audit_logs')
    .select('*')
    .order('timestamp', { ascending: false })
    .limit(limit);
  if (error || !data) {
    console.warn('Supabase fetch audit_logs:', errorText(error));
    return null;
  }
  return data.map(mapAuditLog);
}

/** Hanya menambah: audit log tidak pernah diubah. Identitas diisi ulang oleh database. */
export async function insertAuditLogToSupabase(log: AuditLog): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;
  const { error } = await client.from('audit_logs').insert({
    id: log.id,
    user_id: log.userId,
    user_name: log.userName,
    user_role: log.userRole,
    action: log.action,
    register_code: log.registerCode,
    record_id: log.recordId ?? null,
    details: log.details,
    timestamp: log.timestamp,
  });
  if (error) console.warn('Supabase insert audit log:', errorText(error));
  return !error;
}

// ---------------------------------------------------------------------------
// Realtime
// ---------------------------------------------------------------------------
let channelCount = 0;

/**
 * Satu channel untuk semua tabel. Payload perubahan ikut diteruskan agar store
 * bisa menerapkan delta langsung tanpa menarik ulang seluruh tabel (hemat egress).
 */
export function subscribeSupabaseRealtime(
  onChange: (table: SupabaseTable, payload: any) => void
): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};

  // Nama baru per sesi: channel sesi sebelumnya ditutup di latar belakang.
  let channel = client.channel(`sipresisi-db-changes-${++channelCount}`);
  SUPABASE_TABLES.filter((table) => table !== 'import_batches' || importBatchesSupported).forEach((table) => {
    channel = channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table },
      (payload: any) => onChange(table, payload)
    );
  });

  channel.subscribe();
  return () => {
    void client.removeChannel(channel);
  };
}
