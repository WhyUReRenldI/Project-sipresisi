import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { RecordItem, AuditLog, User, Register, RegisterField } from '../types';

// Read Supabase credentials from Vite environment variables or process.env
const env = (import.meta as any).env || {};

// Shipyard injects env vars at RUN time (no --build-arg support), so the build
// cannot bake VITE_SUPABASE_* in. docker-entrypoint.sh writes window.__APP_ENV__
// at boot; prefer it, then fall back to build-time values.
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

export const isSupabaseConfigured = (): boolean => {
  const u = getSupabaseUrl();
  const k = getSupabaseAnonKey();
  return u.length > 0 && k.length > 0;
};

export const saveCustomSupabaseCredentials = (url: string, anonKey: string): void => {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('app_supabase_url', cleanUrl(url));
    localStorage.setItem('app_supabase_anon_key', anonKey.trim());
  }
  supabaseInstance = null;
};

let supabaseInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) {
    return null;
  }
  const u = getSupabaseUrl();
  const k = getSupabaseAnonKey();
  if (!supabaseInstance) {
    try {
      supabaseInstance = createClient(u, k, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
        },
      });
    } catch (e) {
      console.error('Failed to initialize Supabase client:', e);
      return null;
    }
  }
  return supabaseInstance;
}

export const supabase = getSupabaseClient();

// SQL DDL Schema string for user reference
export const SUPABASE_SQL_SCHEMA = `-- SKEMA TABEL UTAMA SUPABASE RESKRIM 37
-- Jalankan query SQL ini di SQL Editor dashboard Supabase Anda:

-- 1. Tabel User / Akun Petugas
CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'USER',
  nrp TEXT,
  department TEXT,
  password TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 2. Tabel Records / Data Entri Register (B1-R37)
CREATE TABLE IF NOT EXISTS public.records (
  id TEXT PRIMARY KEY,
  register_id TEXT NOT NULL,
  values JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_by TEXT,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  ref_register_code TEXT,
  ref_record_id TEXT,
  ref_key_value TEXT
);

-- 3. Tabel Audit Logs / Jejak Aktivitas CRUD Semua Akun
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  user_role TEXT NOT NULL,
  action TEXT NOT NULL,
  register_code TEXT,
  record_id TEXT,
  details TEXT NOT NULL,
  timestamp TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Tabel Registers / Metadata Register (B1-R37 + Custom Registers)
CREATE TABLE IF NOT EXISTS public.registers (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT,
  display_order INT DEFAULT 0,
  is_active BOOLEAN DEFAULT TRUE,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 5. Tabel Fields / Struktur Kolom Setiap Register
CREATE TABLE IF NOT EXISTS public.fields (
  id TEXT PRIMARY KEY,
  register_id TEXT NOT NULL,
  parent_field_id TEXT,
  group_header TEXT,
  field_key TEXT NOT NULL,
  field_label TEXT NOT NULL,
  field_type TEXT NOT NULL,
  options JSONB,
  display_order INT DEFAULT 0,
  is_required BOOLEAN DEFAULT FALSE,
  is_searchable BOOLEAN DEFAULT TRUE,
  is_rekap_source BOOLEAN DEFAULT TRUE,
  is_active BOOLEAN DEFAULT TRUE,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Buka akses Read/Write RLS untuk pengujian publik / anonim
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fields ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow Anonymous All Users" ON public.users;
CREATE POLICY "Allow Anonymous All Users" ON public.users FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow Anonymous All Records" ON public.records;
CREATE POLICY "Allow Anonymous All Records" ON public.records FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow Anonymous All AuditLogs" ON public.audit_logs;
CREATE POLICY "Allow Anonymous All AuditLogs" ON public.audit_logs FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow Anonymous All Registers" ON public.registers;
CREATE POLICY "Allow Anonymous All Registers" ON public.registers FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow Anonymous All Fields" ON public.fields;
CREATE POLICY "Allow Anonymous All Fields" ON public.fields FOR ALL USING (true) WITH CHECK (true);
`;

