import { RegisterField } from '../types';
import { extractFieldValueFromRow, normalizeKey } from './fieldMatcher';
import { parseCheckboxValue } from './fieldValue';

export interface ImportIssue {
  row: number;
  colKey?: string;
  fieldLabel?: string;
  message: string;
  severity: 'error' | 'warning';
}

export interface AnalyzedImportTable {
  headers: string[];
  rows: Record<string, any>[];
  issues: ImportIssue[];
}

/**
 * Convert a raw cell value (Excel/CSV) into a clean string.
 * Handles Excel Date objects produced with `cellDates: true` so a cell typed as
 * a real date doesn't arrive as a serial number (e.g. 46027 -> "2026-01-05").
 */
export function normalizeCellValue(value: any): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date && !isNaN(value.getTime())) {
    const pad = (n: number) => String(n).padStart(2, '0');
    const y = value.getFullYear();
    const m = pad(value.getMonth() + 1);
    const d = pad(value.getDate());
    const hasTime = value.getHours() !== 0 || value.getMinutes() !== 0 || value.getSeconds() !== 0;
    return hasTime
      ? `${y}-${m}-${d} ${pad(value.getHours())}:${pad(value.getMinutes())}`
      : `${y}-${m}-${d}`;
  }
  return String(value).trim();
}

/**
 * Parse CSV/DSV text into rows. Unlike a line-by-line split, this respects
 * quoted fields that contain the delimiter AND line breaks (Excel multi-line
 * cells), so one cell never leaks into a phantom extra row.
 */
export function parseDelimitedText(text: string, delimiter?: string): string[][] {
  const input = (text || '').replace(/^\uFEFF/, '');
  const delim = delimiter || detectDelimiter(input);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const pushField = () => {
    row.push(field.trim());
    field = '';
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"' && field === '') {
      inQuotes = true;
    } else if (ch === delim) {
      pushField();
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i++;
      pushRow();
    } else if (ch === '\n') {
      pushRow();
    } else {
      field += ch;
    }
  }

  // Flush the trailing field/row if the text did not end with a newline.
  if (field !== '' || row.length > 0) {
    pushRow();
  }
  return rows;
}

/**
 * Detect delimiter from the first record, ignoring delimiters inside quotes.
 */
export function detectDelimiter(text: string): string {
  const input = (text || '').replace(/^\uFEFF/, '');
  let firstRecord = '';
  let inQuotes = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '"') {
      if (inQuotes && input[i + 1] === '"') i++;
      else inQuotes = !inQuotes;
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      break;
    } else {
      firstRecord += ch;
    }
  }

  let commas = 0;
  let semicolons = 0;
  let tabs = 0;
  inQuotes = false;
  for (let i = 0; i < firstRecord.length; i++) {
    const ch = firstRecord[i];
    if (ch === '"') {
      if (inQuotes && firstRecord[i + 1] === '"') i++;
      else inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === ',') commas++;
      else if (ch === ';') semicolons++;
      else if (ch === '\t') tabs++;
    }
  }

  if (semicolons > commas && semicolons > tabs) return ';';
  if (tabs > commas && tabs > semicolons) return '\t';
  return ',';
}

/**
 * Analyze a 2D table (header row first) against a register's field schema.
 * Produces the same row shape the importer has always produced: fieldKey
 * values mapped via extractFieldValueFromRow plus raw header keys as fallback.
 */
