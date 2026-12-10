import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  RecordItem,
  AuditLog,
  User,
  Register,
  RegisterField,
  RekapColumnConfig,
} from '../types';

// ---------------------------------------------------------------------------
// Configuration
//
// Supabase is the single source of truth for this application. Credentials are
// read from environment variables only - they are never persisted in browser
// storage (localStorage / sessionStorage).
// ---------------------------------------------------------------------------

const env = (import.meta as any).env || {};

const cleanUrl = (raw: string): string => {
  if (!raw) return '';
  let url = raw.trim();
  url = url.replace(/\/rest\/v1\/?$/i, '');
  url = url.replace(/\/+$/, '');
  return url;
};

export const getSupabaseUrl = (): string => {
  const envUrl =
    (env.VITE_SUPABASE_URL as string) ||
    (typeof process !== 'undefined' && process.env?.VITE_SUPABASE_URL) ||
    '';
  if (envUrl && envUrl.trim() && !envUrl.includes('YOUR_')) return cleanUrl(envUrl);
  return '';
};

export const getSupabaseAnonKey = (): string => {
  const envKey =
    (env.VITE_SUPABASE_ANON_KEY as string) ||
    (typeof process !== 'undefined' && process.env?.VITE_SUPABASE_ANON_KEY) ||
    '';
  if (envKey && envKey.trim() && !envKey.includes('YOUR_')) return envKey.trim();
  return '';
};

export const isSupabaseConfigured = (): boolean => {
  const u = getSupabaseUrl();
  const k = getSupabaseAnonKey();
  return u.length > 0 && k.length > 0;
};

