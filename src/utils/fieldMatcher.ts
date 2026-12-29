import { RegisterField } from '../types';

export function normalizeKey(str: string): string {
  if (!str) return '';
  return str.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Robustly extracts field value from a row object, supporting:
 * 1. Exact fieldKey or fieldLabel matches
 * 2. Case-insensitive / whitespace / symbol normalized matches
 * 3. Smart Synonym / Fallback matching for cross-register CSV imports or uppercase headers
 */
export function extractFieldValueFromRow(
  rawRowObj: Record<string, any>,
  field: RegisterField
): string {
  if (!rawRowObj || typeof rawRowObj !== 'object') return '';

  const fieldKey = field.fieldKey;
  const fieldLabel = field.fieldLabel;

  // 1. Direct exact match by key
  if (rawRowObj[fieldKey] !== undefined && rawRowObj[fieldKey] !== null && String(rawRowObj[fieldKey]).trim() !== '') {
    return String(rawRowObj[fieldKey]).trim();
  }

  // 2. Direct exact match by label
  if (rawRowObj[fieldLabel] !== undefined && rawRowObj[fieldLabel] !== null && String(rawRowObj[fieldLabel]).trim() !== '') {
    return String(rawRowObj[fieldLabel]).trim();
  }

  const normFieldKey = normalizeKey(fieldKey);
  const normFieldLabel = normalizeKey(fieldLabel);
  const rawKeys = Object.keys(rawRowObj);

  // Kolom nomor urut bersifat sistem (auto-generated). Jangan pernah menebak
  // nilainya dari kolom lain lewat pencocokan sinonim: fieldKey "no_urut"
  // dimulai dengan "no" sehingga tanpa penjagaan ini ia akan menyalin nomor
  // LP / nomor surat dan membuat penomoran impor melompat (001, 003, 004...).
  // Nilai hanya boleh diambil bila pengguna benar-benar menyediakan header
  // no_urut (sudah ditangani pada pencocokan persis di atas).
  if (normFieldKey === 'nourut') return '';

  // Field checkbox hanya boleh cocok lewat nama kolom yang persis/sama;
  // jangan pakai pencocokan sinonim di bawah agar tidak menyalin kolom lain.
  if (field.fieldType === 'boolean') return '';

  // 3. First Pass: Normalized Key or Label Match (Ignores spaces, dots, dashes, underscores, case)
  for (const rKey of rawKeys) {
    const val = rawRowObj[rKey];
    if (val === undefined || val === null || String(val).trim() === '') continue;

    const normRKey = normalizeKey(rKey);
    if (normRKey === normFieldKey || normRKey === normFieldLabel) {
      return String(val).trim();
    }
  }

  // 4. Second Pass: Synonym / Cross-Register Smart Fallbacks
  // Case A: Date / Time fields
  if (normFieldKey.includes('tanggal') || normFieldKey.includes('tgl') || normFieldLabel.includes('tanggal')) {
    for (const rKey of rawKeys) {
      const val = rawRowObj[rKey];
      if (val === undefined || val === null || String(val).trim() === '') continue;
      const normRKey = normalizeKey(rKey);
      if (
        normRKey.includes('tanggal') ||
        normRKey.includes('tgl') ||
        normRKey.includes('date') ||
        normRKey.includes('waktu') ||
        normRKey.includes('kejadian')
      ) {
        return String(val).trim();
      }
    }
  }

  // Case B: Document / Number / ID fields (e.g. no_tahanan, no_spdp, no_lp, no_surat, no_penangkapan)
  if (normFieldKey.startsWith('no') || normFieldKey.includes('nomor') || normFieldLabel.includes('no')) {
    for (const rKey of rawKeys) {
      const val = rawRowObj[rKey];
      if (val === undefined || val === null || String(val).trim() === '') continue;
      const normRKey = normalizeKey(rKey);
      // Skip name fields
      if (normRKey.includes('nama') || normRKey.includes('pelapor') || normRKey.includes('korban')) continue;

      if (
        normRKey.startsWith('no') ||
        normRKey.includes('lp') ||
        normRKey.includes('spdp') ||
        normRKey.includes('tahanan') ||
        normRKey.includes('surat') ||
        normRKey.includes('penangkapan')
      ) {
        return String(val).trim();
      }
    }
  }

  // Case C: Name / Person / Identity fields (e.g. nama_tahanan, nama_tersangka, pelapor, korban, tersangka, dipanggil)
  if (
    normFieldKey.includes('nama') ||
    normFieldKey.includes('pelapor') ||
    normFieldKey.includes('tersangka') ||
    normFieldKey.includes('korban') ||
    normFieldLabel.includes('nama') ||
    normFieldLabel.includes('identitas')
  ) {
    for (const rKey of rawKeys) {
      const val = rawRowObj[rKey];
      if (val === undefined || val === null || String(val).trim() === '') continue;
      const normRKey = normalizeKey(rKey);
      // Skip document numbers and dates
      if (normRKey.startsWith('no') || normRKey.includes('tanggal') || normRKey.includes('tgl') || normRKey.includes('date')) continue;

      if (
        normRKey.includes('nama') ||
        normRKey.includes('pelapor') ||
        normRKey.includes('tersangka') ||
        normRKey.includes('korban') ||
        normRKey.includes('terlapor') ||
        normRKey.includes('tahanan') ||
        normRKey.includes('dipanggil')
      ) {
        return String(val).trim();
      }
    }
  }

  // Case D: Case / Article / Charge fields (e.g. pasal, perkara, tindak_pidana, kasus, keperluan)
  if (
    normFieldKey.includes('pasal') ||
    normFieldKey.includes('perkara') ||
    normFieldKey.includes('tindak') ||
    normFieldKey.includes('kasus') ||
    normFieldKey.includes('keperluan') ||
    normFieldLabel.includes('pasal') ||
    normFieldLabel.includes('perkara')
  ) {
    for (const rKey of rawKeys) {
      const val = rawRowObj[rKey];
      if (val === undefined || val === null || String(val).trim() === '') continue;
      const normRKey = normalizeKey(rKey);
      if (
        normRKey.includes('pasal') ||
        normRKey.includes('perkara') ||
        normRKey.includes('tindak') ||
        normRKey.includes('kasus') ||
        normRKey.includes('keperluan') ||
        normRKey.includes('pidana')
      ) {
        return String(val).trim();
      }
    }
  }

  // Case E: Keterangan / Notes / Ket
  if (normFieldKey.includes('ket') || normFieldLabel.includes('ket')) {
    for (const rKey of rawKeys) {
      const val = rawRowObj[rKey];
      if (val === undefined || val === null || String(val).trim() === '') continue;
      const normRKey = normalizeKey(rKey);
      if (
        normRKey.includes('ket') ||
        normRKey.includes('info') ||
        normRKey.includes('notes') ||
        normRKey.includes('uraian')
      ) {
        return String(val).trim();
      }
    }
  }

  return '';
}
