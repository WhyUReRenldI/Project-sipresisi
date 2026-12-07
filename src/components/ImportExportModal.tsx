import React, { useState } from 'react';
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
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { store } from '../services/store';
import { formatSequenceNumber } from '../utils/sequence';
import { extractFieldValueFromRow } from '../utils/fieldMatcher';

/**
 * Safely parses a CSV/DSV line respecting double quotes and escaped quotes.
 * Prevents splitting on commas/semicolons located inside quoted fields.
 */
function parseCSVLine(line: string, delimiter: string = ','): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++; // skip escaped quote
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      result.push(current.trim().replace(/^"|"$/g, ''));
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current.trim().replace(/^"|"$/g, ''));
  return result;
}

function autoDetectDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/)[0] || '';
  const commas = (firstLine.match(/,/g) || []).length;
  const semicolons = (firstLine.match(/;/g) || []).length;
  const tabs = (firstLine.match(/\t/g) || []).length;

  if (semicolons > commas && semicolons > tabs) return ';';
  if (tabs > commas && tabs > semicolons) return '\t';
  return ',';
}

interface ValidationIssue {
  row: number;
  colKey?: string;
  fieldLabel?: string;
  message: string;
  severity: 'error' | 'warning';
}

export const ImportExportModal: React.FC = () => {
  const registers = store.getRegisters();
  const [selectedRegCode, setSelectedRegCode] = useState('B1');
  const [importText, setImportText] = useState('');
  const [previewData, setPreviewData] = useState<any[] | null>(null);
  const [validationIssues, setValidationIssues] = useState<ValidationIssue[]>([]);
  const [fileName, setFileName] = useState<string>('');

  const selectedRegister = store.getRegisterByCode(selectedRegCode);
  const fields = selectedRegister ? store.getFieldsByRegisterId(selectedRegister.id) : [];

  const [copiedCSV, setCopiedCSV] = useState(false);

  // Group registers by category
  const bRegisters = registers.filter((r) => r.category === 'B1-B19');
  const rRegisters = registers.filter((r) => r.category === 'Register Tambahan');

  // Helper for generating CSV string
  const getCSVString = () => {
    if (!selectedRegister || fields.length === 0) return '';
    const headerRow = fields.map((f) => `"${f.fieldKey}"`).join(',');
    const sample1 = fields.map((f) => {
      if (f.fieldKey === 'no_urut') return '""';
      if (f.fieldKey === 'tanggal' || f.fieldKey.includes('tanggal')) return '"2026-08-07"';
      if (f.fieldKey.includes('no_') || f.fieldKey.includes('lp')) return `"LP/001/VIII/2026"`;
      if (f.fieldKey.includes('nama')) return '"Budi Santoso"';
      if (f.fieldKey === 'pasal' || f.fieldKey === 'tindak_pidana') return '"Pasal 362 KUHP"';
      return `"Contoh data ${f.fieldLabel.toLowerCase()}"`;
    }).join(',');

    const sample2 = fields.map((f) => {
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
      if (f.fieldKey === 'no_urut') return '';
      return getSampleValue(f.fieldKey, f.fieldLabel, 0);
    });
    const sampleRow2 = fields.map((f) => {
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

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileName(file.name);

    if (file.name.toLowerCase().endsWith('.xlsx') || file.name.toLowerCase().endsWith('.xls')) {
      const reader = new FileReader();
      reader.onload = (event) => {
        try {
          const data = new Uint8Array(event.target?.result as ArrayBuffer);
          const workbook = XLSX.read(data, { type: 'array' });
          const firstSheetName = workbook.SheetNames[0];
          const worksheet = workbook.Sheets[firstSheetName];
          
          const rows2D: any[][] = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '' });
          if (rows2D.length === 0) return;

          const csvLines = rows2D.map((row) =>
            row.map((val) => `"${String(val ?? '').replace(/"/g, '""')}"`).join(',')
          );
          const csvText = csvLines.join('\n');
          setImportText(csvText);
          parseCSVText(csvText);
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
          parseCSVText(text);
        }
      };
      reader.readAsText(file);
    }
  };

  const parseCSVText = async (rawText: string) => {
    if (!rawText.trim()) return;

    const issues: ValidationIssue[] = [];

    try {
      if (rawText.trim().startsWith('[') || rawText.trim().startsWith('{')) {
        const parsed = JSON.parse(rawText);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && (parsed.records || parsed.fields || parsed.registers)) {
          if (confirm('File JSON ini terdeteksi sebagai Full Backup Database! Apakah Anda ingin memulihkan (RESTORE) seluruh data 37 Register dan konfigurasi kolom ke sistem?')) {
            if (parsed.registers && Array.isArray(parsed.registers)) {
              localStorage.setItem('app_data_registers_v1', JSON.stringify(parsed.registers));
            }
            if (parsed.fields && Array.isArray(parsed.fields)) {
              localStorage.setItem('app_data_fields_v3', JSON.stringify(parsed.fields));
            }
            if (parsed.records && Array.isArray(parsed.records)) {
              localStorage.setItem('app_data_records_v3', JSON.stringify(parsed.records));
            }
            if (parsed.rekapConfigs && Array.isArray(parsed.rekapConfigs)) {
              localStorage.setItem('app_data_rekap_configs_v1', JSON.stringify(parsed.rekapConfigs));
            }

            try {
              await fetch('/api/save-initial-data', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  users: store.getUsers(),
                  registers: parsed.registers || store.getRegisters(),
                  fields: parsed.fields || store.getAllFields(),
                  records: parsed.records || store.getAllRecords(),
                  rekapConfigs: parsed.rekapConfigs || store.getRekapConfigs(),
                }),
              });
            } catch (e) {
              console.error('Failed to sync to initialData.ts during restore:', e);
            }

            alert('✓ RESTORE & SINKRONISASI INITIAL DATA BERHASIL! Seluruh 37 Register dan datanya telah dimuat ulang & dikunci ke Kode Sumber (initialData.ts) untuk siap dipublish.');
            window.location.reload();
            return;
          }
        }
        const list = Array.isArray(parsed) ? parsed : [parsed];
        setPreviewData(list);
        setValidationIssues([]);
        return;
      }

      const lines = rawText.trim().split(/\r?\n/);
      if (lines.length < 2) {
        issues.push({
          row: 0,
          message: 'Format CSV / Excel minimal membutuhkan 1 baris header dan 1 baris data!',
          severity: 'error',
        });
        setValidationIssues(issues);
        return;
      }

      const delimiter = autoDetectDelimiter(rawText);
      const rawHeaders = parseCSVLine(lines[0], delimiter);
      const parsedRows: any[] = [];

      // Validate header fields vs selectedRegister fields
      const knownKeys = fields.map((f) => f.fieldKey.toLowerCase());
      rawHeaders.forEach((hKey) => {
        if (hKey && hKey.toLowerCase() !== 'no_urut' && !knownKeys.includes(hKey.toLowerCase())) {
          issues.push({
            row: 1,
            colKey: hKey,
            message: `Header '${hKey}' tidak ditemukan di skema Register ${selectedRegister?.code}. Nilai akan dimasukkan sebagai data kustom.`,
            severity: 'warning',
          });
        }
      });

      let dataRowCounter = 0;

      for (let i = 1; i < lines.length; i++) {
        if (!lines[i].trim()) continue;
        const cols = parseCSVLine(lines[i], delimiter);

        // Skip label explanation row if user kept the sample label row
        if (i === 1 && cols.some((c, idx) => fields[idx] && c === fields[idx].fieldLabel)) {
          continue;
        }

        dataRowCounter++;
        const currentCSVLine = i + 1; // 1-indexed line in file

        // Column count check
        if (cols.length !== rawHeaders.length) {
          issues.push({
            row: currentCSVLine,
            message: `Baris ${currentCSVLine} (Data ke-${dataRowCounter}): Memiliki ${cols.length} kolom, padahal header memiliki ${rawHeaders.length} kolom. Format kolom tidak seimbang.`,
            severity: 'error',
          });
        }

        const rawRowObj: any = {};
        rawHeaders.forEach((h, idx) => {
          rawRowObj[h] = cols[idx] || '';
        });

        const rowObj: any = {};
        fields.forEach((f) => {
          rowObj[f.fieldKey] = extractFieldValueFromRow(rawRowObj, f);
        });

        // Also preserve raw keys for fallback
        rawHeaders.forEach((h) => {
          if (rowObj[h] === undefined) {
            rowObj[h] = rawRowObj[h];
          }
        });

        // Check required fields (EXCLUDING no_urut because system auto-fills it!)
        fields.forEach((f) => {
          if (f.isRequired && f.fieldKey !== 'no_urut') {
            const val = rowObj[f.fieldKey];
            if (!val || String(val).trim() === '') {
              issues.push({
                row: currentCSVLine,
                colKey: f.fieldKey,
                fieldLabel: f.fieldLabel,
                message: `Baris ${currentCSVLine} (Data ke-${dataRowCounter}): Field Wajib '${f.fieldLabel}' (${f.fieldKey}) kosong.`,
                severity: 'warning',
              });
            }
          }
        });

        parsedRows.push(rowObj);
      }

      setPreviewData(parsedRows);
      setValidationIssues(issues);
    } catch (err) {
      issues.push({
        row: 0,
        message: 'Gagal memproses file CSV. Pastikan file dalam format teks CSV yang valid.',
        severity: 'error',
      });
      setValidationIssues(issues);
    }
  };

  const handleExportJSONBackup = () => {
    const fullBackup = {
      registers: store.getRegisters(),
      fields: store.getAllFields(),
      records: store.getAllRecords(),
      rekapConfigs: store.getAllRekapConfigs(),
      exportedAt: new Date().toISOString(),
      app: 'DATA_REGISTER_37_REKAP_DINAMIS',
    };

    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(fullBackup, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `Backup_Register_Rekap_Dinamis_${new Date().toISOString().slice(0, 10)}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  };

  const [savePresetLoading, setSavePresetLoading] = useState(false);
  const [savePresetMsg, setSavePresetMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleSaveToSourceCode = async () => {
    setSavePresetLoading(true);
    setSavePresetMsg(null);
    const res = await store.saveCurrentDataAsInitialPreset();
    setSavePresetLoading(false);
    if (res.success) {
      setSavePresetMsg({
        type: 'success',
        text: '✅ BERHASIL! Seluruh susunan kolom dan data saat ini telah disimpan ke Kode Sumber Aplikasi (initialData.ts). Saat Anda menekan Publish, tampilan inilah yang akan otomatis muncul sebagai default di semua perangkat!',
      });
    } else {
      setSavePresetMsg({
        type: 'error',
        text: `⚠️ ${res.message}`,
      });
    }
  };

  const handleConfirmImport = () => {
    if (!previewData || !selectedRegister) return;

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

    const currentUser = store.getCurrentUser();
    let successCount = 0;

    // Fetch next sequence number for this register to auto-fill no_urut
    const { nextNum } = store.getRegisterNextSequenceNumber(selectedRegister.id);

    previewData.forEach((row, idx) => {
      const rowValues: Record<string, any> = {};

      // Calculate automatic sequence number for this record
      const autoSeqNum = nextNum + idx;
      const autoNoUrut = formatSequenceNumber(autoSeqNum);

      fields.forEach((f) => {
        const userProvidedVal = row[f.fieldKey] || extractFieldValueFromRow(row, f) || '';

        if (f.fieldKey === 'no_urut') {
          // If user provided a custom value, format it; otherwise use auto calculated sequence!
          if (userProvidedVal && String(userProvidedVal).trim() !== '') {
            rowValues['no_urut'] = formatSequenceNumber(userProvidedVal);
          } else {
            rowValues['no_urut'] = autoNoUrut;
          }
        } else {
          rowValues[f.fieldKey] = userProvidedVal;
        }
      });

      // Always explicitly set _sequence_number
      rowValues['_sequence_number'] = autoSeqNum;

      store.createRecord(selectedRegister.id, rowValues);
      successCount++;
    });

    alert(
      `Berhasil mengimpor ${successCount} data ke Register ${selectedRegister.code} (${selectedRegister.name})!\n\nNo. Urut otomatis dibuat berurutan oleh sistem. Logged by ${currentUser.name}.`
    );
    setImportText('');
    setPreviewData(null);
    setValidationIssues([]);
    setFileName('');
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
                if (file) {
                  const matchCode = registers.find((r) =>
                    file.name.toUpperCase().includes(`REGISTER_${r.code}`) ||
                    file.name.toUpperCase().includes(`_${r.code}_`) ||
                    file.name.toUpperCase().includes(`-${r.code}.`)
                  );
                  if (matchCode) {
                    setSelectedRegCode(matchCode.code);
                  }
                }
                handleFileUpload(e);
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
            onClick={() => parseCSVText(importText)}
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
                <span>Preview Data Siap Impor ({previewData.length} Baris Siap Masuk)</span>
              </div>
              <div className="flex items-center gap-2 font-mono text-xs">
                <span className="bg-emerald-100 text-emerald-800 border border-emerald-300 font-bold px-2 py-0.5 rounded text-[10px]">
                  No. Urut Auto-Generated
                </span>
                <span className="text-xs font-mono font-bold bg-blue-600 text-white px-2.5 py-1 rounded shadow-2xs">
                  Target: {selectedRegister?.code} - {selectedRegister?.name}
                </span>
              </div>
            </div>

            <div className="max-h-60 overflow-x-auto overflow-y-auto rounded-lg border border-blue-200 bg-white p-2">
              <table className="w-full text-left text-xs font-mono border-collapse">
                <thead>
                  <tr className="bg-gray-100 text-gray-700 border-b border-gray-200">
                    <th className="p-2 border-r border-gray-200 text-center w-12">#</th>
                    {fields.map((f) => (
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

                    return (
                      <tr
                        key={idx}
                        className={`hover:bg-blue-50/50 ${hasRowIssue ? 'bg-amber-50/60' : ''}`}
                      >
                        <td className="p-2 text-center text-gray-400 border-r border-gray-100 font-bold">
                          {idx + 1}
                        </td>
                        {fields.map((f) => {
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
                                  {val || `(Auto: ${formatSequenceNumber((store.getRegisterNextSequenceNumber(selectedRegister?.id || '').nextNum) + idx)})`}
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
                Di-log oleh akun aktif: <strong className="text-gray-900">{store.getCurrentUser().name}</strong>
              </div>

              <div className="flex gap-2 font-mono">
                <button
                  onClick={() => {
                    setPreviewData(null);
                    setValidationIssues([]);
                  }}
                  className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50"
                >
                  BATAL
                </button>
                <button
                  onClick={handleConfirmImport}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2 text-xs font-bold text-white hover:bg-emerald-500 transition shadow-xs"
                >
                  <CheckCircle className="h-4 w-4" />
                  <span>IMPOR SEKARANG KE REGISTER {selectedRegister?.code}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Save Preset To Source Code for Publish */}
      <div className="bg-gradient-to-r from-blue-900 to-slate-900 rounded-xl border border-blue-800 p-6 shadow-md text-white space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 font-mono font-bold text-xs text-blue-300 uppercase tracking-wider">
              <Sparkles className="h-4 w-4 text-amber-400" />
              <span>KUNCI DATA & KOLOM SAAT INI UNTUK HASIL PUBLISH</span>
            </div>
            <p className="text-xs text-slate-300 font-medium mt-1 leading-relaxed">
              Gunakan tombol ini setelah Anda selesai menyesuaikan kolom/data di browser ini. Fitur ini akan menyimpan susunan kolom & data Anda secara permanen langsung ke file Kode Sumber Default (<code className="bg-blue-950 px-1.5 py-0.5 rounded text-blue-300 font-mono">initialData.ts</code>), sehingga saat Anda menekan <strong>Publish</strong>, aplikasi hasil publish akan otomatis menampilkan data ini di perangkat manapun.
            </p>
          </div>

          <button
            onClick={handleSaveToSourceCode}
            disabled={savePresetLoading}
            className="shrink-0 inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 px-5 py-2.5 text-xs font-black transition shadow-lg disabled:opacity-50 font-mono cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${savePresetLoading ? 'animate-spin' : ''}`} />
            <span>{savePresetLoading ? 'Menyimpan...' : 'Jadikan Default Initial (Untuk Publish)'}</span>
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


