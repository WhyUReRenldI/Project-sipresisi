import { RegisterField } from '../types';

export function normalizeKey(str: string): string {
  if (!str) return '';
  return str.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Seberapa cocok sebuah header dengan kolom. 0 berarti tidak cocok. */
function matchScore(header: string, field: RegisterField): number {
  if (header === field.fieldKey) return 8;
  const norm = normalizeKey(header);
  if (!norm) return header !== '' && header === field.fieldLabel ? 4 : 0;
  return (
    (header === field.fieldLabel ? 4 : 0) +
    (norm === normalizeKey(field.fieldKey) ? 2 : 0) +
    (norm === normalizeKey(field.fieldLabel) ? 1 : 0)
  );
}

/**
 * Mengambil nilai sebuah kolom dari satu baris data. Header dicocokkan dengan
 * fieldKey atau fieldLabel, persis atau setelah huruf besar, spasi, dan tanda
 * baca diabaikan.
 *
 * Setiap header hanya milik satu kolom, yaitu yang paling cocok. Ini penting
 * karena beberapa register punya label yang sama dengan nama kolom lain (di B6,
 * no_surat berlabel "TANGGAL"). Bila sama kuat, kolom terakhir yang dipakai.
 *
 * Bila tidak ada yang cocok, hasilnya kosong. Jangan menebak dari kolom yang
 * namanya mirip: nama pelapor pernah tersimpan sebagai korban dan tersangka.
 */
export function extractFieldValueFromRow(
  rawRowObj: Record<string, any>,
  field: RegisterField,
  fields: RegisterField[]
): string {
  if (!rawRowObj || typeof rawRowObj !== 'object') return '';

  // Nomor urut dibuat oleh sistem dan kolom centang tidak boleh salah isi, jadi
  // keduanya hanya menerima header yang persis sama.
  const exactOnly = normalizeKey(field.fieldKey) === 'nourut' || field.fieldType === 'boolean';
  const position = fields.findIndex((f) => f.fieldKey === field.fieldKey);

  let best = '';
  let bestScore = 0;
  for (const [header, raw] of Object.entries(rawRowObj)) {
    const value = raw === undefined || raw === null ? '' : String(raw).trim();
    if (value === '') continue;

    const score = matchScore(header, field);
    if (score <= bestScore || (exactOnly && score < 4)) continue;

    const ownedByOther = fields.some((other, i) => {
      if (other.fieldKey === field.fieldKey) return false;
      const otherScore = matchScore(header, other);
      return otherScore > score || (otherScore === score && i > position);
    });
    if (ownedByOther) continue;

    best = value;
    bestScore = score;
  }
  return best;
}