// Helper: Upsert record to Supabase
export async function syncRecordToSupabase(record: RecordItem): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    const { error } = await client.from('records').upsert(
      {
        id: record.id,
        register_id: record.registerId,
        values: record.values,
        created_by: record.createdBy,
        created_at: record.createdAt,
        updated_by: record.updatedBy,
        updated_at: record.updatedAt,
        deleted_at: record.deletedAt || null,
        ref_register_code: record.refRegisterCode || null,
        ref_record_id: record.refRecordId || null,
        ref_key_value: record.refKeyValue || null,
      },
      { onConflict: 'id' }
    );

    if (error) {
      console.warn('Supabase record upsert warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('Failed to sync record to Supabase:', err);
    return false;
  }
}

// Helper: Delete record in Supabase
export async function deleteRecordFromSupabase(recordId: string): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    const { error } = await client
      .from('records')
      .delete()
      .eq('id', recordId);

    if (error) {
      console.warn('Supabase record delete warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('Failed to delete record from Supabase:', err);
    return false;
  }
}

// Helper: Insert Audit Log to Supabase
export async function syncAuditLogToSupabase(log: AuditLog): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    const { error } = await client.from('audit_logs').upsert(
      {
        id: log.id,
        user_id: log.userId,
        user_name: log.userName,
        user_role: log.userRole,
        action: log.action,
        register_code: log.registerCode,
        record_id: log.recordId || null,
        details: log.details,
        timestamp: log.timestamp,
      },
      { onConflict: 'id' }
    );

    if (error) {
      console.warn('Supabase audit log insert warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('Failed to sync audit log to Supabase:', err);
    return false;
  }
}

// Helper: Upsert User to Supabase
export async function syncUserToSupabase(user: User): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    const { error } = await client.from('users').upsert(
      {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        nrp: user.nrp,
        department: user.department,
        password: user.password,
      },
      { onConflict: 'id' }
    );

    if (error) {
      console.warn('Supabase user upsert warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('Failed to sync user to Supabase:', err);
    return false;
  }
}

// Helper: Delete User from Supabase
export async function deleteUserFromSupabase(userId: string): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    const { error } = await client.from('users').delete().eq('id', userId);
    if (error) {
      console.warn('Supabase user delete warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('Failed to delete user from Supabase:', err);
    return false;
  }
}

// Helper: Fetch all records from Supabase
export async function fetchRecordsFromSupabase(): Promise<RecordItem[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('records')
      .select('*')
      .is('deleted_at', null)
      .order('created_at', { ascending: false });

    if (error || !data) {
      console.warn('Supabase fetch records warning:', error?.message);
      return null;
    }

    return data.map((item) => ({
      id: item.id,
      registerId: item.register_id,
      values: item.values || {},
      createdBy: item.created_by,
      createdAt: item.created_at,
      updatedBy: item.updated_by,
      updatedAt: item.updated_at,
      deletedAt: item.deleted_at || undefined,
      refRegisterCode: item.ref_register_code || undefined,
      refRecordId: item.ref_record_id || undefined,
      refKeyValue: item.ref_key_value || undefined,
    }));
  } catch (err) {
    console.error('Failed to fetch records from Supabase:', err);
    return null;
  }
}

// Helper: Fetch all audit logs from Supabase
export async function fetchAuditLogsFromSupabase(): Promise<AuditLog[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('audit_logs')
      .select('*')
      .order('timestamp', { ascending: false })
      .limit(500);

    if (error || !data) {
      console.warn('Supabase fetch audit logs warning:', error?.message);
      return null;
    }

    return data.map((item) => ({
      id: item.id,
      userId: item.user_id,
      userName: item.user_name,
      userRole: item.user_role,
      action: item.action,
      registerCode: item.register_code,
      recordId: item.record_id || undefined,
      details: item.details,
      timestamp: item.timestamp,
    }));
  } catch (err) {
    console.error('Failed to fetch audit logs from Supabase:', err);
    return null;
  }
}

