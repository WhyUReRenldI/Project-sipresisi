/**
 * Penjaga egress: memakai server tiruan di memori (tanpa database) dan
 * menghitung request yang dikirim store saat banyak perubahan realtime masuk.
 *
 * Jalankan: npm run verify:egress
 */
import { createServer } from 'node:http';
import { INITIAL_FIELDS, INITIAL_REGISTERS, INITIAL_REKAP_CONFIGS } from '../src/data/initialData';

const snake = (o: any) =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase()), v]));
const T0 = '2026-01-01T00:00:00Z';
const records = Array.from({ length: 400 }, (_, i) => ({
  id: `rec_${String(i).padStart(5, '0')}`,
  register_id: i % 2 ? 'B1' : 'B2',
  values: { _sequence_number: i + 1, no_urut: String(i + 1), no_lp: `LP/${i}`, perkara: 'x'.repeat(300) },
  created_at: T0,
  updated_at: T0,
  deleted_at: null,
}));

const profile = { id: 'u_uji', name: 'Uji', email: 'uji', role: 'ADMIN' };

let log: string[] = [];
const server = createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    const url = new URL(req.url!, 'http://x');
    const name = url.pathname.split('/').pop()!;
    if (url.pathname.startsWith('/auth/v1/')) {
      res.setHeader('content-type', 'application/json');
      const expires_in = 3600;
      return res.end(JSON.stringify({
        access_token: 'e30.e30.e30', refresh_token: 'tiruan', token_type: 'bearer', expires_in,
        expires_at: Math.floor(Date.now() / 1000) + expires_in, user: { id: 'auth-tiruan' },
      }));
    }
    if (req.method === 'HEAD' || (req.method !== 'GET' && !url.pathname.includes('/rpc/'))) {
      log.push(`${req.method} ${name}`);
      res.statusCode = 201;
      return res.end();
    }
    if (name === 'websocket') return res.writeHead(404).end();
    const select = url.searchParams.get('select') || '';
    log.push(name === 'records' ? `records:${select === '*' ? 'FULL' : 'light'}` : name);
    let out: any = [];
    if (name === 'app_db_status') {
      out = Object.fromEntries(
        ['users', 'registers', 'fields', 'records', 'audit_logs', 'rekap_configs', 'import_batches',
          'dedup_columns', 'auth_rpc', 'records_page_rpc', 'egress_rpc'].map((k) => [k, true])
      );
    } else if (name === 'app_current_user') out = profile;
    else if (name === 'users') out = [profile];
    else if (name === 'registers') out = INITIAL_REGISTERS.map(snake);
    else if (name === 'fields') out = INITIAL_FIELDS.map(snake);
    else if (name === 'rekap_configs') out = INITIAL_REKAP_CONFIGS.map(snake);
    else if (name === 'app_records_page') out = { total: 200, rows: records.slice(0, 10) };
    else if (name === 'app_rekap_page') out = { total: 0, max_rows: 0, rows: [] };
    else if (name === 'app_search_records') out = { total: 0, hits: [], records: {} };
    else if (name === 'records') {
      const reg = url.searchParams.get('register_id')?.slice(3);
      const after = url.searchParams.get('id')?.slice(3) || '';
      out = records
        .filter((r) => (!reg || r.register_id === reg) && r.id > after)
        .map((r) => ({ id: r.id, seq: r.values._sequence_number, no_urut: r.values.no_urut, identity: r.values.no_lp }));
    }
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(out));
  });
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
process.env.VITE_SUPABASE_URL = `http://127.0.0.1:${(server.address() as any).port}`;
process.env.VITE_SUPABASE_ANON_KEY = 'tiruan';

const { store, subscribeStore } = await import('../src/services/store');
const s = store as any;
let failures = 0;
const check = (name: string, ok: boolean, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!ok) failures++;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const count = (n: string) => log.filter((x) => x === n).length;

const sessionStore = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => sessionStore.get(k) ?? null,
  setItem: (k: string, v: string) => void sessionStore.set(k, v),
  removeItem: (k: string) => void sessionStore.delete(k),
};
await store.initSupabaseSync();
const login = await store.login('uji', 'uji-tiruan');
for (let i = 0; i < 100 && !store.isInitialized(); i++) await sleep(50);
check('masuk dan data termuat', store.isInitialized(), login.message);

// Tiru RegisterView: muat ulang halaman B2 setiap versi register-nya naik.
let seen = store.getRegisterVersion('B2');
const off = subscribeStore(() => {
  const v = store.getRegisterVersion('B2');
  if (v === seen) return;
  seen = v;
  void store.queryRecordsPage({ registerId: 'B2', page: 1, pageSize: 10 });
});
const burst = async (reg: string, n: number, prefix: string) => {
  for (let i = 0; i < n; i++) {
    s.handleRealtimeChange('records', {
      eventType: 'INSERT',
      new: { ...records[0], id: `${prefix}${i}`, register_id: reg },
      old: {},
    });
    if (i % 50 === 0) await sleep(5);
  }
};

log = [];
await burst('B3', 300, 'a');
await sleep(2200);
check('300 perubahan di register lain: halaman tidak dimuat ulang', count('app_records_page') === 0, `${count('app_records_page')}x`);

log = [];
await burst('B2', 300, 'b');
await sleep(5600);
check('300 perubahan di register terbuka: satu kali muat ulang', count('app_records_page') === 1, `${count('app_records_page')}x`);
check('hitungan register diambil sekali', count('v_register_stats') <= 1, `${count('v_register_stats')}x`);

// Tab tersembunyi tidak boleh menarik data sampai dibuka lagi.
(globalThis as any).document = { visibilityState: 'hidden' };
log = [];
await burst('B2', 50, 'c');
await sleep(5600);
check('tab tersembunyi: tidak ada request', log.length === 0, log.join());
(globalThis as any).document.visibilityState = 'visible';
s.handleVisible();
await sleep(200);
check('tab dibuka lagi: satu kali muat ulang', count('app_records_page') === 1, `${count('app_records_page')}x`);
delete (globalThis as any).document;

// Menyimpan data sendiri: satu muat ulang setelah tersimpan, gema realtime diabaikan.
log = [];
check('indeks ringan termuat', await store.ensureRegisterIndex('B2'));
const rec = store.createRecord('B2', { no_lp: 'LP/BARU' });
check('nomor urut mengisi celah pertama', rec.values._sequence_number === 2, String(rec.values._sequence_number));
await sleep(200);
s.handleRealtimeChange('records', { eventType: 'INSERT', new: { ...records[0], id: rec.id, register_id: 'B2' }, old: {} });
await sleep(5600);
check('simpan data: satu kali muat ulang', count('app_records_page') === 1, `${count('app_records_page')}x`);

const edited = store.updateRecord('rec_00000', { perkara: 'baru' }, {
  id: 'rec_00000', registerId: 'B2', values: records[0].values, createdBy: '', createdAt: T0, updatedBy: '', updatedAt: T0,
});
check('edit dari baris halaman tanpa memuat register', edited?.values.perkara === 'baru' && edited.values.no_lp === 'LP/0');

await store.queryRekapPage({ sortMode: 'default', page: 1, pageSize: 10 });
await store.searchGlobalRemote('budi');
check('rekap & pencarian lewat RPC', count('app_rekap_page') === 1 && count('app_search_records') === 1);
check('tidak pernah mengunduh records penuh', count('records:FULL') === 0, `${count('records:FULL')}x`);

off();
console.log(failures ? `\n${failures} TES GAGAL` : '\nSEMUA TES LULUS');
process.exit(failures ? 1 : 0);
