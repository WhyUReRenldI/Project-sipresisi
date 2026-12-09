/**
 * Verifikasi sinkronisasi: store ⇄ Supabase (baca & tulis sungguhan).
 *
 * - Hanya memakai satu id sintetis (ZZVERIFY) dan menghapusnya kembali.
 * - Tidak menyentuh baris milik pengguna.
 *
 * Jalankan:
 *   VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... npx tsx scripts/verify-sync.ts
 */
class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string) {
    return this.map.has(k) ? this.map.get(k)! : null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, String(v));
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  clear() {
    this.map.clear();
  }
  key(i: number) {
    return Array.from(this.map.keys())[i] ?? null;
  }
  get length() {
    return this.map.size;
  }
}

const URL_ = process.env.VITE_SUPABASE_URL || '';
const KEY_ = process.env.VITE_SUPABASE_ANON_KEY || '';

if (!URL_ || !KEY_) {
  console.log('SKIP: set VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY.');
  process.exit(0);
}

// supabase-js butuh WebSocket untuk realtime; Node < 22 belum punya bawaan.
try {
  const wsModule: any = await import('ws');
  (globalThis as any).WebSocket = wsModule.WebSocket ?? wsModule.default ?? wsModule;
} catch {
  console.warn('ws tidak tersedia — realtime dinonaktifkan di harness.');
}

const storage = new MemoryStorage();
(globalThis as any).localStorage = storage;
(globalThis as any).window = globalThis;
(globalThis as any).addEventListener = () => {};
(globalThis as any).removeEventListener = () => {};
(globalThis as any).document = {
  addEventListener() {},
  removeEventListener() {},
  visibilityState: 'visible',
};
Object.defineProperty(globalThis, 'navigator', {
  value: { onLine: true },
  configurable: true,
});
(globalThis as any).__APP_ENV__ = {
  VITE_SUPABASE_URL: URL_,
  VITE_SUPABASE_ANON_KEY: KEY_,
};
(globalThis as any).window.__APP_ENV__ = (globalThis as any).__APP_ENV__;

const headers = {
  apikey: KEY_,
  Authorization: `Bearer ${KEY_}`,
  'Content-Type': 'application/json',
};

let failures = 0;
function check(name: string, ok: boolean, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!ok) failures++;
}

async function dbRecord(id: string): Promise<any | undefined> {
  const res = await fetch(
    `${URL_}/rest/v1/records?select=id,register_id,values,deleted_at&id=eq.${encodeURIComponent(id)}`,
    { headers }
  );
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) ? rows[0] : undefined;
}

async function dbRecordCount(registerId: string): Promise<number> {
  const res = await fetch(
    `${URL_}/rest/v1/records?select=id&deleted_at=is.null&register_id=eq.${encodeURIComponent(registerId)}`,
    { headers }
  );
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) ? rows.length : 0;
}

async function main() {
  const { store } = await import('../src/services/store');

  // Sesi admin sintetis: menguji jalur CRUD tanpa menyimpan password.
  storage.setItem(
    'app_session_v2',
    JSON.stringify({
      userId: 'u_admin1',
      name: 'Verifikasi Otomatis',
      email: 'admin1',
      role: 'ADMIN',
      token: 'verify',
      expiresAt: Date.now() + 60 * 60 * 1000,
    })
  );

  await store.initSupabaseSync();

  const health = store.getDatabaseHealth();
  check('Database terbaca', Boolean(health?.reachable), health?.error || '');

  const registers = store.getRegisters();
  check('Register dimuat dari Supabase', registers.length > 20, `${registers.length} register`);

  const b1Fields = store.getFieldsByRegisterId('B1');
  check('Kolom B1 dimuat dari Supabase', b1Fields.length > 3, `${b1Fields.length} kolom`);

  const users = store.getUsers();
  check('Akun dimuat dari Supabase', users.length > 0, `${users.length} akun`);
  check(
    'Tidak ada password di cache klien',
    users.every((u) => !('password' in (u as any)))
  );
  check('Flag auth lama sudah dihapus', storage.getItem('app_data_is_auth_v4') === null);
  check('Sesi hanya menyimpan identitas', !storage.getItem('app_session_v2')!.includes('password'));
  check(
    'Tidak ada data register di localStorage',
    storage.getItem('app_data_records_v3') === null &&
      storage.getItem('app_data_registers_v1') === null &&
      storage.getItem('app_data_fields_v3') === null &&
      storage.getItem('app_data_users_v4') === null
  );

  // ---------- CREATE ----------
  const marker = `ZZVERIFY-${Date.now()}`;
  const before = await dbRecordCount('R37');
  const created = store.createRecord('R37', {
    no_surat: marker,
    tanggal: new Date().toISOString().slice(0, 10),
    keterangan: 'Baris uji otomatis — aman dihapus',
  });
  check('createRecord langsung terlihat di UI', Boolean(store.getRecordById(created.id)));

  await new Promise((r) => setTimeout(r, 2000));
  const remoteCreated = await dbRecord(created.id);
  check('createRecord tersimpan di Supabase', Boolean(remoteCreated), remoteCreated ? 'ada' : 'tidak ada');

  // ---------- REFRESH ----------
  await store.refreshAll();
  check('Record bertahan setelah hydrate ulang', Boolean(store.getRecordById(created.id)));

  // ---------- DELETE ----------
  const deleted = store.deleteRecord(created.id);
  check('deleteRecord diterima', deleted === true);
  check('Record hilang dari UI seketika', !store.getRecordById(created.id));

  await new Promise((r) => setTimeout(r, 2000));
  const remoteAfterDelete = await dbRecord(created.id);
  check('Record ditandai terhapus di Supabase', Boolean(remoteAfterDelete?.deleted_at));

  // Simulasi render + poll berulang: tidak boleh muncul lagi.
  for (let i = 0; i < 5; i++) store.getAllRecords();
  await store.refreshAll();
  check('Record tidak muncul lagi setelah hydrate', !store.getRecordById(created.id));

  const after = await dbRecordCount('R37');
  check('Jumlah baris R37 kembali seperti semula', after === before, `${before} -> ${after}`);

  // ---------- CLEANUP ----------
  if (remoteCreated) {
    await fetch(`${URL_}/rest/v1/records?id=eq.${encodeURIComponent(created.id)}`, {
      method: 'DELETE',
      headers,
    });
  }
  await fetch(
    `${URL_}/rest/v1/audit_logs?record_id=eq.${encodeURIComponent(created.id)}`,
    { method: 'DELETE', headers }
  );

  console.log(`\n${failures === 0 ? 'SEMUA LULUS' : `${failures} GAGAL`} (${failures === 0 ? 'OK' : 'FAIL'})`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('Harness error:', err);
  process.exit(1);
});