// Helper: Fetch all users from Supabase
export async function fetchUsersFromSupabase(): Promise<User[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client.from('users').select('*');
    if (error || !data) {
      console.warn('Supabase fetch users warning:', error?.message);
      return null;
    }

    return data.map((item) => ({
      id: item.id,
      name: item.name,
      email: item.email,
      role: item.role,
      nrp: item.nrp,
      department: item.department,
      password: item.password,
    }));
  } catch (err) {
    console.error('Failed to fetch users from Supabase:', err);
    return null;
  }
}

// Helper: Sync a register metadata item to Supabase
export async function syncRegisterToSupabase(register: Register): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    const payload = {
      id: register.id,
      code: register.code,
      name: register.name,
      category: register.category,
      description: register.description || null,
      display_order: register.displayOrder,
      is_active: register.isActive,
      updated_at: new Date().toISOString(),
    };

    // 1. Primary sync to 'registers' table. Ini sumber kebenaran untuk CRUD
    //    register, jadi kegagalannya harus terlihat oleh pemanggil.
    let registersOk = true;
    try {
      const { error } = await client.from('registers').upsert(payload, { onConflict: 'id' });
      if (error) {
        registersOk = false;
        console.warn('Supabase registers upsert warning:', error.message);
      }
    } catch (err) {
      registersOk = false;
      console.warn('Dedicated registers table sync note:', err);
    }

    // 2. Guaranteed sync to 'records' table (works even if user hasn't run the new SQL script in Supabase)
    await syncRecordToSupabase({
      id: 'sys_reg_' + register.id,
      registerId: '_sys_registers',
      values: register as any,
      createdBy: 'SYSTEM',
      updatedBy: 'SYSTEM',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    return registersOk;
  } catch (err) {
    console.error('Failed to sync register to Supabase:', err);
    return false;
  }
}

// Helper: Delete a register (and its field rows) from Supabase
export async function deleteRegisterFromSupabase(registerId: string): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    // Utamakan hapus baris di tabel registers; kalau tabelnya tidak ada,
    // jangan sampai exception menggagalkan pembersihan jalur records.
    try {
      const { error } = await client.from('registers').delete().eq('id', registerId);
      if (error) console.warn('Supabase register delete warning:', error.message);
    } catch (err) {
      console.warn('Dedicated registers table delete note:', err);
    }

    // Kolom milik register ini ikut dibuang agar tidak menjadi yatim.
    try {
      await client.from('fields').delete().eq('register_id', registerId);
    } catch (err) {
      console.warn('Dedicated fields table delete note:', err);
    }

    // Cermin di tabel records (jalur yang selalu ada).
    await deleteRecordFromSupabase('sys_reg_' + registerId);

    return true;
  } catch (err) {
    console.error('Failed to delete register from Supabase:', err);
    return false;
  }
}

// Helper: Fetch registers from Supabase
export async function fetchRegistersFromSupabase(): Promise<Register[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client.from('registers').select('*');
    if (error || !data) {
      console.warn('Supabase fetch registers warning:', error?.message);
      return null;
    }

    return data.map((item) => ({
      id: item.id,
      code: item.code,
      name: item.name,
      category: item.category as any,
      description: item.description || undefined,
      displayOrder: item.display_order ?? 0,
      isActive: item.is_active ?? true,
    }));
  } catch (err) {
    console.error('Failed to fetch registers from Supabase:', err);
    return null;
  }
}

