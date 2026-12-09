/**
 * Generate supabase/sql/02_seed_catalog.sql dari src/data/initialData.ts.
 *
 * Katalog register + kolom + konfigurasi rekap adalah satu-satunya data awal
 * yang boleh "dibawa" aplikasi. Data entri (records) TIDAK ikut di-seed.
 *
 * Jalankan ulang setiap kali katalog bawaan berubah:
 *   npm run db:sql
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  INITIAL_USERS,
  INITIAL_REGISTERS,
  INITIAL_FIELDS,
  INITIAL_REKAP_CONFIGS,
} from '../src/data/initialData';

const here = dirname(fileURLToPath(import.meta.url));
const outPath = resolve(here, '../supabase/sql/02_seed_catalog.sql');

const s = (v: unknown): string =>
  v === null || v === undefined ? 'null' : `'${String(v).replace(/'/g, "''")}'`;
const n = (v: unknown): string => (v === null || v === undefined ? 'null' : String(Number(v)));
const b = (v: unknown): string => (v ? 'true' : 'false');
const j = (v: unknown): string => `'${JSON.stringify(v ?? null).replace(/'/g, "''")}'::jsonb`;

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

const lines: string[] = [];
lines.push('-- ============================================================================');
lines.push('-- SI-PRESISI RESKRIM 37 — SEED KATALOG AWAL (GENERATED, JANGAN EDIT MANUAL)');
lines.push('-- ----------------------------------------------------------------------------');
lines.push('-- Sumber   : src/data/initialData.ts');
lines.push('-- Regenerate: npm run db:sql');
lines.push('--');
lines.push('-- Berisi HANYA katalog struktural + akun admin awal:');
lines.push(`--   ${INITIAL_REGISTERS.length} register, ${INITIAL_FIELDS.length} kolom, ${INITIAL_REKAP_CONFIGS.length} kolom rekap, ${INITIAL_USERS.length} akun.`);
lines.push('-- Tidak ada data entri register yang di-seed. Aman dijalankan berulang');
lines.push('-- (on conflict do nothing) sehingga tidak menimpa data yang sudah ada.');
lines.push('-- ============================================================================');
lines.push('');

// --- Users -----------------------------------------------------------------
lines.push('-- 1. Akun awal -------------------------------------------------------------');
for (const part of chunk(INITIAL_USERS, 20)) {
  lines.push('insert into public.users (id, name, email, role, nrp, department, password) values');
  lines.push(
    part
      .map(
        (u) =>
          `  (${s(u.id)}, ${s(u.name)}, ${s(u.email)}, ${s(u.role)}, ${s(u.nrp)}, ${s(u.department)}, ${s(u.password)})`
      )
      .join(',\n')
  );
  lines.push('on conflict (id) do nothing;');
  lines.push('');
}

// --- Registers -------------------------------------------------------------
lines.push('-- 2. Katalog register ------------------------------------------------------');
for (const part of chunk(INITIAL_REGISTERS, 25)) {
  lines.push(
    'insert into public.registers (id, code, name, category, description, display_order, is_active) values'
  );
  lines.push(
    part
      .map(
        (r) =>
          `  (${s(r.id)}, ${s(r.code)}, ${s(r.name)}, ${s(r.category)}, ${s(r.description ?? null)}, ${n(r.displayOrder)}, ${b(r.isActive)})`
      )
      .join(',\n')
  );
  lines.push('on conflict (id) do nothing;');
  lines.push('');
}

// --- Fields ----------------------------------------------------------------
lines.push('-- 3. Katalog kolom per register -------------------------------------------');
for (const part of chunk(INITIAL_FIELDS, 25)) {
  lines.push(
    'insert into public.fields (id, register_id, parent_field_id, group_header, field_key, field_label, field_type, options, display_order, is_required, is_searchable, is_rekap_source, is_active) values'
  );
  lines.push(
    part
      .map(
        (f) =>
          `  (${s(f.id)}, ${s(f.registerId)}, ${s(f.parentFieldId ?? null)}, ${s(f.groupHeader ?? null)}, ${s(f.fieldKey)}, ${s(f.fieldLabel)}, ${s(f.fieldType)}, ${f.options && f.options.length ? j(f.options) : 'null'}, ${n(f.displayOrder)}, ${b(f.isRequired)}, ${b(f.isSearchable)}, ${b(f.isRekapSource)}, ${b(f.isActive)})`
      )
      .join(',\n')
  );
  lines.push('on conflict (id) do nothing;');
  lines.push('');
}

// --- Rekap configs ---------------------------------------------------------
lines.push('-- 4. Konfigurasi kolom rekapitulasi ---------------------------------------');
for (const part of chunk(INITIAL_REKAP_CONFIGS, 25)) {
  lines.push(
    'insert into public.rekap_configs (id, label, source_register_id, source_field_key, display_order, is_active) values'
  );
  lines.push(
    part
      .map(
        (c) =>
          `  (${s(c.id)}, ${s(c.label)}, ${s(c.sourceRegisterId)}, ${s(c.sourceFieldKey)}, ${n(c.displayOrder)}, ${b(c.isActive)})`
      )
      .join(',\n')
  );
  lines.push('on conflict (id) do nothing;');
  lines.push('');
}

lines.push('-- Selesai. Database siap dipakai aplikasi.');
lines.push('');

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, lines.join('\n'), 'utf-8');

const bytes = Buffer.byteLength(lines.join('\n'));
console.log(
  `✓ ${outPath}\n  ${INITIAL_REGISTERS.length} registers, ${INITIAL_FIELDS.length} fields, ` +
    `${INITIAL_REKAP_CONFIGS.length} rekap configs, ${INITIAL_USERS.length} users — ${(bytes / 1024).toFixed(1)} KB`
);
