import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  SlidersHorizontal,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Save,
  RotateCcw,
  CheckCircle,
  HelpCircle,
  BookOpen,
  FolderPlus,
  Eye,
  Settings2,
  MoveVertical,
  Layers,
  Sparkles,
  ArrowRight,
  AlignLeft,
  Edit2,
  X,
  Search,
  PlusCircle,
} from 'lucide-react';
import { store, subscribeStore } from '../services/store';
import { RegisterField, FieldType, Register } from '../types';
import { RekapSettingsModal } from './RekapSettingsModal';

export const RegisterColumnConfigView: React.FC = () => {
  const currentUser = store.getCurrentUser();
  const registers = store.getRegisters();

  // Active Tab: 'MANAGE_REGISTERS' | 'REGISTER_COLUMNS' | 'REKAP_COLUMNS'
  const [activeTab, setActiveTab] = useState<'MANAGE_REGISTERS' | 'REGISTER_COLUMNS' | 'REKAP_COLUMNS'>('MANAGE_REGISTERS');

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

  // Quick insertion modal target index (for inline "+" between rows)
  const [quickInsertModalIndex, setQuickInsertModalIndex] = useState<number | null>(null);

  // Custom Confirmation Dialog States (Replacing browser confirm/alert)
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<{ id: string; label: string } | null>(null);
  const [resetConfirmOpen, setResetConfirmOpen] = useState<boolean>(false);
  const [formErrorMsg, setFormErrorMsg] = useState<string | null>(null);

  // State for Add Register Modal
  const [isAddRegModalOpen, setIsAddRegModalOpen] = useState<boolean>(false);
  const [newRegCode, setNewRegCode] = useState<string>('');
  const [newRegName, setNewRegName] = useState<string>('');
  const [newRegCategory, setNewRegCategory] = useState<'B1-B19' | 'Register Tambahan'>('Register Tambahan');
  const [newRegDesc, setNewRegDesc] = useState<string>('');

  // State for Edit Register Modal
  const [isEditRegModalOpen, setIsEditRegModalOpen] = useState<boolean>(false);
  const [editingRegCode, setEditingRegCode] = useState<string>('');
  const [editRegName, setEditRegName] = useState<string>('');
  const [editRegCategory, setEditRegCategory] = useState<'B1-B19' | 'Register Tambahan'>('Register Tambahan');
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
    setIsAddRegModalOpen(true);
  };

  const handleSaveNewRegister = () => {
    if (!newRegName.trim() || !newRegCode.trim()) return;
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
      setSavedSuccessMsg(`Buku Register ${res.register.code} ("${res.register.name}") berhasil ditambahkan! Kolom standar awal otomatis dibuat.`);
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
    setSavedSuccessMsg(`Judul / Detail Register ${editingRegCode} berhasil diperbarui!`);
    setTimeout(() => setSavedSuccessMsg(null), 5000);
  };

  const handleDeleteRegister = (code: string) => {
    store.deleteRegister(code);
    setDeleteRegConfirmCode(null);
    if (selectedRegCode === code) {
      setSelectedRegCode('B1');
    }
    setSavedSuccessMsg(`Buku Register ${code} berhasil dihapus.`);
    setTimeout(() => setSavedSuccessMsg(null), 5000);
  };

  const hasChangesRef = useRef(hasChanges);
  hasChangesRef.current = hasChanges;

  // Load fields whenever selectedRegCode changes or store updates
  useEffect(() => {
    const loadFields = () => {
      const loaded = store.getFieldsByRegisterId(selectedRegCode);
      setFields(loaded.sort((a, b) => a.displayOrder - b.displayOrder));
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
      <div className="p-8 text-center bg-white rounded-xl border border-red-200 text-red-600 font-bold max-w-lg mx-auto my-12 shadow-sm">
        🚫 Akses Ditolak: Fitur Konfigurasi Kolom Sistem Administrasi hanya dapat diakses oleh Admin Utama.
      </div>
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
      setFormErrorMsg('Label header kolom tidak boleh kosong!');
      return;
    }

    const key = newFieldKey.trim() || `field_${Date.now()}`;

    // Check if key already exists
    if (fields.some((f) => f.fieldKey === key)) {
      setFormErrorMsg(`Field key '${key}' sudah ada dalam register ini. Gunakan nama key yang unik.`);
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

    // Re-index display orders
    updated.forEach((f, idx) => {
      f.displayOrder = idx + 1;
    });

    setFields(updated);
    store.saveFieldsForRegister(selectedRegCode, updated);
    setHasChanges(false);
    setSavedSuccessMsg(`Kolom '${newCol.fieldLabel}' berhasil ditambahkan ke Register ${selectedRegCode}!`);
    setTimeout(() => setSavedSuccessMsg(null), 4000);

    // Reset form
    setNewLabel('');
    setNewGroupHeader('');
    setNewFieldKey('');
    setNewFieldType('text');
    setInsertIndex(-1);
    setQuickInsertModalIndex(null);
  };

  // Move column up/left
  const handleMoveUp = (index: number) => {
    if (index <= 0) return;
    const updated = [...fields];
    const temp = updated[index];
    updated[index] = updated[index - 1];
    updated[index - 1] = temp;

    updated.forEach((f, idx) => {
      f.displayOrder = idx + 1;
    });

    setFields(updated);
    setHasChanges(true);
  };

  // Move column down/right
  const handleMoveDown = (index: number) => {
    if (index >= fields.length - 1) return;
    const updated = [...fields];
    const temp = updated[index];
    updated[index] = updated[index + 1];
    updated[index + 1] = temp;

    updated.forEach((f, idx) => {
      f.displayOrder = idx + 1;
    });

    setFields(updated);
    setHasChanges(true);
  };

  // Move column to direct index position
  const handleMoveToPosition = (fromIdx: number, toIdx: number) => {
    if (toIdx < 0 || toIdx >= fields.length || fromIdx === toIdx) return;
    const updated = [...fields];
    const [moved] = updated.splice(fromIdx, 1);
    updated.splice(toIdx, 0, moved);

    updated.forEach((f, idx) => {
      f.displayOrder = idx + 1;
    });

    setFields(updated);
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
    const updated = fields.filter((f) => f.id !== id);
    updated.forEach((f, idx) => {
      f.displayOrder = idx + 1;
    });
    setFields(updated);
    store.saveFieldsForRegister(selectedRegCode, updated);
    setHasChanges(false);
    setDeleteConfirmTarget(null);
    setSavedSuccessMsg(`Kolom '${label}' berhasil dihapus dari Register ${selectedRegCode}!`);
    setTimeout(() => setSavedSuccessMsg(null), 4000);
  };

  // Save all fields to store
  const handleSaveFields = () => {
    store.saveFieldsForRegister(selectedRegCode, fields);
    setHasChanges(false);
    setSavedSuccessMsg(`Struktur kolom Register ${selectedRegCode} berhasil disimpan!`);
    setTimeout(() => setSavedSuccessMsg(null), 4000);
  };

  const [savePresetLoading, setSavePresetLoading] = useState(false);
  const handleSavePresetToSourceCode = async () => {
    setSavePresetLoading(true);
    store.saveFieldsForRegister(selectedRegCode, fields);
    setHasChanges(false);

    const res = await store.pushAllToSupabase();
    setSavePresetLoading(false);
    if (res.success) {
      setSavedSuccessMsg(`✅ ${res.message}`);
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
    setSavedSuccessMsg(`Kolom Register ${selectedRegCode} telah di-reset ke default official.`);
    setTimeout(() => setSavedSuccessMsg(null), 4000);
  };

  // Calculation for header preview
  const hasGroupHeaders = fields.some((f) => !!f.groupHeader);

  const previewGroupHeaders = useMemo(() => {
    if (!hasGroupHeaders) return null;

    const topRow: Array<{ title: string; colSpan: number; isGroup: boolean }> = [];
    const bottomRowFields: RegisterField[] = [];

    let currentGroup: string | null = null;
    let currentSpan = 0;

    fields.forEach((f) => {
      if (f.groupHeader) {
        if (f.groupHeader === currentGroup) {
          currentSpan++;
        } else {
          if (currentGroup !== null) {
            topRow.push({ title: currentGroup, colSpan: currentSpan, isGroup: true });
          }
          currentGroup = f.groupHeader;
          currentSpan = 1;
        }
      } else {
        if (currentGroup !== null) {
          topRow.push({ title: currentGroup, colSpan: currentSpan, isGroup: true });
          currentGroup = null;
          currentSpan = 0;
        }
        topRow.push({ title: f.fieldLabel, colSpan: 1, isGroup: false });
      }
      bottomRowFields.push(f);
    });

    if (currentGroup !== null) {
      topRow.push({ title: currentGroup, colSpan: currentSpan, isGroup: true });
    }

    return { topRow, bottomRowFields };
  }, [fields, hasGroupHeaders]);

  return (
    <div className="space-y-6 pb-12">
      {/* Top Header Card */}
      <div className="rounded-2xl bg-[#141414] text-white p-6 shadow-xl border border-slate-800">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-800 pb-5">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-blue-600/20 text-blue-400 border border-blue-500/30">
              <SlidersHorizontal className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="rounded bg-blue-500/20 text-blue-300 text-[10px] font-mono font-bold px-2 py-0.5 border border-blue-500/30">
                  ADMIN ENGINE
                </span>
                <span className="text-xs text-gray-400 font-mono">B1 - B19 & R20 - R37</span>
              </div>
              <h1 className="text-xl font-black tracking-tight text-white mt-1">
                Sistem Konfigurasi Kolom Register
              </h1>
              <p className="text-xs text-gray-400 mt-1">
                Fitur Administrasi Utama untuk menambah, mengubah label, menyisipkan di posisi mana saja, dan mengatur urutan kolom register.
              </p>
            </div>
          </div>

          {/* Tab Selection Switcher */}
          <div className="flex items-center gap-1.5 bg-slate-900 p-1 rounded-xl border border-slate-800 shrink-0 flex-wrap">
            <button
              onClick={() => setActiveTab('MANAGE_REGISTERS')}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-all ${
                activeTab === 'MANAGE_REGISTERS'
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'text-gray-400 hover:text-white hover:bg-white/5'
              }`}
            >
              <FolderPlus className="h-4 w-4" />
              <span>Daftar & Judul Register</span>
            </button>

            <button
              onClick={() => setActiveTab('REGISTER_COLUMNS')}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-all ${
                activeTab === 'REGISTER_COLUMNS'
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'text-gray-400 hover:text-white hover:bg-white/5'
              }`}
            >
              <BookOpen className="h-4 w-4" />
              <span>Konfigurasi Kolom</span>
            </button>

            <button
              onClick={() => setActiveTab('REKAP_COLUMNS')}
              className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-bold transition-all ${
                activeTab === 'REKAP_COLUMNS'
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'text-gray-400 hover:text-white hover:bg-white/5'
              }`}
            >
              <Layers className="h-4 w-4" />
              <span>Rekapitulasi Dinamis</span>
            </button>
          </div>
        </div>

        {savedSuccessMsg && (
          <div className="mt-4 flex items-center gap-2.5 rounded-xl bg-emerald-500/20 border border-emerald-500/40 p-3 text-emerald-300 text-xs font-bold animate-fade-in">
            <CheckCircle className="h-5 w-5 text-emerald-400 shrink-0" />
            <span>{savedSuccessMsg}</span>
          </div>
        )}
      </div>

      {/* Render Tab 1: Manage Registers (Add / Edit Title) */}
      {activeTab === 'MANAGE_REGISTERS' ? (
        <div className="space-y-6">
          {/* Header Bar */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-600 border border-blue-200">
                <BookOpen className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-black text-slate-900">Kelola Daftar & Judul Buku Register</h2>
                <p className="text-xs text-slate-500">
                  Ubah nama/judul register B1-R37 atau tambahkan buku register baru (seperti R38, R39, dst.)
                </p>
              </div>
            </div>

            <div className="flex items-center gap-3">
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={searchRegQuery}
                  onChange={(e) => setSearchRegQuery(e.target.value)}
                  placeholder="Cari register (nama/kode)..."
                  className="pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold focus:border-blue-500 focus:bg-white focus:outline-none w-56 md:w-64"
                />
              </div>

              <button
                onClick={handleOpenAddRegister}
                className="flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition shadow-sm cursor-pointer shrink-0"
              >
                <Plus className="h-4 w-4" />
                <span>+ Tambah Register Baru (mis. R38)</span>
              </button>
            </div>
          </div>

          {/* Register Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {filteredRegisters.map((reg) => {
              const colCount = store.getFieldsByRegisterId(reg.id).length;
              const recCount = store.getRegisterRecordCount(reg.id);
              const isBGroup = reg.category === 'B1-B19';

              return (
                <div
                  key={reg.id}
                  className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs hover:shadow-md transition flex flex-col justify-between gap-4"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <span
                        className={`px-2.5 py-1 rounded-lg text-xs font-mono font-black border ${
                          isBGroup
                            ? 'bg-blue-50 text-blue-700 border-blue-200'
                            : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        }`}
                      >
                        {reg.code}
                      </span>
                      <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-2 py-0.5 rounded-full">
                        {reg.category}
                      </span>
                    </div>

                    <h3 className="text-sm font-bold text-slate-900 leading-snug line-clamp-2">
                      {reg.name}
                    </h3>
                    {reg.description && (
                      <p className="text-xs text-slate-500 mt-1 line-clamp-2">{reg.description}</p>
                    )}

                    <div className="flex items-center gap-4 mt-3 pt-3 border-t border-slate-100 text-xs text-slate-500 font-medium">
                      <div>
                        Kolom: <strong className="text-slate-800 font-mono">{colCount}</strong>
                      </div>
                      <div>
                        Baris Data: <strong className="text-blue-600 font-mono">{recCount}</strong>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                    <button
                      onClick={() => handleOpenEditRegister(reg)}
                      className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold transition cursor-pointer"
                    >
                      <Edit2 className="h-3.5 w-3.5 text-blue-600" />
                      <span>Ubah Judul</span>
                    </button>

                    <button
                      onClick={() => {
                        setSelectedRegCode(reg.code);
                        setActiveTab('REGISTER_COLUMNS');
                      }}
                      className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold transition cursor-pointer shadow-2xs"
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      <span>Atur Kolom</span>
                    </button>

                    <button
                      onClick={() => setDeleteRegConfirmCode(reg.code)}
                      className="p-1.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 transition cursor-pointer"
                      title="Hapus Register"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : activeTab === 'REKAP_COLUMNS' ? (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4">
          <RekapSettingsModal isModal={false} />
        </div>
      ) : (
        /* Tab 1: Full Register Column Configuration */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Register Selector List (3 cols) */}
          <div className="lg:col-span-3 space-y-4">
            <div className="rounded-2xl bg-white p-4 border border-slate-200 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider font-mono flex items-center gap-1.5">
                  <BookOpen className="h-4 w-4 text-blue-600" />
                  <span>PILIH REGISTER</span>
                </h3>
                <span className="text-[10px] font-mono font-bold bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                  {registers.length} Book
                </span>
              </div>

              {/* Search Register */}
              <input
                type="text"
                value={searchRegQuery}
                onChange={(e) => setSearchRegQuery(e.target.value)}
                placeholder="Cari kode (B2, B3, R20)..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium focus:border-blue-500 focus:bg-white focus:outline-none"
              />

              {/* Register List */}
              <div className="max-h-[520px] overflow-y-auto pr-1 space-y-3 custom-scrollbar">
                {/* Group B1 - B19 */}
                <div>
                  <p className="text-[10px] uppercase font-mono font-bold text-slate-400 mb-1 px-1">
                    Register Utama (B1 - B19)
                  </p>
                  <div className="space-y-1">
                    {bRegisters
                      .filter((r) =>
                        !searchRegQuery.trim() ||
                        r.code.toLowerCase().includes(searchRegQuery.toLowerCase()) ||
                        r.name.toLowerCase().includes(searchRegQuery.toLowerCase())
                      )
                      .map((reg) => {
                        const isSelected = selectedRegCode === reg.code;
                        return (
                          <button
                            key={reg.id}
                            onClick={() => setSelectedRegCode(reg.code)}
                            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs text-left transition-all ${
                              isSelected
                                ? 'bg-blue-600 text-white font-bold shadow-sm'
                                : 'hover:bg-slate-100 text-slate-700 font-medium'
                            }`}
                          >
                            <div className="flex items-center gap-2 truncate">
                              <span className={`font-mono text-[11px] font-bold shrink-0 ${isSelected ? 'text-blue-100' : 'text-blue-600'}`}>
                                {reg.code}
                              </span>
                              <span className="truncate text-[11px]">{reg.name}</span>
                            </div>
                          </button>
                        );
                      })}
                  </div>
                </div>

                {/* Group R20 - R37 */}
                <div>
                  <p className="text-[10px] uppercase font-mono font-bold text-slate-400 mb-1 px-1">
                    Register Tambahan (R20 - R37)
                  </p>
                  <div className="space-y-1">
                    {rRegisters
                      .filter((r) =>
                        !searchRegQuery.trim() ||
                        r.code.toLowerCase().includes(searchRegQuery.toLowerCase()) ||
                        r.name.toLowerCase().includes(searchRegQuery.toLowerCase())
                      )
                      .map((reg) => {
                        const isSelected = selectedRegCode === reg.code;
                        return (
                          <button
                            key={reg.id}
                            onClick={() => setSelectedRegCode(reg.code)}
                            className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs text-left transition-all ${
                              isSelected
                                ? 'bg-emerald-600 text-white font-bold shadow-sm'
                                : 'hover:bg-slate-100 text-slate-700 font-medium'
                            }`}
                          >
                            <div className="flex items-center gap-2 truncate">
                              <span className={`font-mono text-[11px] font-bold shrink-0 ${isSelected ? 'text-emerald-100' : 'text-emerald-600'}`}>
                                {reg.code}
                              </span>
                              <span className="truncate text-[11px]">{reg.name}</span>
                            </div>
                          </button>
                        );
                      })}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Column Form & List Management (9 cols) */}
          <div className="lg:col-span-9 space-y-6">
            {/* Active Register Header Overview */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-xs">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-12 items-center justify-center rounded-xl bg-slate-900 text-blue-400 font-mono font-black text-sm border border-slate-700">
                  {selectedRegCode}
                </span>
                <div>
                  <h2 className="text-base font-black text-slate-900 tracking-tight">
                    {currentRegister?.name || `Register ${selectedRegCode}`}
                  </h2>
                  <div className="flex items-center gap-3 text-xs text-slate-500 font-medium mt-0.5">
                    <span>Kategori: <strong className="text-slate-800">{currentRegister?.category}</strong></span>
                    <span>•</span>
                    <span>Total Kolom: <strong className="text-blue-600 font-mono">{fields.length} Kolom</strong></span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => currentRegister && handleOpenEditRegister(currentRegister)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-bold transition cursor-pointer"
                  title="Ubah judul register ini"
                >
                  <Edit2 className="h-3.5 w-3.5" />
                  <span>Ubah Judul</span>
                </button>

                <button
                  onClick={() => setResetConfirmOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold transition"
                  title="Kembalikan ke susunan kolom standar"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
                  <span>Reset Default</span>
                </button>

                <button
                  onClick={handleSaveFields}
                  disabled={!hasChanges}
                  className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold shadow-md transition ${
                    hasChanges
                      ? 'bg-blue-600 hover:bg-blue-500 text-white animate-pulse'
                      : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <Save className="h-4 w-4" />
                  <span>{hasChanges ? 'Simpan Perubahan' : 'Tersimpan'}</span>
                </button>

                <button
                  onClick={handleSavePresetToSourceCode}
                  disabled={savePresetLoading}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-md transition font-mono cursor-pointer disabled:opacity-50 shrink-0"
                  title="Kirim seluruh katalog kolom & data ke pusat data"
                >
                  <Sparkles className="h-4 w-4 text-slate-900" />
                  <span>{savePresetLoading ? 'Mengirim...' : 'Muat Ulang Data'}</span>
                </button>
              </div>
            </div>

            {/* Form Insertion Box (Tambah / Sisipkan Kolom Baru) */}
            <div className="rounded-2xl border border-blue-200 bg-gradient-to-br from-blue-50/60 to-slate-50 p-5 shadow-xs space-y-4">
              {formErrorMsg && (
                <div className="p-3 rounded-xl bg-red-100 border border-red-200 text-red-700 text-xs font-bold flex items-center justify-between">
                  <span>⚠️ {formErrorMsg}</span>
                  <button onClick={() => setFormErrorMsg(null)} className="text-red-500 hover:text-red-800 text-xs font-bold">Tutup</button>
                </div>
              )}
              <div className="flex items-center justify-between border-b border-blue-100 pb-3">
                <div className="flex items-center gap-2">
                  <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-600 text-white font-bold">
                    <Plus className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-black text-slate-900 uppercase tracking-wider font-mono">
                      FORM SISIPKAN KOLOM BARU
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Anda dapat memasukkan kolom baru di awal, di akhir, atau disisipkan di antara kolom yang sudah ada.
                    </p>
                  </div>
                </div>
                <span className="text-[10px] bg-blue-600 text-white font-mono px-2 py-0.5 rounded font-bold">
                  BISA SISIP DI TENDAH
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                {/* 1. Label Header Kolom */}
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Label Header Kolom <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={newLabel}
                    onChange={(e) => handleLabelChangeForNew(e.target.value)}
                    placeholder="Contoh: SURAT PERINTAH PENANGGUHAN PENAHANAN"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-800 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                {/* 2. Grup Header / Sub-Header */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Grup Header (Opsional)
                  </label>
                  <input
                    type="text"
                    value={newGroupHeader}
                    onChange={(e) => setNewGroupHeader(e.target.value)}
                    placeholder="Contoh: TANGGAL / NO. POL"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                {/* 3. Tipe Data */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Tipe Input Data
                  </label>
                  <select
                    value={newFieldType}
                    onChange={(e) => setNewFieldType(e.target.value as FieldType)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="text">Teks Singkat (Text)</option>
                    <option value="textarea">Teks Panjang (Textarea)</option>
                    <option value="date">Tanggal (Date)</option>
                    <option value="datetime">Tanggal & Waktu (Datetime)</option>
                    <option value="number">Angka / Jumlah (Number)</option>
                    <option value="select">Pilihan Dropdown (Select)</option>
                    <option value="boolean">Checkbox (Ya/Tidak)</option>
                  </select>
                </div>

                {/* 4. POSISI SISIP (Insertion Index Selector) */}
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-800 mb-1 flex items-center justify-between">
                    <span>Posisi Sisip Kolom:</span>
                    <span className="text-[10px] text-blue-700 font-mono">
                      {insertIndex === -1
                        ? 'Di Paling Akhir (Kanan)'
                        : insertIndex === 0
                        ? 'Di Paling Awal (Kiri)'
                        : `Disisipkan Sebelum Kolom #${insertIndex + 1}`}
                    </span>
                  </label>
                  <select
                    value={insertIndex}
                    onChange={(e) => setInsertIndex(Number(e.target.value))}
                    className="w-full rounded-xl border border-blue-400 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-blue-600 focus:outline-none shadow-2xs"
                  >
                    <option value={-1}>➡️ Di Paling Akhir (Kolom Terakhir / Kanan)</option>
                    <option value={0}>⬅️ Di Paling Awal (Kolom Pertama / Kiri)</option>
                    {fields.map((f, idx) => (
                      <option key={f.id} value={idx}>
                        📍 Disisipkan Sebelum Kolom #{idx + 1}: [{f.fieldLabel}] {f.groupHeader ? `(${f.groupHeader})` : ''}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 5. Key Identifier */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Key Field (ID Slug)
                  </label>
                  <input
                    type="text"
                    value={newFieldKey}
                    onChange={(e) => setNewFieldKey(e.target.value)}
                    placeholder="sp_penangguhan"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-mono font-bold text-slate-700 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                {/* Submit Action */}
                <div className="flex items-end">
                  <button
                    onClick={() => handleInsertColumn(insertIndex)}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-bold text-white shadow-md transition"
                  >
                    <Plus className="h-4 w-4" />
                    <span>+ Sisipkan Kolom Sekarang</span>
                  </button>
                </div>
              </div>

              {/* Atribut Checkboxes */}
              <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-blue-100 text-xs font-medium text-slate-700">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newIsRequired}
                    onChange={(e) => setNewIsRequired(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Wajib Diisi (Required)</span>
                </label>

                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newIsSearchable}
                    onChange={(e) => setNewIsSearchable(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Dapat Dicari (Searchable)</span>
                </label>

                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newIsRekapSource}
                    onChange={(e) => setNewIsRekapSource(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Sumber Rekapitulasi</span>
                </label>
              </div>
            </div>

            {/* Live Table Header Preview Box */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider font-mono flex items-center gap-1.5">
                  <Eye className="h-4 w-4 text-blue-600" />
                  <span>PRATINJAU TAMPILAN HEADER TABEL REGISTER ({selectedRegCode})</span>
                </h3>
                <span className="text-[10px] text-slate-500 font-mono">Live Visual Header Layout</span>
              </div>

              <div className="overflow-x-auto custom-scrollbar rounded-xl border border-slate-300">
                <table className="w-full border-collapse text-center text-[10px] font-sans">
                  <thead className="bg-slate-900 text-white font-bold uppercase tracking-wider">
                    {previewGroupHeaders && (
                      <tr>
                        {previewGroupHeaders.topRow.map((group, gIdx) => (
                          <th
                            key={gIdx}
                            colSpan={group.colSpan}
                            rowSpan={group.isGroup ? 1 : 2}
                            className={`px-3 py-2 border border-slate-700 ${
                              group.isGroup ? 'bg-blue-950 text-blue-200' : 'bg-slate-900'
                            }`}
                          >
                            {group.title}
                          </th>
                        ))}
                      </tr>
                    )}
                    <tr>
                      {hasGroupHeaders
                        ? previewGroupHeaders?.bottomRowFields.map((f, fIdx) => {
                            if (!f.groupHeader) return null;
                            return (
                              <th key={f.id || fIdx} className="px-2 py-1.5 border border-slate-700 bg-slate-800 text-slate-200">
                                {f.fieldLabel}
                              </th>
                            );
                          })
                        : fields.map((f, fIdx) => (
                            <th key={f.id || fIdx} className="px-3 py-2 border border-slate-700 bg-slate-900 text-white font-bold">
                              {f.fieldLabel}
                            </th>
                          ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="bg-slate-50 text-slate-400 font-mono italic">
                      {fields.map((f, fIdx) => (
                        <td key={fIdx} className="px-2 py-1.5 border border-slate-200 text-[9px]">
                          [{fIdx + 1}]
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            {/* Main Column Management Table */}
            <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="p-3.5 bg-slate-900 text-white flex items-center justify-between border-b border-slate-800">
                <div className="flex items-center gap-2">
                  <Settings2 className="h-4 w-4 text-blue-400" />
                  <span className="text-xs font-bold uppercase tracking-wider font-mono text-blue-300">
                    DAFTAR KOLOM TERKONFIGURASI ({fields.length})
                  </span>
                </div>
                <span className="text-[11px] text-slate-400 font-mono">
                  Gunakan tombol panah ⬆️ ⬇️ atau ubah nomor urut untuk menggeser posisi
                </span>
              </div>

              <div className="divide-y divide-slate-100">
                {fields.length === 0 ? (
                  <div className="p-12 text-center text-xs text-slate-400 font-mono">
                    Belum ada kolom yang terkonfigurasi. Tambahkan atau sisipkan kolom di atas.
                  </div>
                ) : (
                  fields.map((col, idx) => (
                    <React.Fragment key={col.id}>
                      {/* Inline Quick Insertion Bar Between Rows */}
                      <div className="relative group py-1.5 bg-slate-50 flex items-center justify-center hover:bg-blue-50 transition border-y border-dashed border-slate-200">
                        <button
                          onClick={() => setQuickInsertModalIndex(idx)}
                          className="opacity-90 hover:opacity-100 sm:opacity-50 sm:group-hover:opacity-100 inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-[11px] font-bold px-3.5 py-1 rounded-full shadow-xs transition"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>+ Sisipkan Kolom Baru Di Sini (Sebelum #{idx + 1})</span>
                        </button>
                      </div>

                      {/* Row Card */}
                      <div className={`p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 ${col.isActive ? 'bg-white' : 'bg-slate-50/80 opacity-60'}`}>
                        {/* Position Badge & Main Fields */}
                        <div className="flex items-start md:items-center gap-3 flex-1">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white font-mono text-xs font-black border border-slate-700">
                            #{idx + 1}
                          </span>

                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 flex-1">
                            {/* Label Header */}
                            <div>
                              <label className="block text-[10px] font-bold text-slate-400 uppercase font-mono mb-0.5">
                                Label Header:
                              </label>
                              <input
                                type="text"
                                value={col.fieldLabel}
                                onChange={(e) => handleUpdateFieldProp(col.id, 'fieldLabel', e.target.value.toUpperCase())}
                                className="w-full font-bold text-slate-900 text-xs border border-slate-300 rounded-lg px-2.5 py-1 focus:border-blue-600 focus:outline-none"
                              />
                            </div>

                            {/* Grup Header */}
                            <div>
                              <label className="block text-[10px] font-bold text-slate-400 uppercase font-mono mb-0.5">
                                Grup Header:
                              </label>
                              <input
                                type="text"
                                value={col.groupHeader || ''}
                                onChange={(e) => handleUpdateFieldProp(col.id, 'groupHeader', e.target.value ? e.target.value.toUpperCase() : undefined)}
                                placeholder="(Tanpa grup)"
                                className="w-full text-xs font-medium text-blue-900 border border-slate-300 rounded-lg px-2.5 py-1 focus:border-blue-600 focus:outline-none bg-blue-50/30"
                              />
                            </div>

                            {/* Tipe Data & Key */}
                            <div>
                              <label className="block text-[10px] font-bold text-slate-400 uppercase font-mono mb-0.5">
                                Tipe Data / Key:
                              </label>
                              <div className="flex items-center gap-1.5">
                                <select
                                  value={col.fieldType}
                                  onChange={(e) => handleUpdateFieldProp(col.id, 'fieldType', e.target.value as FieldType)}
                                  className="text-xs font-bold border border-slate-300 rounded-lg px-2 py-1 focus:border-blue-600 focus:outline-none bg-white shrink-0"
                                >
                                  <option value="text">TEXT</option>
                                  <option value="textarea">TEXTAREA</option>
                                  <option value="date">DATE</option>
                                  <option value="datetime">DATETIME</option>
                                  <option value="number">NUMBER</option>
                                  <option value="select">SELECT</option>
                                  <option value="boolean">BOOLEAN (CHECKBOX)</option>
                                </select>
                                <span className="font-mono text-[10px] bg-slate-100 text-slate-700 px-1.5 py-1 rounded truncate border border-slate-200">
                                  {col.fieldKey}
                                </span>
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Position Move & Actions */}
                        <div className="flex items-center gap-2 shrink-0 border-t md:border-t-0 border-slate-100 pt-2 md:pt-0">
                          {/* Jump to Position Select */}
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] font-mono text-slate-400">Pos:</span>
                            <select
                              value={idx}
                              onChange={(e) => handleMoveToPosition(idx, Number(e.target.value))}
                              className="text-xs font-bold border border-slate-300 rounded-lg px-1.5 py-1 focus:border-blue-600 focus:outline-none bg-white font-mono"
                            >
                              {fields.map((_, pIdx) => (
                                <option key={pIdx} value={pIdx}>
                                  #{pIdx + 1}
                                </option>
                              ))}
                            </select>
                          </div>

                          {/* Move Up / Left */}
                          <button
                            onClick={() => handleMoveUp(idx)}
                            disabled={idx === 0}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-30 disabled:hover:bg-slate-100 transition"
                            title="Geser ke Atas / Kiri"
                          >
                            <ArrowUp className="h-4 w-4" />
                          </button>

                          {/* Move Down / Right */}
                          <button
                            onClick={() => handleMoveDown(idx)}
                            disabled={idx === fields.length - 1}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 disabled:opacity-30 disabled:hover:bg-slate-100 transition"
                            title="Geser ke Bawah / Kanan"
                          >
                            <ArrowDown className="h-4 w-4" />
                          </button>

                          {/* Active Toggle */}
                          <button
                            onClick={() => handleUpdateFieldProp(col.id, 'isActive', !col.isActive)}
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-bold font-mono transition ${
                              col.isActive
                                ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                : 'bg-slate-200 text-slate-600 hover:bg-slate-300'
                            }`}
                          >
                            {col.isActive ? 'AKTIF' : 'NONAKTIF'}
                          </button>

                          {/* Delete Column */}
                          <button
                            onClick={() => handleDeleteColumn(col.id, col.fieldLabel)}
                            className="p-1.5 rounded-lg bg-red-50 text-red-600 hover:bg-red-100 transition"
                            title="Hapus Kolom Ini"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </React.Fragment>
                  ))
                )}
              </div>
            </div>

            {/* Floating / Sticky Save Bar */}
            <div className="p-4 bg-slate-900 text-white rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-3 shadow-xl border border-slate-800">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-blue-400" />
                <div>
                  <p className="text-xs font-bold text-white">
                    Status Perubahan Kolom Register {selectedRegCode}
                  </p>
                  <p className="text-[11px] text-slate-400 font-mono">
                    {hasChanges ? '⚠️ Terdapat perubahan kolom yang belum disimpan!' : '✅ Seluruh konfigurasi telah tersimpan dengan rapi.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto">
                <button
                  onClick={() => {
                    const loaded = store.getFieldsByRegisterId(selectedRegCode);
                    setFields(loaded.sort((a, b) => a.displayOrder - b.displayOrder));
                    setHasChanges(false);
                  }}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold text-slate-300 hover:bg-slate-800 transition"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Batal Perubahan</span>
                </button>

                <button
                  onClick={handleSaveFields}
                  disabled={!hasChanges}
                  className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-6 py-2.5 rounded-xl text-xs font-bold shadow-lg transition ${
                    hasChanges
                      ? 'bg-blue-600 hover:bg-blue-500 text-white animate-bounce'
                      : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <Save className="h-4 w-4" />
                  <span>Simpan Struktur Kolom</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Pop-up Quick Insert Modal */}
      {quickInsertModalIndex !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 animate-fade-in">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-blue-100 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5 text-blue-600">
                <div className="p-2 bg-blue-50 rounded-xl">
                  <Plus className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="text-sm font-black text-slate-900 uppercase tracking-tight">
                    Sisipkan Kolom Baru
                  </h3>
                  <p className="text-[11px] text-blue-600 font-mono font-bold">
                    {quickInsertModalIndex === -1
                      ? '➡️ Disisipkan di Paling Akhir (Kanan)'
                      : quickInsertModalIndex === 0
                      ? '⬅️ Disisipkan di Paling Awal (Kiri)'
                      : `📍 Disisipkan Sebelum Kolom #${quickInsertModalIndex + 1}`}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setQuickInsertModalIndex(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                ✕
              </button>
            </div>

            {formErrorMsg && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-bold">
                ⚠️ {formErrorMsg}
              </div>
            )}

            <div className="space-y-3">
              {/* Label Header */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  Label Header Kolom <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={newLabel}
                  onChange={(e) => handleLabelChangeForNew(e.target.value)}
                  placeholder="Contoh: NOMOR SURAT PERINTAH PENAHANAN"
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:border-blue-600 focus:outline-none"
                  autoFocus
                />
              </div>

              {/* Group Header & Field Type */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Grup Header (Opsional)
                  </label>
                  <input
                    type="text"
                    value={newGroupHeader}
                    onChange={(e) => setNewGroupHeader(e.target.value)}
                    placeholder="Contoh: TANGGAL / LP"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Tipe Data Input
                  </label>
                  <select
                    value={newFieldType}
                    onChange={(e) => setNewFieldType(e.target.value as FieldType)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-blue-600 focus:outline-none"
                  >
                    <option value="text">Teks Singkat (Text)</option>
                    <option value="textarea">Teks Panjang (Textarea)</option>
                    <option value="date">Tanggal (Date)</option>
                    <option value="datetime">Tanggal & Waktu (Datetime)</option>
                    <option value="number">Angka / Jumlah (Number)</option>
                    <option value="select">Pilihan Dropdown (Select)</option>
                    <option value="boolean">Checkbox (Ya/Tidak)</option>
                  </select>
                </div>
              </div>

              {/* Key Slug */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-0.5">
                  Key Field ID (Slug)
                </label>
                <input
                  type="text"
                  value={newFieldKey}
                  onChange={(e) => setNewFieldKey(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-mono font-bold text-slate-700 focus:border-blue-600 focus:outline-none"
                />
              </div>

              {/* Checkboxes */}
              <div className="flex flex-wrap items-center gap-4 pt-2 text-xs font-medium text-slate-700">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newIsRequired}
                    onChange={(e) => setNewIsRequired(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Wajib Diisi</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newIsSearchable}
                    onChange={(e) => setNewIsSearchable(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Dapat Dicari</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={newIsRekapSource}
                    onChange={(e) => setNewIsRekapSource(e.target.checked)}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>Sumber Rekap</span>
                </label>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                onClick={() => setQuickInsertModalIndex(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition"
              >
                Batal
              </button>
              <button
                onClick={() => handleInsertColumn(quickInsertModalIndex)}
                className="inline-flex items-center gap-2 px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-md transition"
              >
                <Plus className="h-4 w-4" />
                <span>Sisipkan Kolom Sekarang</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Column Confirmation Modal */}
      {deleteConfirmTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3 text-red-600">
              <div className="p-3 bg-red-100 rounded-xl">
                <Trash2 className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Konfirmasi Hapus Kolom</h3>
                <p className="text-xs text-slate-500">Tindakan ini akan menghapus kolom dari Register</p>
              </div>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed bg-red-50 p-3 rounded-xl border border-red-100 font-medium">
              Apakah Anda yakin ingin menghapus kolom <strong className="text-red-700">"{deleteConfirmTarget.label}"</strong> dari <strong>Register {selectedRegCode}</strong>?
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setDeleteConfirmTarget(null)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition"
              >
                Batal
              </button>
              <button
                onClick={confirmDeleteColumn}
                className="px-5 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-md transition"
              >
                Ya, Hapus Kolom
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reset Default Confirmation Modal */}
      {resetConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3 text-amber-600">
              <div className="p-3 bg-amber-100 rounded-xl">
                <RotateCcw className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Reset ke Default Official</h3>
                <p className="text-xs text-slate-500">Kembalikan susunan kolom standar</p>
              </div>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed bg-amber-50 p-3 rounded-xl border border-amber-100 font-medium">
              Apakah Anda yakin ingin mengembalikan struktur kolom <strong>Register {selectedRegCode}</strong> ke susunan standar awal? Semua kustomisasi kolom pada register ini akan dikembalikan.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setResetConfirmOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition"
              >
                Batal
              </button>
              <button
                onClick={confirmResetDefault}
                className="px-5 py-2 text-xs font-bold text-white bg-amber-600 hover:bg-amber-700 rounded-xl shadow-md transition"
              >
                Ya, Reset Standar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Tambah Buku Register Baru */}
      {isAddRegModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-emerald-50 text-emerald-600 border border-emerald-200">
                  <Plus className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">Tambah Buku Register Baru</h3>
                  <p className="text-xs text-slate-500">Buat register baru (seperti R38, R39, dst.)</p>
                </div>
              </div>
              <button
                onClick={() => setIsAddRegModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 rounded-lg p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Kode Register <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={newRegCode}
                  onChange={(e) => setNewRegCode(e.target.value.toUpperCase())}
                  placeholder="Contoh: R38"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono font-bold text-emerald-700 focus:ring-2 focus:ring-emerald-500"
                />
                <p className="text-[10px] text-slate-400 mt-1">Sistem menyarankan kode lanjutan otomatis (misal R38).</p>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nama / Judul Buku Register <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={newRegName}
                  onChange={(e) => setNewRegName(e.target.value)}
                  placeholder="Contoh: Buku Register Tindak Pidana Korupsi"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-emerald-500 font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Kategori
                </label>
                <select
                  value={newRegCategory}
                  onChange={(e) => setNewRegCategory(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="Register Tambahan">Register Tambahan (R20 - R38+)</option>
                  <option value="B1-B19">Register Utama (B1 - B19)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Deskripsi (Opsional)
                </label>
                <textarea
                  value={newRegDesc}
                  onChange={(e) => setNewRegDesc(e.target.value)}
                  placeholder="Penjelasan ringkas fungsi register ini..."
                  rows={2}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                onClick={() => setIsAddRegModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition"
              >
                Batal
              </button>
              <button
                onClick={handleSaveNewRegister}
                disabled={!newRegName.trim() || !newRegCode.trim()}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition disabled:opacity-50 cursor-pointer shadow-sm"
              >
                Simpan Register Baru
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Edit Judul / Detail Register */}
      {isEditRegModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <span className="bg-blue-600 text-white text-xs font-mono font-bold px-2.5 py-1 rounded-lg">
                  {editingRegCode}
                </span>
                <h3 className="font-bold text-slate-900 text-base">Ubah Judul / Detail Register</h3>
              </div>
              <button
                onClick={() => setIsEditRegModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 rounded-lg p-1"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Nama / Judul Buku Register <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  value={editRegName}
                  onChange={(e) => setEditRegName(e.target.value)}
                  placeholder="Judul register..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm focus:ring-2 focus:ring-blue-500 font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Kategori
                </label>
                <select
                  value={editRegCategory}
                  onChange={(e) => setEditRegCategory(e.target.value as any)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium focus:ring-2 focus:ring-blue-500"
                >
                  <option value="B1-B19">B1 - B19 (Utama)</option>
                  <option value="Register Tambahan">Register Tambahan (R20+)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Deskripsi (Opsional)
                </label>
                <textarea
                  value={editRegDesc}
                  onChange={(e) => setEditRegDesc(e.target.value)}
                  placeholder="Keterangan..."
                  rows={2}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                onClick={() => setIsEditRegModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition"
              >
                Batal
              </button>
              <button
                onClick={handleSaveEditRegister}
                disabled={!editRegName.trim()}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white transition disabled:opacity-50 cursor-pointer shadow-sm"
              >
                Simpan Perubahan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Hapus Register Confirmation */}
      {deleteRegConfirmCode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs animate-fade-in">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3 text-red-600">
              <div className="rounded-xl bg-red-100 p-2.5 border border-red-200">
                <Trash2 className="h-6 w-6 text-red-600" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Hapus Register {deleteRegConfirmCode}?</h3>
                <p className="text-xs text-slate-500 font-mono font-bold">Otorisasi: ADMIN UTAMA</p>
              </div>
            </div>

            <p className="text-xs text-slate-700 leading-relaxed bg-red-50 p-3.5 rounded-xl border border-red-100 font-medium">
              Apakah Anda yakin ingin menghapus buku register <strong>{deleteRegConfirmCode}</strong> dari sistem? Buku register ini beserta konfigurasinya akan dihapus.
            </p>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeleteRegConfirmCode(null)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 transition"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => handleDeleteRegister(deleteRegConfirmCode)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 hover:bg-red-700 px-5 py-2 text-xs font-bold text-white transition shadow-xs cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
                <span>Ya, Hapus Register</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
