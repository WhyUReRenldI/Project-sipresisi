/**
 * Verifikasi CRUD register terhadap Supabase.
 *
 * HANYA memakai satu id sintetis (ZZVERIFY) dan menghapusnya di akhir.
 * Tidak pernah menyentuh register/data produksi.
 *
 * Jalankan (akun ADMIN):
 *   VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... VERIFY_LOGIN=... VERIFY_PASSWORD=... npx tsx scripts/verify-register-crud.ts   (hanya localhost)
 */
import { restHeaders, verifyEnv } from './verify-login';

const { url: SUPABASE_URL, key: SUPABASE_KEY, login, password } = verifyEnv({ writes: true });
const TEST_ID = 'ZZVERIFY';

(globalThis as any).window = globalThis;
(globalThis as any).window.__APP_ENV__ = {
  VITE_SUPABASE_URL: SUPABASE_URL,
  VITE_SUPABASE_ANON_KEY: SUPABASE_KEY,
};
(globalThis as any).document = {
  addEventListener() {},
  removeEventListener() {},
  visibilityState: 'visible',
};
(globalThis as any).localStorage = {
  store: new Map<string, string>(),
  getItem(k: string) { return this.store.has(k) ? this.store.get(k)! : null; },
  setItem(k: string, v: string) { this.store.set(k, String(v)); },
  removeItem(k: string) { this.store.delete(k); },
  clear() { this.store.clear(); },
  key(i: number) { return Array.from(this.store.keys())[i] ?? null; },
  get length() { return this.store.size; },
};
// supabase-js butuh WebSocket di Node.
globalThis.WebSocket = (await import('ws')).WebSocket as any;

const db = await import('../src/lib/supabase');
const signedIn = await db.loginWithPassword(login, password);
if (!signedIn.ok) {
  console.error(`BERHENTI: login gagal: ${signedIn.error}`);
  process.exit(1);
}
const headers = await restHeaders();

let failures = 0;
function check(name: string, ok: boolean, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!ok) failures++;
}

async function readRegister(id: string) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/registers?select=*&id=eq.${encodeURIComponent(id)}`, { headers });
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) ? rows[0] : undefined;
}
async function readFields(id: string) {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/fields?select=id,field_label&register_id=eq.${encodeURIComponent(id)}`,
    { headers }
  );
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) ? rows : [];
}
async function cleanup() {
  await fetch(`${SUPABASE_URL}/rest/v1/fields?register_id=eq.${encodeURIComponent(TEST_ID)}`, { method: 'DELETE', headers });
  await fetch(`${SUPABASE_URL}/rest/v1/registers?id=eq.${encodeURIComponent(TEST_ID)}`, { method: 'DELETE', headers });
}

await cleanup(); // pastikan bersih dari percobaan sebelumnya

// ---------- CREATE ----------
const created = await db.upsertRegistersToSupabase([
  { id: TEST_ID, code: TEST_ID, name: 'Register Verifikasi', category: 'Register Tambahan', displayOrder: 999, isActive: true },
]);
check('CREATE register sukses', created === true);
const afterCreate = await readRegister(TEST_ID);
check('baris register ada di DB', !!afterCreate, afterCreate?.name);
check('nama tersimpan benar', afterCreate?.name === 'Register Verifikasi');
check('kategori tersimpan benar', afterCreate?.category === 'Register Tambahan');

const fieldsOk = await db.upsertFieldsToSupabase([
  { id: `f_${TEST_ID}_1`, registerId: TEST_ID, fieldKey: 'no_urut', fieldLabel: 'NO URUT', fieldType: 'text', displayOrder: 1, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
]);
check('CREATE kolom register sukses', fieldsOk === true);
check('kolom tersimpan di DB', (await readFields(TEST_ID)).length === 1);

// ---------- UPDATE ----------
const updated = await db.upsertRegistersToSupabase([
  { id: TEST_ID, code: TEST_ID, name: 'Register Verifikasi (diubah)', category: 'B1-B19', displayOrder: 998, isActive: false },
]);
check('UPDATE register sukses', updated === true);
const afterUpdate = await readRegister(TEST_ID);
check('nama berubah di DB', afterUpdate?.name === 'Register Verifikasi (diubah)', afterUpdate?.name);
check('kategori berubah di DB', afterUpdate?.category === 'B1-B19');
check('display_order berubah di DB', Number(afterUpdate?.display_order) === 998, String(afterUpdate?.display_order));
check('is_active berubah di DB', afterUpdate?.is_active === false, String(afterUpdate?.is_active));
check('tidak ada duplikat baris', (await fetch(`${SUPABASE_URL}/rest/v1/registers?select=id&id=eq.${TEST_ID}`, { headers }).then((r) => r.json())).length === 1);

// ---------- DELETE ----------
const deleted = await db.deleteRegisterFromSupabase(TEST_ID);
check('DELETE register sukses', deleted === true);
check('baris register hilang dari DB', (await readRegister(TEST_ID)) === undefined);
check('kolomnya ikut terhapus', (await readFields(TEST_ID)).length === 0);

// ---------- FETCH ----------
const all = await db.fetchRegistersFromSupabase();
check('fetchRegistersFromSupabase mengembalikan data', !!all && all.length > 0, `${all?.length ?? 0} register`);
check('register bawaan ada (B1)', !!all?.some((r) => r.code === 'B1'));
check('register tambahan ada (R20)', !!all?.some((r) => r.code === 'R20'));
check('tidak ada sisa baris uji', !all?.some((r) => r.id === TEST_ID));

await cleanup();
console.log(failures === 0 ? '\nSEMUA TES LULUS' : `\n${failures} TES GAGAL`);
process.exit(failures === 0 ? 0 : 1);
