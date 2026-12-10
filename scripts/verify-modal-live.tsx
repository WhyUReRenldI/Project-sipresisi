/**
 * Reproduksi bug "ketikan hilang" pada jalur aplikasi sebenarnya:
 * RegisterView asli + store asli + polling Supabase sungguhan.
 *
 * Yang diuji: buka form NEW DATA ENTRY, ketik, lalu biarkan polling
 * (5 detik) dan hydrate (refresh penuh) berjalan — ketikan harus tetap ada.
 *
 * Hanya membaca data; tidak menulis apa pun ke database.
 *
 * Jalankan: npx tsx scripts/verify-modal-live.tsx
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
(globalThis as any).HTMLTextAreaElement = dom.window.HTMLTextAreaElement;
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

// --- Sesi login sintetis (tanpa password, hanya identitas) -----------------
const users = await fetch(`${SUPABASE_URL}/rest/v1/users?select=id,name,email,role&role=eq.ADMIN&limit=1`, {
  headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
}).then((r) => r.json());
const admin = (users as any[])[0];
check('admin ditemukan di DB', !!admin, admin?.email);

dom.window.localStorage.setItem(
  'app_session_v2',
  JSON.stringify({
    userId: admin.id,
    name: admin.name,
    email: admin.email,
    role: admin.role,
    expiresAt: Date.now() + 3600_000,
  })
);

await store.initSupabaseSync();
check('store terhidrasi', store.getRegisters().length > 0, `${store.getRegisters().length} register`);

const container = document.getElementById('root')!;
const root = createRoot(container);

await act(async () => {
  root.render(React.createElement(RegisterView, { registerCode: 'B1' }));
});
await act(async () => { await new Promise((r) => setTimeout(r, 300)); });

// Klik "NEW DATA ENTRY"
const buttons = Array.from(container.querySelectorAll('button')) as HTMLButtonElement[];
const newBtn = buttons.find((b) => (b.textContent || '').toUpperCase().includes('NEW DATA ENTRY'));
check('tombol NEW DATA ENTRY ada', !!newBtn, (newBtn?.textContent || '').trim());

await act(async () => {
  newBtn!.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
});
await act(async () => { await new Promise((r) => setTimeout(r, 200)); });

const textarea = container.querySelector('textarea') as HTMLTextAreaElement | null;
const inputs = Array.from(container.querySelectorAll('input')) as HTMLInputElement[];
const perkara = inputs.find((el) => el.placeholder?.toLowerCase().includes('perkara')) ||
  inputs.find((el) => el.placeholder?.toLowerCase().includes('uraian')) ||
  inputs.find((el) => !el.readOnly && !el.disabled && el.type === 'text');
check('kolom input ditemukan', !!perkara, perkara?.placeholder);

const typed = 'Pencurian dengan pemberatan di Jl. Merdeka';
const setValue = (el: HTMLInputElement, v: string) => {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!;
  setter.call(el, v);
  el.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
};

await act(async () => { setValue(perkara!, typed); });
const readVal = () => {
  const el = Array.from(container.querySelectorAll('input')).find(
    (e) => e.placeholder === perkara!.placeholder
  ) as HTMLInputElement | undefined;
  return el?.value;
};
check('teks tercatat', readVal() === typed, JSON.stringify(readVal()));

// --- Jalur 1: polling inkremental (5 detik) --------------------------------
await act(async () => { await store.pollSupabaseData(); await new Promise((r) => setTimeout(r, 100)); });
check('textext bertahan setelah poll inkremental', readVal() === typed, JSON.stringify(readVal()));

// --- Jalur 2: refresh penuh (hydrate) -------------------------------------
await act(async () => { await store.refreshAll(); await new Promise((r) => setTimeout(r, 200)); });
check('teks bertahan setelah refresh penuh', readVal() === typed, JSON.stringify(readVal()));

// --- Jalur 3: tiga siklus poll berturut-turut ------------------------------
for (let i = 0; i < 3; i++) {
  await act(async () => { await store.pollSupabaseData(); await new Promise((r) => setTimeout(r, 60)); });
}
check('teks bertahan setelah 3x poll', readVal() === typed, JSON.stringify(readVal()));

console.log('   (textarea juga dicek)', textarea ? 'ada' : 'tidak ada');

await act(async () => root.unmount());
console.log(failures === 0 ? '\nSEMUA TES LULUS' : `\n${failures} TES GAGAL`);
process.exit(failures === 0 ? 0 : 1);
