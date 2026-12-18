import * as XLSX from 'xlsx';
import assert from 'node:assert';
import { INITIAL_FIELDS, INITIAL_REGISTERS } from '../src/data/initialData';
import {
  analyzeImportTable,
  detectDelimiter,
  normalizeCellValue,
  parseDelimitedText,
} from '../src/utils/importTable';

let checks = 0;
const ok = (name: string) => {
  checks++;
  console.log(`  ✓ ${name}`);
};

const fieldsOf = (code: string) => {
  const reg = INITIAL_REGISTERS.find((r) => r.code === code)!;
  return INITIAL_FIELDS.filter((f) => f.registerId === reg.id);
};

// 1. Parsing CSV: quoted multi-line cell, delimiter, escaped quote, semicolon
{
  const csv = '"no_urut","no_lp","keterangan"\n"","LP/001","Budi\nSantoso"\n"","LP/002","Jl. A; B ""C"""';
  const rows = parseDelimitedText(csv, detectDelimiter(csv));
  assert.strictEqual(rows.length, 3, 'multiline quoted cell must stay one row');
  assert.strictEqual(rows[1][2], 'Budi\nSantoso');
  assert.strictEqual(rows[2][2], 'Jl. A; B "C"');
  ok('CSV multi-line quoted cell tidak pecah jadi baris baru');
}

// 2. Semicolon-delimited CSV detection
{
  const csv = 'no_urut;no_lp;keterangan\n;LP/001;"a;b"\n';
  assert.strictEqual(detectDelimiter(csv), ';');
  const rows = parseDelimitedText(csv);
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows[1][2], 'a;b');
  ok('Delimiter titik-koma terdeteksi dan isi quoted aman');
}

// 3. Excel round-trip for all 37 register templates (sample rows untouched) = no issues
{
  let totalIssues = 0;
  for (const reg of INITIAL_REGISTERS) {
    const fields = fieldsOf(reg.code);
    const headers = fields.map((f) => f.fieldKey);
    const sample = fields.map((f) =>
      f.fieldKey === 'no_urut' ? '' : `Contoh ${f.fieldLabel}`
    );
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([headers, sample, sample]);
    XLSX.utils.book_append_sheet(wb, ws, `Template_${reg.code}`);
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const wbRead = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: true });
    const wsRead = wbRead.Sheets[wbRead.SheetNames[0]];
    const rows2D: any[][] = XLSX.utils.sheet_to_json(wsRead, { header: 1, defval: '' });
    const { issues } = analyzeImportTable(rows2D, fields, reg.code);
    if (issues.length) {
      console.log(reg.code, issues.slice(0, 2));
    }
    totalIssues += issues.length;
  }
  assert.strictEqual(totalIssues, 0, 'template bawaan semua register harus 0 warning');
  ok('37 template Excel bawaan lolos tanpa warning');
}

// 4. Excel with multi-line cell (keterangan) → no phantom row / column error
{
  const fields = fieldsOf('B1');
  const dataRow = fields.map((f) => {
    if (f.fieldKey === 'no_urut') return '';
    if (f.fieldKey === 'no_lp') return 'LP/010/I/2026';
    if (f.fieldKey === 'keterangan') return 'Baris 1\nBaris 2\nBaris 3';
    return `nilai ${f.fieldKey}`;
  });
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([fields.map((f) => f.fieldKey), dataRow]);
  XLSX.utils.book_append_sheet(wb, ws, 'Template_B1');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const wbRead = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: true });
  const wsRead = wbRead.Sheets[wbRead.SheetNames[0]];
  const rows2D: any[][] = XLSX.utils.sheet_to_json(wsRead, { header: 1, defval: '' });
  const { rows, issues } = analyzeImportTable(rows2D, fields, 'B1');
  assert.strictEqual(issues.length, 0, JSON.stringify(issues));
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(rows[0].keterangan, 'Baris 1\nBaris 2\nBaris 3');
  ok('Sel Excel multi-line tidak memicu error "Format kolom tidak seimbang"');
}

// 5. Excel date cell (cellDates) converted to readable date, not serial number
{
  const date = new Date(2026, 0, 5, 10, 30);
  assert.strictEqual(normalizeCellValue(date), '2026-01-05 10:30');
  const onlyDate = new Date(2026, 0, 5);
  assert.strictEqual(normalizeCellValue(onlyDate), '2026-01-05');
  ok('Sel tanggal Excel dikonversi ke YYYY-MM-DD, bukan angka serial');
}

