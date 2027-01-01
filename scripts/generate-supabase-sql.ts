/**
 * Generate supabase/sql/02_seed_catalog.sql dari src/data/initialData.ts.
 *
 * Katalog register + kolom + konfigurasi rekap adalah satu-satunya data awal
 * yang boleh "dibawa" aplikasi. Data entri (records) TIDAK ikut di-seed.
 *
 * Jalankan ulang setiap kali katalog bawaan berubah:
 *   npm run db:sql
 */
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  INITIAL_REGISTERS,
  INITIAL_FIELDS,
  INITIAL_REKAP_CONFIGS,
} from '../src/data/initialData';
import { SEED_ADMIN } from './seedAdmin';

// Akun admin awal hanya ada di skrip build (tidak ikut ke bundle browser).
// Database yang sudah berisi akun tidak terpengaruh (on conflict do nothing).
const SEED_USERS = [
  {
    ...SEED_ADMIN,
    password: process.env.SEED_ADMIN_PASSWORD || 'admin',
  },
];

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
lines.push('-- SISBINOPS (Sistem Informasi Pembinaan Operasi) — SEED KATALOG AWAL (GENERATED, JANGAN EDIT MANUAL)');
lines.push('-- ----------------------------------------------------------------------------');
lines.push('-- Sumber   : src/data/initialData.ts');
lines.push('-- Regenerate: npm run db:sql');
lines.push('--');
lines.push('-- Berisi HANYA katalog struktural + akun admin awal:');
lines.push(`--   ${INITIAL_REGISTERS.length} register, ${INITIAL_FIELDS.length} kolom, ${INITIAL_REKAP_CONFIGS.length} kolom rekap, ${SEED_USERS.length} akun.`);
lines.push('-- Tidak ada data entri register yang di-seed. Aman dijalankan berulang');
lines.push('-- (on conflict do nothing) sehingga tidak menimpa data yang sudah ada.');
lines.push('--');
lines.push('-- PENTING: akun admin awal memakai password default. Segera ganti lewat');
lines.push("-- menu User Management, atau langsung:");
lines.push("--   select public.app_set_password('u_admin1', 'PasswordBaruYangKuat');");
lines.push('-- ============================================================================');
lines.push('');

// --- Users -----------------------------------------------------------------
lines.push('-- 1. Akun awal -------------------------------------------------------------');
for (const part of chunk(SEED_USERS, 20)) {
  lines.push(
    'insert into public.users (id, name, email, role, nrp, department, password_hash) values'
  );
  lines.push(
    part
      .map(
        (u) =>
          `  (${s(u.id)}, ${s(u.name)}, ${s(u.email)}, ${s(u.role)}, ${s(u.nrp)}, ${s(u.department)}, extensions.crypt(${s(u.password ?? '')}, extensions.gen_salt('bf')))`
      )
      .join(',\n')
  );
  lines.push('on conflict do nothing;');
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
  lines.push('on conflict do nothing;');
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
  lines.push('on conflict do nothing;');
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
  lines.push('on conflict do nothing;');
  lines.push('');
}

lines.push('-- Selesai. Database siap dipakai aplikasi.');
lines.push('');

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, lines.join('\n'), 'utf-8');

// Salinan sebagai modul TS: aplikasi (Vite) dan skrip verifikasi (Node)
// memakai sumber yang sama tanpa bergantung pada import ?raw milik Vite.
const schemaPath = resolve(here, '../supabase/sql/01_schema.sql');
const baseSchemaText = readFileSync(schemaPath, 'utf-8');
// Login baru ikut ditempel di akhir skema: menjalankan ulang skema dari halaman
// Database tidak boleh membuka lagi penulisan akun dari browser.
const authPrepareText = readFileSync(resolve(here, '../supabase/sql/03_auth_prepare.sql'), 'utf-8');
const schemaText = `${baseSchemaText}\n${authPrepareText}`;
const seedText = readFileSync(outPath, 'utf-8');
const modulePath = resolve(here, '../src/lib/sqlText.ts');
writeFileSync(
  modulePath,
  [
    '// GENERATED FILE — jangan edit manual. Sumber: supabase/sql/*.sql',
    '// Regenerate: npm run db:sql',
    `export const SUPABASE_SQL_SCHEMA: string = ${JSON.stringify(schemaText)};`,
    '',
    `export const SUPABASE_SQL_SEED: string = ${JSON.stringify(seedText)};`,
    '',
    'export const SUPABASE_SQL_ALL: string = `${SUPABASE_SQL_SCHEMA}\\n\\n${SUPABASE_SQL_SEED}`;',
    '',
  ].join('\n'),
  'utf-8'
);

// Satu file siap tempel (skema + seed) untuk Supabase SQL Editor.
const installPath = resolve(here, '../supabase/sql/install.sql');
writeFileSync(
  installPath,
  [
    '-- SISBINOPS (Sistem Informasi Pembinaan Operasi) — INSTALASI LENGKAP (skema + katalog awal)',
    '-- Tempel seluruh file ini di Supabase Dashboard → SQL Editor → Run.',
    '-- Idempotent: aman dijalankan ulang.',
    '',
    schemaText,
    '',
    seedText,
  ].join('\n'),
  'utf-8'
);

// Berkas migrasi untuk Supabase CLI: `supabase db push --linked`.
// Nama berstempel tetap (bukan waktu generate) supaya regenerasi tidak
// menghasilkan migrasi baru; keduanya idempotent sehingga aman diulang.
const migrationsDir = resolve(here, '../supabase/migrations');
mkdirSync(migrationsDir, { recursive: true });
writeFileSync(
  resolve(migrationsDir, '20251201000000_init_schema.sql'),
  `${baseSchemaText}`,
  'utf-8'
);
writeFileSync(
  resolve(migrationsDir, '20251201000100_seed_catalog.sql'),
  `${seedText}`,
  'utf-8'
);

// Database yang sudah berjalan tidak menjalankan ulang init_schema, jadi blok
// RPC hemat egress juga diterbitkan sebagai migrasi sendiri (cukup tempel ini).
const egressBlock = baseSchemaText.match(/-- >>> EGRESS-RPC[\s\S]*-- <<< EGRESS-RPC\n/);
if (!egressBlock) throw new Error('Penanda EGRESS-RPC tidak ditemukan di 01_schema.sql');
writeFileSync(
  resolve(migrationsDir, '20270101000000_egress_rpc.sql'),
  `${egressBlock[0]}\n-- Minta PostgREST memuat ulang daftar fungsi.\nnotify pgrst, 'reload schema';\n`,
  'utf-8'
);

// Peralihan ke Supabase Auth (lihat README-DEPLOY.md untuk urutannya).
writeFileSync(resolve(migrationsDir, '20270102000000_auth_prepare.sql'), authPrepareText, 'utf-8');
writeFileSync(
  resolve(migrationsDir, '20270103000000_auth_lockdown.sql'),
  readFileSync(resolve(here, '../supabase/sql/04_auth_lockdown.sql'), 'utf-8'),
  'utf-8'
);

const bytes = Buffer.byteLength(lines.join('\n'));
console.log(
  `✓ ${outPath} + install.sql + supabase/migrations/*.sql + src/lib/sqlText.ts\n  ${INITIAL_REGISTERS.length} registers, ${INITIAL_FIELDS.length} fields, ` +
    `${INITIAL_REKAP_CONFIGS.length} rekap configs, ${SEED_USERS.length} users — ${(bytes / 1024).toFixed(1)} KB`
);
