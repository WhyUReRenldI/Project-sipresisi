/**
 * Regresi: data yang dihapus tidak boleh muncul lagi.
 *
 * Bug asli:
 *  - getAllRecords() men-seed ulang INITIAL_RECORDS setiap id hilang dari
 *    localStorage, jadi baris yang dihapus langsung hidup lagi.
 *  - pollSupabaseData() menganggap baris remote yang tidak ada di lokal sebagai
 *    "record baru dari device lain" dan memasukkannya kembali.
 *
 * Jalankan: npx tsx scripts/verify-delete-fix.ts
 */

// --- localStorage + window palsu (store hanya butuh ini) -------------------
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

const { store } = await import('../src/services/store');
const { INITIAL_RECORDS } = await import('../src/data/initialData');

let failures = 0;
function check(name: string, ok: boolean, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!ok) failures++;
}

// Login sebagai ADMIN (syarat deleteRecord).
store.login('admin1', 'admin');
check('login admin', store.getCurrentUser()?.role === 'ADMIN');

// Ambil satu record B1 hasil seed (inilah yang tadinya hidup lagi).
const seedB1 = INITIAL_RECORDS.find((r) => r.registerId === 'B1')!;
check('seed B1 ditemukan', !!seedB1, seedB1.id);

// Pastikan baris itu ada dulu.
store.getAllRecords();
check('baris ada sebelum dihapus', store.getRecords('B1').some((r) => r.id === seedB1.id));

// Hapus.
check('deleteRecord sukses', store.deleteRecord(seedB1.id) === true);
check('hilang dari getRecords', !store.getRecords('B1').some((r) => r.id === seedB1.id));

// Simulasi render/poll berikutnya: getAllRecords() dipanggil berkali-kali.
for (let i = 0; i < 5; i++) store.getAllRecords();
check(
  'tetap hilang setelah getAllRecords() dipanggil ulang',
  !store.getRecords('B1').some((r) => r.id === seedB1.id)
);
check(
  'tidak ikut ter-seed ulang di getAllRecords()',
  !store.getAllRecords().some((r) => r.id === seedB1.id)
);

// Hapus baris non-seed (hasil input user) juga.
const created = store.createRecord('B1', { no_lp: 'LP/TEST/2026', perkara: 'uji hapus' });
check('baris baru dibuat', store.getRecords('B1').some((r) => r.id === created.id));
store.deleteRecord(created.id);
for (let i = 0; i < 3; i++) store.getAllRecords();
check('baris buatan user tetap terhapus', !store.getRecords('B1').some((r) => r.id === created.id));

// Data lain tidak boleh ikut terhapus.
check('baris B1 lain masih ada', store.getRecords('B1').length > 0, `${store.getRecords('B1').length} baris`);

console.log(failures === 0 ? '\nSEMUA TES LULUS' : `\n${failures} TES GAGAL`);
process.exit(failures === 0 ? 0 : 1);