let supabaseInstance: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;

  if (!supabaseInstance) {
    try {
      supabaseInstance = createClient(getSupabaseUrl(), getSupabaseAnonKey(), {
        auth: {
          persistSession: false,
          autoRefreshToken: false,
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

// ---------------------------------------------------------------------------
// SQL schema (shown inside the in-app Supabase setup modal)
// ---------------------------------------------------------------------------

export const SUPABASE_SQL_SCHEMA = `-- ============================================================
-- SI-PRESISI RESKRIM 37 - SUPABASE SCHEMA (SOURCE OF TRUTH)
-- Jalankan seluruh query ini di SQL Editor Supabase.
-- ============================================================

-- 1. Tabel User / Akun Petugas
CREATE TABLE IF NOT EXISTS public.users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'USER',
  nrp TEXT,
  department TEXT,
  password TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Tabel Registers / Metadata 37 Buku Register
CREATE TABLE IF NOT EXISTS public.registers (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT,
  display_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Tabel Fields / Struktur Kolom Setiap Register
CREATE TABLE IF NOT EXISTS public.fields (
  id TEXT PRIMARY KEY,
  register_id TEXT NOT NULL REFERENCES public.registers(id) ON DELETE CASCADE,
  parent_field_id TEXT,
  group_header TEXT,
  field_key TEXT NOT NULL,
  field_label TEXT NOT NULL,
  field_type TEXT NOT NULL,
  options JSONB,
  display_order INT NOT NULL DEFAULT 0,
  is_required BOOLEAN NOT NULL DEFAULT FALSE,
  is_searchable BOOLEAN NOT NULL DEFAULT TRUE,
  is_rekap_source BOOLEAN NOT NULL DEFAULT TRUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Tabel Records / Data Entri Register (B1-R37)
CREATE TABLE IF NOT EXISTS public.records (
  id TEXT PRIMARY KEY,
  register_id TEXT NOT NULL,
  "values" JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  ref_register_code TEXT,
  ref_record_id TEXT,
  ref_key_value TEXT
);

-- 5. Tabel Audit Logs / Jejak Aktivitas CRUD Semua Akun
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  user_role TEXT NOT NULL,
  action TEXT NOT NULL,
  register_code TEXT,
  record_id TEXT,
  details TEXT NOT NULL,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Tabel Rekap Column Config / Kolom Rekapitulasi Dinamis
CREATE TABLE IF NOT EXISTS public.rekap_configs (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  source_register_id TEXT NOT NULL,
  source_field_key TEXT NOT NULL,
  display_order INT NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes untuk performa query
CREATE INDEX IF NOT EXISTS idx_records_register_id ON public.records(register_id);
CREATE INDEX IF NOT EXISTS idx_records_created_at ON public.records(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fields_register_id ON public.fields(register_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON public.audit_logs(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_rekap_configs_order ON public.rekap_configs(display_order);

-- Trigger updated_at otomatis
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_users_touch ON public.users;
CREATE TRIGGER trg_users_touch BEFORE UPDATE ON public.users
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_registers_touch ON public.registers;
CREATE TRIGGER trg_registers_touch BEFORE UPDATE ON public.registers
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_fields_touch ON public.fields;
CREATE TRIGGER trg_fields_touch BEFORE UPDATE ON public.fields
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_records_touch ON public.records;
CREATE TRIGGER trg_records_touch BEFORE UPDATE ON public.records
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_rekap_configs_touch ON public.rekap_configs;
CREATE TRIGGER trg_rekap_configs_touch BEFORE UPDATE ON public.rekap_configs
FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Row Level Security (anon key app - sesuaikan untuk produksi)
GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated;

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fields ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rekap_configs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow Anonymous All Users" ON public.users;
CREATE POLICY "Allow Anonymous All Users" ON public.users FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow Anonymous All Registers" ON public.registers;
CREATE POLICY "Allow Anonymous All Registers" ON public.registers FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow Anonymous All Fields" ON public.fields;
CREATE POLICY "Allow Anonymous All Fields" ON public.fields FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow Anonymous All Records" ON public.records;
CREATE POLICY "Allow Anonymous All Records" ON public.records FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow Anonymous All AuditLogs" ON public.audit_logs;
CREATE POLICY "Allow Anonymous All AuditLogs" ON public.audit_logs FOR ALL USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "Allow Anonymous All RekapConfigs" ON public.rekap_configs;
CREATE POLICY "Allow Anonymous All RekapConfigs" ON public.rekap_configs FOR ALL USING (true) WITH CHECK (true);

-- Aktifkan Realtime untuk sinkronisasi multi-device (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'users') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.users;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'registers') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.registers;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'fields') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.fields;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'records') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.records;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'audit_logs') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.audit_logs;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'rekap_configs') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.rekap_configs;
  END IF;
END $$;
`;

// ---------------------------------------------------------------------------
// Row mappers (snake_case <-> camelCase)
// ---------------------------------------------------------------------------

function toUser(row: any): User {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    nrp: row.nrp ?? undefined,
    department: row.department ?? undefined,
    password: row.password ?? undefined,
  };
}

function toRegister(row: any): Register {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    category: row.category as Register['category'],
    description: row.description ?? undefined,
    displayOrder: row.display_order ?? 0,
    isActive: row.is_active ?? true,
  };
}

function toField(row: any): RegisterField {
  return {
    id: row.id,
    registerId: row.register_id,
    parentFieldId: row.parent_field_id ?? undefined,
    groupHeader: row.group_header ?? undefined,
    fieldKey: row.field_key,
    fieldLabel: row.field_label,
    fieldType: row.field_type,
    options: row.options ?? undefined,
    displayOrder: row.display_order ?? 0,
    isRequired: row.is_required ?? false,
    isSearchable: row.is_searchable ?? true,
    isRekapSource: row.is_rekap_source ?? true,
    isActive: row.is_active ?? true,
  };
}

function toRecord(row: any): RecordItem {
  return {
    id: row.id,
    registerId: row.register_id,
    values: row.values || {},
    createdBy: row.created_by || '',
    createdAt: row.created_at,
    updatedBy: row.updated_by || '',
    updatedAt: row.updated_at,
    deletedAt: row.deleted_at ?? undefined,
    refRegisterCode: row.ref_register_code ?? undefined,
    refRecordId: row.ref_record_id ?? undefined,
    refKeyValue: row.ref_key_value ?? undefined,
  };
}

function toRekapConfig(row: any): RekapColumnConfig {
  return {
    id: row.id,
    label: row.label,
    sourceRegisterId: row.source_register_id,
    sourceFieldKey: row.source_field_key,
    displayOrder: row.display_order ?? 0,
    isActive: row.is_active ?? true,
  };
}

function toAuditLog(row: any): AuditLog {
  return {
    id: row.id,
    userId: row.user_id,
    userName: row.user_name,
    userRole: row.user_role,
    action: row.action,
    registerCode: row.register_code,
    recordId: row.record_id ?? undefined,
    details: row.details,
    timestamp: row.timestamp,
  };
}

// ---------------------------------------------------------------------------
// Write helpers - every mutation goes straight to Supabase
// ---------------------------------------------------------------------------

export async function syncRecordToSupabase(record: RecordItem): Promise<boolean> {
  return syncRecordsToSupabase([record]);
}

export async function syncRecordsToSupabase(records: RecordItem[]): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || records.length === 0) return false;

  try {
    const payload = records.map((record) => ({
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
    }));

    for (let i = 0; i < payload.length; i += 500) {
      const { error } = await client
        .from('records')
        .upsert(payload.slice(i, i + 500), { onConflict: 'id' });
      if (error) {
        console.warn('Supabase records upsert warning:', error.message);
        return false;
      }
    }
    return true;
  } catch (err) {
    console.error('Failed to sync records to Supabase:', err);
    return false;
  }
}

export async function deleteRecordFromSupabase(recordId: string): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    const { error } = await client.from('records').delete().eq('id', recordId);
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

export async function deleteRecordsForRegisterFromSupabase(
  registerId: string
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    const { error } = await client.from('records').delete().eq('register_id', registerId);
    if (error) {
      console.warn('Supabase register records delete warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('Failed to delete register records from Supabase:', err);
    return false;
  }
}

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

export async function syncUserToSupabase(user: User): Promise<boolean> {
  return syncUsersToSupabase([user]);
}

export async function syncUsersToSupabase(users: User[]): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || users.length === 0) return false;

  try {
    const payload = users.map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      nrp: user.nrp ?? null,
      department: user.department ?? null,
      password: user.password ?? null,
    }));

    for (let i = 0; i < payload.length; i += 500) {
      const { error } = await client
        .from('users')
        .upsert(payload.slice(i, i + 500), { onConflict: 'id' });
      if (error) {
        console.warn('Supabase users upsert warning:', error.message);
        return false;
      }
    }
    return true;
  } catch (err) {
    console.error('Failed to sync users to Supabase:', err);
    return false;
  }
}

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

