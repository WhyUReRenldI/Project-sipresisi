import { RecordItem, RegisterField } from '../types';

/**
 * Kolom nomor identitas utama per register, diurutkan dari prioritas tertinggi.
 * Dipakai untuk deteksi duplikat saat impor massal.
 */
export const DEDUP_FIELD_PRIORITY = [
  'no_lp',
  'nomor_laporan_polisi',
  'no_laporan_polisi_2',
  'no_spdp',
  'no_tahanan',
  'no_penangkapan',
  'no_surat',
  'penerimaan_no_surat',
  'nomor',
];

/** Samakan format nomor: huruf besar, spasi berlebih dirapatkan, trim. */
export function normalizeDedupValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).toUpperCase().replace(/\s+/g, ' ').trim();
}

/** Pilih kolom identitas (nomor LP / nomor surat / dst.) untuk register ini. */
export function getIdentityFieldKey(fields: RegisterField[]): string | null {
  const keys = new Set(fields.map((f) => f.fieldKey));
  for (const key of DEDUP_FIELD_PRIORITY) {
    if (keys.has(key)) return key;
  }
  const fallback = [...fields]
    .sort((a, b) => a.displayOrder - b.displayOrder)
    .find((f) => f.fieldKey !== 'no_urut' && /^(no_|nomor)/.test(f.fieldKey));
  return fallback ? fallback.fieldKey : null;
}

/** Kunci duplikat satu record (null bila register/baris tidak punya nomor identitas). */
export function getDedupKey(
  fields: RegisterField[],
  values: Record<string, any> | undefined
): string | null {
  const key = getIdentityFieldKey(fields);
  if (!key || !values) return null;
  return normalizeDedupValue(values[key]) || null;
}

export interface DuplicateAnalysis {
  identityFieldKey: string | null;
  totalRows: number;
  /** Index baris yang nomornya sudah ada di database (data aktif). */
  duplicateExistingRows: number[];
  /** Index baris yang nomornya sama dengan baris lain di file yang sama. */
  duplicateInFileRows: number[];
  /** Index baris yang aman diimpor (bukan duplikat). */
  uniqueRowIndexes: number[];
}

/**
 * Analisis duplikat calon data impor terhadap data existing (per register)
 * dan antar-baris dalam file yang sama.
 */
export function analyzeDuplicateRows(
  fields: RegisterField[],
  existingRecords: RecordItem[],
  rowsValues: Record<string, any>[]
): DuplicateAnalysis {
  const identityFieldKey = getIdentityFieldKey(fields);
  const existingKeys = new Set<string>();
  existingRecords.forEach((rec) => {
    const k = getDedupKey(fields, rec.values);
    if (k) existingKeys.add(k);
  });

  const seenInFile = new Set<string>();
  const duplicateExistingRows: number[] = [];
  const duplicateInFileRows: number[] = [];
  const uniqueRowIndexes: number[] = [];

  rowsValues.forEach((row, idx) => {
    const key = getDedupKey(fields, row);
    if (!key) {
      uniqueRowIndexes.push(idx);
      return;
    }
    if (existingKeys.has(key)) {
      duplicateExistingRows.push(idx);
      return;
    }
    if (seenInFile.has(key)) {
      duplicateInFileRows.push(idx);
      return;
    }
    seenInFile.add(key);
    uniqueRowIndexes.push(idx);
  });

  return {
    identityFieldKey,
    totalRows: rowsValues.length,
    duplicateExistingRows,
    duplicateInFileRows,
    uniqueRowIndexes,
  };
}