// Helper: Sync fields (columns) to Supabase
export async function syncFieldsToSupabase(fields: RegisterField[]): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || !fields || fields.length === 0) return false;

  try {
    const payload = fields.map((f) => ({
      id: f.id,
      register_id: f.registerId,
      parent_field_id: f.parentFieldId || null,
      group_header: f.groupHeader || null,
      field_key: f.fieldKey,
      field_label: f.fieldLabel,
      field_type: f.fieldType,
      options: f.options || null,
      display_order: f.displayOrder,
      is_required: f.isRequired,
      is_searchable: f.isSearchable,
      is_rekap_source: f.isRekapSource,
      is_active: f.isActive,
      updated_at: new Date().toISOString(),
    }));

    // 1. Primary sync to 'fields' table
    try {
      await client.from('fields').upsert(payload, { onConflict: 'id' });
    } catch (err) {
      console.warn('Dedicated fields table sync note:', err);
    }

    // 2. Guaranteed sync to 'records' table (both individual fields and master register field snapshot)
    for (const f of fields) {
      const cleanF = {
        ...f,
        groupHeader: f.groupHeader ? f.groupHeader.trim() : null,
      };
      await syncRecordToSupabase({
        id: 'sys_field_' + f.id,
        registerId: '_sys_fields',
        values: cleanF as any,
        createdBy: 'SYSTEM',
        updatedBy: 'SYSTEM',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }

    // 3. Sync full master field snapshot per register to ensure atomic structure updates across devices
    const regGroups = new Map<string, RegisterField[]>();
    for (const f of fields) {
      if (f.registerId) {
        const list = regGroups.get(f.registerId) || [];
        list.push({
          ...f,
          groupHeader: f.groupHeader ? f.groupHeader.trim() : undefined,
        });
        regGroups.set(f.registerId, list);
      }
    }

    for (const [regId, regFieldsList] of regGroups.entries()) {
      await syncRecordToSupabase({
        id: 'sys_regfields_' + regId,
        registerId: '_sys_fields',
        values: {
          _is_master_fields: true,
          registerId: regId,
          fieldsList: regFieldsList,
          updatedAt: new Date().toISOString(),
        } as any,
        createdBy: 'SYSTEM',
        updatedBy: 'SYSTEM',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }

    return true;
  } catch (err) {
    console.error('Failed to sync fields to Supabase:', err);
    return false;
  }
}

// Helper: Fetch fields from Supabase
export async function fetchFieldsFromSupabase(): Promise<RegisterField[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client.from('fields').select('*');
    if (error || !data) {
      console.warn('Supabase fetch fields warning:', error?.message);
      return null;
    }

    return data.map((item) => ({
      id: item.id,
      registerId: item.register_id,
      parentFieldId: item.parent_field_id || undefined,
      groupHeader: item.group_header || undefined,
      fieldKey: item.field_key,
      fieldLabel: item.field_label,
      fieldType: item.field_type as any,
      options: item.options || undefined,
      displayOrder: item.display_order ?? 0,
      isRequired: item.is_required ?? false,
      isSearchable: item.is_searchable ?? true,
      isRekapSource: item.is_rekap_source ?? true,
      isActive: item.is_active ?? true,
    }));
  } catch (err) {
    console.error('Failed to fetch fields from Supabase:', err);
    return null;
  }
}

// Helper: Delete field from Supabase
export async function deleteFieldFromSupabase(fieldId: string): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    try {
      await client.from('fields').delete().eq('id', fieldId);
    } catch {}
    await deleteRecordFromSupabase('sys_field_' + fieldId);
    return true;
  } catch (err) {
    console.error('Failed to delete field from Supabase:', err);
    return false;
  }
}

// Setup Realtime Channels to automatically sync multi-user CRUD actions
export function subscribeSupabaseRealtime(
  onRecordChange: () => void,
  onAuditLogChange: () => void,
  onUserChange: () => void,
  onRegisterChange?: () => void,
  onFieldChange?: () => void
): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};

  const channel = client
    .channel('public-db-changes')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'records' }, () => {
      onRecordChange();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'audit_logs' }, () => {
      onAuditLogChange();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'users' }, () => {
      onUserChange();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'registers' }, () => {
      if (onRegisterChange) onRegisterChange();
      else onRecordChange();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'fields' }, () => {
      if (onFieldChange) onFieldChange();
      else onRecordChange();
    })
    .subscribe();

  return () => {
    client.removeChannel(channel);
  };
}
