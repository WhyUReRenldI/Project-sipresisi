/**
 * Uji dua klien terpisah (admin & user) pada satu database.
 *
 * Writer  : membuat 1 baris di R37, menunggu, lalu menghapusnya (soft delete).
 * Reader  : proses terpisah dengan localStorage kosong; harus melihat baris itu
 *           muncul, lalu hilang — tanpa reload.
 *
 * Jalankan: VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... npx tsx scripts/verify-cross-client.ts
 */
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SCRIPT_PATH = fileURLToPath(import.meta.url);

const URL_ = process.env.VITE_SUPABASE_URL || '';
const KEY_ = process.env.VITE_SUPABASE_ANON_KEY || '';
const ROLE = process.env.VERIFY_ROLE || '';
const MARKER = process.env.VERIFY_MARKER || '';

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

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function bootstrap() {
  const storage = new MemoryStorage();
  (globalThis as any).localStorage = storage;
  (globalThis as any).window = globalThis;
  (globalThis as any).addEventListener = () => {};
  (globalThis as any).removeEventListener = () => {};
  (globalThis as any).document = { addEventListener() {}, removeEventListener() {}, visibilityState: 'visible' };
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  (globalThis as any).__APP_ENV__ = { VITE_SUPABASE_URL: URL_, VITE_SUPABASE_ANON_KEY: KEY_ };
  (globalThis as any).window.__APP_ENV__ = (globalThis as any).__APP_ENV__;
  try {
    const ws: any = await import('ws');
    (globalThis as any).WebSocket = ws.WebSocket ?? ws.default;
  } catch {}

  const { store } = await import('../src/services/store');
  storage.setItem(
    'app_session_v2',
    JSON.stringify({
      userId: 'u_admin1',
      name: 'Verifikasi Cross-Client',
      email: 'admin1',
      role: 'ADMIN',
      token: 'verify',
      expiresAt: Date.now() + 60 * 60 * 1000,
    })
  );
  await store.initSupabaseSync();
  return { store, storage };
}

async function runWriter() {
  const { store } = await bootstrap();
  const rec = store.createRecord('R37', {
    no_surat: MARKER,
    keterangan: 'Uji lintas klien — aman dihapus',
  });
  console.log(`CREATED ${rec.id}`);
  await sleep(14000);
  const ok = store.deleteRecord(rec.id);
  console.log(`${ok ? 'DELETED' : 'DELETE_FAILED'} ${rec.id}`);
  await sleep(6000);
  process.exit(ok ? 0 : 1);
}

async function runReader() {
  const { store } = await bootstrap();

  // Realtime hanya menerapkan delta untuk register yang sudah dimuat (atau
  // seluruh records); pastikan R37 termuat seperti saat buka register di UI.
  const reg = store.getRegisterByCode('R37');
  if (reg) await store.ensureRegisterRecords(reg.id);

  const findIt = () =>
    store.getAllRecords().find((r) => String(r.values?.no_surat || '') === MARKER);

  let appeared = false;
  for (let i = 0; i < 20 && !appeared; i++) {
    appeared = Boolean(findIt());
    if (!appeared) await sleep(1500);
  }
  console.log(`${appeared ? 'SEEN' : 'NOT_SEEN'} ${MARKER}`);
  if (!appeared) process.exit(1);

  let gone = false;
  for (let i = 0; i < 20 && !gone; i++) {
    gone = !findIt();
    if (!gone) await sleep(1500);
  }
  console.log(`${gone ? 'GONE' : 'STILL_VISIBLE'} ${MARKER}`);
  process.exit(gone ? 0 : 1);
}

function runChild(role: string, marker: string): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    let out = '';
    const child = spawn('npx', ['tsx', SCRIPT_PATH], {
      env: {
        ...process.env,
        VERIFY_ROLE: role,
        VERIFY_MARKER: marker,
        VITE_SUPABASE_URL: URL_,
        VITE_SUPABASE_ANON_KEY: KEY_,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (d) => {
      process.stdout.write(d);
      out += String(d);
    });
    child.stderr.on('data', (d) => process.stderr.write(d));
    child.on('exit', (code) => resolve({ code: code ?? 1, out }));
  });
}

/** Hapus baris uji beserta audit log-nya (hanya id sintetis ini). */
async function cleanup(marker: string): Promise<void> {
  const headers = {
    apikey: KEY_,
    Authorization: `Bearer ${KEY_}`,
    'Content-Type': 'application/json',
    Prefer: 'return=representation',
  };
  const res = await fetch(
    `${URL_}/rest/v1/records?select=id&values->>no_surat=eq.${encodeURIComponent(marker)}`,
    { headers }
  );
  const rows = await res.json().catch(() => []);
  for (const row of Array.isArray(rows) ? rows : []) {
    await fetch(`${URL_}/rest/v1/audit_logs?record_id=eq.${encodeURIComponent(row.id)}`, {
      method: 'DELETE',
      headers,
    });
    await fetch(`${URL_}/rest/v1/records?id=eq.${encodeURIComponent(row.id)}`, {
      method: 'DELETE',
      headers,
    });
  }
  if (Array.isArray(rows) && rows.length) console.log(`cleanup: ${rows.length} baris uji dihapus`);
}

async function main() {
  if (!URL_ || !KEY_) {
    console.log('SKIP: set VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY.');
    process.exit(0);
  }
  if (ROLE === 'writer') return runWriter();
  if (ROLE === 'reader') return runReader();

  const marker = `ZZCROSS-${Date.now()}`;
  console.log(`marker: ${marker}`);
  const writer = runChild('writer', marker);
  await sleep(2500);
  const reader = runChild('reader', marker);

  const [w, r] = await Promise.all([writer, reader]);
  await cleanup(marker);
  const ok = w.code === 0 && r.code === 0;
  console.log(`\nwriter=${w.code} reader=${r.code} → ${ok ? 'LULUS' : 'GAGAL'}`);
  process.exit(ok ? 0 : 1);
}

main().catch((err) => {
  console.error('Harness error:', err);
  process.exit(1);
});
