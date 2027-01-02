import React, { useState, useEffect } from 'react';
import { Pencil } from 'lucide-react';
import { store, subscribeStore } from '../services/store';
import { RecordItem } from '../types';
import { formatSequenceNumber } from '../utils/sequence';
import { extractFieldValueFromRow } from '../utils/fieldMatcher';
import { isCheckedValue } from '../utils/fieldValue';
import { RecordModal } from './RecordModal';
import { PrintPreviewModal } from './PrintPreviewModal';
import {
  ConfirmDialog,
  DateRangeFilter,
  Dialog,
  EmptyRow,
  FieldHeader,
  Spinner,
  TableFooter,
  formatCount,
} from './ui';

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
      <div className="panel p-6 text-center">
        <h1 className="section-title">Register {registerCode} tidak ditemukan</h1>
        <p className="muted">Pilih register lain dari menu.</p>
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

  const isAdmin = currentUser?.role === 'ADMIN';
  // Register yang punya nomor urut sendiri tidak perlu kolom nomor kedua.
  const showRowNumber = !fields.some((f) => f.fieldKey === 'no_urut');
  const hasFilter = !!(debouncedSearch || startDate || endDate);

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <span className="chip grid h-[46px] min-w-[46px] shrink-0 place-items-center !rounded-[10px] !text-[17px]">
            {register.code}
          </span>
          <div>
            <h1 className="page-title">
              {register.name}
              {isAdmin && (
                <button
                  type="button"
                  onClick={handleOpenEditTitle}
                  className="muted ml-1.5 inline-grid h-8 w-8 place-items-center rounded-lg align-middle hover:bg-tint hover:text-brand-dark"
                  title="Ubah nama register"
                  aria-label="Ubah nama register"
                >
                  <Pencil className="h-4 w-4" />
                </button>
              )}
            </h1>
            <p className="muted mt-0.5">{formatCount(totalRows)} data</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          {isAdmin && (
            <button type="button" className="btn" onClick={() => setIsAddFieldOpen(true)}>
              Tambah kolom
            </button>
          )}
          <button type="button" className="btn" onClick={() => setIsPrintModalOpen(true)}>
            Cetak atau ekspor
          </button>
          <button type="button" className="btn btn-primary" onClick={handleCreateNew}>
            Tambah data
          </button>
        </div>
      </div>

      <div className="panel mt-5">
        <div className="panel-tools">
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="search"
              className="input w-64"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Cari di register ini"
              aria-label="Cari di register ini"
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
          {isLoadingRows && paginatedRecords.length > 0 && <Spinner />}
        </div>

        <div className="table-wrap">
          <table className="data-table is-wide">
            <FieldHeader fields={fields} before={showRowNumber ? 'No' : undefined} after={['Diinput oleh', '']} />
            <tbody>
              {paginatedRecords.length === 0 ? (
                <EmptyRow colSpan={fields.length + (showRowNumber ? 3 : 2)}>
                  {isLoadingRows ? (
                    <span className="inline-flex items-center gap-2.5">
                      <Spinner /> Memuat data…
                    </span>
                  ) : hasFilter ? (
                    <>
                      <p className="font-medium">Tidak ada data yang cocok</p>
                      <p className="muted">Ubah kata kunci atau filter tanggal.</p>
                    </>
                  ) : (
                    <>
                      <p className="font-medium">Belum ada data di register ini</p>
                      <p className="muted">Pilih "Tambah data" untuk mengisi baris pertama.</p>
                    </>
                  )}
                </EmptyRow>
              ) : (
                paginatedRecords.map((rec, idx) => (
                  <tr key={rec.id}>
                    {showRowNumber && <td className="is-narrow muted">{startIndex + idx + 1}</td>}
                    {fields.map((f) => {
                      let val = rec.values[f.fieldKey];
                      if (!val || String(val).trim() === '') {
                        val = extractFieldValueFromRow(rec.values, f, fields);
                      }
                      if (f.fieldKey === 'no_urut' && val !== undefined && val !== null && String(val).trim() !== '') {
                        val = formatSequenceNumber(val);
                      }
                      return (
                        <td key={f.id} className={f.fieldKey === 'no_urut' ? 'is-narrow muted' : ''}>
                          {f.fieldType === 'boolean' ? (
                            isCheckedValue(val) ? 'Sudah' : <span className="muted">Belum</span>
                          ) : val !== undefined && val !== null && String(val).trim() !== '' ? (
                            String(val)
                          ) : (
                            <span className="muted text-xs">Belum diisi</span>
                          )}
                        </td>
                      );
                    })}
                    <td className="whitespace-nowrap">
                      {rec.createdBy}
                      <div className="muted text-xs">
                        {rec.createdAt
                          ? new Date(rec.createdAt).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })
                          : '-'}
                      </div>
                      {rec.updatedBy && (
                        <div className="muted text-xs">
                          Diubah {rec.updatedBy}
                          {rec.updatedAt
                            ? `, ${new Date(rec.updatedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}`
                            : ''}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap !py-2">
                      <button type="button" className="btn-link" onClick={() => handleEdit(rec)}>
                        Ubah
                      </button>
                      {isAdmin && (
                        <button type="button" className="btn-link is-danger" onClick={() => handleDelete(rec.id)}>
                          Hapus
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <TableFooter
          sortOptions={[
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

      {isAddFieldOpen && (
        <Dialog title={`Tambah kolom di ${register.code}`} onClose={() => setIsAddFieldOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAddNewCustomField();
            }}
          >
            <label className="form-field mt-4">
              Nama kolom
              <input
                className="input"
                required
                value={newFieldLabel}
                onChange={(e) => setNewFieldLabel(e.target.value)}
                placeholder="Contoh: Catatan penyidik"
              />
            </label>
            <label className="form-field mt-4">
              Jenis isian
              <select
                className="input"
                value={newFieldType}
                onChange={(e) => setNewFieldType(e.target.value as typeof newFieldType)}
              >
                <option value="text">Teks singkat</option>
                <option value="textarea">Teks panjang</option>
                <option value="number">Angka</option>
                <option value="date">Tanggal</option>
                <option value="boolean">Ya atau tidak</option>
              </select>
            </label>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setIsAddFieldOpen(false)}>
                Batal
              </button>
              <button type="submit" className="btn btn-primary">
                Tambah kolom
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {deleteConfirmRecordId && (
        <ConfirmDialog
          title="Hapus data ini?"
          confirmLabel="Hapus data"
          onClose={() => setDeleteConfirmRecordId(null)}
          onConfirm={() => {
            const target = pageRows.find((r) => r.id === deleteConfirmRecordId);
            const ok = store.deleteRecord(deleteConfirmRecordId, target);
            if (ok) {
              setDeleteConfirmRecordId(null);
            } else {
              alert('Gagal menghapus data. Pastikan Anda masuk sebagai administrator.');
            }
          }}
        >
          <p>
            Baris ini dihapus dari {register.code} ({register.name}) dan tidak tampil lagi di register maupun rekap.
          </p>
        </ConfirmDialog>
      )}

      {isEditTitleModalOpen && (
        <Dialog title={`Ubah register ${register.code}`} onClose={() => setIsEditTitleModalOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSaveTitle();
            }}
          >
            <label className="form-field mt-4">
              Nama register
              <input className="input" required value={editTitleVal} onChange={(e) => setEditTitleVal(e.target.value)} />
            </label>
            <label className="form-field mt-4">
              Kategori
              <select
                className="input"
                value={editCategoryVal}
                onChange={(e) => setEditCategoryVal(e.target.value as typeof editCategoryVal)}
              >
                <option value="B1-B19">Register utama</option>
                <option value="Register Tambahan">Register tambahan</option>
              </select>
            </label>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setIsEditTitleModalOpen(false)}>
                Batal
              </button>
              <button type="submit" className="btn btn-primary" disabled={!editTitleVal.trim()}>
                Simpan perubahan
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
};
