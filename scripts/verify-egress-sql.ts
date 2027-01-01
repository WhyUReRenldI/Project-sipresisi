/**
 * Paritas SQL vs JavaScript untuk Rekap dan pencarian global.
 *
 * Mengisi data acak (kasus berantai, rujukan nomor, LP ganda, data terhapus)
 * lalu membandingkan app_rekap_page / app_search_records dengan perhitungan
 * lama di browser. MENULIS DATA, jadi hanya mau jalan ke PostgREST lokal.
 *
 * Jalankan: POSTGREST_URL=http://127.0.0.1:55433 ROWS=2000 SEED=42 npx tsx scripts/verify-egress-sql.ts
 */
import { createServer } from 'node:http';

const API = new URL(process.env.POSTGREST_URL || 'http://127.0.0.1:55433');
if (!['127.0.0.1', 'localhost', '[::1]'].includes(API.hostname)) {
  console.error('DITOLAK: skrip ini menulis data uji dan hanya boleh ke localhost.');
  process.exit(1);
}
const ROWS = Number(process.env.ROWS || 2000);

// supabase-js memanggil /rest/v1/*; PostgREST lokal melayani di akar.
const proxy = createServer((req, res) => {
  const chunks: Buffer[] = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    const headers: Record<string, string> = {};
    for (const k of ['content-type', 'prefer', 'accept', 'range', 'range-unit']) {
      if (req.headers[k]) headers[k] = String(req.headers[k]);
    }
    const up = await fetch(new URL(req.url!.replace('/rest/v1', ''), API), {
      method: req.method,
      headers,
      body: chunks.length ? Buffer.concat(chunks) : undefined,
    });
    res.statusCode = up.status;
    for (const k of ['content-type', 'content-range']) {
      const v = up.headers.get(k);
      if (v) res.setHeader(k, v);
    }
    res.end(Buffer.from(await up.arrayBuffer()));
  });
});
await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', () => r()));
process.env.VITE_SUPABASE_URL = `http://127.0.0.1:${(proxy.address() as any).port}`;
process.env.VITE_SUPABASE_ANON_KEY = 'lokal';

const { INITIAL_FIELDS, INITIAL_REGISTERS } = await import('../src/data/initialData');
const { store } = await import('../src/services/store');
const { filterAndSortRekapRows } = await import('../src/utils/rekapRows');
const db = await import('../src/lib/supabase');

let failures = 0;
const check = (name: string, ok: boolean, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!ok) failures++;
};

// --- Data acak deterministik ------------------------------------------------
let seed = Number(process.env.SEED || 42);
const rnd = (n: number) => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return (seed >> 8) % n;
};
const pick = <T,>(a: T[]): T => a[rnd(a.length)];
const WORDS = ['Pencurian', 'penipuan', 'BUDI', 'Siti', 'jalan raya', 'motor', 'a"b', '50%', 'x_y', '-'];
const regs = ['B1', 'B2', 'B3', 'B4', 'B5', 'B6', 'B10', 'R20', 'R23'];
const rows: any[] = [];
for (let i = 0; i < ROWS; i++) {
  const reg = pick(regs);
  const values: Record<string, any> = {};
  INITIAL_FIELDS.filter((f) => f.registerId === reg).forEach((f) => {
    const k = f.fieldKey;
    if (rnd(5) === 0) return;
    if (k === 'no_urut') values[k] = String(i + 1).padStart(3, '0');
    else if (k === 'no_lp') values[k] = pick(['', '-', '00', ` LP/${rnd(ROWS)}/2026 `, `lp/${rnd(ROWS)}/2026`]);
    else if (k.startsWith('no_')) values[k] = `${k}/${rnd(ROWS)}`;
    else if (/tanggal|tgl/.test(k)) values[k] = pick(['', `2026-${String(1 + rnd(12)).padStart(2, '0')}-${String(1 + rnd(28)).padStart(2, '0')}`]);
    else values[k] = pick(WORDS);
  });
  // Aplikasi selalu memberi nomor urut. Tanpa nomor sama sekali, urutan baris
  // lama bergantung pada urutan penelusuran sehingga tidak bisa dibandingkan.
  if (rnd(4) > 0 || !values.no_urut) values._sequence_number = i + 1;
  const prev = rows.length ? pick(rows) : null;
  const mode = prev ? rnd(6) : 9;
  rows.push({
    id: `rec_${String(rnd(1e6)).padStart(6, '0')}_${i}`,
    register_id: reg,
    values,
    created_by: 'uji',
    created_at: new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(),
    deleted_at: rnd(15) === 0 ? new Date().toISOString() : null,
    ref_record_id: mode === 0 ? prev.id : null,
    ref_register_code: mode === 1 ? prev.register_id : null,
    ref_key_value: mode === 1 ? String(prev.values.no_lp || prev.values.no_urut || '-') : null,
  });
}
await fetch(new URL('/records?id=neq.x', API), { method: 'DELETE' });
for (let i = 0; i < rows.length; i += 1000) {
  const r = await fetch(new URL('/records', API), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(rows.slice(i, i + 1000)),
  });
  if (!r.ok) throw new Error(await r.text());
}

await store.initSupabaseSync();
check('RPC hemat egress terpasang', db.getSchemaFeatures().egressRpc);

const s = store as any;
s.state.rekap = [
  ['k1', 'B1', 'no_lp'], ['k2', 'B1', 'perkara'], ['k3', 'B2', 'no_tahanan'], ['k4', 'B3', 'no_spdp'],
  ['k5', 'R23', 'no_surat'], ['k6', 'B1', 'no_urut'], ['k7', 'B10', 'tanggal'], ['k8', 'B6', 'tanggal'],
].map(([id, sourceRegisterId, sourceFieldKey], i) => ({
  id, label: id, sourceRegisterId, sourceFieldKey, displayOrder: i, isActive: true,
}));