export async function syncRegisterToSupabase(register: Register): Promise<boolean> {
  return syncRegistersToSupabase([register]);
}

export async function syncRegistersToSupabase(registers: Register[]): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || registers.length === 0) return false;

  try {
    const payload = registers.map((register) => ({
      id: register.id,
      code: register.code,
      name: register.name,
      category: register.category,
      description: register.description || null,
      display_order: register.displayOrder,
      is_active: register.isActive,
    }));

    for (let i = 0; i < payload.length; i += 500) {
      const { error } = await client
        .from('registers')
        .upsert(payload.slice(i, i + 500), { onConflict: 'id' });
      if (error) {
        console.warn('Supabase registers upsert warning:', error.message);
        return false;
      }
    }
    return true;
  } catch (err) {
    console.error('Failed to sync registers to Supabase:', err);
    return false;
  }
}

export async function deleteRegisterFromSupabase(registerId: string): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    const { error } = await client.from('registers').delete().eq('id', registerId);
    if (error) {
      console.warn('Supabase register delete warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('Failed to delete register from Supabase:', err);
    return false;
  }
}

export async function syncFieldsToSupabase(fields: RegisterField[]): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || fields.length === 0) return false;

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
    }));

    for (let i = 0; i < payload.length; i += 500) {
      const { error } = await client
        .from('fields')
        .upsert(payload.slice(i, i + 500), { onConflict: 'id' });
      if (error) {
        console.warn('Supabase fields upsert warning:', error.message);
        return false;
      }
    }
    return true;
  } catch (err) {
    console.error('Failed to sync fields to Supabase:', err);
    return false;
  }
}

