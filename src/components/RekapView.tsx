import React, { useState, useEffect } from 'react';
import { store, subscribeStore, RekapPageResult } from '../services/store';
import { PrintPreviewModal } from './PrintPreviewModal';
import { DateRangeFilter, EmptyRow, PageHead, Spinner, TableFooter } from './ui';

const PRINT_LIMIT = 1_000_000;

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
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [result, setResult] = useState<RekapPageResult | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [printRows, setPrintRows] = useState<Array<Record<string, string>>>([]);
  const [isPreparingPrint, setIsPreparingPrint] = useState(false);

  useEffect(() => {
    const unsub = subscribeStore(() => {
      setTick((t) => t + 1);
    });
    return unsub;
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm), 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  // Reset ke halaman 1 setiap filter / pencarian / urutan / jumlah baris berubah
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, startDate, endDate, sortMode, pageSize]);

  const columns = store.getRekapConfigs();
  const columnsKey = columns.map((c) => `${c.id}:${c.sourceRegisterId}:${c.sourceFieldKey}`).join('|');
  const recordsVersion = store.getRecordsVersion();
  const ready = store.isInitialized();
  const currentUser = store.getCurrentUser();

  // Rekap dihitung di database; hanya halaman yang tampil yang diunduh.
  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    setLoadError(false);
    store
      .queryRekapPage({
        search: debouncedSearch,
        startDate,
        endDate,
        sortMode,
        page: currentPage,
        pageSize,
      })
      .then((res) => {
        if (cancelled) return;
        const lastPage = Math.max(1, Math.ceil(res.total / pageSize));
        if (currentPage > lastPage) setCurrentPage(lastPage);
        else setResult(res);
      })
      .catch((err) => {
        console.warn('Gagal memuat rekap:', err);
        if (!cancelled) setLoadError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [ready, debouncedSearch, startDate, endDate, sortMode, currentPage, pageSize, columnsKey, recordsVersion, retry]);

  if (!result) {
    return (
      <div>
        <PageHead title="Rekap" description="Satu baris untuk satu perkara, disusun dari rujukan antar register." />
        <div className="panel mt-5 p-12 text-center">
          {loadError ? (
            <>
              <p className="font-medium">Rekap gagal dimuat</p>
              <p className="muted">Periksa koneksi internet, lalu coba lagi.</p>
              <button type="button" className="btn mt-4" onClick={() => setRetry((n) => n + 1)}>
                Coba lagi
              </button>
            </>
          ) : (
            <span className="inline-flex items-center gap-2.5">
              <Spinner /> Memuat rekap…
            </span>
          )}
        </div>
      </div>
    );
  }

  // Pagination (10 / 20 / 50 / 100 baris per halaman)
  const { rows: paginatedRows, total: totalRows } = result;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const page = Math.min(Math.max(1, currentPage), totalPages);
  const startIndex = totalRows === 0 ? 0 : (page - 1) * pageSize;
  const endIndex = Math.min(startIndex + paginatedRows.length, totalRows);

  // Cetak/ekspor memakai semua baris yang lolos filter, jadi diambil saat diminta.
  const handleOpenPrintModal = async () => {
    setIsPreparingPrint(true);
    try {
      const all = await store.queryRekapPage({
        search: searchTerm,
        startDate,
        endDate,
        sortMode: 'default',
        page: 1,
        pageSize: PRINT_LIMIT,
      });
      setPrintRows(all.rows);
      setIsPrintModalOpen(true);
    } catch (err) {
      console.warn('Gagal menyiapkan cetak rekap:', err);
      alert('Gagal memuat data untuk dicetak. Coba lagi.');
    } finally {
      setIsPreparingPrint(false);
    }
  };

  const hasFilter = !!(debouncedSearch.trim() || startDate || endDate);

  return (
    <div>
      <PageHead title="Rekap" description="Satu baris untuk satu perkara, disusun dari rujukan antar register.">
        {currentUser?.role === 'ADMIN' && (
          <button type="button" className="btn" onClick={onOpenSettings}>
            Atur kolom
          </button>
        )}
        <button type="button" className="btn btn-primary" onClick={handleOpenPrintModal} disabled={isPreparingPrint}>
          {isPreparingPrint ? 'Menyiapkan…' : 'Cetak atau ekspor'}
        </button>
      </PageHead>

      <div className="panel mt-5">
        <div className="panel-tools">
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="search"
              className="input w-64"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari di rekap"
              aria-label="Cari di rekap"
            />
            <DateRangeFilter
              start={startDate}
              end={endDate}
              onChange={(from, to) => {
                setStartDate(from);
                setEndDate(to);
              }}
            />
          </div>
          {columns.length > 0 && (
            <div className="muted flex flex-wrap items-center gap-1.5 text-[13px]">
              Buka register
              {Array.from(new Set(columns.map((c) => c.sourceRegisterId))).map((regCode) => (
                <button
                  key={regCode}
                  type="button"
                  className="chip"
                  title={store.getRegisterByCode(regCode)?.name || regCode}
                  onClick={() => onSelectRegister?.(regCode)}
                >
                  {store.getRegisterByCode(regCode)?.code || regCode}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="table-wrap">
          <table className="data-table is-wide">
            <thead>
              <tr>
                <th className="is-narrow">No</th>
                {columns.map((col) => (
                  <th key={col.id}>{col.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {paginatedRows.length === 0 ? (
                <EmptyRow colSpan={columns.length + 1}>
                  <p className="font-medium">{hasFilter ? 'Tidak ada perkara yang cocok' : 'Belum ada data rekap'}</p>
                  <p className="muted">
                    {hasFilter
                      ? 'Ubah kata kunci atau filter tanggal.'
                      : 'Tambahkan data di register terkait, atau atur kolom rekap.'}
                  </p>
                </EmptyRow>
              ) : (
                paginatedRows.map((row, idx) => (
                  <tr key={idx}>
                    <td className="is-narrow muted">{startIndex + idx + 1}</td>
                    {columns.map((col) => {
                      const val = row[col.id];
                      const isEmpty = !val || val === '-';
                      return (
                        <td key={col.id}>
                          <button
                            type="button"
                            className="cell-link"
                            title={`Buka register ${store.getRegisterByCode(col.sourceRegisterId)?.code || col.sourceRegisterId}`}
                            onClick={() => onSelectRegister?.(col.sourceRegisterId)}
                          >
                            {isEmpty ? <span className="muted text-xs">Belum ada</span> : val}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <TableFooter
          sortOptions={[
            ['default', 'Urutan baris'],
            ['seq_asc', 'Nomor urut, awal dulu'],
            ['seq_desc', 'Nomor urut, akhir dulu'],
            ['date_desc', 'Tanggal terbaru'],
            ['date_asc', 'Tanggal terlama'],
          ]}
          sort={sortMode}
          onSort={(v) => setSortMode(v as typeof sortMode)}
          pageSize={pageSize}
          onPageSize={setPageSize}
          page={page}
          totalPages={totalPages}
          onPage={setCurrentPage}
          from={startIndex + 1}
          to={endIndex}
          total={totalRows}
        />
      </div>

      {/* Official Print & PDF Preview Modal */}
      <PrintPreviewModal
        isOpen={isPrintModalOpen}
        onClose={() => setIsPrintModalOpen(false)}
        title="DOKUMEN REKAPITULASI DINAMIS TERPADU"
        subtitle="Laporan Hasil Ekstraksi Penanganan Perkara Terintegrasi 37 Register"
        columns={columns.map((c) => ({ id: c.id, label: c.label }))}
        rows={printRows}
        filename={`Rekap_Dinamis_37_Register_${new Date().toISOString().slice(0, 10)}`}
        operatorName={currentUser?.name || 'Petugas Operator'}
      />
    </div>
  );
};