// 6. Uploaded template B3 while target register B3 (auto-switch filename) = 0 issues
{
  const fields = fieldsOf('B3');
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([fields.map((f) => f.fieldKey), fields.map((f) => f.fieldKey === 'no_urut' ? '' : 'isi')]);
  XLSX.utils.book_append_sheet(wb, ws, 'Template_B3');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const wbRead = XLSX.read(new Uint8Array(buf), { type: 'array', cellDates: true });
  const rows2D: any[][] = XLSX.utils.sheet_to_json(wbRead.Sheets[wbRead.SheetNames[0]], { header: 1, defval: '' });
  const correct = analyzeImportTable(rows2D, fields, 'B3');
  assert.strictEqual(correct.issues.length, 0, JSON.stringify(correct.issues));
  ok('Template register B3 divalidasi dengan skema B3 (bukan B1) tanpa warning');
}

// 7. Header menggunakan label (mis. "LAPORAN POLISI") tidak memicu warning
{
  const fields = fieldsOf('B1');
  const headers = fields.map((f) => f.fieldLabel);
  const rows2D = [headers, fields.map((f) => f.fieldKey === 'no_urut' ? '' : 'isi')];
  const { issues, rows } = analyzeImportTable(rows2D, fields, 'B1');
  assert.strictEqual(issues.length, 0, JSON.stringify(issues));
  assert.strictEqual(rows[0].no_lp, 'isi');
  ok('Header memakai fieldLabel dikenali tanpa false warning');
}

// 8. Kolom ekstra berisi data → error; ekstra kosong (ekspor Excel) → tanpa error
{
  const fields = fieldsOf('B1');
  const headers = [...fields.map((f) => f.fieldKey), 'kolom_kustom'];
  const data: string[] = fields.map<string>((f) => (f.fieldKey === 'no_urut' ? '' : 'isi')).concat('nilai ekstra');
  const { issues } = analyzeImportTable([headers, data], fields, 'B1');
  assert(issues.some((i) => i.severity === 'warning' && i.colKey === 'kolom_kustom'));
  // Tanpa data ekstra: baris lebih panjang karena sel kosong harus aman
  const longEmpty = fields.map((f) => f.fieldKey === 'no_urut' ? '' : 'isi').concat('');
  const res2 = analyzeImportTable(
    [fields.map((f) => f.fieldKey), longEmpty],
    fields,
    'B1'
  );
  assert.strictEqual(res2.issues.filter((i) => i.severity === 'error').length, 0);
  ok('Kolom kustom diwarnai, sel kosong berlebih tidak dianggap error');
}

// 9. Baris kosong di awal/akhir Excel diabaikan
{
  const fields = fieldsOf('B1');
  const empty = fields.map(() => '');
  const data = fields.map((f) => f.fieldKey === 'no_urut' ? '' : 'isi');
  const rows2D = [empty, fields.map((f) => f.fieldKey), data, empty, empty];
  const { rows, issues } = analyzeImportTable(rows2D, fields, 'B1');
  assert.strictEqual(rows.length, 1);
  assert.strictEqual(issues.length, 0);
  ok('Baris kosong awal/akhir Excel diabaikan');
}

// 10. CSV identik dengan hasil ekspor Excel (semua sel di-quote) multi-line aman
{
  const fields = fieldsOf('B1');
  const headers = fields.map((f) => f.fieldKey);
  const data = fields.map((f) => {
    if (f.fieldKey === 'no_urut') return '';
    if (f.fieldKey === 'keterangan') return 'Baris A\nBaris B';
    return 'isi';
  });
  const csv = [headers, data]
    .map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(','))
    .join('\n');
  const rowsIn = parseDelimitedText(csv, detectDelimiter(csv));
  const { rows, issues } = analyzeImportTable(rowsIn, fields, 'B1');
  assert.strictEqual(issues.length, 0, JSON.stringify(issues));
  assert.strictEqual(rows[0].keterangan, 'Baris A\nBaris B');
  ok('CSV multi-line hasil ekspor Excel diparse dengan benar');
}

console.log(`\nSEMUA ${checks} VERIFIKASI LOLOS`);
