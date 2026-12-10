/**
 * Regresi: ketikan di form "Input Data Record Baru" tidak boleh hilang
 * ketika store memberi notifikasi (polling) dan komponen re-render.
 *
 * Bug asli: RecordModal punya useEffect dengan dependency `fields` (array).
 * RegisterView memanggil store.getFieldsByRegisterId() tiap render, jadi
 * referensi array selalu baru -> effect jalan terus -> setFormValues(defaults)
 * menghapus ketikan yang belum selesai.
 *
 * Jalankan: node --experimental-strip-types scripts/verify-modal-typing.tsx
 * (butuh jsdom; React 19)
 */

import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'https://sipresisi.test/',
  pretendToBeVisual: true,
});

(globalThis as any).window = dom.window;
(globalThis as any).document = dom.window.document;
try {
  Object.defineProperty(globalThis, 'navigator', {
    value: dom.window.navigator,
    configurable: true,
    writable: true,
  });
} catch {
  /* Node 26 punya getter read-only; biarkan navigator bawaan. */
}
(globalThis as any).HTMLElement = dom.window.HTMLElement;
(globalThis as any).Node = dom.window.Node;
(globalThis as any).Event = dom.window.Event;
(globalThis as any).MouseEvent = dom.window.MouseEvent;
(globalThis as any).KeyboardEvent = dom.window.KeyboardEvent;
(globalThis as any).requestAnimationFrame = (cb: any) => setTimeout(cb, 0);
(globalThis as any).cancelAnimationFrame = (id: any) => clearTimeout(id);
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const React = await import('react');
const { createRoot } = await import('react-dom/client');
const { act } = await import('react');
const { RecordModal } = await import('../src/components/RecordModal');

let failures = 0;
function check(name: string, ok: boolean, extra = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? ' :: ' + extra : ''}`);
  if (!ok) failures++;
}

const FIELDS: any[] = [
  { id: 'f_b1_1', registerId: 'B1', fieldKey: 'no_urut', fieldLabel: 'NO URUT', fieldType: 'text', displayOrder: 1, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
  { id: 'f_b1_2', registerId: 'B1', fieldKey: 'no_lp', fieldLabel: 'NOMOR LP', fieldType: 'text', displayOrder: 2, isRequired: true, isSearchable: true, isRekapSource: true, isActive: true },
  { id: 'f_b1_3', registerId: 'B1', fieldKey: 'perkara', fieldLabel: 'PERKARA', fieldType: 'text', displayOrder: 3, isRequired: false, isSearchable: true, isRekapSource: true, isActive: true },
];

function setNativeValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof (dom.window as any).HTMLTextAreaElement
    ? (dom.window as any).HTMLTextAreaElement.prototype
    : (dom.window as any).HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!;
  setter.call(el, value);
  el.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
}

const container = document.getElementById('root')!;
const root = createRoot(container);

const noop = () => {};

await act(async () => {
  root.render(
    React.createElement(RecordModal, {
      isOpen: true,
      onClose: noop,
      onSave: noop,
      fields: FIELDS,
      initialRecord: undefined,
      registerName: 'Buku Register Laporan Polisi',
      registerCode: 'B1',
    })
  );
});

// Temukan input "PERKARA" (bukan no_urut yang read-only).
const inputs = Array.from(container.querySelectorAll('input')) as HTMLInputElement[];
const perkaraInput = inputs.find((el) => el.placeholder?.toLowerCase().includes('perkara'));
check('input PERKARA ditemukan', !!perkaraInput, perkaraInput?.placeholder);

// 1. User mengetik.
await act(async () => {
  setNativeValue(perkaraInput!, 'Pencurian dengan pemberatan');
});
check('teks tercatat setelah mengetik', perkaraInput!.value === 'Pencurian dengan pemberatan', perkaraInput!.value);

// 2. Simulasi polling: parent re-render dengan array fields BARU (identitas beda,
//    isi sama) — persis seperti store.getFieldsByRegisterId() di RegisterView.
for (let i = 0; i < 3; i++) {
  await act(async () => {
    root.render(
      React.createElement(RecordModal, {
        isOpen: true,
        onClose: noop,
        onSave: noop,
        fields: FIELDS.map((f) => ({ ...f })),
        initialRecord: undefined,
        registerName: 'Buku Register Laporan Polisi',
        registerCode: 'B1',
      })
    );
  });
}

await act(async () => {
  await new Promise((r) => setTimeout(r, 50));
});

const after = (container.querySelector('input[placeholder*="perkara" i]') as HTMLInputElement | null);
check(
  'ketikan TETAP ADA setelah re-render/polling',
  after?.value === 'Pencurian dengan pemberatan',
  JSON.stringify(after?.value)
);

// 3. Ganti register yang diedit -> form memang harus di-reset (perilaku sah).
await act(async () => {
  root.render(
    React.createElement(RecordModal, {
      isOpen: true,
      onClose: noop,
      onSave: noop,
      fields: FIELDS.map((f) => ({ ...f, registerId: 'B2' })),
      initialRecord: undefined,
      registerName: 'Buku Register Tahanan',
      registerCode: 'B2',
    })
  );
});
await act(async () => {
  await new Promise((r) => setTimeout(r, 50));
});
const afterSwitch = (container.querySelector('input[placeholder*="perkara" i]') as HTMLInputElement | null);
check('pindah register -> form dikosongkan (perilaku sah)', afterSwitch?.value === '', JSON.stringify(afterSwitch?.value));

await act(async () => root.unmount());

console.log(failures === 0 ? '\nSEMUA TES LULUS' : `\n${failures} TES GAGAL`);
process.exit(failures === 0 ? 0 : 1);
