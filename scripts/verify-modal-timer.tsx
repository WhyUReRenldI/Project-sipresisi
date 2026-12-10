/**
 * Reproduksi realistis: timer polling asli (5 detik) berjalan sementara
 * user mengetik karakter demi karakter.
 *
 * Jalankan: npx tsx scripts/verify-modal-timer.tsx
 */

import { JSDOM } from 'jsdom';

const SUPABASE_URL = 'https://hnwmeukrxevvasvayvqu.supabase.co';
const SUPABASE_KEY = 'sb_publishable_0DEqoqHhoKPcvz83aX-E4Q_lAFXrPAH';

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'https://sipresisi.test/',
  pretendToBeVisual: true,
});

(globalThis as any).window = dom.window;
(globalThis as any).document = dom.window.document;
(globalThis as any).window.__APP_ENV__ = {
  VITE_SUPABASE_URL: SUPABASE_URL,
  VITE_SUPABASE_ANON_KEY: SUPABASE_KEY,
};
try {
  Object.defineProperty(globalThis, 'navigator', {
    value: dom.window.navigator,
    configurable: true,
    writable: true,
  });
} catch {}
(globalThis as any).HTMLElement = dom.window.HTMLElement;
(globalThis as any).HTMLInputElement = dom.window.HTMLInputElement;
(globalThis as any).Node = dom.window.Node;
(globalThis as any).Event = dom.window.Event;
(globalThis as any).MouseEvent = dom.window.MouseEvent;
(globalThis as any).requestAnimationFrame = (cb: any) => setTimeout(cb, 0);
(globalThis as any).cancelAnimationFrame = (id: any) => clearTimeout(id);
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
globalThis.WebSocket = (await import('ws')).WebSocket as any;

const React = await import('react');
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { store } = await import('../src/services/store');
const { RegisterView } = await import('../src/components/RegisterView');

let failures = 0;
function check(name: string, ok: boolean, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!ok) failures++;
}

const admin = (await fetch(
  `${SUPABASE_URL}/rest/v1/users?select=id,name,email,role&role=eq.ADMIN&limit=1`,
  { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } }
).then((r) => r.json()))[0];

dom.window.localStorage.setItem(
  'app_session_v2',
  JSON.stringify({ userId: admin.id, name: admin.name, email: admin.email, role: admin.role, expiresAt: Date.now() + 3600_000 })
);

await store.initSupabaseSync(); // memulai timer polling 5 detik yang asli

const container = document.getElementById('root')!;
const root = createRoot(container);
await act(async () => {
  root.render(React.createElement(RegisterView, { registerCode: 'B1' }));
});
await act(async () => { await new Promise((r) => setTimeout(r, 200)); });

const newBtn = (Array.from(container.querySelectorAll('button')) as HTMLButtonElement[])
  .find((b) => (b.textContent || '').toUpperCase().includes('NEW DATA ENTRY'))!;
await act(async () => { newBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); });
await act(async () => { await new Promise((r) => setTimeout(r, 150)); });

const input = (Array.from(container.querySelectorAll('input')) as HTMLInputElement[])
  .find((el) => (el.placeholder || '').toLowerCase().includes('perkara'))!;
check('kolom perkara ditemukan', !!input, input?.placeholder);

const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!;

// Mengetik 40 karakter, jeda 350ms tiap karakter (~14 detik) -> melewati
// dua siklus polling 5 detik. Persis kondisi "belum selesai ketik".
const target = 'Laporan polisi pencurian kendaraan bermotor';
const typedSoFar: string[] = [];

for (const ch of target) {
  typedSoFar.push(ch);
  const current = typedSoFar.join('');
  await act(async () => {
    setter.call(input, current);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 350));
  });
}

const live = (Array.from(container.querySelectorAll('input')) as HTMLInputElement[])
  .find((el) => (el.placeholder || '').toLowerCase().includes('perkara'));
check(
  'seluruh ketikan bertahan melewati 2+ siklus polling',
  live?.value === target,
  `${JSON.stringify(live?.value)} (harus ${target.length} karakter)`
);

// Pastikan fokus tidak hilang (elemen yang sama, bukan hasil remount).
check('elemen input tidak di-remount', live === input);

await act(async () => root.unmount());
console.log(failures === 0 ? '\nSEMUA TES LULUS' : `\n${failures} TES GAGAL`);
process.exit(failures === 0 ? 0 : 1);