export async function deleteFieldFromSupabase(fieldId: string): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    const { error } = await client.from('fields').delete().eq('id', fieldId);
    if (error) {
      console.warn('Supabase field delete warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('Failed to delete field from Supabase:', err);
    return false;
  }
}

export async function deleteFieldsForRegisterFromSupabase(
  registerId: string
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    const { error } = await client.from('fields').delete().eq('register_id', registerId);
    if (error) {
      console.warn('Supabase fields delete warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('Failed to delete register fields from Supabase:', err);
    return false;
  }
}

export async function syncRekapConfigsToSupabase(
  configs: RekapColumnConfig[]
): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client || configs.length === 0) return false;

  try {
    const payload = configs.map((c) => ({
      id: c.id,
      label: c.label,
      source_register_id: c.sourceRegisterId,
      source_field_key: c.sourceFieldKey,
      display_order: c.displayOrder,
      is_active: c.isActive,
    }));

    for (let i = 0; i < payload.length; i += 500) {
      const { error } = await client
        .from('rekap_configs')
        .upsert(payload.slice(i, i + 500), { onConflict: 'id' });
      if (error) {
        console.warn('Supabase rekap configs upsert warning:', error.message);
        return false;
      }
    }
    return true;
  } catch (err) {
    console.error('Failed to sync rekap configs to Supabase:', err);
    return false;
  }
}

export async function deleteRekapConfigFromSupabase(configId: string): Promise<boolean> {
  const client = getSupabaseClient();
  if (!client) return false;

  try {
    const { error } = await client.from('rekap_configs').delete().eq('id', configId);
    if (error) {
      console.warn('Supabase rekap config delete warning:', error.message);
      return false;
    }
    return true;
  } catch (err) {
    console.error('Failed to delete rekap config from Supabase:', err);
    return false;
  }
}

// ---------------------------------------------------------------------------
// Read helpers
// ---------------------------------------------------------------------------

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
    return data.map(toRecord);
  } catch (err) {
    console.error('Failed to fetch records from Supabase:', err);
    return null;
  }
}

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
    return data.map(toAuditLog);
  } catch (err) {
    console.error('Failed to fetch audit logs from Supabase:', err);
    return null;
  }
}

export async function fetchUsersFromSupabase(): Promise<User[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client.from('users').select('*');
    if (error || !data) {
      console.warn('Supabase fetch users warning:', error?.message);
      return null;
    }
    return data.map(toUser);
  } catch (err) {
    console.error('Failed to fetch users from Supabase:', err);
    return null;
  }
}

export async function fetchRegistersFromSupabase(): Promise<Register[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('registers')
      .select('*')
      .order('display_order', { ascending: true });

    if (error || !data) {
      console.warn('Supabase fetch registers warning:', error?.message);
      return null;
    }
    return data.map(toRegister);
  } catch (err) {
    console.error('Failed to fetch registers from Supabase:', err);
    return null;
  }
}

export async function fetchFieldsFromSupabase(): Promise<RegisterField[] | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('fields')
      .select('*')
      .order('display_order', { ascending: true });

    if (error || !data) {
      console.warn('Supabase fetch fields warning:', error?.message);
      return null;
    }
    return data.map(toField);
  } catch (err) {
    console.error('Failed to fetch fields from Supabase:', err);
    return null;
  }
}

export async function fetchRekapConfigsFromSupabase(): Promise<
  RekapColumnConfig[] | null
> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('rekap_configs')
      .select('*')
      .order('display_order', { ascending: true });

    if (error || !data) {
      console.warn('Supabase fetch rekap configs warning:', error?.message);
      return null;
    }
    return data.map(toRekapConfig);
  } catch (err) {
    console.error('Failed to fetch rekap configs from Supabase:', err);
    return null;
  }
}

// ---------------------------------------------------------------------------
// Realtime
// ---------------------------------------------------------------------------

export function subscribeSupabaseRealtime(onChange: () => void): () => void {
  const client = getSupabaseClient();
  if (!client) return () => {};

  const channel = client
    .channel('public-db-changes')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'records' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'audit_logs' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'users' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'registers' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'fields' }, onChange)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rekap_configs' }, onChange)
    .subscribe();

  return () => {
    client.removeChannel(channel);
  };
}