export function analyzeImportTable(
  inputRows: any[][],
  fields: RegisterField[],
  registerCode: string
): AnalyzedImportTable {
  const issues: ImportIssue[] = [];

  const table = (inputRows || []).map((r) => (Array.isArray(r) ? r.map(normalizeCellValue) : [normalizeCellValue(r)]));

  // Drop leading/trailing completely empty rows (Excel users often leave blank rows).
  let start = 0;
  while (start < table.length && table[start].every((c) => c === '')) start++;
  let end = table.length;
  while (end > start && table[end - 1].every((c) => c === '')) end--;
  const trimmed = table.slice(start, end);

  const headerCells = trimmed[0] || [];
  let width = headerCells.length;
  while (width > 0 && headerCells[width - 1] === '') width--;
  const headers = headerCells.slice(0, width);

  if (trimmed.length === 0 || headers.every((h) => h === '')) {
    issues.push({
      row: 0,
      message: `Format CSV / Excel minimal membutuhkan 1 baris header dan 1 baris data!`,
      severity: 'error',
    });
    return { headers: [], rows: [], issues };
  }

  const knownKeys = new Set<string>();
  fields.forEach((f) => {
    knownKeys.add(normalizeKey(f.fieldKey));
    knownKeys.add(normalizeKey(f.fieldLabel));
  });
  knownKeys.add('nourut');

  const seenHeaders = new Set<string>();
  headers.forEach((hKey) => {
    if (!hKey) return;
    const norm = normalizeKey(hKey);
    if (!knownKeys.has(norm)) {
      issues.push({
        row: 1,
        colKey: hKey,
        message: `Header '${hKey}' tidak ditemukan di skema Register ${registerCode}. Nilai akan dimasukkan sebagai data kustom.`,
        severity: 'warning',
      });
    } else if (seenHeaders.has(norm)) {
      issues.push({
        row: 1,
        colKey: hKey,
        message: `Header '${hKey}' muncul lebih dari sekali. Nilai kolom terakhir yang dipakai.`,
        severity: 'warning',
      });
    }
    seenHeaders.add(norm);
  });

  const rows: Record<string, any>[] = [];
  let dataRowCounter = 0;

  for (let i = 1; i < trimmed.length; i++) {
    const lineNo = start + i + 1; // 1-indexed line in the original source
    const rawCells = trimmed[i];
    if (rawCells.every((c) => c === '')) continue;

    const cells = rawCells.slice();
    while (cells.length > width && cells[cells.length - 1] === '') cells.pop();

    if (cells.length > width) {
      issues.push({
        row: lineNo,
        message: `Baris ${lineNo} (Data ke-${dataRowCounter + 1}): Memiliki ${cells.length} kolom, padahal header memiliki ${width} kolom. Format kolom tidak seimbang.`,
        severity: 'error',
      });
      cells.length = width;
    }
    while (cells.length < width) cells.push('');

    // Skip template "label" row if it was left in the sheet.
    if (
      rows.length === 0 &&
      cells.some((c, idx) => c !== '' && fields[idx] && c === fields[idx].fieldLabel) &&
      cells.every((c, idx) => c === '' || (fields[idx] && c === fields[idx].fieldLabel))
    ) {
      continue;
    }

    dataRowCounter++;

    // Warn about data sitting under an unnamed header column.
    headers.forEach((h, idx) => {
      if (!h && cells[idx] !== '') {
        issues.push({
          row: lineNo,
          message: `Baris ${lineNo} (Data ke-${dataRowCounter}): Kolom ke-${idx + 1} berisi data tetapi tidak memiliki nama header. Kolom tersebut diabaikan.`,
          severity: 'warning',
        });
      }
    });

    const rawRowObj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) rawRowObj[h] = cells[idx] || '';
    });

    const rowObj: Record<string, any> = {};
    fields.forEach((f) => {
      const extracted = extractFieldValueFromRow(rawRowObj, f, fields);
      rowObj[f.fieldKey] = f.fieldType === 'boolean' ? parseCheckboxValue(extracted) : extracted;
    });

    // Preserve raw keys for custom columns / fallback.
    headers.forEach((h) => {
      if (h && rowObj[h] === undefined) {
        rowObj[h] = rawRowObj[h];
      }
    });

    fields.forEach((f) => {
      if (f.isRequired && f.fieldKey !== 'no_urut') {
        const val = rowObj[f.fieldKey];
        if (!val || String(val).trim() === '') {
          issues.push({
            row: lineNo,
            colKey: f.fieldKey,
            fieldLabel: f.fieldLabel,
            message: `Baris ${lineNo} (Data ke-${dataRowCounter}): Field Wajib '${f.fieldLabel}' (${f.fieldKey}) kosong.`,
            severity: 'warning',
          });
        }
      }
    });

    rows.push(rowObj);
  }

  if (rows.length === 0) {
    issues.push({
      row: 0,
      message: 'File tidak memiliki baris data yang bisa diimpor (hanya header atau baris kosong).',
      severity: 'error',
    });
  }

  return { headers, rows, issues };
}
