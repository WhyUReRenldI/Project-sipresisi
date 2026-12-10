# Supabase Migrations

Supabase adalah satu-satunya database aplikasi. Semua data bisnis (users,
registers, fields, records, rekap configs, audit logs) disimpan di Supabase.
Aplikasi tidak menulis data bisnis ke `localStorage`.

## Urutan migration

| File | Isi |
| --- | --- |
| `20261210000000_init_schema.sql` | Tabel, index, trigger `updated_at`, RLS policy, grant, dan Realtime publication. |
| `20261210000001_seed_initial_data.sql` | Seed data awal (7 user, 38 register, 315 kolom, 59 record, 5 kolom rekap). Idempotent. |
| `20261210000002_migrate_local_data.sql` | Fungsi `import_legacy_backup(jsonb)` untuk memindahkan backup JSON lama dari browser ke Supabase. |

## Cara menjalankan

### Opsi A - Supabase CLI (disarankan)

```bash
npm install -g supabase
supabase login
supabase link --project-ref <PROJECT_REF>
supabase db push
```

### Opsi B - SQL Editor

Buka **SQL Editor** di dashboard Supabase, lalu jalankan isi ketiga file di atas
secara berurutan.

## Migrasi data lama dari localStorage

Versi lama aplikasi menyimpan data di browser. Ada dua cara memindahkannya:

1. **Otomatis**: saat aplikasi versi baru pertama kali dijalankan dan tabel
   Supabase masih kosong, `src/lib/legacyMigration.ts` membaca key localStorage
   lama, meng-upload ke Supabase, lalu menghapus key tersebut.

2. **Manual**: buka DevTools Console pada aplikasi lama dan jalankan:

   ```js
   copy(JSON.stringify({
     users: JSON.parse(localStorage.getItem('app_data_users_v4') || '[]'),
     registers: JSON.parse(localStorage.getItem('app_data_registers_v1') || '[]'),
     fields: JSON.parse(localStorage.getItem('app_data_fields_v3') || '[]'),
     records: JSON.parse(localStorage.getItem('app_data_records_v3') || '[]'),
     rekapConfigs: JSON.parse(localStorage.getItem('app_data_rekap_configs_v1') || '[]')
   }))
   ```

   Lalu di SQL Editor Supabase:

   ```sql
   SELECT public.import_legacy_backup('<TEMPEL_JSON_DI_SINI>'::jsonb);
   ```

Setelah migrasi, hapus data lama dari browser (formula di atas sudah menghapus
key lama). Aplikasi baru hanya memakai `sessionStorage` untuk ID sesi login.

## Regenerate seed

Jika data default di `src/data/initialData.ts` berubah:

```bash
npm run db:generate-seed
```
