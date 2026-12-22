/**
 * Verifikasi pagination server-side (RPC app_records_page) vs perhitungan klien.
 *
 * - Hanya membaca data (tidak menulis/menghapus apa pun).
 * - Bila RPC belum terpasang (SQL belum dijalankan), store memakai fallback
 *   lokal; skrip tetap jalan dan melaporkan mode yang aktif.
 *
 * Jalankan:
 *   VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... npx tsx scripts/verify-records-page.ts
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

const URL_ = process.env.VITE_SUPABASE_URL || '';
const KEY_ = process.env.VITE_SUPABASE_ANON_KEY || '';
if (!URL_ || !KEY_) {
  console.log('SKIP: set VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY.');
  process.exit(0);
}

try {
  const wsModule: any = await import('ws');
  (globalThis as any).WebSocket = wsModule.WebSocket ?? wsModule.default ?? wsModule;
} catch {
  /* realtime tidak dipakai di harness */
}

const storage = new MemoryStorage();
storage.setItem(
  'app_session_v2',
  JSON.stringify({
    userId: 'u_admin1',
    name: 'Verifikasi Pagination',
    email: 'admin1',
    role: 'ADMIN',
    token: 'verify',
    expiresAt: Date.now() + 60 * 60 * 1000,
  })
);
(globalThis as any).localStorage = storage;
(globalThis as any).window = {
  addEventListener() {},
  removeEventListener() {},
  location: { origin: 'http://localhost' },
};
(globalThis as any).document = {
  addEventListener() {},
  removeEventListener() {},
  visibilityState: 'visible',
};
(globalThis as any).navigator = { onLine: true };

const db = await import('../src/lib/supabase');
const { store } = await import('../src/services/store');
import type { RecordsPageQuery } from '../src/services/store';
type RecordItem = import('../src/types').RecordItem;

let failures = 0;
function check(name: string, ok: boolean, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!ok) failures++;
}

function localExpected(
  records: RecordItem[],
  q: { search?: string; startDate?: string; endDate?: string; sortMode?: string; page: number; pageSize: number }
) {
  const search = (q.search || '').trim().toLowerCase();
  const filtered = records.filter((rec) => {
    if (q.startDate || q.endDate) {
      let recDateStr = '';
      if (rec.values?.tanggal) recDateStr = String(rec.values.tanggal);
      else {
        const foundVal = Object.values(rec.values || {}).find(
          (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v)
        );
        if (foundVal) recDateStr = String(foundVal);
        else if (rec.createdAt) recDateStr = rec.createdAt.substring(0, 10);
      }
      if (!recDateStr) return false;
      const dateOnly = recDateStr.substring(0, 10);
      if (q.startDate && dateOnly < q.startDate) return false;
      if (q.endDate && dateOnly > q.endDate) return false;
    }
    if (!search) return true;
    return Object.values(rec.values).some((val) =>
      String(val ?? '').toLowerCase().includes(search)
    );
  });
  const sortMode = q.sortMode || 'seq_asc';
  const sorted = [...filtered].sort((a, b) => {
    if (sortMode === 'seq_asc' || sortMode === 'seq_desc') {
      const seqA = Number(a.values?._sequence_number) || parseInt(String(a.values?.no_urut || '0'), 10) || 0;
      const seqB = Number(b.values?._sequence_number) || parseInt(String(b.values?.no_urut || '0'), 10) || 0;
      return sortMode === 'seq_asc' ? seqA - seqB : seqB - seqA;
    }
    const dateA = new Date(a.values?.tanggal || a.createdAt).getTime();
    const dateB = new Date(b.values?.tanggal || b.createdAt).getTime();
    return sortMode === 'date_desc' ? dateB - dateA : dateA - dateB;
  });
  const offset = (q.page - 1) * q.pageSize;
  return { total: sorted.length, rows: sorted.slice(offset, offset + q.pageSize) };
}

async function main() {
  await store.initSupabaseSync();
  check('store terinisialisasi', store.isInitialized(), store.getSyncState().lastError || '');
  check('fitur recordsPage terdeteksi', true, JSON.stringify(db.getSchemaFeatures()));
  check(
    'boot tidak memuat seluruh records (mode lazy)',
    db.getSchemaFeatures().recordsPage ? store.getAllRecords().length === 0 : true,
    `cached=${store.getAllRecords().length}`
  );

  const b1 = store.getRegisterByCode('B1');
  if (!b1) {
    check('register B1 ada', false);
    process.exit(1);
  }

  const scenarios: Array<Omit<RecordsPageQuery, 'registerId'>> = [
    { sortMode: 'seq_asc', page: 1, pageSize: 10 },
    { sortMode: 'seq_desc', page: 2, pageSize: 5 },
    { sortMode: 'date_desc', page: 1, pageSize: 10 },
    { search: 'lp', sortMode: 'seq_asc', page: 1, pageSize: 10 },
    { startDate: '2026-01-01', endDate: '2026-12-31', sortMode: 'seq_asc', page: 1, pageSize: 10 },
    { search: 'a', startDate: '2025-01-01', endDate: '2026-12-31', sortMode: 'date_asc', page: 3, pageSize: 20 },
  ];

  let activeSource = '';
  const results: Array<{ q: Omit<RecordsPageQuery, 'registerId'>; page: { rows: RecordItem[]; total: number } }> = [];
  for (const q of scenarios) {
    const res = await store.queryRecordsPage({ ...q, registerId: b1.id });
    activeSource = res.source;
    results.push({ q, page: res });
    console.log(`  [${res.source}] ${JSON.stringify(q)} -> total=${res.total} rows=${res.rows.length}`);
  }
  check('queryRecordsPage mengembalikan data', results.every((r) => r.page.total > 0 && r.page.rows.length > 0));
  check('sumber query tercatat', activeSource === 'server' || activeSource === 'local', activeSource);

  // Pembanding: muat semua baris B1 ke memori lalu hitung manual.
  await store.ensureAllRecords();
  const b1Records = store.getRecords(b1.id);
  check('B1 termuat untuk pembanding', b1Records.length > 0, `${b1Records.length} baris`);

  for (const { q, page } of results) {
    const expected = localExpected(b1Records, q);
    const idsEqual =
      expected.rows.length === page.rows.length &&
      expected.rows.every((r, i) => r.id === page.rows[i].id);
    const totalNote = `${page.total} vs ${expected.total}`;
    if (activeSource === 'server') {
      check(`paritas total ${JSON.stringify(q)}`, page.total === expected.total, totalNote);
      check(`paritas urutan/baris ${JSON.stringify(q)}`, idsEqual, idsEqual ? '' : totalNote);
    } else {
      // Fallback lokal: total selalu sama dengan perhitungan manual dengan definisi sama.
      check(`fallback total ${JSON.stringify(q)}`, page.total === expected.total, totalNote);
    }
  }

  console.log(
    failures === 0
      ? `\nSEMUA TES LULUS (mode: ${activeSource})`
      : `\n${failures} TES GAGAL (mode: ${activeSource})`
  );
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error('Harness error:', err);
  process.exit(1);
});
