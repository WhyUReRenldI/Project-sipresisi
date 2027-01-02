import React, { useState, useEffect, useMemo } from 'react';
import {
  FileSpreadsheet,
  Upload,
  Download,
  CheckCircle,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
  FileText,
  Info,
  AlertCircle,
  Sparkles,
  Copy,
  Check,
  History,
  Undo2,
  ShieldAlert,
} from 'lucide-react';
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

type ValidationIssue = ImportIssue;

export const ImportExportModal: React.FC = () => {
  const registers = store.getRegisters();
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

  // Group registers by category
  const bRegisters = registers.filter((r) => r.category === 'B1-B19');
  const rRegisters = registers.filter((r) => r.category === 'Register Tambahan');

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
            alert('File ini adalah backup penuh. Hanya ADMIN yang dapat memulihkan backup.');
            return;
          }
          if (confirm('File JSON ini terdeteksi sebagai Full Backup Database! Apakah Anda ingin memulihkan (RESTORE) seluruh data register dan konfigurasi kolom langsung ke pusat data?')) {
            const res = await store.restoreBackup({
              registers: parsed.registers,
              fields: parsed.fields,
              records: parsed.records,
              rekapConfigs: parsed.rekapConfigs,
            });

            alert(
              res.success
                ? `✓ RESTORE BERHASIL! ${res.message}`
                : `⚠️ Restore gagal: ${res.message}`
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
        text: `✅ ${res.message}`,
      });
    } else {
      setSavePresetMsg({
        type: 'error',
        text: `⚠️ ${res.message}`,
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
          `Ditemukan ${criticalErrors.length} kesalahan struktur kolom yang kritis. Apakah Anda yakin ingin melanjutkan impor data?`
        )
      ) {
        return;
      }
    }

    if (previewDuplicateCount > 0 && !skipDuplicates) {
      if (
        !confirm(
          `PERINGATAN DUPLIKAT:\n${previewDuplicateCount} dari ${previewData.length} baris terdeteksi duplikat (nomor identitas sudah ada di database atau muncul ganda di file).\n\nKarena opsi "Lewati duplikat" tidak dicentang, SEMUA baris termasuk duplikat akan diimpor. Lanjutkan?`
        )
      ) {
        return;
      }
    }

    const currentUser = store.getCurrentUser();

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
            : extractFieldValueFromRow(row, f) || '';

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
      alert(`⚠️ Impor gagal: ${res.message}`);
      return;
    }

    alert(
      `${res.message}\n\nNo. Urut otomatis dibuat berurutan oleh sistem.\n\nLogged by ${currentUser?.name || 'Sistem Operator'}.`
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
        ? '\n\nPERHATIAN: jumlah data yang sudah diedit manual tidak bisa diperiksa. Data yang sudah diedit ikut terhapus.'
        : edited > 0
        ? `\n\nPERHATIAN: ${edited} data dari batch ini sudah diedit manual setelah import. Semua data batch (termasuk yang sudah diedit) akan dihapus dari daftar aktif.`
        : '';
    const msg =
      `Batalkan import ${batch.rowCount} data ke Register ${batch.registerCode || batch.registerId}` +
      `${batch.fileName ? ` (file: ${batch.fileName})` : ''}?${editedWarning}\n\n` +
      `Data akan di-soft-delete (hilang dari daftar aktif, masih tersimpan di database). Lanjutkan?`;
    if (!confirm(msg)) return;

    setUndoingBatchId(batch.id);
    setBatchMsg(null);
    const res = await store.undoImportBatch(batch.id);
    setUndoingBatchId(null);
    setBatchMsg({ type: res.success ? 'success' : 'error', text: res.message });
    if (res.success) {
      alert(`✓ ${res.message}`);
    } else {
      alert(`⚠️ ${res.message}`);
    }
  };

  const hasCriticalError = validationIssues.some((i) => i.severity === 'error');

  return (
    <div className="p-6 space-y-6 max-w-5xl mx-auto font-sans">
      {/* Header */}
      <div className="border-b border-gray-200 pb-4">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-[#1a1c1e]">
            Fitur Import File CSV & Backup Data
          </h1>
          <span className="bg-blue-500/10 px-2 py-0.5 text-[10px] font-bold text-blue-600 rounded border border-blue-200 font-mono">
            37 Register Engine
          </span>
        </div>
        <p className="mt-1 text-xs text-gray-500 font-medium">
          Unduh template CSV sesuai kolom register (B1-B19 / R20-R37), unggah file CSV, dan impor data secara presisi dengan No. Urut otomatis.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Step 1 & 2: Target Selection & Template Download */}
        <div className="bg-white rounded-xl border border-gray-200 p-6 shadow-xs space-y-4">
          <div className="flex items-center gap-2 text-[#1a1c1e] font-bold text-xs uppercase tracking-wider font-mono">
            <FileSpreadsheet className="h-4 w-4 text-blue-600" />
            <span>1. PILIH REGISTER & UNDUH TEMPLATE CSV</span>
          </div>

          <p className="text-xs text-gray-600 leading-relaxed">
            Sebelum melakukan import, diharuskan mendownload template CSV yang kolomnya telah disesuaikan dengan struktur register pilihan agar sistem membaca data tanpa keliru.
          </p>

          <div className="space-y-2">
            <label className="block text-xs font-bold text-gray-700 font-mono">
              Pilih Target Register (B1 - B19 atau R20 - R37):
            </label>
            <select
              value={selectedRegCode}
              onChange={(e) => {
                setSelectedRegCode(e.target.value);
                setPreviewRegCode(e.target.value);
                setPreviewData(null);
                setValidationIssues([]);
              }}
              className="w-full rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 text-xs font-bold text-gray-900 focus:bg-white focus:border-blue-500 focus:outline-none"
            >
              <optgroup label="BUKU REGISTER UTAMA (B1 - B19)">
                {bRegisters.map((r) => (
                  <option key={r.id} value={r.code}>
                    {r.code} - {r.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="REGISTER TAMBAHAN / PENDUKUNG (R20 - R37)">
                {rRegisters.map((r) => (
                  <option key={r.id} value={r.code}>
                    {r.code} - {r.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          {selectedRegister && (
            <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between text-blue-900 font-bold">
                <span className="flex items-center gap-1.5 font-mono">
                  <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                  <span>Struktur Kolom Register {selectedRegister.code}:</span>
                </span>
                <span className="text-[10px] bg-blue-600 text-white px-2 py-0.5 rounded font-mono font-bold">
                  {fields.length} Kolom
                </span>
              </div>

              {/* Excel Spreadsheet Grid View Preview */}
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-gray-700 font-mono">
                    Pratinjau Grid Spreadsheet (.CSV / Excel):
                  </span>
                  <span className="text-[9px] font-mono text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded font-bold border border-emerald-300 flex items-center gap-1">
                    <Sparkles className="h-3 w-3" />
                    <span>No. Urut Otomatis Sistem</span>
                  </span>
                </div>

                <div className="max-w-full overflow-x-auto rounded-lg border border-gray-300 bg-white shadow-2xs">
                  <table className="w-full text-left text-xs font-sans border-collapse select-none">
                    <thead>
                      {/* Excel Column Letters Header */}
                      <tr className="bg-gray-200 border-b border-gray-300 text-gray-600 text-[10px] font-bold">
                        <th className="w-7 px-1.5 py-1 text-center bg-gray-300/80 border-r border-gray-300 font-mono text-[9px]">
                          #
                        </th>
                        {fields.map((f, idx) => (
                          <th
                            key={f.id}
                            className="px-2.5 py-1 text-center border-r border-gray-300 bg-gray-200 min-w-[110px] font-mono text-[10px]"
                          >
                            {getColLetter(idx)}
                          </th>
                        ))}
                      </tr>

                      {/* Header Row 1: System Field Keys */}
                      <tr className="bg-emerald-50 border-b border-gray-300 text-emerald-950 font-mono text-[11px] font-bold">
                        <td className="px-1.5 py-1 text-center bg-gray-200 text-gray-600 font-bold border-r border-gray-300 text-[10px]">
                          1
                        </td>
                        {fields.map((f) => (
                          <td key={f.id} className="px-2.5 py-1.5 border-r border-gray-300 font-bold text-gray-900 whitespace-nowrap">
                            {f.fieldKey}
                          </td>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200 text-[11px] font-sans text-gray-800">
                      {/* Row 2: Sample Data 1 */}
                      <tr className="hover:bg-blue-50/40">
                        <td className="px-1.5 py-1 text-center bg-gray-100 text-gray-600 font-bold border-r border-gray-300 text-[10px] font-mono">
                          2
                        </td>
                        {fields.map((f) => (
                          <td key={f.id} className="px-2.5 py-1.5 border-r border-gray-300 text-gray-700 whitespace-nowrap">
                            {getSampleValue(f.fieldKey, f.fieldLabel, 0)}
                          </td>
                        ))}
                      </tr>

                      {/* Row 3: Sample Data 2 */}
                      <tr className="hover:bg-blue-50/40">
                        <td className="px-1.5 py-1 text-center bg-gray-100 text-gray-600 font-bold border-r border-gray-300 text-[10px] font-mono">
                          3
                        </td>
                        {fields.map((f) => (
                          <td key={f.id} className="px-2.5 py-1.5 border-r border-gray-300 text-gray-700 whitespace-nowrap">
                            {getSampleValue(f.fieldKey, f.fieldLabel, 1)}
                          </td>
                        ))}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="bg-amber-50 rounded-lg p-2.5 border border-amber-200 flex items-start gap-2 text-[11px] text-amber-900 font-medium">
                <Info className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  <strong>Catatan Penting:</strong> Kolom <strong className="font-mono">no_urut</strong> tidak perlu diisi oleh user di CSV. Saat file diimport, sistem akan mengisikan No. Urut secara otomatis berurutan (001, 002, 003...) sesuai jumlah data yang masuk.
                </span>
              </div>

              <div className="space-y-2 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono">
                  <button
                    onClick={handleDownloadTemplateExcel}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-3 py-2.5 text-xs font-bold text-white transition shadow-2xs"
                  >
                    <FileSpreadsheet className="h-4 w-4" />
                    <span>UNDUH TEMPLATE (.EXCEL / .XLSX)</span>
                  </button>

                  <button
                    onClick={handleDownloadTemplateCSV}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 py-2.5 text-xs font-bold text-white transition shadow-2xs"
                  >
                    <Download className="h-4 w-4" />
                    <span>UNDUH TEMPLATE (.CSV)</span>
                  </button>
                </div>

                <button
                  onClick={handleCopyCSV}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 px-3 py-2 text-xs font-bold text-gray-800 transition font-mono shadow-2xs"
                >
                  {copiedCSV ? (
                    <>
                      <Check className="h-4 w-4 text-emerald-600" />
                      <span className="text-emerald-700">TERSALIN KE CLIPBOARD! (Tinggal Paste ke Excel/CSV)</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4 text-gray-500" />
                      <span>SALIN TEKS CSV TEMPLATE ({selectedRegister.code})</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Step 3: Upload & Import File */}
        <div className="bg-white rounded-xl border border-gray-200 p-6 shadow-xs space-y-4">
          <div className="flex items-center justify-between border-b border-gray-100 pb-2">
            <div className="flex items-center gap-2 text-[#1a1c1e] font-bold text-xs uppercase tracking-wider font-mono">
              <Upload className="h-4 w-4 text-blue-600" />
              <span>2. UNGGAH FILE EXCEL / CSV & PILIH TUJUAN</span>
            </div>
            <span className="text-[10px] font-mono bg-amber-500/10 text-amber-800 border border-amber-300 font-bold px-2 py-0.5 rounded">
              TUJUAN SYNCED
            </span>
          </div>

          {/* Target Register Indicator */}
          <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 space-y-1.5 font-mono text-xs">
            <div className="flex items-center justify-between text-blue-950 font-bold">
              <span className="flex items-center gap-1.5">
                <Info className="h-4 w-4 text-blue-600 shrink-0" />
                <span>Target Register Tujuan Impor Data:</span>
              </span>
              <span className="bg-blue-600 text-white font-black px-2 py-0.5 rounded text-[11px]">
                {selectedRegister?.code}
              </span>
            </div>
            <select
              value={selectedRegCode}
              onChange={(e) => {
                setSelectedRegCode(e.target.value);
                setPreviewRegCode(e.target.value);
                setPreviewData(null);
                setValidationIssues([]);
              }}
              className="w-full rounded-lg border border-blue-300 bg-white px-3 py-1.5 text-xs font-bold text-gray-900 focus:border-blue-600 focus:outline-none"
            >
              <optgroup label="BUKU REGISTER UTAMA (B1 - B19)">
                {bRegisters.map((r) => (
                  <option key={r.id} value={r.code}>
                    {r.code} - {r.name}
                  </option>
                ))}
              </optgroup>
              <optgroup label="REGISTER TAMBAHAN / PENDUKUNG (R20 - R37)">
                {rRegisters.map((r) => (
                  <option key={r.id} value={r.code}>
                    {r.code} - {r.name}
                  </option>
                ))}
              </optgroup>
            </select>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-bold text-gray-700 font-mono">
              Upload File Excel (.xlsx / .xls) atau CSV (.csv) Terisi:
            </label>
            <input
              type="file"
              accept=".xlsx, .xls, .csv, .txt"
              onChange={(e) => {
                const file = e.target.files?.[0];
                let targetCode = selectedRegCode;
                if (file) {
                  const matchCode = registers.find((r) =>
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
              }}
              className="w-full text-xs text-gray-600 border border-gray-300 rounded-lg p-2 bg-gray-50 file:mr-3 file:py-1 file:px-3 file:rounded-md file:border-0 file:text-xs file:font-bold file:bg-blue-600 file:text-white hover:file:bg-blue-700 cursor-pointer"
            />
            {fileName && (
              <p className="text-[11px] font-mono text-emerald-600 font-bold flex items-center gap-1">
                <span>✓ File terpilih: {fileName}</span>
                <span className="text-[10px] text-gray-500 font-normal">(Siap ke Register {selectedRegister?.code})</span>
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-gray-700 font-mono">
              Atau Paste Isi Teks CSV / JSON:
            </label>
            <textarea
              rows={4}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={`"no_lp","tgl_jam_kejadian","perkara","pelapor"\n"LP/001/I/2026","05 Jan 2026","Pencurian","Budi Santoso"`}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-mono focus:border-blue-500 focus:outline-none"
            />
          </div>

          <button
            onClick={() => parseCSVText(importText, selectedRegCode)}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#141414] hover:bg-gray-800 px-4 py-2.5 text-xs font-bold text-white transition shadow-2xs font-mono"
          >
            <RefreshCw className="h-4 w-4 text-blue-400" />
            <span>VALIDASI & PRANALA PREVIEW DATA</span>
          </button>
        </div>
      </div>

      {/* Validation Issues & Warning Alert Section */}
      {previewData && (
        <div className="space-y-4">
          {/* Validation Status Card */}
          {validationIssues.length > 0 ? (
            <div className={`rounded-xl border p-4 space-y-2.5 font-sans ${hasCriticalError ? 'bg-red-50/80 border-red-300' : 'bg-amber-50/80 border-amber-300'}`}>
              <div className="flex items-center justify-between border-b border-amber-200/80 pb-2">
                <div className="flex items-center gap-2 text-amber-900 font-bold text-xs uppercase font-mono">
                  <AlertTriangle className={`h-5 w-5 ${hasCriticalError ? 'text-red-600' : 'text-amber-600'}`} />
                  <span>Peringatan & Hasil Validasi Format Data ({validationIssues.length} Temuan)</span>
                </div>
                <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded ${hasCriticalError ? 'bg-red-600 text-white' : 'bg-amber-600 text-white'}`}>
                  {hasCriticalError ? 'ADA FORMAT PERLU DIPERBAIKI' : 'PERINGATAN FORMAT'}
                </span>
              </div>

              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {validationIssues.map((issue, idx) => (
                  <div
                    key={idx}
                    className={`flex items-start gap-2 text-xs p-2 rounded border text-gray-800 font-mono ${
                      issue.severity === 'error'
                        ? 'bg-red-100/80 border-red-200 text-red-950 font-semibold'
                        : 'bg-white border-amber-200 text-amber-950'
                    }`}
                  >
                    <AlertCircle className={`h-4 w-4 shrink-0 mt-0.5 ${issue.severity === 'error' ? 'text-red-600' : 'text-amber-600'}`} />
                    <div className="flex-1">
                      <span>{issue.message}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3.5 flex items-center justify-between text-emerald-950 font-mono text-xs shadow-2xs">
              <div className="flex items-center gap-2 font-bold">
                <CheckCircle className="h-5 w-5 text-emerald-600 shrink-0" />
                <span>Format CSV Sempurna! Semua kolom sesuai & No. Urut akan diisikan otomatis secara berurutan.</span>
              </div>
              <span className="text-[10px] bg-emerald-600 text-white px-2 py-0.5 rounded font-bold shrink-0">
                100% VALID
              </span>
            </div>
          )}

          {/* Preview Table */}
          <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-6 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-blue-200/80 pb-3">
              <div className="flex items-center gap-2 text-blue-950 font-bold text-xs font-mono uppercase">
                <CheckCircle className="h-5 w-5 text-emerald-600" />
                <span>
                  Preview Data Siap Impor ({previewData.length} Baris
                  {previewDuplicateCount > 0 && skipDuplicates
                    ? ` • ${previewUniqueCount} akan diimpor, ${previewDuplicateCount} duplikat dilewati`
                    : ' Siap Masuk'}
                  )
                </span>
              </div>
              <div className="flex items-center gap-2 font-mono text-xs">
                <span className="bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold px-2 py-0.5 rounded text-[10px]">
                  No. Urut Auto-Generated
                </span>
                <span className="text-xs font-mono font-bold bg-blue-600 text-white px-2.5 py-1 rounded shadow-2xs">
                  Target: {previewRegister?.code} - {previewRegister?.name}
                </span>
              </div>
            </div>

            {/* Duplicate Detection Panel */}
            {previewIdentityKey ? (
              previewDuplicateCount > 0 ? (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2 font-bold text-amber-950 font-mono">
                    <ShieldAlert className="h-5 w-5 text-amber-600 shrink-0" />
                    <span>
                      DUPLIKAT TERDETEKSI: {previewDuplicateCount} baris (kunci: {previewIdentityKey})
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 font-mono text-[11px] text-amber-900">
                    <span>• Sudah ada di database: <strong>{duplicateAnalysis?.duplicateExistingRows.length ?? 0}</strong> baris</span>
                    <span>• Ganda di dalam file: <strong>{duplicateAnalysis?.duplicateInFileRows.length ?? 0}</strong> baris</span>
                  </div>
                  {previewDuplicateSamples.length > 0 && (
                    <p className="text-[11px] font-mono text-amber-800">
                      Contoh nomor duplikat: {previewDuplicateSamples.join(', ')}
                    </p>
                  )}
                  <label className="flex items-start gap-2 pt-1 cursor-pointer font-sans text-amber-950">
                    <input
                      type="checkbox"
                      checked={skipDuplicates}
                      onChange={(e) => setSkipDuplicates(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-emerald-600"
                    />
                    <span>
                      <strong>Lewati baris duplikat (disarankan)</strong> — hanya {previewUniqueCount} baris baru yang akan diimpor.
                      {!skipDuplicates && (
                        <span className="block text-red-700 font-bold mt-0.5">
                          Opsi dilepas: semua {previewData.length} baris akan diimpor dan duplikat bisa bertambah.
                        </span>
                      )}
                    </span>
                  </label>
                </div>
              ) : (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 flex items-center gap-2 text-emerald-900 font-mono text-xs">
                  <CheckCircle className="h-4 w-4 text-emerald-600 shrink-0" />
                  <span>Tidak ada duplikat terdeteksi (kunci: {previewIdentityKey}) — semua {previewData.length} baris aman diimpor.</span>
                </div>
              )
            ) : (
              <div className="rounded-xl border border-gray-200 bg-gray-50 p-3 flex items-center gap-2 text-gray-600 font-mono text-xs">
                <Info className="h-4 w-4 text-gray-500 shrink-0" />
                <span>Register ini tidak memiliki kolom nomor identitas (No. LP / No. Surat), jadi deteksi duplikat otomatis tidak tersedia.</span>
              </div>
            )}

            <div className="max-h-60 overflow-x-auto overflow-y-auto rounded-lg border border-blue-200 bg-white p-2">
              <table className="w-full text-left text-xs font-mono border-collapse">
                <thead>
                  <tr className="bg-gray-100 text-gray-700 border-b border-gray-200">
                    <th className="p-2 border-r border-gray-200 text-center w-12">#</th>
                    {previewFields.map((f) => (
                      <th key={f.id} className="p-2 border-r border-gray-200 whitespace-nowrap">
                        <div className="flex flex-col">
                          <span>{f.fieldLabel} ({f.fieldKey})</span>
                          {f.fieldKey === 'no_urut' && (
                            <span className="text-[9px] text-emerald-700 font-bold italic">
                              (Auto oleh sistem)
                            </span>
                          )}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-[11px]">
                  {previewData.slice(0, 10).map((row, idx) => {
                    const rowNumInCSV = idx + 2;
                    const hasRowIssue = validationIssues.some((issue) => issue.row === rowNumInCSV);
                    const isDuplicateRow = previewDuplicateIndexes.has(idx);

                    return (
                      <tr
                        key={idx}
                        className={`hover:bg-blue-50/50 ${
                          isDuplicateRow
                            ? 'bg-amber-50/80'
                            : hasRowIssue
                              ? 'bg-amber-50/60'
                              : ''
                        }`}
                      >
                        <td className="p-2 text-center text-gray-400 border-r border-gray-100 font-bold">
                          <div>{idx + 1}</div>
                          {isDuplicateRow && (
                            <div className="text-[8px] font-bold text-amber-700 leading-tight">DUP</div>
                          )}
                        </td>
                        {previewFields.map((f) => {
                          const val = row[f.fieldKey] || row[f.fieldLabel];
                          const isNoUrut = f.fieldKey === 'no_urut';
                          const isMissingVal = f.isRequired && !isNoUrut && (!val || String(val).trim() === '');

                          return (
                            <td
                              key={f.id}
                              className={`p-2 border-r border-gray-100 text-gray-900 font-medium whitespace-nowrap ${
                                isMissingVal ? 'bg-red-50 text-red-700 font-bold border border-red-200' : ''
                              }`}
                            >
                              {isNoUrut ? (
                                <span className="text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200 text-[10px]">
                                  {val || `(Auto: ${formatSequenceNumber((store.getRegisterNextSequenceNumber(previewRegister?.id || '').nextNum) + idx)})`}
                                </span>
                              ) : (
                                val || (
                                  <span className={f.isRequired ? 'text-red-500 italic font-bold' : 'text-gray-400'}>
                                    {f.isRequired ? '(Wajib Diisi)' : '-'}
                                  </span>
                                )
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {previewData.length > 10 && (
                <p className="text-[10px] text-gray-500 font-mono text-center pt-2 italic">
                  Menampilkan 10 dari total {previewData.length} baris data...
                </p>
              )}
            </div>

            <div className="flex items-center justify-between pt-2">
              <div className="text-xs text-gray-600 font-mono">
                Di-log oleh akun aktif: <strong className="text-gray-900">{store.getCurrentUser()?.name}</strong>
              </div>

              <div className="flex gap-2 font-mono">
                <button
                  onClick={() => {
                    if (isImporting) return;
                    setPreviewData(null);
                    setValidationIssues([]);
                  }}
                  disabled={isImporting}
                  className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  BATAL
                </button>
                <button
                  onClick={handleConfirmImport}
                  disabled={isImporting}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-500 transition shadow-xs disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <CheckCircle className="h-4 w-4" />
                  <span>
                    {isImporting && importProgress
                      ? `MENGIMPOR... (${importProgress.done}/${importProgress.total})`
                      : `IMPOR SEKARANG KE REGISTER ${previewRegister?.code}`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Riwayat Import & Undo */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-100 pb-3">
          <div className="flex items-center gap-2 text-[#1a1c1e] font-bold text-xs uppercase tracking-wider font-mono">
            <History className="h-4 w-4 text-blue-600" />
            <span>RIWAYAT IMPORT &amp; UNDO</span>
          </div>
          <span className="text-[10px] font-mono font-bold bg-slate-100 text-slate-600 border border-slate-200 px-2 py-0.5 rounded">
            {importBatches.length} Batch Tercatat
          </span>
        </div>

        {!batchFeatureReady ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 font-medium flex items-start gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
            <span>
              Fitur riwayat import &amp; undo belum aktif di database. Jalankan <strong>SQL skema terbaru</strong> (menu Database &amp; SQL) di Supabase SQL Editor, lalu muat ulang halaman.
            </span>
          </div>
        ) : importBatches.length === 0 ? (
          <p className="text-xs text-gray-500 font-mono">
            Belum ada riwayat import. Setiap import yang dilakukan setelah fitur ini aktif akan tercatat di sini dan bisa dibatalkan.
          </p>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {importBatches.map((batch) => {
              const isActive = batch.status !== 'UNDONE';
              const editedCount = editedCounts[batch.id] || 0;
              const when = batch.createdAt
                ? new Date(batch.createdAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
                : '-';
              return (
                <div
                  key={batch.id}
                  className={`rounded-lg border p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                    isActive ? 'border-gray-200 bg-gray-50/60' : 'border-gray-200 bg-white opacity-70'
                  }`}
                >
                  <div className="space-y-0.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2 font-mono">
                      <span className="font-bold text-gray-900">
                        {batch.registerCode || batch.registerId}
                      </span>
                      <span className="text-gray-500">{when}</span>
                      <span
                        className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${
                          isActive
                            ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                            : 'bg-red-100 text-red-800 border-red-300'
                        }`}
                      >
                        {isActive ? 'AKTIF' : 'DIBATALKAN'}
                      </span>
                      {isActive && editedCount > 0 && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded border bg-amber-100 text-amber-800 border-amber-300">
                          {editedCount} data sudah diedit
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-gray-600 font-mono">
                      <strong>{batch.rowCount}</strong> data diimpor
                      {batch.skippedCount > 0 ? ` • ${batch.skippedCount} duplikat dilewati` : ''}
                      {batch.fileName ? ` • file: ${batch.fileName}` : ''}
                    </div>
                    <div className="text-[10px] text-gray-400 font-mono">
                      Batch: {batch.id} • Oleh: {batch.importedBy || '-'}
                      {!isActive && batch.undoneBy
                        ? ` • Dibatalkan oleh ${batch.undoneBy}`
                        : ''}
                    </div>
                  </div>

                  {isActive && currentUser?.role === 'ADMIN' && (
                    <button
                      onClick={() => handleUndoBatch(batch)}
                      disabled={!!undoingBatchId}
                      className="shrink-0 inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-300 bg-white hover:bg-red-50 px-3 py-2 text-[11px] font-bold text-red-700 transition disabled:opacity-50 disabled:cursor-not-allowed font-mono"
                    >
                      <Undo2 className="h-3.5 w-3.5" />
                      <span>
                        {undoingBatchId === batch.id ? 'MEMBATALKAN...' : 'BATALKAN IMPORT'}
                      </span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {batchMsg && (
          <div
            className={`p-3 rounded-lg text-xs font-bold leading-relaxed border ${
              batchMsg.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            {batchMsg.text}
          </div>
        )}
      </div>

      {/* Save Preset To Source Code for Publish */}
      <div className="bg-gradient-to-r from-blue-900 to-slate-900 rounded-xl border border-blue-800 p-6 shadow-md text-white space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 font-mono font-bold text-xs text-blue-300 uppercase tracking-wider">
              <Sparkles className="h-4 w-4 text-amber-400" />
              <span>MUAT ULANG DATA DARI PUSAT DATA</span>
            </div>
            <p className="text-xs text-slate-300 font-medium mt-1 leading-relaxed">
              Kirim ulang seluruh katalog register, kolom, data entri, dan akun dari cache browser
              ini langsung dari pusat data. Seluruh perubahan sudah otomatis tersimpan di
              database; tombol ini hanya menyegarkan tampilan.
            </p>
          </div>

          <button
            onClick={handleSaveToSourceCode}
            disabled={savePresetLoading}
            className="shrink-0 inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 px-5 py-2.5 text-xs font-black transition shadow-lg disabled:opacity-50 font-mono cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${savePresetLoading ? 'animate-spin' : ''}`} />
            <span>{savePresetLoading ? 'Memuat...' : 'Muat Ulang Data'}</span>
          </button>
        </div>

        {savePresetMsg && (
          <div
            className={`p-3 rounded-lg text-xs font-bold leading-relaxed border ${
              savePresetMsg.type === 'success'
                ? 'bg-emerald-950/80 border-emerald-500/50 text-emerald-200'
                : 'bg-red-950/80 border-red-500/50 text-red-200'
            }`}
          >
            {savePresetMsg.text}
          </div>
        )}
      </div>

      {/* Full Database JSON Backup */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-xs font-bold text-[#1a1c1e] uppercase tracking-wider font-mono flex items-center gap-2">
            <Download className="h-4 w-4 text-blue-600" />
            <span>EXPORT FULL DATABASE BACKUP (.JSON)</span>
          </h3>
          <p className="text-xs text-gray-500 font-medium mt-1">
            Unduh seluruh struktur data 37 register, konfigurasi rekap, dan log riwayat dalam bentuk file JSON.
          </p>
        </div>

        <button
          onClick={handleExportJSONBackup}
          className="shrink-0 inline-flex items-center justify-center gap-2 rounded-lg bg-gray-900 hover:bg-gray-800 px-4 py-2 text-xs font-bold text-white transition shadow-2xs font-mono"
        >
          <Download className="h-4 w-4 text-blue-400" />
          <span>Export JSON State</span>
        </button>
      </div>
    </div>
  );
};


