import React, { useState, useEffect, useMemo } from 'react';
import * as XLSX from 'xlsx';
import { parseCheckboxValue } from '../utils/fieldValue';
import { store, subscribeStore } from '../services/store';
import { formatSequenceNumber } from '../utils/sequence';
import { extractFieldValueFromRow } from '../utils/fieldMatcher';
import { analyzeDuplicateRows, getDedupKey, getIdentityFieldKey } from '../utils/dedup';
import {
  analyzeImportTable,
  detectDelimiter,
  parseDelimitedText,
  normalizeCellValue,
  ImportIssue,
} from '../utils/importTable';
import { ImportBatch } from '../types';
import { Notice, PageHead, RegisterOptions, Tabs, formatCount } from './ui';

type ValidationIssue = ImportIssue;
type ImportTab = 'import' | 'history' | 'backup';

const TABS: Array<[ImportTab, string]> = [
  ['import', 'Impor data'],
  ['history', 'Riwayat impor'],
  ['backup', 'Cadangan'],
];

export const ImportExportModal: React.FC = () => {
  const registers = store.getRegisters();
  const [activeTab, setActiveTab] = useState<ImportTab>('import');
  const [selectedRegCode, setSelectedRegCode] = useState('B1');
  const [importText, setImportText] = useState('');
  const [previewData, setPreviewData] = useState<any[] | null>(null);
  const [previewRegCode, setPreviewRegCode] = useState('B1');
  const [validationIssues, setValidationIssues] = useState<ValidationIssue[]>([]);
  const [fileName, setFileName] = useState<string>('');
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<{ done: number; total: number } | null>(null);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [undoingBatchId, setUndoingBatchId] = useState<string | null>(null);
  const [batchMsg, setBatchMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    return subscribeStore(() => setTick((t) => t + 1));
  }, []);

  const recordsVersion = store.getRecordsVersion();

  const selectedRegister = store.getRegisterByCode(selectedRegCode);
  const fields = selectedRegister ? store.getFieldsByRegisterId(selectedRegister.id) : [];

  // Preview/import selalu memakai register yang benar-benar diparse, bukan state
  // dropdown yang bisa tertinggal satu render saat upload memicu auto-switch.
  const previewRegister = store.getRegisterByCode(previewRegCode);
  const previewFields = previewRegister ? store.getFieldsByRegisterId(previewRegister.id) : [];

  // Deteksi duplikat hanya butuh nomor identitas register tujuan, jadi cukup
  // memuat indeks ringannya setelah file dibaca.
  const [indexState, setIndexState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  useEffect(() => {
    if (!previewData || !previewRegister) return;
    let cancelled = false;
    setIndexState('loading');
    void store.ensureRegisterIndex(previewRegister.id, true).then((ok) => {
      if (!cancelled) setIndexState(ok ? 'ready' : 'error');
    });
    return () => {
      cancelled = true;
    };
  }, [previewData, previewRegister?.id]);

  // Analisis duplikat calon data impor (per nomor identitas register).
  const duplicateAnalysis = useMemo(() => {
    if (!previewData || !previewRegister || indexState !== 'ready') return null;
    const existing = store.getIndexedRecords(previewRegister.id);
    return analyzeDuplicateRows(previewFields, existing, previewData);
  }, [previewData, previewRegCode, previewFields.length, recordsVersion, indexState]);

  const previewIdentityKey = previewRegister ? getIdentityFieldKey(previewFields) : null;
  const previewDuplicateIndexes = useMemo(() => {
    const set = new Set<number>();
    if (duplicateAnalysis) {
      duplicateAnalysis.duplicateExistingRows.forEach((i) => set.add(i));
      duplicateAnalysis.duplicateInFileRows.forEach((i) => set.add(i));
    }
    return set;
  }, [duplicateAnalysis]);
  const previewDuplicateCount = duplicateAnalysis
    ? duplicateAnalysis.duplicateExistingRows.length + duplicateAnalysis.duplicateInFileRows.length
    : 0;
  const previewUniqueCount = previewData ? previewData.length - previewDuplicateCount : 0;
  const previewDuplicateSamples = useMemo(() => {
    if (!duplicateAnalysis || !previewData) return [] as string[];
    const idxs = [
      ...duplicateAnalysis.duplicateExistingRows,
      ...duplicateAnalysis.duplicateInFileRows,
    ].slice(0, 5);
    return idxs.map((i) => getDedupKey(previewFields, previewData[i]) || '-');
  }, [duplicateAnalysis, previewData]);

  const [copiedCSV, setCopiedCSV] = useState(false);
  const currentUser = store.getCurrentUser();
  const importBatches = store.getImportBatches();
  const batchesKey = importBatches.map((b) => `${b.id}:${b.status}`).join('|');
  const [editedCounts, setEditedCounts] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!batchesKey) return;
    let cancelled = false;
    void store.fetchImportEditedCounts().then((counts) => {
      if (!cancelled) setEditedCounts(counts);
    });
    return () => {
      cancelled = true;
    };
  }, [batchesKey]);
  const schemaHealth = store.getDatabaseHealth();
  const batchFeatureReady = schemaHealth?.features?.importBatches ?? false;

  // Helper for generating CSV string
  const getCSVString = () => {
    if (!selectedRegister || fields.length === 0) return '';
    const headerRow = fields.map((f) => `"${f.fieldKey}"`).join(',');
    const sample1 = fields.map((f) => {
      if (f.fieldType === 'boolean') return '"YA"';
      if (f.fieldKey === 'no_urut') return '""';
      if (f.fieldKey === 'tanggal' || f.fieldKey.includes('tanggal')) return '"2026-08-07"';
      if (f.fieldKey.includes('no_') || f.fieldKey.includes('lp')) return `"LP/001/VIII/2026"`;
      if (f.fieldKey.includes('nama')) return '"Budi Santoso"';
      if (f.fieldKey === 'pasal' || f.fieldKey === 'tindak_pidana') return '"Pasal 362 KUHP"';
      return `"Contoh data ${f.fieldLabel.toLowerCase()}"`;
    }).join(',');

    const sample2 = fields.map((f) => {
      if (f.fieldType === 'boolean') return '""';
      if (f.fieldKey === 'no_urut') return '""';
      if (f.fieldKey === 'tanggal' || f.fieldKey.includes('tanggal')) return '"2026-08-08"';
      if (f.fieldKey.includes('no_') || f.fieldKey.includes('lp')) return `"LP/002/VIII/2026"`;
      if (f.fieldKey.includes('nama')) return '"Siti Rahma"';
      if (f.fieldKey === 'pasal' || f.fieldKey === 'tindak_pidana') return '"Pasal 378 KUHP"';
      return `"Contoh data 2 ${f.fieldLabel.toLowerCase()}"`;
    }).join(',');

    return '\uFEFF' + [headerRow, sample1, sample2].join('\r\n');
  };

  // 1. Download CSV Template via same-origin Blob (Fixes iframe download permissions error)
  const handleDownloadTemplateCSV = () => {
    if (!selectedRegister) return;
    const csvStr = getCSVString();
    if (!csvStr) return;

    const blob = new Blob([csvStr], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `Template_Import_Register_${selectedRegister.code}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 200);
  };

  // 2. Download Native Excel (.xlsx) Template using XLSX library
  const handleDownloadTemplateExcel = () => {
    if (!selectedRegister || fields.length === 0) return;
    const headers = fields.map((f) => f.fieldKey);
    const sampleRow1 = fields.map((f) => {
      if (f.fieldType === 'boolean') return '☑';
      if (f.fieldKey === 'no_urut') return '';
      return getSampleValue(f.fieldKey, f.fieldLabel, 0);
    });
    const sampleRow2 = fields.map((f) => {
      if (f.fieldType === 'boolean') return '☐';
      if (f.fieldKey === 'no_urut') return '';
      return getSampleValue(f.fieldKey, f.fieldLabel, 1);
    });

    const worksheetData = [headers, sampleRow1, sampleRow2];
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(worksheetData);

    ws['!cols'] = fields.map((f) => ({ wch: Math.max(f.fieldKey.length + 4, 18) }));

    XLSX.utils.book_append_sheet(wb, ws, `Template_${selectedRegister.code}`);
    XLSX.writeFile(wb, `Template_Import_Register_${selectedRegister.code}.xlsx`);
  };

  // 3. Copy CSV String directly to Clipboard
  const handleCopyCSV = () => {
    const rawCSV = getCSVString().replace('\uFEFF', '');
    if (!rawCSV) return;
    navigator.clipboard.writeText(rawCSV).then(() => {
      setCopiedCSV(true);
      setTimeout(() => setCopiedCSV(false), 2500);
    });
  };

  // Helper for generating Excel column letters (A, B, C, ... Z, AA)
  const getColLetter = (colIdx: number) => {
    let temp = colIdx;
    let letter = '';
    while (temp >= 0) {
      letter = String.fromCharCode((temp % 26) + 65) + letter;
      temp = Math.floor(temp / 26) - 1;
    }
    return letter;
  };

  // Helper for generating neat sample cell values for spreadsheet preview
  const getSampleValue = (fieldKey: string, fieldLabel: string, rowIndex: number) => {
    const isSecond = rowIndex === 1;
    if (fieldKey === 'no_urut') return '(Otomatis Sistem)';
    if (fieldKey === 'no_lp' || fieldKey.includes('lp')) return isSecond ? 'LP/002/VI/2026' : 'LP/001/VI/2026';
    if (fieldKey === 'tgl_jam_kejadian' || fieldKey.includes('tgl') || fieldKey === 'tanggal') return isSecond ? '10 Jan 2026 22:30 WIB' : '05 Jan 2026 10:00 WIB';
    if (fieldKey === 'perkara' || fieldKey === 'tindak_pidana' || fieldKey === 'pasal') return isSecond ? 'Penganiayaan (351 KUHP)' : 'Pencurian (363 KUHP)';
    if (fieldKey === 'tkp') return isSecond ? 'Jl. Pemuda No. 8' : 'Jl. Merdeka No. 12';
    if (fieldKey === 'pelapor' || fieldKey === 'nama_pelapor') return isSecond ? 'Candra Wijaya' : 'Budi Santoso';
    if (fieldKey === 'korban') return isSecond ? 'Candra Wijaya' : 'PT Sinar Jaya';
    if (fieldKey === 'tersangka' || fieldKey === 'nama_tersangka' || fieldKey === 'nama_terlapor') return isSecond ? 'Dedi Kurniawan' : 'Andi Supriadi';
    if (fieldKey === 'bb_kerugian' || fieldKey === 'barang_bukti') return isSecond ? '1 Buah Balok Kayu' : '1 Laptop Rp 15 Juta';
    if (fieldKey === 'modus_operandi') return isSecond ? 'Penganiayaan balok' : 'Mencungkil jendela kantor';
    if (fieldKey === 'keterangan') return isSecond ? 'Pelaku Ditahan' : 'Proses Penyidikan';
    return isSecond ? `Contoh data 2 ${fieldLabel}` : `Contoh data ${fieldLabel}`;
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>, targetCode: string) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);
    setPreviewData(null);
    setValidationIssues([]);

    if (file.name.toLowerCase().endsWith('.xlsx') || file.name.toLowerCase().endsWith('.xls')) {
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const data = new Uint8Array(event.target?.result as ArrayBuffer);
          const workbook = XLSX.read(data, { type: 'array', cellDates: true });
          const firstSheetName = workbook.SheetNames[0];
          const worksheet = workbook.Sheets[firstSheetName];

          const rows2D: any[][] = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });
          if (rows2D.length === 0) {
            setPreviewData([]);
            setValidationIssues([
              {
                row: 0,
                message: `File Excel '${file.name}' kosong. Pastikan data diisi pada sheet pertama.`,
                severity: 'error',
              },
            ]);
            return;
          }

          // Tampilkan juga versi CSV di textarea, tetapi validasi dilakukan
          // langsung dari tabel 2D agar sel berisi baris baru (multi-line)
          // tidak terpecah menjadi baris palsu.
          const csvText = rows2D
            .map((row) =>
              row
                .map((val) => `"${normalizeCellValue(val).replace(/"/g, '""')}"`)
                .join(',')
            )
            .join('\n');
          setImportText(csvText);
          applyParsedTable(rows2D, targetCode);
        } catch (err) {
          alert('Gagal membaca file Excel (.xlsx). Pastikan file tidak terenkripsi atau rusak.');
        }
      };
      reader.readAsArrayBuffer(file);
    } else {
      const reader = new FileReader();
      reader.onload = (event) => {
        const text = event.target?.result as string;
        if (text) {
          setImportText(text);
          parseCSVText(text, targetCode);
        }
      };
      reader.readAsText(file);
    }
  };

  const applyParsedTable = (rowsIn: any[][], targetCode: string) => {
    const targetRegister = store.getRegisterByCode(targetCode);
    const targetFields = targetRegister ? store.getFieldsByRegisterId(targetRegister.id) : [];
    setPreviewRegCode(targetCode);

    if (!targetRegister || targetFields.length === 0) {
      setPreviewData([]);
      setValidationIssues([
        {
          row: 0,
          message: `Register tujuan '${targetCode}' tidak ditemukan atau belum memiliki kolom.`,
          severity: 'error',
        },
      ]);
      return;
    }

    const { rows, issues } = analyzeImportTable(rowsIn, targetFields, targetRegister.code);
    setPreviewData(rows);
    setValidationIssues(issues);
    setSkipDuplicates(true);
  };

  const parseCSVText = async (rawText: string, targetCode: string = selectedRegCode) => {
    if (!rawText.trim()) return;

    const issues: ValidationIssue[] = [];
    const targetRegister = store.getRegisterByCode(targetCode);
    const targetFields = targetRegister ? store.getFieldsByRegisterId(targetRegister.id) : [];

    try {
      if (rawText.trim().startsWith('[') || rawText.trim().startsWith('{')) {
        const parsed = JSON.parse(rawText);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && (parsed.records || parsed.fields || parsed.registers)) {
          if (store.getCurrentUser()?.role !== 'ADMIN') {
            alert('File ini adalah cadangan lengkap. Hanya administrator yang bisa memulihkannya.');
            return;
          }
          if (confirm('File ini adalah cadangan lengkap. Pulihkan seluruh data register dan susunan kolom ke pusat data?')) {
            const res = await store.restoreBackup({
              registers: parsed.registers,
              fields: parsed.fields,
              records: parsed.records,
              rekapConfigs: parsed.rekapConfigs,
            });

            alert(
              res.success
                ? `Cadangan dipulihkan. ${res.message}`
                : `Cadangan gagal dipulihkan: ${res.message}`
            );
            if (res.success) window.location.reload();
            return;
          }
        }
        const list = Array.isArray(parsed) ? parsed : [parsed];
        setPreviewRegCode(targetCode);
        setPreviewData(list);
        setValidationIssues([]);
        return;
      }

      if (!targetRegister || targetFields.length === 0) {
        issues.push({
          row: 0,
          message: `Register tujuan '${targetCode}' tidak ditemukan atau belum memiliki kolom.`,
          severity: 'error',
        });
        setValidationIssues(issues);
        return;
      }

      const delimiter = detectDelimiter(rawText);
      const rowsIn = parseDelimitedText(rawText, delimiter);
      applyParsedTable(rowsIn, targetCode);
    } catch (err) {
      issues.push({
        row: 0,
        message: 'Gagal memproses file CSV. Pastikan file dalam format teks CSV yang valid.',
        severity: 'error',
      });
      setValidationIssues(issues);
    }
  };

  const handleExportJSONBackup = async () => {
    if (!store.areAllRecordsLoaded()) {
      await store.ensureAllRecords();
    }
    if (!store.areAllRecordsLoaded()) {
      alert('Data belum selesai dimuat dari database. Coba lagi sebentar.');
      return;
    }
    const fullBackup = {
      registers: store.getRegisters(),
      fields: store.getAllFields(),
      records: store.getAllRecords(),
      rekapConfigs: store.getAllRekapConfigs(),
      exportedAt: new Date().toISOString(),
      app: 'DATA_REGISTER_37_REKAP_DINAMIS',
    };

    // Pakai Blob, bukan data: URI. Data URI dibatasi panjangnya oleh browser
    // dan gagal diam-diam (file kosong) begitu backup melewati beberapa MB,
    // yang justru terjadi pada database yang layak di-backup.
    const blob = new Blob([JSON.stringify(fullBackup, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', url);
    downloadAnchor.setAttribute('download', `Backup_Register_Rekap_Dinamis_${new Date().toISOString().slice(0, 10)}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 500);
  };

  const [savePresetLoading, setSavePresetLoading] = useState(false);
  const [savePresetMsg, setSavePresetMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleSaveToSourceCode = async () => {
    setSavePresetLoading(true);
    setSavePresetMsg(null);
    const res = await store.pushAllToSupabase();
    setSavePresetLoading(false);
    if (res.success) {
      setSavePresetMsg({
        type: 'success',
        text: res.message,
      });
    } else {
      setSavePresetMsg({
        type: 'error',
        text: res.message,
      });
    }
  };

  const handleConfirmImport = async () => {
    if (!previewData || !previewRegister || isImporting) return;
    if (indexState !== 'ready') {
      alert(
        indexState === 'error'
          ? 'Gagal memeriksa data yang sudah ada di database. Unggah ulang file untuk mencoba lagi.'
          : 'Masih memeriksa duplikat di database. Coba lagi sebentar.'
      );
      return;
    }

    // Check critical errors
    const criticalErrors = validationIssues.filter((i) => i.severity === 'error');
    if (criticalErrors.length > 0) {
      if (
        !confirm(
          `Ada ${criticalErrors.length} kesalahan susunan kolom di file ini. Tetap lanjutkan impor?`
        )
      ) {
        return;
      }
    }

    if (previewDuplicateCount > 0 && !skipDuplicates) {
      if (
        !confirm(
          `${previewDuplicateCount} dari ${previewData.length} baris adalah duplikat (nomornya sudah ada di register atau muncul ganda di file).\n\n"Lewati baris duplikat" tidak dicentang, jadi semua baris ikut diimpor. Lanjutkan?`
        )
      ) {
        return;
      }
    }

    // Fetch next sequence number for this register to auto-fill no_urut
    const { nextNum } = store.getRegisterNextSequenceNumber(previewRegister.id);

    // Siapkan semua baris lebih dulu (tanpa mengirim request satu per satu).
    const rowsValues: Record<string, any>[] = previewData.map((row, idx) => {
      const rowValues: Record<string, any> = {};

      // Calculate automatic sequence number for this record
      const autoSeqNum = nextNum + idx;
      const autoNoUrut = formatSequenceNumber(autoSeqNum);

      previewFields.forEach((f) => {
        const directVal = row[f.fieldKey];
        const userProvidedVal =
          directVal !== undefined && directVal !== null && String(directVal).trim() !== ''
            ? directVal
            : extractFieldValueFromRow(row, f, previewFields) || '';

        if (f.fieldKey === 'no_urut') {
          // If user provided a custom value, format it; otherwise use auto calculated sequence!
          if (userProvidedVal && String(userProvidedVal).trim() !== '') {
            rowValues['no_urut'] = formatSequenceNumber(userProvidedVal);
          } else {
            rowValues['no_urut'] = autoNoUrut;
          }
        } else if (f.fieldType === 'boolean') {
          rowValues[f.fieldKey] = parseCheckboxValue(userProvidedVal);
        } else {
          rowValues[f.fieldKey] = userProvidedVal;
        }
      });

      // Always explicitly set _sequence_number
      rowValues['_sequence_number'] = autoSeqNum;
      return rowValues;
    });

    setIsImporting(true);
    setImportProgress({ done: 0, total: rowsValues.length });

    const res = await store.importRecordsBulk(
      previewRegister.id,
      rowsValues,
      (done, total) => setImportProgress({ done, total }),
      { skipDuplicates, fileName: fileName || undefined }
    );

    setIsImporting(false);
    setImportProgress(null);

    if (!res.success) {
      alert(`Impor gagal: ${res.message}`);
      return;
    }

    alert(
      res.message
    );
    setImportText('');
    setPreviewData(null);
    setValidationIssues([]);
    setFileName('');
  };

  const handleUndoBatch = async (batch: ImportBatch) => {
    if (undoingBatchId) return;
    const edited = await store.fetchImportBatchEditedCount(batch.id);
    const editedWarning =
      edited === null
        ? '\n\nJumlah data yang sudah diubah setelah impor tidak bisa diperiksa. Data itu ikut dihapus.'
        : edited > 0
        ? `\n\n${edited} data sudah diubah setelah impor. Data itu ikut dihapus.`
        : '';
    const msg =
      `Batalkan impor ${batch.rowCount} data ke ${batch.registerCode || batch.registerId}` +
      `${batch.fileName ? ` (file: ${batch.fileName})` : ''}?${editedWarning}\n\n` +
      `Data tidak tampil lagi di aplikasi, tetapi masih tersimpan di database.`;
    if (!confirm(msg)) return;

    setUndoingBatchId(batch.id);
    setBatchMsg(null);
    const res = await store.undoImportBatch(batch.id);
    setUndoingBatchId(null);
    setBatchMsg({ type: res.success ? 'success' : 'error', text: res.message });
  };

  const hasCriticalError = validationIssues.some((i) => i.severity === 'error');

  const importCount = skipDuplicates ? previewUniqueCount : previewData?.length ?? 0;
  const nextSequence = previewRegister ? store.getRegisterNextSequenceNumber(previewRegister.id).nextNum : 1;

  const resetPreview = () => {
    setPreviewData(null);
    setValidationIssues([]);
  };

  const issueList = validationIssues.length > 0 && (
    <Notice type={hasCriticalError ? 'error' : 'warn'}>
      <b>
        {hasCriticalError ? 'File perlu diperbaiki' : 'Periksa dulu'} ({validationIssues.length} temuan)
      </b>
      <ul className="mt-1 max-h-40 list-disc space-y-0.5 overflow-y-auto pl-5">
        {validationIssues.map((issue, idx) => (
          <li key={idx}>{issue.message}</li>
        ))}
      </ul>
    </Notice>
  );

  const duplicateInfo = () => {
    if (!previewData) return null;
    if (!previewIdentityKey) {
      return (
        <p className="muted">
          Register ini tidak punya kolom nomor identitas (nomor LP atau surat), jadi duplikat tidak bisa diperiksa.
        </p>
      );
    }
    if (indexState === 'error') {
      return <Notice type="error">Duplikat gagal diperiksa. Pilih ulang file untuk mencoba lagi.</Notice>;
    }
    if (indexState !== 'ready') return <p className="muted">Memeriksa duplikat…</p>;
    if (previewDuplicateCount === 0) return <Notice type="ok">Tidak ada duplikat.</Notice>;
    return (
      <Notice>
        <b>{formatCount(previewDuplicateCount)} baris duplikat.</b>{' '}
        {formatCount(duplicateAnalysis?.duplicateExistingRows.length ?? 0)} sudah ada di register,{' '}
        {formatCount(duplicateAnalysis?.duplicateInFileRows.length ?? 0)} ganda di dalam file.
        {previewDuplicateSamples.length > 0 && <> Contoh: {previewDuplicateSamples.join(', ')}.</>}
        <label className="check mt-2 font-medium">
          <input type="checkbox" checked={skipDuplicates} onChange={(e) => setSkipDuplicates(e.target.checked)} />
          Lewati baris duplikat
        </label>
      </Notice>
    );
  };

  return (
    <div>
      <PageHead
        title="Impor dan ekspor"
        description="Masukkan data dari Excel atau CSV, batalkan impor yang keliru, dan unduh cadangan."
      />
      <Tabs<ImportTab> tabs={TABS} value={activeTab} onChange={setActiveTab} />

      {activeTab === 'import' && (
        <div className="panel mt-5">
          <section className="step">
            <span className="step-number">1</span>
            <div>
              <h2 className="section-title">Pilih register tujuan</h2>
              <select
                className="input mt-3 w-full max-w-md"
                aria-label="Register tujuan"
                value={selectedRegCode}
                onChange={(e) => {
                  setSelectedRegCode(e.target.value);
                  setPreviewRegCode(e.target.value);
                  resetPreview();
                }}
              >
                <RegisterOptions registers={registers} />
              </select>
            </div>
          </section>

          <section className="step">
            <span className="step-number">2</span>
            <div>
              <h2 className="section-title">Unduh templat {selectedRegister?.code}</h2>
              <p className="muted">
                Isi data mulai baris kedua dan jangan ubah baris judul. Nomor urut boleh dikosongkan, sistem
                mengisinya.
              </p>
              {selectedRegister && (
                <div className="table-wrap mt-3 rounded-lg border border-line">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th />
                        {fields.map((f, idx) => (
                          <th key={f.id} className="!text-center">
                            {getColLetter(idx)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td className="muted">1</td>
                        {fields.map((f) => (
                          <td key={f.id} className="whitespace-nowrap font-medium">
                            {f.fieldKey}
                          </td>
                        ))}
                      </tr>
                      {[0, 1].map((row) => (
                        <tr key={row}>
                          <td className="muted">{row + 2}</td>
                          {fields.map((f) => (
                            <td key={f.id} className="muted whitespace-nowrap">
                              {f.fieldKey === 'no_urut' ? 'otomatis' : getSampleValue(f.fieldKey, f.fieldLabel, row)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="mt-3 flex flex-wrap gap-2.5">
                <button type="button" className="btn" onClick={handleDownloadTemplateExcel}>
                  Unduh Excel
                </button>
                <button type="button" className="btn" onClick={handleDownloadTemplateCSV}>
                  Unduh CSV
                </button>
                <button type="button" className="btn-link" onClick={handleCopyCSV}>
                  {copiedCSV ? 'Tersalin' : 'Salin sebagai teks'}
                </button>
              </div>
            </div>
          </section>

          <section className="step">
            <span className="step-number">3</span>
            <div>
              <h2 className="section-title">Pilih file yang sudah diisi</h2>
              <label className="dropzone mt-3">
                <input
                  type="file"
                  className="sr-only"
                  accept=".xlsx, .xls, .csv, .txt"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    let targetCode = selectedRegCode;
                    if (file) {
                      const matchCode = registers.find(
                        (r) =>
                          file.name.toUpperCase().includes(`REGISTER_${r.code}`) ||
                          file.name.toUpperCase().includes(`_${r.code}_`) ||
                          file.name.toUpperCase().includes(`-${r.code}.`)
                      );
                      if (matchCode) {
                        targetCode = matchCode.code;
                        setSelectedRegCode(matchCode.code);
                      }
                    }
                    handleFileUpload(e, targetCode);
                    // File yang sama bisa dipilih lagi setelah diperbaiki.
                    e.target.value = '';
                  }}
                />
                <span className="block font-medium text-brand-dark">{fileName || 'Pilih file'}</span>
                <span className="muted text-[13px]">
                  {fileName ? `Tujuan: ${selectedRegister?.code}. Klik untuk mengganti file.` : 'Excel atau CSV'}
                </span>
              </label>
              <details className="mt-3">
                <summary className="btn-link w-max">Atau tempel isi CSV</summary>
                <textarea
                  rows={5}
                  className="input mt-2 w-full"
                  aria-label="Isi CSV"
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder={'"no_lp","perkara","pelapor"'}
                />
                <button
                  type="button"
                  className="btn mt-2"
                  disabled={!importText.trim()}
                  onClick={() => parseCSVText(importText, selectedRegCode)}
                >
                  Periksa data
                </button>
              </details>
            </div>
          </section>

          {(previewData || issueList) && (
            <section className="step">
              <span className="step-number">4</span>
              <div className="space-y-3">
                <div>
                  <h2 className="section-title">Periksa lalu impor</h2>
                  {previewData && (
                    <p className="muted">
                      {formatCount(previewData.length)} baris untuk {previewRegister?.code} {previewRegister?.name}.
                    </p>
                  )}
                </div>
                {issueList}
                {previewData && (
                  <>
                    {duplicateInfo()}
                    <div className="table-wrap max-h-80 rounded-lg border border-line">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Baris</th>
                            {previewFields.map((f) => (
                              <th key={f.id}>{f.fieldLabel}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {previewData.slice(0, 10).map((row, idx) => {
                            const isDuplicate = previewDuplicateIndexes.has(idx);
                            const hasIssue = validationIssues.some((issue) => issue.row === idx + 2);
                            return (
                              <tr key={idx} className={isDuplicate || hasIssue ? 'bg-[#fff9e8]' : ''}>
                                <td className="muted whitespace-nowrap">
                                  {idx + 1}
                                  {isDuplicate && <div className="text-xs">Duplikat</div>}
                                </td>
                                {previewFields.map((f) => {
                                  const val = row[f.fieldKey] || row[f.fieldLabel];
                                  return (
                                    <td key={f.id} className="whitespace-nowrap">
                                      {val ? (
                                        String(val)
                                      ) : f.fieldKey === 'no_urut' ? (
                                        <span className="muted">{formatSequenceNumber(nextSequence + idx)} otomatis</span>
                                      ) : f.isRequired ? (
                                        <span className="text-danger">Wajib diisi</span>
                                      ) : (
                                        <span className="muted text-xs">Kosong</span>
                                      )}
                                    </td>
                                  );
                                })}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {previewData.length > 10 && (
                      <p className="muted text-[13px]">Menampilkan 10 baris pertama.</p>
                    )}
                    <div className="flex flex-wrap justify-end gap-2.5">
                      <button type="button" className="btn" onClick={resetPreview} disabled={isImporting}>
                        Batal
                      </button>
                      <button
                        type="button"
                        className="btn btn-primary"
                        onClick={handleConfirmImport}
                        disabled={isImporting || previewData.length === 0}
                      >
                        {isImporting && importProgress
                          ? `Mengimpor ${formatCount(importProgress.done)} dari ${formatCount(importProgress.total)}…`
                          : `Impor ${formatCount(importCount)} baris ke ${previewRegister?.code}`}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </section>
          )}
        </div>
      )}

      {activeTab === 'history' && (
        <div className="mt-5 space-y-4">
          {batchMsg && <Notice type={batchMsg.type === 'success' ? 'ok' : 'error'}>{batchMsg.text}</Notice>}
          {!batchFeatureReady ? (
            <Notice>
              Riwayat impor belum aktif di database. Jalankan skrip terbaru dari halaman Database, lalu muat ulang.
            </Notice>
          ) : importBatches.length === 0 ? (
            <div className="panel p-10 text-center">
              <p className="font-medium">Belum ada impor</p>
              <p className="muted">Setiap impor tercatat di sini dan bisa dibatalkan.</p>
            </div>
          ) : (
            <div className="panel">
              <div className="table-wrap">
                <table className="data-table min-w-[820px]">
                  <thead>
                    <tr>
                      <th>Waktu</th>
                      <th>Register</th>
                      <th>File</th>
                      <th>Hasil</th>
                      <th>Oleh</th>
                      <th>Status</th>
                      {currentUser?.role === 'ADMIN' && (
                        <th>
                          <span className="sr-only">Tindakan</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {importBatches.map((batch) => {
                      const isActive = batch.status !== 'UNDONE';
                      const editedCount = editedCounts[batch.id] || 0;
                      return (
                        <tr key={batch.id}>
                          <td className="whitespace-nowrap">
                            {batch.createdAt
                              ? new Date(batch.createdAt).toLocaleString('id-ID', {
                                  dateStyle: 'medium',
                                  timeStyle: 'short',
                                })
                              : '-'}
                          </td>
                          <td>
                            <span className="chip">{batch.registerCode || batch.registerId}</span>
                          </td>
                          <td className="break-all">
                            {batch.fileName || <span className="muted">Teks tempelan</span>}
                          </td>
                          <td>
                            {formatCount(batch.rowCount)} data
                            {batch.skippedCount > 0 && (
                              <div className="muted text-xs">{formatCount(batch.skippedCount)} duplikat dilewati</div>
                            )}
                            {isActive && editedCount > 0 && (
                              <div className="muted text-xs">{formatCount(editedCount)} sudah diubah</div>
                            )}
                          </td>
                          <td>{batch.importedBy || '-'}</td>
                          <td>
                            {isActive ? 'Aktif' : 'Dibatalkan'}
                            {!isActive && batch.undoneBy && (
                              <div className="muted text-xs">oleh {batch.undoneBy}</div>
                            )}
                          </td>
                          {currentUser?.role === 'ADMIN' && (
                            <td className="whitespace-nowrap !py-2 text-right">
                              {isActive && (
                                <button
                                  type="button"
                                  className="btn-link is-danger"
                                  onClick={() => handleUndoBatch(batch)}
                                  disabled={!!undoingBatchId}
                                >
                                  {undoingBatchId === batch.id ? 'Membatalkan…' : 'Batalkan impor'}
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'backup' && (
        <div className="panel mt-5 divide-y divide-line">
          <section className="flex flex-wrap items-center justify-between gap-4 px-6 py-5">
            <div className="max-w-[64ch]">
              <h2 className="section-title">Unduh cadangan</h2>
              <p className="muted">Semua register, kolom, data, dan susunan rekap dalam satu file JSON.</p>
            </div>
            <button type="button" className="btn btn-primary" onClick={handleExportJSONBackup}>
              Unduh cadangan
            </button>
          </section>
          <section className="px-6 py-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="max-w-[64ch]">
                <h2 className="section-title">Muat ulang data</h2>
                <p className="muted">
                  Mengambil data terbaru dari pusat data. Perubahan Anda sudah tersimpan otomatis.
                </p>
              </div>
              <button type="button" className="btn" onClick={handleSaveToSourceCode} disabled={savePresetLoading}>
                {savePresetLoading ? 'Memuat…' : 'Muat ulang data'}
              </button>
            </div>
            {savePresetMsg && (
              <Notice type={savePresetMsg.type === 'success' ? 'ok' : 'error'} className="mt-3">
                {savePresetMsg.text}
              </Notice>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
