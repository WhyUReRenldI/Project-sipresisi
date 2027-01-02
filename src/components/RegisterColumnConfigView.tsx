import React, { useState, useEffect, useRef } from 'react';
import { store, subscribeStore } from '../services/store';
import { RegisterField, FieldType, Register } from '../types';
import { RekapSettingsModal } from './RekapSettingsModal';
import {
  AccessDenied,
  ConfirmDialog,
  Dialog,
  EmptyRow,
  FieldHeader,
  MoveButtons,
  Notice,
  PageHead,
  Switch,
  Tabs,
  formatCount,
  shortRegisterName,
} from './ui';

type ConfigTab = 'MANAGE_REGISTERS' | 'REGISTER_COLUMNS' | 'REKAP_COLUMNS';
type RegisterCategory = 'B1-B19' | 'Register Tambahan';

const TABS: Array<[ConfigTab, string]> = [
  ['MANAGE_REGISTERS', 'Daftar register'],
  ['REGISTER_COLUMNS', 'Kolom register'],
  ['REKAP_COLUMNS', 'Kolom rekap'],
];

const FIELD_TYPES: Array<[FieldType, string]> = [
  ['text', 'Teks singkat'],
  ['textarea', 'Teks panjang'],
  ['date', 'Tanggal'],
  ['datetime', 'Tanggal dan waktu'],
  ['number', 'Angka'],
  ['select', 'Pilihan'],
  ['boolean', 'Ya atau tidak'],
];

const renumber = (list: RegisterField[]) => list.map((f, i) => ({ ...f, displayOrder: i + 1 }));

