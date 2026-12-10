-- ============================================================
-- SI-PRESISI RESKRIM 37 - INITIAL SCHEMA
-- Supabase is the single source of truth for all business data.
-- Run with: supabase db push   (or paste into SQL Editor)
-- ============================================================

-- 1. Users / akun petugas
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

-- 2. Registers / metadata 37 buku register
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

-- 3. Fields / struktur kolom setiap register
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

-- 4. Records / data entri register (B1-R37)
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

-- 5. Audit logs / jejak aktivitas CRUD semua akun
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

-- 6. Rekap column config / kolom rekapitulasi dinamis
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

-- Indexes
CREATE INDEX IF NOT EXISTS idx_records_register_id ON public.records(register_id);
CREATE INDEX IF NOT EXISTS idx_records_created_at ON public.records(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_fields_register_id ON public.fields(register_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_timestamp ON public.audit_logs(timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_rekap_configs_order ON public.rekap_configs(display_order);

-- Automatic updated_at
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

-- Access for the anon key (app uses anonymous client + app-level login).
-- SECURITY NOTE: tighten these policies before exposing the project publicly.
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

-- Realtime (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'users'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.users;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'registers'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.registers;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'fields'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.fields;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'records'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.records;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'audit_logs'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.audit_logs;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'rekap_configs'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.rekap_configs;
  END IF;
END $$;