await store.ensureAllRecords();
const js = store.getDynamicRekapMatrix();
// Urutan nilai di dalam satu sel dulu bergantung pada urutan cache, jadi
// dibandingkan sebagai himpunan.
const norm = (r: Record<string, string>) =>
  JSON.stringify(Object.keys(r).sort().map((k) => [k, k === '_rowIndex' ? r[k] : r[k].split(', ').sort()]));

const cases: any[] = [
  {}, { sortMode: 'seq_desc' }, { search: 'budi' }, { search: 'a"b' }, { search: '50%' }, { search: 'x_y' },
  { search: 'tidak ada sama sekali' }, { sortMode: 'seq_asc', search: 'lp/1' },
];
for (const c of cases) {
  const t = performance.now();
  const res = await store.queryRekapPage({ sortMode: 'default', ...c, page: 1, pageSize: 1_000_000 });
  const ms = Math.round(performance.now() - t);
  const exp = filterAndSortRekapRows(js.rows, { sortMode: 'default', ...c });
  const bad = exp.findIndex((r, i) => !res.rows[i] || norm(r) !== norm(res.rows[i]));
  check(
    `rekap ${JSON.stringify(c)}`,
    res.source === 'server' && res.total === exp.length && res.rows.length === exp.length && res.maxRows === js.maxRows && bad === -1,
    `${res.total}/${exp.length} baris, ${ms}ms${bad >= 0 ? ` beda di ${bad}: ${norm(exp[bad])} vs ${res.rows[bad] && norm(res.rows[bad])}` : ''}`
  );
}
// Tanggal memakai sel bertanggal pertama; sel gabungan bisa berbeda urutan
// nilainya, jadi yang diuji adalah baris bertanggal tunggal.
const single = (r: Record<string, string>) => !r.k7.includes(',') && !r.k8.includes(',');
for (const c of [{ startDate: '2026-03-01', endDate: '2026-06-30' }, { sortMode: 'date_asc' }, { sortMode: 'date_desc' }] as any[]) {
  const res = await store.queryRekapPage({ sortMode: 'default', ...c, page: 1, pageSize: 1_000_000 });
  const got = res.rows.filter(single).map((r) => r._rowIndex).join();
  const exp = filterAndSortRekapRows(js.rows, { sortMode: 'default', ...c }).filter(single).map((r) => r._rowIndex).join();
  check(`rekap ${JSON.stringify(c)}`, got === exp, `${res.total} baris`);
}
const p2 = await store.queryRekapPage({ sortMode: 'default', page: 3, pageSize: 7 });
check('rekap halaman 3', p2.rows.length === 7 && p2.rows[0]._rowIndex === js.rows[14]._rowIndex);

for (const q of ['budi', 'LP/1', '50%', 'x_y', 'a"b', 'zzz', ' siti ']) {
  const t = performance.now();
  const got = await store.searchGlobalRemote(q, 100);
  const ms = Math.round(performance.now() - t);
  const exp = store.searchGlobal(q, 100);
  const key = (r: any) => `${r.recordId}|${r.fieldKey}|${r.value}|${Object.keys(r.recordValues).length}`;
  const all = new Set(store.searchGlobal(q, 1e9).results.map(key));
  check(
    `cari ${JSON.stringify(q)}`,
    got.total === exp.total && got.results.length === exp.results.length && got.results.every((r) => all.has(key(r))),
    `${got.total}/${exp.total}, ${ms}ms`
  );
}

// --- Indeks ringan, undo impor, dan hitungan edit ---------------------------
s.allRecordsLoaded = false;
s.loadedRegisterIds.clear();
const full = store.getRecords('B1');
s.state.records = [];
check('indeks register termuat', await store.ensureRegisterIndex('B1'));
check('indeks register lengkap', s.lightRecords('B1').length === full.length, `${full.length} baris`);
const light = store.getRegisterNextSequenceNumber('B1').nextNum;
s.state.records = full;
s.loadedRegisterIds.add('B1');
check('nomor urut berikutnya sama dengan data penuh', light === store.getRegisterNextSequenceNumber('B1').nextNum, String(light));
s.loadedRegisterIds.clear();
s.state.records = [];

s.getCurrentUser = () => ({ id: 'u1', name: 'Uji', email: 'uji', role: 'ADMIN' });
const row = (n: number) => ({ no_lp: `LP/IMPOR/${n}`, no_urut: String(90000 + n), _sequence_number: 90000 + n });
const imp1 = await store.importRecordsBulk('B1', [row(1), row(2), row(3)]);
check('impor baru', imp1.success && imp1.count === 3, imp1.message);
const imp2 = await store.importRecordsBulk('B1', [row(2), row(4)]);
check('impor melewati duplikat', imp2.count === 1 && imp2.skipped === 1, imp2.message);
check('hitungan edit batch', (await store.fetchImportBatchEditedCount(imp1.batchId!)) === 0);
const undo = await store.undoImportBatch(imp1.batchId!);
check('undo impor tanpa mengunduh data', undo.success && undo.count === 3, undo.message);
const left = await (await fetch(new URL(`/records?select=id&deleted_at=is.null&import_batch_id=eq.${imp1.batchId}`, API))).json();
check('data batch benar-benar terhapus', left.length === 0);
const imp3 = await store.importRecordsBulk('B1', [row(2)]);
check('nomor bisa diimpor lagi setelah undo', imp3.count === 1, imp3.message);

console.log(failures ? `\n${failures} TES GAGAL` : '\nSEMUA TES LULUS');
process.exit(failures ? 1 : 0);
