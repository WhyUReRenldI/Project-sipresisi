-- ============================================================
-- SI-PRESISI RESKRIM 37 - MIGRASI DATA LAMA DARI BROWSER
-- ============================================================
-- Aplikasi versi lama menyimpan data di localStorage. Migration ini
-- menyediakan fungsi untuk memindahkan backup JSON lama ke Supabase.
--
-- CARA PAKAI
-- 1. Di aplikasi lama / browser, buka DevTools Console lalu jalankan:
--
--      copy(JSON.stringify({
--        users: JSON.parse(localStorage.getItem('app_data_users_v4') || '[]'),
--        registers: JSON.parse(localStorage.getItem('app_data_registers_v1') || '[]'),
--        fields: JSON.parse(localStorage.getItem('app_data_fields_v3') || '[]'),
--        records: JSON.parse(localStorage.getItem('app_data_records_v3') || '[]'),
--        rekapConfigs: JSON.parse(localStorage.getItem('app_data_rekap_configs_v1') || '[]')
--      }))
--
--    (perintah di atas menyalin JSON ke clipboard)
--
-- 2. Jalankan di SQL Editor Supabase:
--
--      SELECT public.import_legacy_backup('<TEMPEL_JSON_DI_SINI>'::jsonb);
--
-- Catatan: aplikasi versi baru juga otomatis memigrasikan localStorage
-- ke Supabase saat database Supabase masih kosong (lihat
-- src/lib/legacyMigration.ts).
-- ============================================================

CREATE OR REPLACE FUNCTION public.import_legacy_backup(payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_users INT := 0;
  v_registers INT := 0;
  v_fields INT := 0;
  v_records INT := 0;
  v_rekap_configs INT := 0;
  v_rekap_payload jsonb;
BEGIN
  IF payload IS NULL OR jsonb_typeof(payload) <> 'object' THEN
    RAISE EXCEPTION 'Payload must be a JSON object';
  END IF;

  v_rekap_payload := COALESCE(payload->'rekapConfigs', payload->'rekap_configs', '[]'::jsonb);

  -- Users
  INSERT INTO public.users (id, name, email, role, nrp, department, password)
  SELECT
    elem->>'id',
    COALESCE(elem->>'name', 'User'),
    COALESCE(elem->>'email', elem->>'id'),
    COALESCE(elem->>'role', 'USER'),
    NULLIF(elem->>'nrp', ''),
    NULLIF(elem->>'department', ''),
    NULLIF(elem->>'password', '')
  FROM jsonb_array_elements(COALESCE(payload->'users', '[]'::jsonb)) AS elem
  WHERE elem->>'id' IS NOT NULL
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_users = ROW_COUNT;

  -- Registers
  INSERT INTO public.registers (id, code, name, category, description, display_order, is_active)
  SELECT
    COALESCE(elem->>'id', elem->>'code'),
    COALESCE(elem->>'code', elem->>'id'),
    COALESCE(elem->>'name', 'Register'),
    COALESCE(elem->>'category', 'Register Tambahan'),
    NULLIF(elem->>'description', ''),
    COALESCE((elem->>'displayOrder')::INT, 0),
    COALESCE((elem->>'isActive')::BOOLEAN, TRUE)
  FROM jsonb_array_elements(COALESCE(payload->'registers', '[]'::jsonb)) AS elem
  WHERE COALESCE(elem->>'id', elem->>'code') IS NOT NULL
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_registers = ROW_COUNT;

  -- Fields
  INSERT INTO public.fields (
    id, register_id, parent_field_id, group_header, field_key, field_label,
    field_type, options, display_order, is_required, is_searchable,
    is_rekap_source, is_active
  )
  SELECT
    elem->>'id',
    COALESCE(elem->>'registerId', elem->>'register_id'),
    NULLIF(elem->>'parentFieldId', ''),
    NULLIF(elem->>'groupHeader', ''),
    COALESCE(elem->>'fieldKey', elem->>'field_key'),
    COALESCE(elem->>'fieldLabel', elem->>'field_label'),
    COALESCE(elem->>'fieldType', elem->>'field_type', 'text'),
    COALESCE(elem->'options', '[]'::jsonb),
    COALESCE((elem->>'displayOrder')::INT, 0),
    COALESCE((elem->>'isRequired')::BOOLEAN, FALSE),
    COALESCE((elem->>'isSearchable')::BOOLEAN, TRUE),
    COALESCE((elem->>'isRekapSource')::BOOLEAN, TRUE),
    COALESCE((elem->>'isActive')::BOOLEAN, TRUE)
  FROM jsonb_array_elements(COALESCE(payload->'fields', '[]'::jsonb)) AS elem
  WHERE elem->>'id' IS NOT NULL
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_fields = ROW_COUNT;

  -- Records
  INSERT INTO public.records (
    id, register_id, "values", created_by, created_at, updated_by,
    updated_at, deleted_at, ref_register_code, ref_record_id, ref_key_value
  )
  SELECT
    elem->>'id',
    COALESCE(elem->>'registerId', elem->>'register_id'),
    COALESCE(elem->'values', '{}'::jsonb),
    NULLIF(elem->>'createdBy', ''),
    COALESCE(NULLIF(elem->>'createdAt', '')::TIMESTAMPTZ, NOW()),
    NULLIF(elem->>'updatedBy', ''),
    COALESCE(NULLIF(elem->>'updatedAt', '')::TIMESTAMPTZ, NOW()),
    NULLIF(elem->>'deletedAt', '')::TIMESTAMPTZ,
    NULLIF(elem->>'refRegisterCode', ''),
    NULLIF(elem->>'refRecordId', ''),
    NULLIF(elem->>'refKeyValue', '')
  FROM jsonb_array_elements(COALESCE(payload->'records', '[]'::jsonb)) AS elem
  WHERE elem->>'id' IS NOT NULL
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_records = ROW_COUNT;

  -- Rekap configs
  INSERT INTO public.rekap_configs (
    id, label, source_register_id, source_field_key, display_order, is_active
  )
  SELECT
    elem->>'id',
    COALESCE(elem->>'label', 'Kolom Rekap'),
    COALESCE(elem->>'sourceRegisterId', elem->>'source_register_id'),
    COALESCE(elem->>'sourceFieldKey', elem->>'source_field_key'),
    COALESCE((elem->>'displayOrder')::INT, 0),
    COALESCE((elem->>'isActive')::BOOLEAN, TRUE)
  FROM jsonb_array_elements(v_rekap_payload) AS elem
  WHERE elem->>'id' IS NOT NULL
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_rekap_configs = ROW_COUNT;

  RETURN jsonb_build_object(
    'users', v_users,
    'registers', v_registers,
    'fields', v_fields,
    'records', v_records,
    'rekap_configs', v_rekap_configs
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.import_legacy_backup(jsonb) TO anon, authenticated;

-- Contoh pemakaian (hapus komentar dan tempel JSON dari langkah 1):
-- SELECT public.import_legacy_backup($json$ PASTE_JSON_DI_SINI $json$::jsonb);

-- Opsional: bersihkan baris "shadow" yang dibuat versi lama di tabel records.
-- Versi baru tidak memakai baris _sys_registers / _sys_fields.
-- DELETE FROM public.records WHERE register_id IN ('_sys_registers', '_sys_fields');
