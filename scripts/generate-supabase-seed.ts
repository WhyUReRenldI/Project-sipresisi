import fs from 'fs';
import path from 'path';
import {
  INITIAL_USERS,
  INITIAL_REGISTERS,
  INITIAL_FIELDS,
  INITIAL_RECORDS,
  INITIAL_REKAP_CONFIGS,
} from '../src/data/initialData';

/**
 * Generates supabase/migrations/20261210000001_seed_initial_data.sql from the
 * bundled default dataset. Run with:
 *
 *   npx tsx scripts/generate-supabase-seed.ts
 */

const outPath = path.resolve(
  process.cwd(),
  'supabase/migrations/20261210000001_seed_initial_data.sql'
);

const sqlString = (value: unknown): string => {
  if (value === null || value === undefined) return 'NULL';
  return `'${String(value).replace(/'/g, "''")}'`;
};

const sqlJson = (value: unknown): string => {
  if (value === null || value === undefined) return 'NULL';
  return `${sqlString(JSON.stringify(value))}::jsonb`;
};

const sqlTimestamp = (value: unknown): string => {
  if (!value) return 'NOW()';
  const str = String(value);
  // Guard against malformed dates in the bundled data.
  if (Number.isNaN(new Date(str).getTime())) return 'NOW()';
  return `${sqlString(str)}::timestamptz`;
};

const sqlBoolean = (value: unknown): string => (value ? 'TRUE' : 'FALSE');
const sqlInt = (value: unknown): string => {
  const n = Number(value);
  return Number.isFinite(n) ? String(Math.trunc(n)) : '0';
};

const lines: string[] = [];
lines.push('-- ============================================================');
lines.push('-- SI-PRESISI RESKRIM 37 - SEED DATA AWAL');
lines.push('-- Dihasilkan otomatis oleh scripts/generate-supabase-seed.ts');
lines.push('-- Idempotent: aman dijalankan ulang (ON CONFLICT DO NOTHING).');
lines.push('-- ============================================================');
lines.push('');
lines.push('BEGIN;');
lines.push('');

// Users
lines.push('-- Users / akun petugas');
lines.push(
  'INSERT INTO public.users (id, name, email, role, nrp, department, password) VALUES'
);
lines.push(
  INITIAL_USERS.map(
    (u) =>
      `  (${sqlString(u.id)}, ${sqlString(u.name)}, ${sqlString(u.email)}, ${sqlString(
        u.role
      )}, ${sqlString(u.nrp)}, ${sqlString(u.department)}, ${sqlString(u.password)})`
  ).join(',\n') + '\nON CONFLICT DO NOTHING;'
);
lines.push('');

// Registers
lines.push('-- Registers / 37 buku register (+ register tambahan)');
lines.push(
  'INSERT INTO public.registers (id, code, name, category, description, display_order, is_active) VALUES'
);
lines.push(
  INITIAL_REGISTERS.map(
    (r) =>
      `  (${sqlString(r.id)}, ${sqlString(r.code)}, ${sqlString(r.name)}, ${sqlString(
        r.category
      )}, ${sqlString(r.description)}, ${sqlInt(r.displayOrder)}, ${sqlBoolean(r.isActive)})`
  ).join(',\n') + '\nON CONFLICT DO NOTHING;'
);
lines.push('');

// Fields
lines.push('-- Fields / struktur kolom setiap register');
lines.push(
  'INSERT INTO public.fields (id, register_id, parent_field_id, group_header, field_key, field_label, field_type, options, display_order, is_required, is_searchable, is_rekap_source, is_active) VALUES'
);
lines.push(
  INITIAL_FIELDS.map(
    (f) =>
      `  (${sqlString(f.id)}, ${sqlString(f.registerId)}, ${sqlString(
        f.parentFieldId
      )}, ${sqlString(f.groupHeader)}, ${sqlString(f.fieldKey)}, ${sqlString(
        f.fieldLabel
      )}, ${sqlString(f.fieldType)}, ${sqlJson(f.options)}, ${sqlInt(
        f.displayOrder
      )}, ${sqlBoolean(f.isRequired)}, ${sqlBoolean(f.isSearchable)}, ${sqlBoolean(
        f.isRekapSource
      )}, ${sqlBoolean(f.isActive)})`
  ).join(',\n') + '\nON CONFLICT DO NOTHING;'
);
lines.push('');

// Rekap configs
lines.push('-- Rekap column configuration');
lines.push(
  'INSERT INTO public.rekap_configs (id, label, source_register_id, source_field_key, display_order, is_active) VALUES'
);
lines.push(
  INITIAL_REKAP_CONFIGS.map(
    (c) =>
      `  (${sqlString(c.id)}, ${sqlString(c.label)}, ${sqlString(
        c.sourceRegisterId
      )}, ${sqlString(c.sourceFieldKey)}, ${sqlInt(c.displayOrder)}, ${sqlBoolean(
        c.isActive
      )})`
  ).join(',\n') + '\nON CONFLICT DO NOTHING;'
);
lines.push('');

// Records
lines.push('-- Records / data entri register');
lines.push(
  'INSERT INTO public.records (id, register_id, "values", created_by, created_at, updated_by, updated_at, deleted_at, ref_register_code, ref_record_id, ref_key_value) VALUES'
);
lines.push(
  INITIAL_RECORDS.map(
    (r) =>
      `  (${sqlString(r.id)}, ${sqlString(r.registerId)}, ${sqlJson(
        r.values
      )}, ${sqlString(r.createdBy)}, ${sqlTimestamp(r.createdAt)}, ${sqlString(
        r.updatedBy
      )}, ${sqlTimestamp(r.updatedAt)}, ${
        r.deletedAt ? sqlTimestamp(r.deletedAt) : 'NULL'
      }, ${sqlString(r.refRegisterCode)}, ${sqlString(r.refRecordId)}, ${sqlString(
        r.refKeyValue
      )})`
  ).join(',\n') + '\nON CONFLICT DO NOTHING;'
);
lines.push('');

lines.push('COMMIT;');
lines.push('');

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, lines.join('\n'), 'utf-8');

console.log(
  `Generated ${outPath} (${INITIAL_USERS.length} users, ${INITIAL_REGISTERS.length} registers, ${INITIAL_FIELDS.length} fields, ${INITIAL_RECORDS.length} records, ${INITIAL_REKAP_CONFIGS.length} rekap configs)`
);
