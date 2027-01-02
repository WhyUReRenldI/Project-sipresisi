import React, { useState } from 'react';
import { store } from '../services/store';
import { RekapColumnConfig } from '../types';
import {
  AccessDenied,
  ConfirmDialog,
  Dialog,
  MoveButtons,
  Notice,
  PageHead,
  RegisterOptions,
  Switch,
} from './ui';

interface RekapSettingsModalProps {
  onClose?: () => void;
  /** Dipakai sebagai tab di halaman lain: judul halaman tidak diulang. */
  embedded?: boolean;
}

const loadConfigs = (): RekapColumnConfig[] =>
  [...store.getAllRekapConfigs()].sort((a, b) => a.displayOrder - b.displayOrder);

const renumber = (list: RekapColumnConfig[]) => list.map((c, i) => ({ ...c, displayOrder: i + 1 }));

export const RekapSettingsModal: React.FC<RekapSettingsModalProps> = ({ onClose, embedded = false }) => {
  const currentUser = store.getCurrentUser();
  const registers = store.getRegisters();

  const [configs, setConfigs] = useState<RekapColumnConfig[]>(loadConfigs);
  const [isDirty, setIsDirty] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [resetDefaultModalOpen, setResetDefaultModalOpen] = useState(false);

  const [addOpen, setAddOpen] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newRegId, setNewRegId] = useState('B1');
  const [newFieldKey, setNewFieldKey] = useState('no_lp');

  if (!currentUser || currentUser.role !== 'ADMIN') {
    return <AccessDenied>Minta administrator bila Anda perlu mengubah kolom rekap.</AccessDenied>;
  }

  const availableFields = store.getFieldsByRegisterId(newRegId);

  const change = (next: RekapColumnConfig[]) => {
    setConfigs(next);
    setIsDirty(true);
  };

  const flash = (message: string) => {
    setSuccessMsg(message);
    setTimeout(() => setSuccessMsg(null), 3000);
  };

  const handleRegisterChange = (regId: string) => {
    setNewRegId(regId);
    const fields = store.getFieldsByRegisterId(regId);
    if (fields.length > 0) setNewFieldKey(fields[0].fieldKey);
  };

  const handleAddColumn = () => {
    if (!newLabel.trim()) return;
    change([
      ...configs,
      {
        id: `rk_col_${Date.now()}`,
        label: newLabel.trim(),
        sourceRegisterId: newRegId,
        sourceFieldKey: newFieldKey,
        displayOrder: configs.length + 1,
        isActive: true,
      },
    ]);
    setNewLabel('');
    setAddOpen(false);
  };

  const move = (index: number, by: 1 | -1) => {
    const target = index + by;
    if (target < 0 || target >= configs.length) return;
    const next = [...configs];
    [next[index], next[target]] = [next[target], next[index]];
    change(renumber(next));
  };

  const confirmDelete = () => {
    if (!deleteId) return;
    const next = renumber(configs.filter((c) => c.id !== deleteId));
    setConfigs(next);
    store.saveRekapConfigs(next);
    setIsDirty(false);
    setDeleteId(null);
    flash('Kolom rekap dihapus.');
  };

  const handleSaveAll = () => {
    store.saveRekapConfigs(configs);
    setIsDirty(false);
    setSuccessMsg('Kolom rekap disimpan.');
    setTimeout(() => {
      setSuccessMsg(null);
      if (onClose) onClose();
    }, 1500);
  };

  const buttons = (
    <>
      <button type="button" className="btn" onClick={() => setResetDefaultModalOpen(true)}>
        Kembalikan ke bawaan
      </button>
      <button type="button" className="btn btn-primary" onClick={() => setAddOpen(true)}>
        Tambah kolom
      </button>
    </>
  );

  const deleting = configs.find((c) => c.id === deleteId);

  return (
    <div>
      {embedded ? (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <p className="muted max-w-[72ch]">Pilih kolom mana dari tiap register yang tampil di rekap.</p>
          <div className="flex flex-wrap gap-2.5">{buttons}</div>
        </div>
      ) : (
        <PageHead
          title="Kolom rekap"
          description="Pilih kolom mana dari tiap register yang tampil di rekap, dan urutannya."
        >
          {buttons}
        </PageHead>
      )}

      {successMsg && (
        <Notice type="ok" className="mt-4">
          {successMsg}
        </Notice>
      )}

      <div className="panel mt-5 !overflow-visible">
        <div className="table-wrap rounded-xl">
          <table className="data-table is-edit min-w-[820px]">
            <thead>
              <tr>
                <th>No</th>
                <th>Judul di rekap</th>
                <th>Register asal</th>
                <th>Kolom asal</th>
                <th>Tampil</th>
                <th>Urutan</th>
                <th>
                  <span className="sr-only">Tindakan</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {configs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="!py-12 text-center">
                    <p className="font-medium">Belum ada kolom rekap</p>
                    <p className="muted">Pilih "Tambah kolom" untuk memulai.</p>
                  </td>
                </tr>
              ) : (
                configs.map((col, idx) => {
                  const reg = store.getRegisterByCode(col.sourceRegisterId);
                  const field = store
                    .getFieldsByRegisterId(col.sourceRegisterId)
                    .find((f) => f.fieldKey === col.sourceFieldKey);
                  return (
                    <tr key={col.id}>
                      <td className="muted">{idx + 1}</td>
                      <td>
                        <input
                          className="input w-full min-w-[200px]"
                          aria-label={`Judul kolom ${idx + 1}`}
                          value={col.label}
                          onChange={(e) =>
                            change(configs.map((c) => (c.id === col.id ? { ...c, label: e.target.value } : c)))
                          }
                        />
                      </td>
                      <td>
                        <span className="chip" title={reg?.name}>
                          {reg?.code || col.sourceRegisterId}
                        </span>
                      </td>
                      <td>{field?.fieldLabel || col.sourceFieldKey}</td>
                      <td>
                        <Switch
                          checked={col.isActive}
                          label={`Tampilkan ${col.label}`}
                          onChange={() =>
                            change(configs.map((c) => (c.id === col.id ? { ...c, isActive: !c.isActive } : c)))
                          }
                        />
                      </td>
                      <td>
                        <MoveButtons
                          name={col.label}
                          index={idx}
                          count={configs.length}
                          onUp={() => move(idx, -1)}
                          onDown={() => move(idx, 1)}
                        />
                      </td>
                      <td className="text-right">
                        <button type="button" className="btn-link is-danger" onClick={() => setDeleteId(col.id)}>
                          Hapus
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        {isDirty && (
          <div className="savebar rounded-b-xl">
            <span>Perubahan belum disimpan</span>
            <span className="flex flex-wrap gap-2.5">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setConfigs(loadConfigs());
                  setIsDirty(false);
                }}
              >
                Batalkan perubahan
              </button>
              <button type="button" className="btn btn-primary" onClick={handleSaveAll}>
                Simpan perubahan
              </button>
            </span>
          </div>
        )}
      </div>

      {addOpen && (
        <Dialog title="Tambah kolom rekap" onClose={() => setAddOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleAddColumn();
            }}
          >
            <label className="form-field mt-4">
              Judul di rekap
              <input
                className="input"
                required
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Contoh: Nomor LP"
              />
            </label>
            <label className="form-field mt-4">
              Register asal
              <select className="input" value={newRegId} onChange={(e) => handleRegisterChange(e.target.value)}>
                <RegisterOptions registers={registers} valueKey="id" />
              </select>
            </label>
            <label className="form-field mt-4">
              Kolom asal
              <select className="input" value={newFieldKey} onChange={(e) => setNewFieldKey(e.target.value)}>
                {availableFields.map((f) => (
                  <option key={f.id} value={f.fieldKey}>
                    {f.fieldLabel}
                  </option>
                ))}
              </select>
            </label>
            <div className="dialog-actions">
              <button type="button" className="btn" onClick={() => setAddOpen(false)}>
                Batal
              </button>
              <button type="submit" className="btn btn-primary">
                Tambah kolom
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {deleting && (
        <ConfirmDialog
          title="Hapus kolom rekap ini?"
          confirmLabel="Hapus kolom"
          onConfirm={confirmDelete}
          onClose={() => setDeleteId(null)}
        >
          <p>
            Kolom "{deleting.label}" tidak lagi tampil di rekap. Data di register asal tetap ada.
            {isDirty && ' Perubahan lain yang belum disimpan ikut tersimpan.'}
          </p>
        </ConfirmDialog>
      )}

      {resetDefaultModalOpen && (
        <ConfirmDialog
          title="Kembalikan kolom rekap ke bawaan?"
          confirmLabel="Kembalikan"
          onConfirm={() => {
            const res = store.resetRekapConfigsToDefault();
            setConfigs([...res].sort((a, b) => a.displayOrder - b.displayOrder));
            setIsDirty(false);
            setResetDefaultModalOpen(false);
            flash('Kolom rekap dikembalikan ke susunan bawaan.');
          }}
          onClose={() => setResetDefaultModalOpen(false)}
        >
          <p>Susunan, judul, dan kolom yang Anda tambahkan diganti dengan susunan bawaan.</p>
        </ConfirmDialog>
      )}
    </div>
  );
};
