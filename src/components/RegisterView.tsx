import React, { useState, useEffect, useMemo } from 'react';
import {
  Plus,
  Edit2,
  Trash2,
  Search,
  Download,
  Printer,
  BookOpen,
  Calendar,
  UserCheck,
  FileSpreadsheet,
  AlertCircle,
  Clock,
  Settings,
  PlusCircle,
  ArrowUpDown,
  X,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react';
import { store, subscribeStore } from '../services/store';
import { RecordItem, RegisterField } from '../types';
import { formatSequenceNumber } from '../utils/sequence';
import { extractFieldValueFromRow } from '../utils/fieldMatcher';
import { isCheckedValue } from '../utils/fieldValue';
import { RecordModal } from './RecordModal';
import { PrintPreviewModal } from './PrintPreviewModal';
import { t } from '../utils/i18n';

interface RegisterViewProps {
  registerCode: string;
}

export const RegisterView: React.FC<RegisterViewProps> = ({ registerCode }) => {
  const [, setTick] = useState(0);
  const [searchTerm, setSearchTerm] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sortMode, setSortMode] = useState<'seq_asc' | 'seq_desc' | 'date_desc' | 'date_asc'>('seq_asc');
  const [pageSize, setPageSize] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageRows, setPageRows] = useState<RecordItem[]>([]);
  const [totalRows, setTotalRows] = useState<number>(0);
  const [isLoadingRows, setIsLoadingRows] = useState<boolean>(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<RecordItem | undefined>(undefined);
  const [deleteConfirmRecordId, setDeleteConfirmRecordId] = useState<string | null>(null);

  // Field Customization State
  const [isAddFieldOpen, setIsAddFieldOpen] = useState(false);
  const [newFieldLabel, setNewFieldLabel] = useState('');
  const [newFieldType, setNewFieldType] = useState<'text' | 'textarea' | 'number' | 'date' | 'boolean'>('text');

  // State for Editing Register Title
  const [isEditTitleModalOpen, setIsEditTitleModalOpen] = useState(false);
  const [editTitleVal, setEditTitleVal] = useState('');
  const [editCategoryVal, setEditCategoryVal] = useState<'B1-B19' | 'Register Tambahan'>('Register Tambahan');

  const handleOpenEditTitle = () => {
    if (!register) return;
    setEditTitleVal(register.name);
    setEditCategoryVal(register.category);
    setIsEditTitleModalOpen(true);
  };

  const handleSaveTitle = () => {
    if (!register || !editTitleVal.trim()) return;
    store.updateRegister(register.code, {
      name: editTitleVal.trim(),
      category: editCategoryVal,
    });
    setIsEditTitleModalOpen(false);
  };

  useEffect(() => {
    const unsub = subscribeStore(() => {
      setTick((t) => t + 1);
    });
    return unsub;
  }, []);

  // Debounce pencarian: data dicari di server (RPC), jadi tidak perlu request
  // tiap ketikan.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Reset ke halaman 1 setiap filter / pencarian / urutan / jumlah baris berubah
  useEffect(() => {
    setCurrentPage(1);
  }, [registerCode, debouncedSearch, startDate, endDate, sortMode, pageSize]);

  // Saat pindah register, jangan tampilkan baris register sebelumnya.
  useEffect(() => {
    setPageRows([]);
    setTotalRows(0);
    setIsLoadingRows(true);
  }, [registerCode]);

  const register = store.getRegisterByCode(registerCode);
  const fields = register ? store.getFieldsByRegisterId(register.id) : [];
  const currentUser = store.getCurrentUser();
  const registerVersion = register ? store.getRegisterVersion(register.id) : 0;

  // Ambil satu halaman data dari database (server-side pagination).
  // registerVersion naik hanya bila data register INI berubah.
  useEffect(() => {
    if (!register) return;
    let cancelled = false;
    setIsLoadingRows(true);
    store
      .queryRecordsPage({
        registerId: register.id,
        search: debouncedSearch,
        startDate,
        endDate,
        sortMode,
        page: currentPage,
        pageSize,
      })
      .then((res) => {
        if (cancelled) return;
        const maxPage = Math.max(1, Math.ceil(res.total / pageSize));
        if (currentPage > maxPage) {
          setTotalRows(res.total);
          setCurrentPage(maxPage);
          return;
        }
        setPageRows(res.rows);
        setTotalRows(res.total);
        setIsLoadingRows(false);
      })
      .catch((err) => {
        console.warn('Gagal memuat halaman data:', err);
        if (!cancelled) setIsLoadingRows(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [register?.id, debouncedSearch, startDate, endDate, sortMode, currentPage, pageSize, registerVersion]);

  if (!register) {
    return (
      <div className="p-8 text-center text-gray-500 font-mono text-xs">
        Register <strong>{registerCode}</strong> not found in database registry.
      </div>
    );
  }

  // Pagination (10 / 20 / 50 / 100 baris per halaman) — total & baris berasal
  // dari database, bukan dari seluruh records di browser.
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const page = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = totalRows === 0 ? 0 : (page - 1) * pageSize;
  const paginatedRecords = pageRows;
  const endIndex = Math.min(startIndex + paginatedRecords.length, totalRows);

  const hasGroupHeaders = fields.some((f) => !!f.groupHeader);

  const headerGroups = useMemo(() => {
    if (!hasGroupHeaders) return null;

    const topRow: Array<{
      title: string;
      isGroup: boolean;
      colSpan: number;
    }> = [];
    const bottomRowFields: RegisterField[] = [];

    let currentGroupHeader: string | null = null;
    let currentGroupCols = 0;

    fields.forEach((f) => {
      if (f.groupHeader) {
        if (f.groupHeader === currentGroupHeader) {
          currentGroupCols++;
        } else {
          if (currentGroupHeader) {
            topRow.push({
              title: currentGroupHeader,
              isGroup: true,
              colSpan: currentGroupCols,
            });
          }
          currentGroupHeader = f.groupHeader;
          currentGroupCols = 1;
        }
        bottomRowFields.push(f);
      } else {
        if (currentGroupHeader) {
          topRow.push({
            title: currentGroupHeader,
            isGroup: true,
            colSpan: currentGroupCols,
          });
          currentGroupHeader = null;
          currentGroupCols = 0;
        }
        topRow.push({
          title: f.fieldLabel,
          isGroup: false,
          colSpan: 1,
        });
      }
    });

    if (currentGroupHeader) {
      topRow.push({
        title: currentGroupHeader,
        isGroup: true,
        colSpan: currentGroupCols,
      });
    }

    return { topRow, bottomRowFields };
  }, [fields, hasGroupHeaders]);

  // Nomor urut & cek duplikat butuh indeks register; tanpa itu nomor bisa ganda.
  const loadIndex = async () => {
    const ok = await store.ensureRegisterIndex(register.id);
    if (!ok) alert('Gagal memuat nomor urut dari database. Periksa koneksi lalu coba lagi.');
    return ok;
  };

  const handleCreateNew = async () => {
    if (!(await loadIndex())) return;
    setEditingRecord(undefined);
    setIsModalOpen(true);
  };

  const handleEdit = async (record: RecordItem) => {
    if (!(await loadIndex())) return;
    setEditingRecord(store.getRecordById(record.id) ?? record);
    setIsModalOpen(true);
  };

  const handleDelete = (recordId: string) => {
    setDeleteConfirmRecordId(recordId);
  };

  const handleSaveRecord = (values: Record<string, any>) => {
    if (editingRecord) {
      store.updateRecord(editingRecord.id, values, editingRecord);
    } else {
      store.createRecord(register.id, values);
    }
  };

  const handleAddNewCustomField = () => {
    if (!newFieldLabel.trim()) return;
    const fieldKey = newFieldLabel.toLowerCase().replace(/\s+/g, '_').replace(/[^a-z0-9_]/g, '');

    store.addField({
      registerId: register.id,
      fieldKey,
      fieldLabel: newFieldLabel.trim(),
      fieldType: newFieldType,
      displayOrder: fields.length + 1,
      isRequired: false,
      isSearchable: true,
      isRekapSource: true,
      isActive: true,
    });

    setNewFieldLabel('');
    setIsAddFieldOpen(false);
    alert(`Field "${newFieldLabel}" berhasil ditambahkan ke ${register.code}!`);
  };

  const handleExportCSV = () => {
    if (paginatedRecords.length === 0) return;

    const headers = ['No', ...fields.map((f) => `"${f.fieldLabel}"`), 'Pembuat', 'Tanggal Buat'].join(',');
    const csvRows = paginatedRecords.map((r, idx) => {
      const vals = fields.map((f) => {
        if (f.fieldType === 'boolean') return `"${isCheckedValue(r.values[f.fieldKey]) ? 'YA' : ''}"`;
        return `"${(r.values[f.fieldKey] ?? '').toString().replace(/"/g, '""')}"`;
      });
      return [`${startIndex + idx + 1}`, ...vals, `"${r.createdBy}"`, `"${r.createdAt.slice(0, 10)}"`].join(',');
    });

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers, ...csvRows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `${register.code}_${register.name.replace(/\s+/g, '_')}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-gray-200 pb-4">
        <div>
          <div className="flex items-center gap-2 group">
            <span className="rounded bg-blue-500 px-2 py-0.5 text-xs font-bold text-white font-mono shadow-xs">
              {register.code}
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-[#1a1c1e]">{register.name}</h1>
            {currentUser?.role === 'ADMIN' && (
              <button
                onClick={handleOpenEditTitle}
                className="p-1.5 rounded-lg text-gray-400 hover:text-blue-600 hover:bg-blue-50 transition border border-transparent hover:border-blue-200 cursor-pointer"
                title="Ubah Judul / Nama Register Ini"
              >
                <Edit2 className="h-4 w-4" />
              </button>
            )}
          </div>
          <p className="mt-1 text-xs font-medium text-gray-500">
            Category: {register.category} • <span className="font-mono">{totalRows}</span> Total Rows Rendered
          </p>
        </div>

        {/* Header Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {currentUser?.role === 'ADMIN' && (
            <button
              onClick={() => setIsAddFieldOpen(!isAddFieldOpen)}
              className="px-3 py-2 border border-gray-300 bg-white rounded text-xs font-bold text-gray-700 flex items-center gap-1.5 hover:bg-gray-50 transition shadow-2xs"
            >
              <PlusCircle className="h-3.5 w-3.5 text-blue-600" />
              <span>ADD CUSTOM FIELD</span>
            </button>
          )}

          <button
            onClick={() => setIsPrintModalOpen(true)}
            className="px-3 py-2 border border-gray-300 bg-white rounded text-xs font-bold text-gray-700 flex items-center gap-1.5 hover:bg-gray-50 transition shadow-2xs"
          >
            <Printer className="h-3.5 w-3.5 text-blue-600" />
            <span>PRINT / EXPORT DOKUMEN</span>
          </button>

          <button
            onClick={handleCreateNew}
            className="px-4 py-2 bg-[#141414] hover:bg-gray-800 text-white rounded text-xs font-bold flex items-center gap-2 transition shadow-xs"
          >
            <Plus className="h-4 w-4" />
            <span>NEW DATA ENTRY</span>
          </button>
        </div>
      </div>

      {/* Add Custom Field Inline Box */}
      {isAddFieldOpen && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-3">
          <h3 className="text-xs font-bold text-blue-900 uppercase tracking-wider font-mono">
            ADD CUSTOM FIELD TO REGISTER {register.code}
          </h3>
          <div className="flex flex-col sm:flex-row items-center gap-3">
            <input
              type="text"
              value={newFieldLabel}
              onChange={(e) => setNewFieldLabel(e.target.value)}
              placeholder="Nama Label Field Baru (Misal: Catatan Penyidik)"
              className="flex-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium focus:border-blue-500 focus:outline-none"
            />
            <select
              value={newFieldType}
              onChange={(e) => setNewFieldType(e.target.value as any)}
              className="rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium focus:border-blue-500 focus:outline-none"
            >
              <option value="text">Teks Singkat</option>
              <option value="textarea">Teks Panjang</option>
              <option value="number">Angka</option>
              <option value="date">Tanggal</option>
              <option value="boolean">Checkbox (Ya/Tidak)</option>
            </select>
            <button
              onClick={handleAddNewCustomField}
              className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-blue-500 transition shadow-2xs"
            >
              Save Field
            </button>
          </div>
        </div>
      )}

      {/* Filter Rentang Tanggal (Date Range Filter) & Search / Sort Bar */}
      <div className="space-y-3">
        {/* Date Filter Bar */}
        <div className="flex flex-wrap items-center gap-3 bg-blue-50/40 p-3 rounded-xl border border-blue-100">
          <div className="flex items-center gap-1.5 text-xs font-bold text-blue-900 font-mono shrink-0">
            <Calendar className="h-4 w-4 text-blue-600" />
            <span>Filter Rentang Tanggal:</span>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-mono">
            <span className="text-gray-600 font-bold text-[11px]">Dari:</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="rounded-lg border border-gray-300 bg-white px-2.5 py-1 text-xs font-bold text-gray-800 focus:border-blue-500 focus:outline-none shadow-2xs"
            />
          </div>

          <div className="flex items-center gap-1.5 text-xs font-mono">
            <span className="text-gray-600 font-bold text-[11px]">Sampai:</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="rounded-lg border border-gray-300 bg-white px-2.5 py-1 text-xs font-bold text-gray-800 focus:border-blue-500 focus:outline-none shadow-2xs"
            />
          </div>

          {(startDate || endDate) && (
            <button
              onClick={() => {
                setStartDate('');
                setEndDate('');
              }}
              className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-red-700 bg-red-100 hover:bg-red-200 rounded-lg border border-red-200 transition font-mono ml-auto sm:ml-0"
              title="Reset Filter Tanggal"
            >
              <X className="h-3.5 w-3.5" />
              <span>Reset Filter Tanggal</span>
            </button>
          )}

          {(startDate || endDate) && (
            <div className="text-[11px] font-bold text-blue-700 font-mono bg-blue-100/80 px-2 py-0.5 rounded border border-blue-200">
              Active: {startDate || 'Awal'} s.d {endDate || 'Akhir'}
            </div>
          )}
        </div>

        {/* Search & Sort Bar */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={`Cari data pada ${register.name}...`}
            className="w-full rounded-lg border border-gray-200 bg-white pl-9 pr-4 py-2 text-xs font-medium focus:border-blue-500 focus:outline-none shadow-2xs"
          />
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-xs font-bold text-gray-700 font-mono">
            <ArrowUpDown className="h-3.5 w-3.5 text-blue-600" />
            <span>Sort:</span>
            <select
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as any)}
              className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-bold text-gray-800 focus:border-blue-500 focus:outline-none shadow-2xs font-mono"
            >
              <option value="seq_asc">No. Urut (001 → 999)</option>
              <option value="seq_desc">No. Urut (999 → 001)</option>
              <option value="date_desc">Tanggal (Terbaru)</option>
              <option value="date_asc">Tanggal (Terlama)</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5 text-xs font-bold text-gray-700 font-mono">
            <span>Show:</span>
            <select
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="rounded-lg border border-gray-200 bg-white px-2.5 py-1.5 text-xs font-bold text-gray-800 focus:border-blue-500 focus:outline-none shadow-2xs font-mono"
              title="Jumlah baris per halaman"
            >
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
            <span>rows</span>
          </div>

          <div className="text-xs text-gray-500 font-mono hidden sm:block">
            Showing <strong className="text-gray-900">{totalRows === 0 ? 0 : startIndex + 1}–{endIndex}</strong> of {totalRows} rows
          </div>
        </div>
      </div>
      </div>

      {/* Dynamic Data Grid Container */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden flex flex-col">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              {hasGroupHeaders && headerGroups ? (
                <>
                  <tr className="bg-gray-100 border-b border-gray-200 text-gray-800 font-bold">
                    <th
                      rowSpan={2}
                      className="w-12 px-3 py-2 text-center border-r border-gray-200 uppercase text-[10px] font-bold text-gray-600 bg-gray-100"
                    >
                      NO
                    </th>
                    {headerGroups.topRow.map((group, idx) => (
                      <th
                        key={idx}
                        rowSpan={group.isGroup ? 1 : 2}
                        colSpan={group.colSpan}
                        className="p-2.5 text-center border-r border-gray-200 text-xs font-bold uppercase text-gray-800 bg-gray-100 tracking-tight"
                      >
                        {group.title}
                      </th>
                    ))}
                    <th
                      rowSpan={2}
                      className="p-3 border-r border-gray-200 min-w-[160px] text-[10px] font-bold text-gray-600 uppercase text-center bg-gray-100"
                    >
                      INFORMASI AKUN & WAKTU INPUT
                    </th>
                    <th
                      rowSpan={2}
                      className="p-3 text-center w-20 text-[10px] font-bold text-gray-500 uppercase bg-gray-100"
                    >
                      ACTIONS
                    </th>
                  </tr>
                  <tr className="bg-gray-50 border-b border-gray-200 text-gray-800 font-bold">
                    {headerGroups.bottomRowFields.map((f) => (
                      <th
                        key={f.id}
                        className="p-2 text-center border-r border-gray-200 min-w-[130px] text-[11px] font-bold text-gray-700 uppercase bg-gray-50"
                      >
                        {f.fieldLabel}
                      </th>
                    ))}
                  </tr>
                </>
              ) : (
                <tr className="bg-gray-50 border-b border-gray-200 text-gray-800">
                  <th className="w-12 px-4 py-3 text-center border-r border-gray-200 font-bold uppercase text-[10px] text-gray-400">
                    NO
                  </th>
                  {fields.map((f) => (
                    <th key={f.id} className="p-4 border-r border-gray-200 min-w-[150px]">
                      <div className="flex flex-col">
                        <span className="text-xs font-bold text-[#1a1c1e] uppercase tracking-tight">{f.fieldLabel}</span>
                        {f.groupHeader && (
                          <span className="text-[10px] text-gray-400 font-normal italic">
                            ({f.groupHeader})
                          </span>
                        )}
                      </div>
                    </th>
                  ))}
                  <th className="p-4 border-r border-gray-200 min-w-[170px] text-[10px] font-bold text-gray-500 uppercase">
                    INFORMASI AKUN & WAKTU INPUT
                  </th>
                  <th className="p-4 text-center w-24 text-[10px] font-bold text-gray-400 uppercase">
                    ACTIONS
                  </th>
                </tr>
              )}
            </thead>
            <tbody className="divide-y divide-gray-100 font-mono text-[11px] text-gray-800">
              {paginatedRecords.length === 0 ? (
                <tr>
                  <td
                    colSpan={fields.length + 3}
                    className="px-4 py-12 text-center text-gray-400"
                  >
                    {isLoadingRows ? (
                      <>
                        <div className="mx-auto mb-2 h-6 w-6 rounded-full border-2 border-gray-200 border-t-blue-600 animate-spin" />
                        <p className="font-bold text-gray-600 text-xs">Memuat data…</p>
                      </>
                    ) : (
                      <>
                        <BookOpen className="mx-auto h-8 w-8 mb-2 text-gray-300" />
                        <p className="font-bold text-gray-700 text-xs">Belum ada data pada register ini</p>
                        <p className="text-[11px] text-gray-400 mt-1">
                          Klik "NEW DATA ENTRY" untuk menambahkan baris data baru.
                        </p>
                      </>
                    )}
                  </td>
                </tr>
              ) : (
                paginatedRecords.map((rec, idx) => (
                  <tr
                    key={rec.id}
                    className="border-b border-gray-100 hover:bg-blue-50/70 transition-colors"
                  >
                    <td className="p-4 text-center text-gray-400 border-r border-gray-100 font-bold">
                      {startIndex + idx + 1}
                    </td>

                    {fields.map((f) => {
                      let val = rec.values[f.fieldKey];
                      if (!val || String(val).trim() === '') {
                        val = extractFieldValueFromRow(rec.values, f);
                      }
                      if (f.fieldKey === 'no_urut' && val !== undefined && val !== null && String(val).trim() !== '') {
                        val = formatSequenceNumber(val);
                      }
                      return (
                        <td key={f.id} className={`p-4 border-r border-gray-100 ${f.fieldKey === 'no_urut' ? 'font-mono font-bold text-blue-900 bg-blue-50/30' : 'text-[#1a1c1e] font-medium'}`}>
                          {f.fieldType === 'boolean' ? (
                            isCheckedValue(val) ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 border border-emerald-300 px-2 py-0.5 text-[10px] font-bold text-emerald-800 whitespace-nowrap">
                                ✓ SUDAH
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 border border-gray-200 px-2 py-0.5 text-[10px] font-bold text-gray-500 whitespace-nowrap">
                                ☐ BELUM
                              </span>
                            )
                          ) : val !== undefined && val !== null && String(val).trim() !== ''
                            ? String(val)
                            : <span className="text-gray-300 italic">N/A</span>}
                        </td>
                      );
                    })}

                    <td className="p-4 text-[11px] text-gray-600 border-r border-gray-100 font-mono">
                      <div className="font-extrabold text-blue-900 flex items-center gap-1">
                        <UserCheck className="h-3 w-3 text-blue-600 shrink-0" />
                        <span>{rec.createdBy}</span>
                      </div>
                      <div className="text-[10px] text-gray-500 flex items-center gap-1 mt-0.5">
                        <Clock className="h-3 w-3 text-gray-400 shrink-0" />
                        <span>{rec.createdAt ? new Date(rec.createdAt).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' }) : '-'}</span>
                      </div>
                      {rec.updatedBy && (
                        <div className="text-[9px] text-amber-700 italic mt-0.5">
                          Edit: {rec.updatedBy} ({rec.updatedAt ? new Date(rec.updatedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : ''})
                        </div>
                      )}
                    </td>

                    <td className="p-4 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => handleEdit(rec)}
                          className="p-1 text-gray-600 hover:text-blue-600 hover:bg-blue-50 rounded transition"
                          title="Edit Record"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>

                        {currentUser?.role === 'ADMIN' && (
                          <button
                            onClick={() => handleDelete(rec.id)}
                            className="p-1 text-gray-600 hover:text-red-600 hover:bg-red-50 rounded transition"
                            title="Hapus Record (Admin Only)"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Bar */}
        <div className="border-t border-gray-200 bg-white px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="text-[11px] text-gray-500 font-mono">
            Showing <strong className="text-gray-900">{totalRows === 0 ? 0 : startIndex + 1}–{endIndex}</strong> of {totalRows} rows
            <span className="ml-2 text-gray-400">({pageSize} per page)</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setCurrentPage(1)}
              disabled={page <= 1}
              className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition"
              title="Halaman pertama"
            >
              <ChevronsLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setCurrentPage(page - 1)}
              disabled={page <= 1}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 text-[11px] font-bold text-gray-700 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition font-mono"
              title="Halaman sebelumnya"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Prev</span>
            </button>
            <span className="px-3 text-[11px] font-bold font-mono text-gray-700">
              Page {page} / {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setCurrentPage(page + 1)}
              disabled={page >= totalPages}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-gray-200 text-[11px] font-bold text-gray-700 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition font-mono"
              title="Halaman berikutnya"
            >
              <span>Next</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setCurrentPage(totalPages)}
              disabled={page >= totalPages}
              className="p-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-blue-50 hover:text-blue-700 disabled:opacity-40 disabled:cursor-not-allowed transition"
              title="Halaman terakhir"
            >
              <ChevronsRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Footer Technical Status */}
        <div className="h-10 bg-gray-50 border-t border-gray-200 px-4 flex items-center justify-between text-[10px] text-gray-500 font-bold uppercase font-mono">
          <span>Register Code: {register.code} | Total Items: {totalRows}</span>
          <div className="flex gap-2 text-gray-400">
            <span>Status: Ready</span>
          </div>
        </div>
      </div>

      {/* Record Input/Edit Modal */}
      <RecordModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSaveRecord}
        fields={fields}
        initialRecord={editingRecord}
        registerName={register.name}
        registerCode={register.code}
      />

      {/* Official Print & PDF Preview Modal */}
      <PrintPreviewModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        title={`REGISTER PERKARA ${register.code}`}
        subtitle={`${register.name.toUpperCase()} - ${register.category} • Halaman ${page} dari ${totalPages} (${paginatedRecords.length} dari ${totalRows} baris)`}
        columns={fields.map((f) => ({ id: f.fieldKey, label: f.fieldLabel }))}
        rows={paginatedRecords.map((r) => {
          const row: Record<string, any> = { ...r.values };
          fields.forEach((f) => {
            if (f.fieldType === 'boolean') {
              row[f.fieldKey] = isCheckedValue(r.values[f.fieldKey]) ? '✓ SUDAH' : '☐ BELUM';
            }
          });
          row.createdBy = r.createdBy;
          row.createdAt = r.createdAt ? r.createdAt.slice(0, 10) : '';
          return row;
        })}
        filename={`Register_${register.code}_${register.name.replace(/\s+/g, '_')}_Hal${page}`}
        operatorName={currentUser?.name || 'Petugas Operator'}
      />

      {/* Custom Delete Confirmation Modal */}
      {deleteConfirmRecordId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-gray-200 animate-in fade-in zoom-in duration-150">
            <div className="flex items-center gap-3 text-red-600 mb-3">
              <div className="rounded-full bg-red-100 p-2.5 border border-red-200">
                <Trash2 className="h-6 w-6 text-red-600" />
              </div>
              <div>
                <h3 className="text-base font-black text-gray-900">Konfirmasi Hapus Data</h3>
                <p className="text-xs text-gray-500 font-mono font-bold">Otorisasi Khusus: ADMIN UTAMA</p>
              </div>
            </div>

            <p className="text-xs text-gray-700 leading-relaxed mb-5 bg-red-50 p-3.5 rounded-xl border border-red-100 font-medium">
              Apakah Anda yakin ingin menghapus baris data record ini dari <strong>{register.code} ({register.name})</strong>? Data yang telah dihapus tidak akan ditampilkan di register maupun rekap master.
            </p>

            <div className="flex items-center justify-end gap-2 border-t border-gray-100 pt-4">
              <button
                type="button"
                onClick={() => setDeleteConfirmRecordId(null)}
                className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 transition"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  const target = pageRows.find((r) => r.id === deleteConfirmRecordId);
                  const ok = store.deleteRecord(deleteConfirmRecordId, target);
                  if (ok) {
                    setDeleteConfirmRecordId(null);
                  } else {
                    alert('Gagal menghapus data. Pastikan Anda masuk sebagai akun ADMIN.');
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 hover:bg-red-700 px-5 py-2 text-xs font-bold text-white transition shadow-xs"
              >
                <Trash2 className="h-4 w-4" />
                <span>Ya, Hapus Data Sekarang</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Register Title Modal */}
      {isEditTitleModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 animate-scale-in">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
              <div className="flex items-center gap-2">
                <span className="bg-blue-600 text-white text-xs font-mono font-bold px-2 py-0.5 rounded">
                  {register.code}
                </span>
                <h3 className="font-bold text-gray-900 text-base">Ubah Judul / Nama Register</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsEditTitleModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 rounded-lg p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Nama Buku Register <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={editTitleVal}
                  onChange={(e) => setEditTitleVal(e.target.value)}
                  placeholder="Contoh: Buku Register Laporan Polisi Khusus"
                  className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm focus:ring-2 focus:ring-blue-500 font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Kategori
                </label>
                <select
                  value={editCategoryVal}
                  onChange={(e) => setEditCategoryVal(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-lg border border-gray-300 text-sm focus:ring-2 focus:ring-blue-500"
                >
                  <option value="B1-B19">B1 - B19 (Utama)</option>
                  <option value="Register Tambahan">Register Tambahan (R20+)</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 mt-6 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setIsEditTitleModalOpen(false)}
                className="px-4 py-2 rounded-lg text-xs font-bold text-gray-600 hover:bg-gray-100 transition"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSaveTitle}
                disabled={!editTitleVal.trim()}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 transition disabled:opacity-50 cursor-pointer"
              >
                Simpan Perubahan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
