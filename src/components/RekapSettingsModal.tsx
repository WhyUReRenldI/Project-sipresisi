import React, { useState } from 'react';
import {
  SlidersHorizontal,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Save,
  X,
  CheckCircle,
  HelpCircle,
  RotateCcw,
} from 'lucide-react';
import { store } from '../services/store';
import { RekapColumnConfig } from '../types';

interface RekapSettingsModalProps {
  onClose?: () => void;
  isModal?: boolean;
}

export const RekapSettingsModal: React.FC<RekapSettingsModalProps> = ({
  onClose,
  isModal = false,
}) => {
  const currentUser = store.getCurrentUser();

  const registers = store.getRegisters();
  const [configs, setConfigs] = useState<RekapColumnConfig[]>(() =>
    store.getAllRekapConfigs().sort((a, b) => a.displayOrder - b.displayOrder)
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [resetDefaultModalOpen, setResetDefaultModalOpen] = useState(false);

  // New column state
  const [newLabel, setNewLabel] = useState('');
  const [newRegId, setNewRegId] = useState('B1');
  const [newFieldKey, setNewFieldKey] = useState('no_lp');

  if (!currentUser || currentUser.role !== 'ADMIN') {
    return (
      <div className="p-8 text-center bg-white rounded-xl border border-red-200 text-red-600 font-bold max-w-lg mx-auto my-12 shadow-xs">
        🚫 Akses Ditolak: Fitur Konfigurasi Kolom Rekap Dinamis hanya dapat diakses oleh akun ADMIN.
      </div>
    );
  }

  // Fields for selected register
  const availableFields = store.getFieldsByRegisterId(newRegId);

  const handleRegisterChange = (regId: string) => {
    setNewRegId(regId);
    const fields = store.getFieldsByRegisterId(regId);
    if (fields.length > 0) {
      setNewFieldKey(fields[0].fieldKey);
    }
  };

  const handleAddColumn = () => {
    if (!newLabel.trim()) {
      alert('Label kolom rekap tidak boleh kosong!');
      return;
    }

    const reg = store.getRegisterByCode(newRegId);
    const field = availableFields.find((f) => f.fieldKey === newFieldKey);

    const newCol: RekapColumnConfig = {
      id: `rk_col_${Date.now()}`,
      label: newLabel.trim(),
      sourceRegisterId: newRegId,
      sourceFieldKey: newFieldKey,
      displayOrder: configs.length + 1,
      isActive: true,
    };

    const updated = [...configs, newCol];
    setConfigs(updated);
    setNewLabel('');
  };

  const handleMoveUp = (index: number) => {
    if (index === 0) return;
    const updated = [...configs];
    const temp = updated[index];
    updated[index] = updated[index - 1];
    updated[index - 1] = temp;

    // Recalculate display orders
    updated.forEach((c, idx) => {
      c.displayOrder = idx + 1;
    });

    setConfigs(updated);
  };

  const handleMoveDown = (index: number) => {
    if (index === configs.length - 1) return;
    const updated = [...configs];
    const temp = updated[index];
    updated[index] = updated[index + 1];
    updated[index + 1] = temp;

    // Recalculate display orders
    updated.forEach((c, idx) => {
      c.displayOrder = idx + 1;
    });

    setConfigs(updated);
  };

  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const handleDelete = (id: string) => {
    setDeleteId(id);
  };

  const confirmDelete = () => {
    if (!deleteId) return;
    const updated = configs.filter((c) => c.id !== deleteId);
    updated.forEach((c, idx) => {
      c.displayOrder = idx + 1;
    });
    setConfigs(updated);
    store.saveRekapConfigs(updated);
    setDeleteId(null);
    setSuccessMsg('Kolom rekap berhasil dihapus!');
    setTimeout(() => setSuccessMsg(null), 3000);
  };

  const handleToggleActive = (id: string) => {
    const updated = configs.map((c) =>
      c.id === id ? { ...c, isActive: !c.isActive } : c
    );
    setConfigs(updated);
  };

  const handleSaveAll = () => {
    store.saveRekapConfigs(configs);
    setSuccessMsg('Konfigurasi Kolom Rekapitulasi Dinamis Berhasil Disimpan!');
    setTimeout(() => {
      setSuccessMsg(null);
      if (onClose) onClose();
    }, 1500);
  };

  const content = (
    <div className="space-y-6">
      {successMsg && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-500/20 border border-emerald-500/40 p-3 text-emerald-800 text-xs font-bold animate-fade-in">
          <CheckCircle className="h-5 w-5 text-emerald-600 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between border-b border-gray-200 pb-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[#141414] text-white font-bold">
            <SlidersHorizontal className="h-5 w-5 text-blue-400" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#1a1c1e] tracking-tight">
              Dynamic Rekap Column Configuration Engine
            </h2>
            <p className="text-xs text-gray-500 font-medium">
              Configure cross-register field mappings, labels, and display order dynamically.
            </p>
          </div>
        </div>

        {isModal && onClose && (
          <button
            onClick={onClose}
            className="p-2 text-gray-400 hover:text-gray-600 rounded-lg"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      {/* Add New Column Box */}
      <div className="rounded-xl border border-gray-200 bg-gray-50/70 p-4 space-y-3">
        <h3 className="text-xs font-bold text-gray-800 uppercase tracking-wider font-mono flex items-center gap-1.5">
          <Plus className="h-4 w-4 text-blue-600" />
          <span>ADD REKAP COLUMN MAPPING</span>
        </h3>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-bold text-gray-600 mb-1">
              Column Header Label:
            </label>
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Contoh: B1 - Nomor LP"
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-gray-600 mb-1">
              Source Register:
            </label>
            <select
              value={newRegId}
              onChange={(e) => handleRegisterChange(e.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium focus:border-blue-500 focus:outline-none"
            >
              {registers.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.code} - {r.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-gray-600 mb-1">
              Source Field Key:
            </label>
            <select
              value={newFieldKey}
              onChange={(e) => setNewFieldKey(e.target.value)}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-1.5 text-xs font-medium focus:border-blue-500 focus:outline-none"
            >
              {availableFields.map((f) => (
                <option key={f.id} value={f.fieldKey}>
                  {f.fieldLabel} ({f.fieldKey})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-end">
            <button
              onClick={handleAddColumn}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#141414] hover:bg-gray-800 px-4 py-2 text-xs font-bold text-white transition shadow-2xs"
            >
              <Plus className="h-4 w-4 text-blue-400" />
              <span>Add Column</span>
            </button>
          </div>
        </div>
      </div>

      {/* Current Column Configuration Table */}
      <div className="rounded-xl border border-gray-200 bg-white shadow-sm overflow-hidden">
        <div className="p-3 bg-[#141414] text-white flex items-center justify-between border-b border-[#2d2d2d]">
          <span className="text-xs font-bold uppercase tracking-wider font-mono text-blue-400">
            CONFIGURED COLUMNS ({configs.length})
          </span>
          <span className="text-[11px] text-gray-400 font-mono">
            Use Up / Down controls to reorder
          </span>
        </div>

        <div className="divide-y divide-gray-100">
          {configs.length === 0 ? (
            <div className="p-8 text-center text-xs text-gray-400 font-mono">
              No columns configured yet. Add a column above.
            </div>
          ) : (
            configs.map((col, idx) => {
              const reg = store.getRegisterByCode(col.sourceRegisterId);
              const fields = store.getFieldsByRegisterId(col.sourceRegisterId);
              const field = fields.find((f) => f.fieldKey === col.sourceFieldKey);

              return (
                <div
                  key={col.id}
                  className={`p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 ${
                    col.isActive ? 'bg-white' : 'bg-gray-50 opacity-60'
                  }`}
                >
                  {/* Info */}
                  <div className="flex items-center gap-3">
                    <span className="flex h-7 w-7 items-center justify-center rounded bg-gray-100 text-xs font-bold font-mono text-gray-600 border border-gray-200">
                      {idx + 1}
                    </span>

                    <div>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={col.label}
                          onChange={(e) => {
                            const val = e.target.value;
                            setConfigs(
                              configs.map((c) =>
                                c.id === col.id ? { ...c, label: val } : c
                              )
                            );
                          }}
                          className="font-bold text-[#1a1c1e] text-xs border border-gray-300 rounded px-2 py-0.5 focus:border-blue-500 focus:outline-none"
                        />
                        <span className="rounded bg-blue-500/10 px-2 py-0.5 text-[10px] font-bold text-blue-600 font-mono border border-blue-200">
                          {reg?.code || col.sourceRegisterId}
                        </span>
                      </div>
                      <p className="text-[11px] text-gray-500 mt-0.5 font-mono">
                        Source Field: <code className="text-gray-900 font-bold">{col.sourceFieldKey}</code> ({field?.fieldLabel || col.sourceFieldKey})
                      </p>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleMoveUp(idx)}
                      disabled={idx === 0}
                      className="p-1.5 rounded bg-gray-100 hover:bg-gray-200 text-gray-700 disabled:opacity-30 disabled:hover:bg-gray-100"
                      title="Move Up"
                    >
                      <ArrowUp className="h-4 w-4" />
                    </button>

                    <button
                      onClick={() => handleMoveDown(idx)}
                      disabled={idx === configs.length - 1}
                      className="p-1.5 rounded bg-gray-100 hover:bg-gray-200 text-gray-700 disabled:opacity-30 disabled:hover:bg-gray-100"
                      title="Move Down"
                    >
                      <ArrowDown className="h-4 w-4" />
                    </button>

                    <button
                      onClick={() => handleToggleActive(col.id)}
                      className={`px-2 py-1 rounded text-[11px] font-bold font-mono ${
                        col.isActive
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-gray-200 text-gray-600'
                      }`}
                    >
                      {col.isActive ? 'ACTIVE' : 'INACTIVE'}
                    </button>

                    <button
                      onClick={() => handleDelete(col.id)}
                      className="p-1.5 rounded bg-red-50 text-red-600 hover:bg-red-100 transition"
                      title="Delete Column"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Footer Save & Reset Controls */}
      <div className="flex flex-col sm:flex-row items-center justify-between border-t border-gray-200 pt-4 gap-3">
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button
            onClick={() => {
              setConfigs(
                store.getAllRekapConfigs().sort((a, b) => a.displayOrder - b.displayOrder)
              );
              setSuccessMsg('Perubahan yang belum disimpan telah dibatalkan.');
              setTimeout(() => setSuccessMsg(null), 3000);
            }}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-gray-700 hover:bg-gray-100 border border-gray-300 transition"
            title="Batal perubahan yang belum disimpan"
          >
            <RotateCcw className="h-4 w-4 text-gray-500" />
            <span>Reset Changes</span>
          </button>

          <button
            onClick={() => setResetDefaultModalOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200 transition"
            title="Kembalikan struktur kolom rekap ke default official"
          >
            <RotateCcw className="h-4 w-4 text-amber-600" />
            <span>Reset Default Standar</span>
          </button>
        </div>

        <button
          onClick={handleSaveAll}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-500 px-6 py-2.5 text-xs font-bold text-white shadow-md transition"
        >
          <Save className="h-4 w-4" />
          <span>Save Column Config</span>
        </button>
      </div>
    </div>
  );

  if (isModal) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
        <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-xl bg-white p-6 shadow-2xl border border-gray-200">
          {content}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-5xl mx-auto relative">
      {content}

      {deleteId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3 text-red-600">
              <div className="p-3 bg-red-100 rounded-xl">
                <Trash2 className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Hapus Kolom Rekapitulasi</h3>
                <p className="text-xs text-slate-500">Konfirmasi Hapus</p>
              </div>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed bg-red-50 p-3 rounded-xl border border-red-100 font-medium">
              Apakah Anda yakin ingin menghapus kolom rekapitulasi ini?
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setDeleteId(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition"
              >
                Batal
              </button>
              <button
                onClick={confirmDelete}
                className="px-5 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-md transition"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {resetDefaultModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3 text-amber-600">
              <div className="p-3 bg-amber-100 rounded-xl">
                <RotateCcw className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Reset Standar Rekapitulasi</h3>
                <p className="text-xs text-slate-500">Kembalikan ke Default</p>
              </div>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed bg-amber-50 p-3 rounded-xl border border-amber-100 font-medium">
              Apakah Anda yakin ingin mengembalikan seluruh susunan kolom Rekapitulasi Dinamis ke standar default official?
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setResetDefaultModalOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition"
              >
                Batal
              </button>
              <button
                onClick={() => {
                  const res = store.resetRekapConfigsToDefault();
                  setConfigs(res.sort((a, b) => a.displayOrder - b.displayOrder));
                  setResetDefaultModalOpen(false);
                  setSuccessMsg('✨ Susunan kolom rekapitulasi berhasil dikembalikan ke standar default.');
                  setTimeout(() => setSuccessMsg(null), 3000);
                }}
                className="px-5 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-xl shadow-md transition"
              >
                Ya, Reset Standar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