export const RegisterColumnConfigView: React.FC = () => {
  const currentUser = store.getCurrentUser();
  const registers = store.getRegisters();

  const [activeTab, setActiveTab] = useState<ConfigTab>('MANAGE_REGISTERS');

  // Selected Register Code (default to B1 or first register)
  const [selectedRegCode, setSelectedRegCode] = useState<string>('B1');
  const [searchRegQuery, setSearchRegQuery] = useState<string>('');

  // Loaded fields for selected register
  const [fields, setFields] = useState<RegisterField[]>([]);
  const [hasChanges, setHasChanges] = useState<boolean>(false);
  const [savedSuccessMsg, setSavedSuccessMsg] = useState<string | null>(null);

  // Form state for adding/inserting new column
  const [newLabel, setNewLabel] = useState<string>('');
  const [newGroupHeader, setNewGroupHeader] = useState<string>('');
  const [newFieldKey, setNewFieldKey] = useState<string>('');
  const [newFieldType, setNewFieldType] = useState<FieldType>('text');
  const [insertIndex, setInsertIndex] = useState<number>(-1); // -1 = end, 0 = start, >0 = after index X
  const [newIsRequired, setNewIsRequired] = useState<boolean>(false);
  const [newIsSearchable, setNewIsSearchable] = useState<boolean>(true);
  const [newIsRekapSource, setNewIsRekapSource] = useState<boolean>(true);

  const [addColumnOpen, setAddColumnOpen] = useState<boolean>(false);
  const [savePresetLoading, setSavePresetLoading] = useState(false);

  // Custom Confirmation Dialog States (Replacing browser confirm/alert)
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<{ id: string; label: string } | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState<boolean>(false);
  const [formErrorMsg, setFormErrorMsg] = useState<string | null>(null);

  // State for Add Register Modal
  const [isAddRegModalOpen, setIsAddRegModalOpen] = useState<boolean>(false);
  const [newRegCode, setNewRegCode] = useState<string>('');
  const [newRegName, setNewRegName] = useState<string>('');
  const [newRegCategory, setNewRegCategory] = useState<RegisterCategory>('Register Tambahan');
  const [newRegDesc, setNewRegDesc] = useState<string>('');

  // State for Edit Register Modal
  const [isEditRegModalOpen, setIsEditRegModalOpen] = useState<boolean>(false);
  const [editingRegCode, setEditingRegCode] = useState<string>('');
  const [editRegName, setEditRegName] = useState<string>('');
  const [editRegCategory, setEditRegCategory] = useState<RegisterCategory>('Register Tambahan');
  const [editRegDesc, setEditRegDesc] = useState<string>('');

  // State for Delete Register Confirmation
  const [deleteRegConfirmCode, setDeleteRegConfirmCode] = useState<string | null>(null);

  const handleOpenAddRegister = () => {
    // Calculate auto-suggested code e.g. R38
    const rCodes = registers
      .map((r) => r.code)
      .filter((c) => /^R\d+$/i.test(c))
      .map((c) => parseInt(c.replace(/^R/i, ''), 10))
      .filter((num) => !isNaN(num));

    const maxR = rCodes.length > 0 ? Math.max(...rCodes) : 37;
    setNewRegCode(`R${maxR + 1}`);
    setNewRegName('');
    setNewRegCategory('Register Tambahan');
    setNewRegDesc('');
    setFormErrorMsg(null);
    setIsAddRegModalOpen(true);
  };

  const handleSaveNewRegister = () => {
    if (!newRegName.trim() || !newRegCode.trim()) return;
    setFormErrorMsg(null);
    const res = store.addRegister({
      code: newRegCode.trim().toUpperCase(),
      name: newRegName.trim(),
      category: newRegCategory,
      description: newRegDesc.trim() || undefined,
    });

    if (!res.success) {
      setFormErrorMsg(res.message || 'Gagal menambahkan register baru.');
      return;
    }

    setIsAddRegModalOpen(false);
    if (res.register) {
      setSelectedRegCode(res.register.code);
      setActiveTab('REGISTER_COLUMNS');
      setSavedSuccessMsg(`Register ${res.register.code} ditambahkan dengan kolom awal bawaan.`);
      setTimeout(() => setSavedSuccessMsg(null), 6000);
    }
  };

  const handleOpenEditRegister = (reg: Register) => {
    setEditingRegCode(reg.code);
    setEditRegName(reg.name);
    setEditRegCategory(reg.category);
    setEditRegDesc(reg.description || '');
    setIsEditRegModalOpen(true);
  };

  const handleSaveEditRegister = () => {
    if (!editingRegCode || !editRegName.trim()) return;
    store.updateRegister(editingRegCode, {
      name: editRegName.trim(),
      category: editRegCategory,
      description: editRegDesc.trim() || undefined,
    });

    setIsEditRegModalOpen(false);
    setSavedSuccessMsg(`Register ${editingRegCode} diperbarui.`);
    setTimeout(() => setSavedSuccessMsg(null), 5000);
  };

  const handleDeleteRegister = (code: string) => {
    store.deleteRegister(code);
    setDeleteRegConfirmCode(null);
    if (selectedRegCode === code) {
      setSelectedRegCode('B1');
    }
    setSavedSuccessMsg(`Register ${code} dihapus.`);
    setTimeout(() => setSavedSuccessMsg(null), 5000);
  };

  const hasChangesRef = useRef(hasChanges);
  hasChangesRef.current = hasChanges;

  // Load fields whenever selectedRegCode changes or store updates
  useEffect(() => {
    const loadFields = () => {
      const loaded = store.getFieldsByRegisterId(selectedRegCode);
      setFields([...loaded].sort((a, b) => a.displayOrder - b.displayOrder));
    };

    loadFields();
    setHasChanges(false);

    const unsub = subscribeStore(() => {
      if (!hasChangesRef.current) {
        loadFields();
      }
    });
    return unsub;
  }, [selectedRegCode]);

  // Access Control check
  if (!currentUser || currentUser.role !== 'ADMIN') {
    return (
      <AccessDenied>Minta administrator bila Anda perlu mengubah kolom register.</AccessDenied>
    );
  }

  const currentRegister = registers.find(
    (r) => r.code === selectedRegCode || r.id === selectedRegCode
  );

  const bRegisters = registers.filter((r) => r.category === 'B1-B19');
  const rRegisters = registers.filter((r) => r.category === 'Register Tambahan');

  const filteredRegisters = registers.filter((r) => {
    if (!searchRegQuery.trim()) return true;
    const q = searchRegQuery.toLowerCase();
    return (
      r.code.toLowerCase().includes(q) ||
      r.name.toLowerCase().includes(q)
    );
  });

  // Auto-generate fieldKey when newLabel changes (if user hasn't typed custom fieldKey)
  const handleLabelChangeForNew = (val: string) => {
    setNewLabel(val);
    const slug = val
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '');
    setNewFieldKey(slug || `kolom_${Date.now()}`);
  };

  // Insert column logic
  const handleInsertColumn = (targetIdx: number) => {
    setFormErrorMsg(null);
    if (!newLabel.trim()) {
      setFormErrorMsg('Isi judul kolom dulu.');
      return;
    }

    const key = newFieldKey.trim() || `field_${Date.now()}`;

    // Check if key already exists
    if (fields.some((f) => f.fieldKey === key)) {
      setFormErrorMsg(`Nama teknis "${key}" sudah dipakai di register ini. Gunakan nama lain.`);
      return;
    }

    const newCol: RegisterField = {
      id: `f_${selectedRegCode}_${Date.now()}`,
      registerId: selectedRegCode,
      fieldKey: key,
      fieldLabel: newLabel.trim().toUpperCase(),
      groupHeader: newGroupHeader.trim() ? newGroupHeader.trim().toUpperCase() : undefined,
      fieldType: newFieldType,
      displayOrder: 0,
      isRequired: newIsRequired,
      isSearchable: newIsSearchable,
      isRekapSource: newIsRekapSource,
      isActive: true,
    };

    const updated = [...fields];
    let insertAt = targetIdx;

    if (insertAt < 0 || insertAt >= updated.length) {
      // Append at the end
      updated.push(newCol);
    } else {
      // Insert at specific index
      updated.splice(insertAt, 0, newCol);
    }

    const next = renumber(updated);
    setFields(next);
    store.saveFieldsForRegister(selectedRegCode, next);
    setHasChanges(false);
    setSavedSuccessMsg(`Kolom "${newCol.fieldLabel}" ditambahkan ke ${selectedRegCode}.`);
    setTimeout(() => setSavedSuccessMsg(null), 4000);

    // Reset form
    setNewLabel('');
    setNewGroupHeader('');
    setNewFieldKey('');
    setNewFieldType('text');
    setInsertIndex(-1);
    setNewIsRequired(false);
    setNewIsSearchable(true);
    setNewIsRekapSource(true);
    setAddColumnOpen(false);
  };

  const openAddColumn = (position: number) => {
    setInsertIndex(position);
    setFormErrorMsg(null);
    setAddColumnOpen(true);
  };

  const moveColumn = (index: number, by: 1 | -1) => {
    const target = index + by;
    if (target < 0 || target >= fields.length) return;
    const updated = [...fields];
    [updated[index], updated[target]] = [updated[target], updated[index]];
    setFields(renumber(updated));
    setHasChanges(true);
  };

  // Update specific field property
  const handleUpdateFieldProp = (id: string, key: keyof RegisterField, val: any) => {
    const updated = fields.map((f) => {
      if (f.id === id) {
        return { ...f, [key]: val };
      }
      return f;
    });
    setFields(updated);
    setHasChanges(true);
  };

  // Request deletion (opens custom modal dialog)
  const handleDeleteColumn = (id: string, label: string) => {
    setDeleteConfirmTarget({ id, label });
  };

  // Execute deletion when confirmed in custom modal
  const confirmDeleteColumn = () => {
    if (!deleteConfirmTarget) return;
    const { id, label } = deleteConfirmTarget;
    const updated = renumber(fields.filter((f) => f.id !== id));
    setFields(updated);
    store.saveFieldsForRegister(selectedRegCode, updated);
    setHasChanges(false);
    setDeleteConfirmTarget(null);
    setSavedSuccessMsg(`Kolom "${label}" dihapus dari ${selectedRegCode}.`);
    setTimeout(() => setSavedSuccessMsg(null), 4000);
  };

  // Save all fields to store
  const handleSaveFields = () => {
    store.saveFieldsForRegister(selectedRegCode, fields);
    setHasChanges(false);
    setSavedSuccessMsg(`Kolom ${selectedRegCode} disimpan.`);
    setTimeout(() => setSavedSuccessMsg(null), 4000);
  };

  const handleSavePresetToSourceCode = async () => {
    setSavePresetLoading(true);
    store.saveFieldsForRegister(selectedRegCode, fields);
    setHasChanges(false);

    const res = await store.pushAllToSupabase();
    setSavePresetLoading(false);
    if (res.success) {
      setSavedSuccessMsg(res.message);
      setTimeout(() => setSavedSuccessMsg(null), 7000);
    } else {
      setFormErrorMsg(res.message);
    }
  };

  // Reset to default confirmed
  const confirmResetDefault = () => {
    const res = store.resetFieldsToDefault(selectedRegCode);
    setFields(res);
    setHasChanges(false);
    setResetConfirmOpen(false);
    setSavedSuccessMsg(`Kolom ${selectedRegCode} dikembalikan ke bawaan.`);
    setTimeout(() => setSavedSuccessMsg(null), 4000);
  };

  const registerButton = (reg: Register) => (
    <button
      key={reg.id}
      type="button"
      aria-pressed={selectedRegCode === reg.code}
      title={reg.name}
      onClick={() => setSelectedRegCode(reg.code)}
    >
      <span className="w-8 shrink-0 font-medium">{reg.code}</span>
      <span className="truncate">{shortRegisterName(reg.name)}</span>
    </button>
  );

  const pickerMain = bRegisters.filter((r) => filteredRegisters.includes(r));
  const pickerExtra = rRegisters.filter((r) => filteredRegisters.includes(r));
  const registerToDelete = registers.find((r) => r.code === deleteRegConfirmCode);

  return (
    <div>
      <PageHead
        title="Kolom register"
        description="Tambah register, ubah judul, dan atur kolom tiap register."
      >
        {activeTab === 'MANAGE_REGISTERS' && (
          <button type="button" className="btn btn-primary" onClick={handleOpenAddRegister}>
            Tambah register
          </button>
        )}
        {activeTab === 'REGISTER_COLUMNS' && (
          <>
            <button type="button" className="btn" onClick={() => setResetConfirmOpen(true)}>
              Kembalikan ke bawaan
            </button>
            <button type="button" className="btn btn-primary" onClick={() => openAddColumn(-1)}>
              Tambah kolom
            </button>
          </>
        )}
      </PageHead>

      <Tabs<ConfigTab> tabs={TABS} value={activeTab} onChange={setActiveTab} />

      {savedSuccessMsg && (
        <Notice type="ok" className="mt-4">
          {savedSuccessMsg}
        </Notice>
      )}
      {formErrorMsg && !isAddRegModalOpen && !addColumnOpen && (
        <Notice type="error" className="mt-4">
          {formErrorMsg}
        </Notice>
      )}

      {activeTab === 'MANAGE_REGISTERS' && (
        <div className="panel mt-5">
          <div className="panel-tools">
            <input
              type="search"
              className="input w-64"
              value={searchRegQuery}
              onChange={(e) => setSearchRegQuery(e.target.value)}
              placeholder="Cari kode atau nama"
              aria-label="Cari register"
            />
            <span className="muted text-[13px]">{filteredRegisters.length} register</span>
          </div>
          <div className="table-wrap">
            <table className="data-table is-edit min-w-[820px]">
              <thead>
                <tr>
                  <th>Kode</th>
                  <th>Nama</th>
                  <th>Kategori</th>
                  <th className="!text-right">Kolom</th>
                  <th className="!text-right">Data</th>
                  <th>
                    <span className="sr-only">Tindakan</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredRegisters.length === 0 ? (
                  <EmptyRow colSpan={6}>
                    <p className="muted">Tidak ada register yang cocok.</p>
                  </EmptyRow>
                ) : (
                  filteredRegisters.map((reg) => (
                    <tr key={reg.id}>
                      <td>
                        <span className="chip">{reg.code}</span>
                      </td>
                      <td>
                        <span className="font-medium">{reg.name}</span>
                        {reg.description && <div className="muted text-xs">{reg.description}</div>}
                      </td>
                      <td>{reg.category === 'B1-B19' ? 'Utama' : 'Tambahan'}</td>
                      <td className="text-right">{store.getFieldsByRegisterId(reg.id).length}</td>
                      <td className="text-right">{formatCount(store.getRegisterRecordCount(reg.id))}</td>
                      <td className="whitespace-nowrap text-right">
                        <button
                          type="button"
                          className="btn-link"
                          onClick={() => {
                            setSelectedRegCode(reg.code);
                            setActiveTab('REGISTER_COLUMNS');
                          }}
                        >
                          Atur kolom
                        </button>
                        <button type="button" className="btn-link" onClick={() => handleOpenEditRegister(reg)}>
                          Ubah
                        </button>
                        <button
                          type="button"
                          className="btn-link is-danger"
                          onClick={() => setDeleteRegConfirmCode(reg.code)}
                        >
                          Hapus
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'REKAP_COLUMNS' && <RekapSettingsModal embedded />}

      {activeTab === 'REGISTER_COLUMNS' && (
        <div className="config-grid mt-5">
          <div className="panel">
            <div className="border-b border-line p-3">
              <input
                type="search"
                className="input w-full"
                value={searchRegQuery}
                onChange={(e) => setSearchRegQuery(e.target.value)}
                placeholder="Cari kode atau nama"
                aria-label="Cari register"
              />
            </div>
            <div className="picker">
              {pickerMain.length > 0 && <p>Register utama</p>}
              {pickerMain.map(registerButton)}
              {pickerExtra.length > 0 && <p>Register tambahan</p>}
              {pickerExtra.map(registerButton)}
              {filteredRegisters.length === 0 && <p>Tidak ada register yang cocok.</p>}
            </div>
          </div>

          <div className="min-w-0 space-y-5">
            <section className="panel">
              <div className="panel-head">
                <h2 className="section-title">
                  {selectedRegCode} {currentRegister && shortRegisterName(currentRegister.name)}
                </h2>
                <button
                  type="button"
                  className="btn-link"
                  onClick={handleSavePresetToSourceCode}
                  disabled={savePresetLoading}
                >
                  {savePresetLoading ? 'Memuat…' : 'Muat ulang data'}
                </button>
              </div>
              <p className="muted px-5 pt-3 text-[13px]">Tampilan judul tabel</p>
              <div className="table-wrap px-5 pb-5 pt-2">
                <table className="data-table is-wide border border-line">
                  <FieldHeader fields={fields.filter((f) => f.isActive)} />
                </table>
              </div>
            </section>

            <section className="panel !overflow-visible">
              <div className="table-wrap rounded-xl">
                <table className="data-table is-edit min-w-[860px]">
                  <thead>
                    <tr>
                      <th>No</th>
                      <th>Judul kolom</th>
                      <th>Grup</th>
                      <th>Jenis isian</th>
                      <th>Aktif</th>
                      <th>Urutan</th>
                      <th>
                        <span className="sr-only">Tindakan</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {fields.length === 0 ? (
                      <EmptyRow colSpan={7}>
                        <p className="font-medium">Register ini belum punya kolom</p>
                        <p className="muted">Pilih "Tambah kolom" untuk memulai.</p>
                      </EmptyRow>
                    ) : (
                      fields.map((col, idx) => (
                        <tr key={col.id}>
                          <td className="muted">{idx + 1}</td>
                          <td>
                            <input
                              className="input w-full min-w-[190px]"
                              aria-label={`Judul kolom ${idx + 1}`}
                              value={col.fieldLabel}
                              onChange={(e) =>
                                handleUpdateFieldProp(col.id, 'fieldLabel', e.target.value.toUpperCase())
                              }
                            />
                            <div className="muted mt-1 text-xs">{col.fieldKey}</div>
                          </td>
                          <td className="!align-top">
                            <input
                              className="input w-full min-w-[120px]"
                              aria-label={`Grup kolom ${idx + 1}`}
                              value={col.groupHeader || ''}
                              placeholder="Tanpa grup"
                              onChange={(e) =>
                                handleUpdateFieldProp(
                                  col.id,
                                  'groupHeader',
                                  e.target.value ? e.target.value.toUpperCase() : undefined
                                )
                              }
                            />
                          </td>
                          <td className="!align-top">
                            <select
                              className="input"
                              aria-label={`Jenis isian kolom ${idx + 1}`}
                              value={col.fieldType}
                              onChange={(e) =>
                                handleUpdateFieldProp(col.id, 'fieldType', e.target.value as FieldType)
                              }
                            >
                              {FIELD_TYPES.map(([value, label]) => (
                                <option key={value} value={value}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <Switch
                              checked={col.isActive}
                              label={`Aktifkan kolom ${col.fieldLabel}`}
                              onChange={() => handleUpdateFieldProp(col.id, 'isActive', !col.isActive)}
                            />
                          </td>
                          <td>
                            <MoveButtons
                              name={col.fieldLabel}
                              index={idx}
                              count={fields.length}
                              onUp={() => moveColumn(idx, -1)}
                              onDown={() => moveColumn(idx, 1)}
                            />
                          </td>
                          <td className="whitespace-nowrap text-right">
                            <button
                              type="button"
                              className="btn-link"
                              title="Tambah kolom baru setelah kolom ini"
                              onClick={() => openAddColumn(idx + 1)}
                            >
                              Sisipkan
                            </button>
                            <button
                              type="button"
                              className="btn-link is-danger"
                              onClick={() => handleDeleteColumn(col.id, col.fieldLabel)}
                            >
                              Hapus
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              {hasChanges && (
                <div className="savebar rounded-b-xl">
                  <span>Perubahan belum disimpan</span>
                  <button type="button" className="btn btn-primary" onClick={handleSaveFields}>
                    Simpan perubahan
                  </button>
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {addColumnOpen && (
        <Dialog title={`Tambah kolom di ${selectedRegCode}`} onClose={() => setAddColumnOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleInsertColumn(insertIndex);
            }}
          >
            {formErrorMsg && (
              <Notice type="error" className="mt-4">
                {formErrorMsg}
              </Notice>
            )}
            <label className="form-field mt-4">
              Judul kolom
              <input
                className="input"
                required
                value={newLabel}
                onChange={(e) => handleLabelChangeForNew(e.target.value)}
                placeholder="Contoh: Tanggal penangguhan"
              />
            </label>
            <label className="form-field mt-4">
              Grup <span className="muted font-normal">boleh kosong</span>
              <input
                className="input"
                value={newGroupHeader}
                onChange={(e) => setNewGroupHeader(e.target.value)}
                placeholder="Contoh: Penahanan"
              />
            </label>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="form-field">
                Jenis isian
                <select
                  className="input"
                  value={newFieldType}
                  onChange={(e) => setNewFieldType(e.target.value as FieldType)}
                >
                  {FIELD_TYPES.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="form-field">
                Letak
                <select
                  className="input"
                  value={insertIndex >= fields.length ? -1 : insertIndex}
                  onChange={(e) => setInsertIndex(Number(e.target.value))}
                >
                  <option value={-1}>Paling akhir</option>
                  <option value={0}>Paling awal</option>
                  {fields.slice(0, -1).map((f, idx) => (
                    <option key={f.id} value={idx + 1}>
                      Setelah {f.fieldLabel}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="form-field mt-4">
              Nama teknis
              <input className="input" value={newFieldKey} onChange={(e) => setNewFieldKey(e.target.value)} />
            </label>
            <p className="form-hint">Terisi otomatis dari judul. Harus berbeda dari kolom lain.</p>
            <div className="mt-4 space-y-2">
              {(
                [
                  ['Wajib diisi', newIsRequired, setNewIsRequired],
                  ['Bisa dicari', newIsSearchable, setNewIsSearchable],
                  ['Bisa dipakai di rekap', newIsRekapSource, setNewIsRekapSource],
                ] as Array<[string, boolean, (v: boolean) => void]>
              ).map(([label, checked, set]) => (
                <label key={label} className="check">
                  <input type="checkbox" checked={checked} onChange={(e) => set(e.target.checked)} />
                  {label}
                </label>
              ))}
            </div>
            {hasChanges && (
              <p className="muted mt-4 text-[13px]">Perubahan kolom yang belum disimpan ikut tersimpan.</p>
            )}
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setAddColumnOpen(false)}>
                Batal
              </button>
              <button type="submit" className="btn btn-primary">
                Tambah kolom
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {deleteConfirmTarget && (
        <ConfirmDialog
          title="Hapus kolom ini?"
          confirmLabel="Hapus kolom"
          onConfirm={confirmDeleteColumn}
          onClose={() => setDeleteConfirmTarget(null)}
        >
          <p>
            Kolom "{deleteConfirmTarget.label}" dihapus dari {selectedRegCode} dan tidak tampil lagi di tabel maupun
            form.
            {hasChanges && ' Perubahan lain yang belum disimpan ikut tersimpan.'}
          </p>
        </ConfirmDialog>
      )}

      {resetConfirmOpen && (
        <ConfirmDialog
          title={`Kembalikan kolom ${selectedRegCode} ke bawaan?`}
          confirmLabel="Kembalikan"
          onConfirm={confirmResetDefault}
          onClose={() => setResetConfirmOpen(false)}
        >
          <p>Susunan, judul, dan kolom yang Anda tambahkan di register ini diganti dengan susunan bawaan.</p>
        </ConfirmDialog>
      )}

      {registerToDelete && (
        <ConfirmDialog
          title={`Hapus register ${registerToDelete.code}?`}
          confirmLabel="Hapus register"
          onConfirm={() => handleDeleteRegister(registerToDelete.code)}
          onClose={() => setDeleteRegConfirmCode(null)}
        >
          <p>
            {registerToDelete.name} dihapus beserta susunan kolomnya. Register ini berisi{' '}
            {formatCount(store.getRegisterRecordCount(registerToDelete.id))} data.
          </p>
        </ConfirmDialog>
      )}

      {isAddRegModalOpen && (
        <Dialog title="Tambah register" onClose={() => setIsAddRegModalOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSaveNewRegister();
            }}
          >
            {formErrorMsg && (
              <Notice type="error" className="mt-4">
                {formErrorMsg}
              </Notice>
            )}
            <label className="form-field mt-4">
              Kode
              <input className="input" required value={newRegCode} onChange={(e) => setNewRegCode(e.target.value)} />
            </label>
            <RegisterFields
              name={newRegName}
              onName={setNewRegName}
              category={newRegCategory}
              onCategory={setNewRegCategory}
              description={newRegDesc}
              onDescription={setNewRegDesc}
            />
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setIsAddRegModalOpen(false)}>
                Batal
              </button>
              <button type="submit" className="btn btn-primary">
                Tambah register
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {isEditRegModalOpen && (
        <Dialog title={`Ubah register ${editingRegCode}`} onClose={() => setIsEditRegModalOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSaveEditRegister();
            }}
          >
            <RegisterFields
              name={editRegName}
              onName={setEditRegName}
              category={editRegCategory}
              onCategory={setEditRegCategory}
              description={editRegDesc}
              onDescription={setEditRegDesc}
            />
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setIsEditRegModalOpen(false)}>
                Batal
              </button>
              <button type="submit" className="btn btn-primary" disabled={!editRegName.trim()}>
                Simpan perubahan
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
};

const RegisterFields: React.FC<{
  name: string;
  onName: (v: string) => void;
  category: RegisterCategory;
  onCategory: (v: RegisterCategory) => void;
  description: string;
  onDescription: (v: string) => void;
}> = ({ name, onName, category, onCategory, description, onDescription }) => (
  <>
    <label className="form-field mt-4">
      Nama register
      <input
        className="input"
        required
        value={name}
        onChange={(e) => onName(e.target.value)}
        placeholder="Contoh: Buku Register Barang Temuan"
      />
    </label>
    <label className="form-field mt-4">
      Kategori
      <select className="input" value={category} onChange={(e) => onCategory(e.target.value as RegisterCategory)}>
        <option value="B1-B19">Register utama</option>
        <option value="Register Tambahan">Register tambahan</option>
      </select>
    </label>
    <label className="form-field mt-4">
      Keterangan <span className="muted font-normal">boleh kosong</span>
      <textarea
        rows={2}
        className="input"
        value={description}
        onChange={(e) => onDescription(e.target.value)}
      />
    </label>
  </>
);
