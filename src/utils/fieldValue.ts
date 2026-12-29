import { RegisterField } from '../types';

const TRUTHY_TOKENS = ['true', '1', 'ya', 'yes', 'y', '✓', '✔', '√', '☑', '☒', 'centang', 'sudah', 'stempel', 'ada'];

/** True bila nilai checkbox (boolean asli atau teks dari Excel/CSV) berarti tercentang. */
export function isCheckedValue(value: any): boolean {
  if (value === true) return true;
  if (value === false || value === null || value === undefined) return false;
  const s = String(value).trim().toLowerCase();
  return TRUTHY_TOKENS.includes(s);
}

/** Ubah nilai sel impor (Excel/CSV) menjadi boolean untuk field bertipe boolean. */
export function parseCheckboxValue(value: any): boolean {
  return isCheckedValue(value);
}

/** Teks nilai field untuk tabel/cetak/ekspor. */
export function formatFieldValue(field: Pick<RegisterField, 'fieldType'>, value: any): string {
  if (field.fieldType === 'boolean') return isCheckedValue(value) ? '✓ SUDAH' : '☐ BELUM';
  if (value === undefined || value === null) return '';
  return String(value);
}
