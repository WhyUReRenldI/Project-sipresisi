/**
 * Verifikasi CRUD register (register utama & register tambahan) benar-benar
 * tersambung ke Supabase, dan penghapusannya "lengket".
 *
 * Jalankan: npx tsx scripts/verify-register-crud.ts
 */

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
  removeItem(k: string) { this.map.delete(k); }
  clear() { this.map.clear(); }
  key(i: number) { return Array.from(this.map.keys())[i] ?? null; }
  get length() { return this.map.size; }
}

const storage = new MemoryStorage();
(globalThis as any).localStorage = storage;
(globalThis as any).window = globalThis;
(globalThis as any).document = {
  addEventListener() {},
  removeEventListener() {},
  visibilityState: 'visible',
};

// Kredensial publik yang sama dengan yang dipakai app di produksi.
const SUPABASE_URL = 'https://hnwmeukrxevvasvayvqu.supabase.co';
const SUPABASE_KEY = 'sb_publishable_0DEqoqHhoKPcvz83aX-E4Q_lAFXrPAH';
const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` };

const { store } = await import('../src/services/store');

let failures = 0;
function check(name: string, ok: boolean, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!ok) failures++;
}

async function dbRegister(id: string) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/registers?select=*&id=eq.${encodeURIComponent(id)}`, { headers });
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) ? rows[0] : undefined;
}
async function dbFieldCount(registerId: string) {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/fields?select=id&register_id=eq.${encodeURIComponent(registerId)}`,
    { headers }
  );
  const rows = await res.json().catch(() => []);
  return Array.isArray(rows) ? rows.length : 0;
}

store.login('admin1', 'admin');

// ---------- 1. CREATE ----------
const CODE = 'ZZVERIFY';
const created = store.addRegister({ code: CODE, name: 'Register Verifikasi Otomatis', category: 'Register Tambahan' });
check('addRegister sukses di lokal', created.success === true, created.message);
check('register muncul di getRegisters()', store.getRegisters().some((r) => r.code === CODE));

await new Promise((r) => setTimeout(r, 2500)); // beri waktu upsert
const dbCreated = await dbRegister(CODE);
check('register masuk tabel registers Supabase', !!dbCreated, dbCreated ? dbCreated.name : 'tidak ada');
check('nama register di DB benar', dbCreated?.name === 'Register Verifikasi Otomatis');
check('kolom default ikut dibuat di DB', (await dbFieldCount(CODE)) >= 5, `${await dbFieldCount(CODE)} kolom`);

// ---------- 2. UPDATE ----------
store.updateRegister(CODE, { name: 'Register Verifikasi (diubah)' });
await new Promise((r) => setTimeout(r, 2500));
const dbUpdated = await dbRegister(CODE);
check('updateRegister tersimpan di DB', dbUpdated?.name === 'Register Verifikasi (diubah)', dbUpdated?.name);

// ---------- 3. DELETE ----------
check('deleteRegister sukses', store.deleteRegister(CODE) === true);
check('hilang dari getRegisters()', !store.getRegisters().some((r) => r.code === CODE));

// Simulasi render + polling berulang: harus tetap hilang.
for (let i = 0; i < 5; i++) store.getRegisters();
check('tidak distub ulang dari INITIAL_REGISTERS', !store.getRegisters().some((r) => r.code === CODE));

await new Promise((r) => setTimeout(r, 3000));
check('terhapus dari tabel registers Supabase', (await dbRegister(CODE)) === undefined);
check('kolomnya ikut terhapus dari DB', (await dbFieldCount(CODE)) === 0, `${await dbFieldCount(CODE)} sisa`);

// ---------- 4. Register bawaan juga harus bisa dihapus permanen ----------
const builtin = store.getRegisters().find((r) => r.code === 'B19');
check('register bawaan B19 ada', !!builtin);
if (builtin) {
  store.deleteRegister('B19');
  for (let i = 0; i < 5; i++) store.getRegisters();
  check('B19 tetap terhapus (tidak distub lagi)', !store.getRegisters().some((r) => r.code === 'B19'));
}

// ---------- 5. Data lain tidak ikut rusak ----------
check('register lain masih utuh', store.getRegisters().length > 30, `${store.getRegisters().length} register`);

console.log(failures === 0 ? '\nSEMUA TES LULUS' : `\n${failures} TES GAGAL`);
process.exit(failures === 0 ? 0 : 1);
