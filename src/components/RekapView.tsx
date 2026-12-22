import React, { useState, useEffect } from 'react';
import {
  TableProperties,
  SlidersHorizontal,
  Download,
  Printer,
  Search,
  RefreshCw,
  Info,
  CheckCircle,
  FileSpreadsheet,
  ArrowUpDown,
  Calendar,
  X,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
} from 'lucide-react';
import { store, subscribeStore } from '../services/store';
import { PrintPreviewModal } from './PrintPreviewModal';
import { t } from '../utils/i18n';

interface RekapViewProps {
  onOpenSettings: () => void;
  onSelectRegister?: (code: string) => void;
}

export const RekapView: React.FC<RekapViewProps> = ({ onOpenSettings, onSelectRegister }) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [sortMode, setSortMode] = useState<'default' | 'seq_asc' | 'seq_desc' | 'date_desc' | 'date_asc'>('default');
  const [pageSize, setPageSize] = useState<number>(10);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [, setTick] = useState(0);
  const [loadingAllRecords, setLoadingAllRecords] = useState(() => !store.areAllRecordsLoaded());

  useEffect(() => {
    const unsub = subscribeStore(() => {
      setTick((t) => t + 1);
    });
    return unsub;
  }, []);

  // Rekap membutuhkan seluruh records lintas register; muat sekali secara lazy
  // (tidak lagi ikut saat boot/register view).
  useEffect(() => {
    let alive = true;
    if (!store.areAllRecordsLoaded()) {
      setLoadingAllRecords(true);
      store
        .ensureAllRecords()
        .catch(() => {})
        .finally(() => {
          if (alive) setLoadingAllRecords(false);
        });
    }
    return () => {
      alive = false;
    };
  }, []);

  // Reset ke halaman 1 setiap filter / pencarian / urutan / jumlah baris berubah
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, startDate, endDate, sortMode, pageSize]);

  const { columns, rows, maxRows } = store.getDynamicRekapMatrix();
  const currentUser = store.getCurrentUser();

  if (loadingAllRecords || !store.areAllRecordsLoaded()) {
    return (
      <div className="p-12 my-8 text-center rounded-xl border border-gray-200 bg-white max-w-7xl mx-auto">
        <div className="mx-auto mb-3 h-7 w-7 rounded-full border-2 border-gray-200 border-t-blue-600 animate-spin" />
        <p className="font-bold text-gray-700 text-xs">Memuat data rekapitulasi…</p>
        <p className="text-[11px] text-gray-400 mt-1">
          Menarik data dari seluruh register untuk menyusun matriks rekap.
        </p>
      </div>
    );
  }

  // Filter rows based on search term and date range
  const filteredRows = rows.filter((row) => {
    // Filter rentang tanggal (dari tanggal berapa ke tanggal berapa)
    if (startDate || endDate) {
      const dateVal = Object.values(row).find((v) => typeof v === 'string' && /\d{4}-\d{2}-\d{2}/.test(v));
      const rowDateStr = dateVal ? String(dateVal).substring(0, 10) : '';

      if (rowDateStr) {
        if (startDate && rowDateStr < startDate) return false;
        if (endDate && rowDateStr > endDate) return false;
      } else {
        // If row has no date, exclude it when filtering by specific date range
        return false;
      }
    }

    if (!searchTerm) return true;
    const q = searchTerm.toLowerCase();
    return Object.entries(row).some(([key, val]) => {
      if (key === '_rowIndex') return false;
      return String(val).toLowerCase().includes(q);
    });
  });

  // Sort rows based on selected sortMode
  const sortedRows = [...filteredRows].sort((a, b) => {
    if (sortMode === 'seq_asc' || sortMode === 'seq_desc') {
      // Find sequence number or no_urut in row values
      const valA = Object.values(a).find((v) => typeof v === 'string' && /^\d{1,6}$/.test(v)) || '0';
      const valB = Object.values(b).find((v) => typeof v === 'string' && /^\d{1,6}$/.test(v)) || '0';
      const numA = parseInt(String(valA), 10) || 0;
      const numB = parseInt(String(valB), 10) || 0;
      return sortMode === 'seq_asc' ? numA - numB : numB - numA;
    }
    if (sortMode === 'date_desc' || sortMode === 'date_asc') {
      // Find date value in row values (YYYY-MM-DD)
      const valA = Object.values(a).find((v) => typeof v === 'string' && /\d{4}-\d{2}-\d{2}/.test(v)) || '1970-01-01';
      const valB = Object.values(b).find((v) => typeof v === 'string' && /\d{4}-\d{2}-\d{2}/.test(v)) || '1970-01-01';
      const timeA = new Date(String(valA)).getTime() || 0;
      const timeB = new Date(String(valB)).getTime() || 0;
      return sortMode === 'date_desc' ? timeB - timeA : timeA - timeB;
    }
    return (Number(a._rowIndex) || 0) - (Number(b._rowIndex) || 0);
  });

  // Pagination (10 / 20 / 50 / 100 baris per halaman)
  const totalRows = sortedRows.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const page = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = totalRows === 0 ? 0 : (page - 1) * pageSize;
  const endIndex = Math.min(startIndex + pageSize, totalRows);
  const paginatedRows = sortedRows.slice(startIndex, endIndex);

  const handleOpenPrintModal = () => {
    setIsPrintModalOpen(true);
  };

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* View Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-gray-200 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-[#1a1c1e]">
              Rekap Dinamis Master
            </h1>
            <span className="bg-blue-500/10 px-2 py-0.5 text-[10px] font-bold text-blue-600 rounded border border-blue-200 font-mono">
              37 Registers Extraction
            </span>
          </div>
          <p className="text-gray-500 text-xs font-medium mt-1">
            Cross-Register Field Extraction & Dynamic Column Aggregation
          </p>
        </div>

        {/* Top Action Buttons */}
        <div className="flex items-center gap-2">
          {currentUser?.role === 'ADMIN' && (
            <button
              onClick={onOpenSettings}
              className="px-4 py-2 border border-gray-300 bg-white rounded text-xs font-bold text-gray-800 flex items-center gap-2 hover:bg-gray-50 transition shadow-2xs"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-blue-600" />
              <span>CONFIGURE COLUMNS</span>
            </button>
          )}

          <button
            onClick={handleOpenPrintModal}
            className="px-4 py-2 bg-[#141414] hover:bg-gray-800 text-white rounded text-xs font-bold flex items-center gap-2 transition shadow-xs"
          >
            <Printer className="h-3.5 w-3.5 text-blue-400" />
            <span>PRINT / EXPORT DOKUMEN</span>
          </button>
        </div>
      </div>

      {/* Info Box explaining Dynamic Behavior */}
      <div className="bg-[#141414] rounded-xl border border-[#2d2d2d] text-white p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <Info className="h-5 w-5 text-blue-400 shrink-0 mt-0.5" />
          <div className="text-xs space-y-1">
            <p className="font-bold text-white tracking-wide flex items-center gap-2">
              <span>SYSTEM ENGINE STATUS: LINKED_CASE_MATRIX ACTIVE</span>
              <span className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 text-[9px] px-1.5 py-0.2 rounded font-mono">
                BERKESINAMBUNGAN
              </span>
            </p>
            <p className="text-gray-400 text-[11px] leading-relaxed">
              Data rekap dinamis disusun secara presisi berdasarkan <strong>rujukan kasus berkesinambungan (direct reference)</strong> dari B1 hingga B19/R37. Rekap tidak hanya urut nomor, tetapi tepat berada di baris kasus yang sama meskipun ada tahapan register yang dilewati. Klik nama register atau isi sel untuk membuka register langsung.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono bg-[#0d0d0d] px-3 py-2 rounded border border-[#2d2d2d] shrink-0 text-blue-400">
          <span>{columns.length} Active Columns</span>
          <span>•</span>
          <span>{maxRows} Rows Rendered</span>
        </div>
      </div>

      {/* Quick Direct Register Jump Bar */}
      {columns.length > 0 && (
        <div className="bg-gradient-to-r from-slate-900 to-blue-950 rounded-xl p-3 text-white border border-blue-900/60 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold font-mono text-blue-300 shrink-0">
            <ExternalLink className="h-4 w-4 text-blue-400 shrink-0" />
            <span>DIRECT REGISTER JUMP:</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 overflow-x-auto custom-scrollbar">
            {Array.from(new Set(columns.map((c) => c.sourceRegisterId))).map((regCode) => {
              const reg = store.getRegisterByCode(regCode);
              return (
                <button
                  key={regCode}
                  onClick={() => onSelectRegister?.(regCode)}
                  className="inline-flex items-center gap-1 bg-blue-600/30 hover:bg-blue-600 text-blue-200 hover:text-white px-2.5 py-1 rounded-lg text-xs font-bold transition border border-blue-500/40 font-mono group cursor-pointer shrink-0"
                  title={`Direct Buka Register ${regCode} (${reg?.name || ''})`}
                >
                  <span>{regCode}</span>
                  <ExternalLink className="h-3 w-3 opacity-70 group-hover:opacity-100 group-hover:translate-x-0.5 transition-transform" />
                </button>
              );
            })}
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
            placeholder="Cari data pada rekap..."
            className="w-full rounded-lg border border-gray-200 bg-white pl-9 pr-4 py-2 text-xs font-medium focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 shadow-2xs"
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
              <option value="default">Default (Urutan Baris)</option>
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

          <div className="text-xs text-gray-500 font-mono font-medium hidden sm:block">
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
              <tr className="bg-gray-50 border-b border-gray-200 text-gray-800">
                <th className="w-12 px-4 py-3 text-center border-r border-gray-200 font-bold uppercase text-[10px] text-gray-400">
                  NO
                </th>
                {columns.map((col) => {
                  const reg = store.getRegisterByCode(col.sourceRegisterId);
                  return (
                    <th key={col.id} className="p-4 border-r border-gray-200 min-w-[170px]">
                      <div className="flex flex-col">
                        <button
                          onClick={() => onSelectRegister?.(col.sourceRegisterId)}
                          className="inline-flex items-center gap-1 text-[10px] font-bold text-blue-700 hover:text-white bg-blue-100/80 hover:bg-blue-600 px-2 py-0.5 rounded border border-blue-200/80 hover:border-blue-600 transition w-fit mb-1 font-mono cursor-pointer shadow-2xs group"
                          title={`Direct Buka Register ${reg?.code || col.sourceRegisterId}`}
                        >
                          <span>DIRECT: {reg?.code || col.sourceRegisterId}</span>
                          <ExternalLink className="h-2.5 w-2.5 opacity-80 group-hover:opacity-100" />
                        </button>
                        <span className="text-xs font-bold text-[#1a1c1e] uppercase tracking-tight mt-0.5">
                          {col.label}
                        </span>
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 font-mono text-[11px] text-gray-800">
              {sortedRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length + 1}
                    className="px-4 py-12 text-center text-gray-400"
                  >
                    <FileSpreadsheet className="mx-auto h-8 w-8 mb-2 text-gray-300" />
                    <p className="font-bold text-gray-700 text-xs">Belum ada data rekapitulasi</p>
                    <p className="text-[11px] text-gray-400 mt-1">
                      Tambahkan record pada register terkait atau atur konfigurasi rekap di Admin.
                    </p>
                  </td>
                </tr>
              ) : (
                paginatedRows.map((row, idx) => (
                  <tr
                    key={idx}
                    className="border-b border-gray-100 hover:bg-blue-50/70 transition-colors"
                  >
                    <td className="p-4 text-center text-gray-400 border-r border-gray-100 font-bold">
                      {startIndex + idx + 1}
                    </td>
                    {columns.map((col) => {
                      const val = row[col.id];
                      const isEmpty = !val || val === '-';
                      return (
                        <td
                          key={col.id}
                          onClick={() => {
                            if (onSelectRegister) {
                              onSelectRegister(col.sourceRegisterId);
                            }
                          }}
                          className={`p-3.5 border-r border-gray-100 group relative cursor-pointer transition-colors ${
                            isEmpty
                              ? 'text-gray-400 bg-gray-50/40 hover:bg-blue-100/50'
                              : 'text-[#1a1c1e] font-medium hover:bg-blue-100/70'
                          }`}
                          title={`Direct Buka Register ${col.sourceRegisterId}`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span>{val || <span className="text-[10px] text-gray-400 italic">Belum Ada (-), Klik Buka</span>}</span>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectRegister?.(col.sourceRegisterId);
                              }}
                              className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity px-1.5 py-0.5 bg-blue-600 hover:bg-blue-700 text-white rounded text-[9px] font-bold flex items-center gap-1 shrink-0 shadow-2xs cursor-pointer font-sans"
                              title={`Direct Buka Register ${col.sourceRegisterId}`}
                            >
                              <span>{col.sourceRegisterId}</span>
                              <ExternalLink className="h-2.5 w-2.5" />
                            </button>
                          </div>
                        </td>
                      );
                    })}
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

        {/* Footer Technical Metadata Bar */}
        <div className="h-10 bg-gray-50 border-t border-gray-200 px-4 flex items-center justify-between text-[10px] text-gray-500 font-bold uppercase font-mono">
          <span>Rows Rendered: {filteredRows.length} | Engine Mode: Dynamic_Extract</span>
          <div className="flex gap-2 text-gray-400">
            <span>Page {page} of {totalPages}</span>
          </div>
        </div>
      </div>

      {/* Official Print & PDF Preview Modal */}
      <PrintPreviewModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        title="DOKUMEN REKAPITULASI DINAMIS TERPADU"
        subtitle="Laporan Hasil Ekstraksi Penanganan Perkara Terintegrasi 37 Register"
        columns={columns.map((c) => ({ id: c.id, label: c.label }))}
        rows={filteredRows}
        filename={`Rekap_Dinamis_37_Register_${new Date().toISOString().slice(0, 10)}`}
        operatorName={currentUser?.name || 'Petugas Operator'}
      />
    </div>
  );
};
