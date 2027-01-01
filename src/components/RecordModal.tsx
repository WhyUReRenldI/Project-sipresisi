import React, { useState, useMemo } from 'react';
import { X, Save, Clock, UserCheck, GitMerge, Search, Layers, Key } from 'lucide-react';
import { RegisterField, RecordItem } from '../types';
import { store, subscribeStore } from '../services/store';
import { isCheckedValue } from '../utils/fieldValue';

interface RecordModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (values: Record<string, any>) => void;
  fields: RegisterField[];
  initialRecord?: RecordItem;
  registerName: string;
  registerCode: string;
}

const REF_LIMIT = 50;

export const RecordModal: React.FC<RecordModalProps> = ({
  isOpen,
  onClose,
  onSave,
  fields,
  initialRecord,
  registerName,
  registerCode,
}) => {
  const currentUser = store.getCurrentUser();
  const [, setTick] = useState(0);

  React.useEffect(() => {
    if (!isOpen) return;
    return subscribeStore(() => setTick((t) => t + 1));
  }, [isOpen]);

  // Indeks ringan register aktif: dasar nomor urut berikutnya & cek duplikat.
  React.useEffect(() => {
    if (!isOpen) return;
    const reg = store.getRegisterByCode(registerCode);
    if (reg) void store.ensureRegisterIndex(reg.id);
  }, [isOpen, registerCode]);

  const currentFormattedTime = new Date().toLocaleString('id-ID', {
    weekday: 'long',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

  // Reference Linkage State
  const [refRegisterCode, setRefRegisterCode] = useState<string>(() => {
    return initialRecord?.refRegisterCode || initialRecord?.values?._refRegisterCode || 'B1';
  });

  const [refRecordId, setRefRecordId] = useState<string>(() => {
    return initialRecord?.refRecordId || initialRecord?.values?._refRecordId || '';
  });

  const [refKeyValue, setRefKeyValue] = useState<string>(() => {
    return initialRecord?.refKeyValue || initialRecord?.values?._refKeyValue || '';
  });

  const [searchWord, setSearchWord] = useState<string>('');

  // Daftar rujukan dicari di server, maksimal REF_LIMIT baris per pencarian.
  const [refOptions, setRefOptions] = useState<RecordItem[]>([]);
  const [refTotal, setRefTotal] = useState(0);
  React.useEffect(() => {
    if (!isOpen || registerCode === 'B1' || !refRegisterCode) return;
    const src = store.getRegisterByCode(refRegisterCode);
    if (!src) return;
    let cancelled = false;
    const timer = setTimeout(
      () => {
        store
          .queryRecordsPage({
            registerId: src.id,
            search: searchWord,
            page: 1,
            pageSize: REF_LIMIT,
          })
          .then((res) => {
            if (cancelled) return;
            setRefOptions(res.rows);
            setRefTotal(res.total);
          })
          .catch((err) => console.warn('Gagal memuat daftar rujukan:', err));
      },
      searchWord ? 300 : 0
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, registerCode, refRegisterCode, searchWord]);

  const [formValues, setFormValues] = useState<Record<string, any>>(() => {
    if (initialRecord) return { ...initialRecord.values };

    const defaults: Record<string, any> = {};
    const reg = store.getRegisterByCode(registerCode);
    const nextSeq = reg ? store.getRegisterNextSequenceNumber(reg.id) : null;

    fields.forEach((f) => {
      if (f.fieldKey === 'no_urut') {
        defaults[f.fieldKey] = nextSeq ? nextSeq.formatted : '001';
      } else if (f.fieldKey === 'tanggal' || f.fieldKey.includes('tanggal')) {
        defaults[f.fieldKey] = new Date().toISOString().slice(0, 10);
      } else if (f.fieldType === 'boolean') {
        defaults[f.fieldKey] = false;
      } else {
        defaults[f.fieldKey] = '';
      }
    });
    return defaults;
  });

  // Re-sync form values and next auto sequence number whenever modal opens or props update
  //
  // PENTING: jangan memakai `fields` (array) sebagai dependency langsung.
  // RegisterView memanggil store.getFieldsByRegisterId() tiap render, jadi
  // referensi array-nya SELALU baru setiap kali store memberi notifikasi
  // (polling 3 detik, dsb). Dengan dependency array, effect ini jalan terus
  // dan setFormValues() menghapus ketikan user yang belum selesai.
  // Kita pakai sidik jari string yang stabil, plus penjaga agar form hanya
  // di-reset saat modal benar-benar dibuka atau record yang diedit berganti.
  const fieldsSignature = React.useMemo(
    () => fields.map((f) => `${f.id}:${f.fieldKey}`).join('|'),
    [fields]
  );

  const initialisedForRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    if (!isOpen) {
      initialisedForRef.current = null;
      return;
    }

    const recordKey = initialRecord?.id || 'new';
    const initKey = `${recordKey}::${registerCode}::${fieldsSignature}`;
    // Sudah pernah diinisialisasi untuk record+register yang sama -> jangan
    // sentuh form lagi, biarkan ketikan user utuh.
    if (initialisedForRef.current === initKey) return;
    initialisedForRef.current = initKey;

    if (initialRecord) {
      setFormValues({ ...initialRecord.values });
      setRefRegisterCode(initialRecord.refRegisterCode || initialRecord.values?._refRegisterCode || 'B1');
      setRefRecordId(initialRecord.refRecordId || initialRecord.values?._refRecordId || '');
      setRefKeyValue(initialRecord.refKeyValue || initialRecord.values?._refKeyValue || '');
    } else {
      const reg = store.getRegisterByCode(registerCode);
      const nextSeq = reg ? store.getRegisterNextSequenceNumber(reg.id) : null;
      const defaults: Record<string, any> = {};

      fields.forEach((f) => {
        if (f.fieldKey === 'no_urut') {
          defaults[f.fieldKey] = nextSeq ? nextSeq.formatted : '001';
        } else if (f.fieldKey === 'tanggal' || f.fieldKey.includes('tanggal')) {
          defaults[f.fieldKey] = new Date().toISOString().slice(0, 10);
        } else if (f.fieldType === 'boolean') {
          defaults[f.fieldKey] = false;
        } else {
          defaults[f.fieldKey] = '';
        }
      });
      setFormValues(defaults);
      setRefRegisterCode('B1');
      setRefRecordId('');
      setRefKeyValue('');
      setSearchWord('');
    }
  }, [isOpen, initialRecord, registerCode, fieldsSignature]);

  // Get active candidate source registers for linking (all B1-B19 and R20-R37 except current if needed)
  const availableRegisters = useMemo(() => {
    return store.getRegisters().filter((r) => r.isActive);
  }, [isOpen]);

  const handleSelectRefRecord = (selectedId: string) => {
    setRefRecordId(selectedId);
    if (!selectedId) {
      setRefKeyValue('');
      return;
    }
    const targetRec = refOptions.find((r) => r.id === selectedId);
    if (targetRec) {
      const summary = store.getRecordKeySummary(targetRec);
      setRefKeyValue(summary.keyVal);

      // Auto fill corresponding LP/Reference field if exists in form
      if (formValues['no_lp'] === '' || formValues['no_lp'] === undefined) {
        if (targetRec.values['no_lp']) {
          setFormValues((prev) => ({ ...prev, no_lp: targetRec.values['no_lp'] }));
        }
      }
    }
  };

  const handleChange = (key: string, value: any) => {
    setFormValues((prev) => ({ ...prev, [key]: value }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    // Validate required fields
    for (const f of fields) {
      if (f.isRequired && (!formValues[f.fieldKey] || String(formValues[f.fieldKey]).trim() === '')) {
        alert(`Field wajib diisi: ${f.fieldLabel}`);
        return;
      }
    }

    const finalValues = {
      ...formValues,
      _refRegisterCode: registerCode !== 'B1' ? refRegisterCode : '',
      _refRecordId: registerCode !== 'B1' ? refRecordId : '',
      _refKeyValue: registerCode !== 'B1' ? refKeyValue : '',
    };

    onSave(finalValues);
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl border border-gray-200">
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-gray-200 pb-4 mb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded bg-blue-600 px-2.5 py-0.5 text-xs font-bold text-white font-mono shadow-xs">
                {registerCode}
              </span>
              <h2 className="text-base font-extrabold text-[#1a1c1e]">
                {initialRecord ? 'Edit Data Record' : 'Input Data Record Baru'}
              </h2>
            </div>
            <p className="text-xs text-gray-500 font-medium mt-0.5">{registerName}</p>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Input Account & Timestamp Badge Banner */}
        <div className="mb-4 rounded-xl border border-blue-200 bg-blue-50/60 p-3.5 space-y-1.5 font-mono text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-blue-900 font-bold">
              <UserCheck className="h-4 w-4 text-blue-600 shrink-0" />
              <span>Akun Penginput Data:</span>
              <span className="bg-white px-2 py-0.5 rounded border border-blue-200 text-gray-900 font-sans font-bold">
                {currentUser?.name || 'Petugas Operator'}
              </span>
              <span className="text-[10px] bg-blue-600 text-white px-1.5 py-0.5 rounded">
                {currentUser?.role === 'ADMIN' ? 'ADMIN UTAMA' : 'OPERATOR'}
              </span>
            </div>

            <div className="flex items-center gap-1.5 text-gray-600 text-[11px]">
              <Clock className="h-3.5 w-3.5 text-blue-600 shrink-0" />
              <span>Waktu Input:</span>
              <span className="font-bold text-gray-800">{currentFormattedTime} WIB</span>
            </div>
          </div>

          {initialRecord && (
            <div className="pt-2 border-t border-blue-200/80 text-[11px] text-gray-600 flex flex-wrap gap-x-4 gap-y-1">
              <div>
                Dibuat awal oleh: <strong className="text-gray-900">{initialRecord.createdBy}</strong> ({initialRecord.createdAt ? new Date(initialRecord.createdAt).toLocaleString('id-ID') : '-'})
              </div>
              {initialRecord.updatedBy && (
                <div>
                  Terakhir diubah oleh: <strong className="text-gray-900">{initialRecord.updatedBy}</strong> ({initialRecord.updatedAt ? new Date(initialRecord.updatedAt).toLocaleString('id-ID') : '-'})
                </div>
              )}
            </div>
          )}
        </div>

        {/* Dynamic Linkage Section for B2-B19 and R20-R37 */}
        {registerCode !== 'B1' && (
          <div className="mb-5 rounded-xl border border-indigo-200 bg-gradient-to-r from-indigo-50/80 to-blue-50/80 p-4 space-y-3 font-mono text-xs shadow-2xs">
            <div className="flex items-center gap-2 text-indigo-950 font-extrabold border-b border-indigo-200/80 pb-2">
              <GitMerge className="h-4 w-4 text-indigo-600 shrink-0" />
              <span className="text-xs uppercase tracking-wide">Rujukan Data Berkesinambungan (Direct Link Kasus)</span>
              <span className="ml-auto text-[10px] bg-indigo-600 text-white px-2 py-0.5 rounded-full font-bold font-sans">
                Kasus Berkelanjutan
              </span>
            </div>

            <p className="text-[11px] text-indigo-900 font-medium font-sans leading-relaxed">
              Pilih <strong>Register Sumber</strong> dan <strong>Nomor / Key Value Data Rujukan</strong> agar data rekap dinamis saling terhubung secara akurat dalam 1 baris kasus.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {/* Field 1: Direct dari Data Register Mana? */}
              <div>
                <label className="block text-[11px] font-bold text-gray-800 mb-1 flex items-center gap-1 font-sans">
                  <Layers className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                  <span>Direct dari Register Mana?</span>
                </label>
                <select
                  value={refRegisterCode}
                  onChange={(e) => {
                    setRefRegisterCode(e.target.value);
                    setRefOptions([]);
                    setRefTotal(0);
                    setRefRecordId('');
                    setRefKeyValue('');
                    setSearchWord('');
                  }}
                  className="w-full rounded-lg border border-indigo-300 bg-white px-2.5 py-2 text-xs font-bold text-indigo-950 focus:border-indigo-600 focus:outline-none shadow-2xs font-mono"
                >
                  {availableRegisters.map((reg) => (
                    <option key={reg.code} value={reg.code}>
                      {reg.code} - {reg.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Field 2: Key Value & Search Filter */}
              <div>
                <label className="block text-[11px] font-bold text-gray-800 mb-1 flex items-center justify-between font-sans">
                  <span className="flex items-center gap-1">
                    <Key className="h-3.5 w-3.5 text-indigo-600 shrink-0" />
                    <span>No. / Key Value Data Rujukan</span>
                  </span>
                  {refKeyValue && (
                    <span className="text-[10px] font-bold text-emerald-800 bg-emerald-100 px-1.5 py-0.2 rounded border border-emerald-300 font-mono">
                      ✓ Linked
                    </span>
                  )}
                </label>

                <div className="space-y-1.5">
                  {/* Search By Word Box */}
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-indigo-500" />
                    <input
                      type="text"
                      value={searchWord}
                      onChange={(e) => setSearchWord(e.target.value)}
                      placeholder="Filter kata (Cari LP/Tahanan/Nama)..."
                      className="w-full rounded-lg border border-indigo-200 bg-white pl-8 pr-7 py-1 text-[11px] font-medium text-gray-800 focus:border-indigo-500 focus:outline-none font-sans"
                    />
                    {searchWord && (
                      <button
                        type="button"
                        onClick={() => setSearchWord('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {/* Record Selector Dropdown */}
                  <select
                    value={refRecordId}
                    onChange={(e) => handleSelectRefRecord(e.target.value)}
                    className="w-full rounded-lg border border-indigo-300 bg-white px-2.5 py-2 text-xs font-bold text-indigo-950 focus:border-indigo-600 focus:outline-none shadow-2xs font-mono"
                  >
                    <option value="">-- Pilih Record Rujukan ({refTotal} Data) --</option>
                    {refRecordId && !refOptions.some((r) => r.id === refRecordId) && (
                      <option value={refRecordId}>[{refKeyValue || refRecordId}]</option>
                    )}
                    {refOptions.map((r) => {
                      const summary = store.getRecordKeySummary(r);
                      return (
                        <option key={r.id} value={r.id}>
                          {summary.label}
                        </option>
                      );
                    })}
                  </select>
                  {refTotal > refOptions.length && (
                    <p className="text-[10px] text-gray-500 font-sans">
                      Menampilkan {refOptions.length} dari {refTotal} data. Ketik kata kunci untuk mempersempit.
                    </p>
                  )}
                </div>
              </div>
            </div>

            {refKeyValue && (
              <div className="text-[11px] font-bold text-indigo-950 bg-white p-2.5 rounded-lg border border-indigo-200 flex items-center justify-between shadow-2xs font-sans">
                <span className="flex items-center gap-1.5">
                  <span className="text-gray-500 font-mono text-[10px]">TERHUBUNG:</span>
                  <span className="bg-indigo-100 text-indigo-900 font-mono px-2 py-0.5 rounded border border-indigo-200 font-bold">
                    {refKeyValue}
                  </span>
                  <span className="text-gray-500 text-[11px]">({refRegisterCode})</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setRefRecordId('');
                    setRefKeyValue('');
                  }}
                  className="text-red-600 hover:text-red-800 text-[10px] font-bold underline"
                >
                  Hapus Rujukan
                </button>
              </div>
            )}
          </div>
        )}

        {/* Dynamic Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {fields.map((field) => {
              const val = formValues[field.fieldKey] ?? '';

              // Special Rule: no_urut is read-only / system auto-generated
              if (field.fieldKey === 'no_urut') {
                return (
                  <div key={field.id} className="sm:col-span-1">
                    <label className="block text-xs font-bold text-gray-700 mb-1 flex items-center justify-between">
                      <span>{field.fieldLabel}</span>
                      <span className="inline-flex items-center gap-1 rounded bg-amber-100 border border-amber-300 px-1.5 py-0.5 text-[10px] font-mono font-bold text-amber-800">
                        🔒 Otomatis
                      </span>
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type="text"
                        readOnly
                        disabled
                        value={val}
                        className="w-full rounded-lg border border-amber-300 bg-amber-50/70 px-3 py-2 text-xs font-mono font-black text-amber-950 cursor-not-allowed shadow-xs select-none"
                      />
                      <span className="absolute right-3 text-[10px] font-mono text-amber-700 font-extrabold bg-amber-100/80 px-1.5 py-0.5 rounded border border-amber-300/50">
                        Auto Sequence
                      </span>
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={field.id}
                  className={
                    field.fieldType === 'textarea' ? 'sm:col-span-2' : ''
                  }
                >
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    {field.fieldLabel}
                    {field.isRequired && <span className="text-red-500 ml-1">*</span>}
                    {field.groupHeader && (
                      <span className="ml-2 text-[10px] text-gray-400 font-normal italic">
                        ({field.groupHeader})
                      </span>
                    )}
                  </label>

                  {field.fieldType === 'boolean' ? (
                    <label className="flex items-center gap-2.5 rounded-lg border border-gray-200 bg-gray-50/60 px-3 py-2 text-xs font-medium text-gray-700 cursor-pointer hover:bg-blue-50/50 focus-within:border-blue-500 transition select-none">
                      <input
                        type="checkbox"
                        checked={isCheckedValue(val)}
                        onChange={(e) => handleChange(field.fieldKey, e.target.checked)}
                        className="h-4 w-4 rounded border-gray-300 text-blue-600 accent-blue-600 focus:ring-blue-500 cursor-pointer"
                      />
                      <span className={isCheckedValue(val) ? 'font-bold text-emerald-700' : 'text-gray-500'}>
                        {isCheckedValue(val) ? '✓ Sudah / Ya' : 'Belum / Tidak'}
                      </span>
                    </label>
                  ) : field.fieldType === 'textarea' ? (
                    <textarea
                      rows={3}
                      value={val}
                      onChange={(e) => handleChange(field.fieldKey, e.target.value)}
                      placeholder={`Masukkan ${field.fieldLabel.toLowerCase()}...`}
                      className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  ) : field.fieldType === 'select' ? (
                    <select
                      value={val}
                      onChange={(e) => handleChange(field.fieldKey, e.target.value)}
                      className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    >
                      <option value="">-- Select Option --</option>
                      {(field.options || []).map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : field.fieldType === 'date' ? (
                    <input
                      type="date"
                      value={val}
                      onChange={(e) => handleChange(field.fieldKey, e.target.value)}
                      className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  ) : (
                    <input
                      type={field.fieldType === 'number' ? 'number' : 'text'}
                      value={val}
                      onChange={(e) => handleChange(field.fieldKey, e.target.value)}
                      placeholder={`Masukkan ${field.fieldLabel.toLowerCase()}...`}
                      className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500"
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Buttons */}
          <div className="flex items-center justify-end gap-2 border-t border-gray-200 pt-4 mt-6">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-xs font-bold text-gray-700 hover:bg-gray-50 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#141414] hover:bg-gray-800 px-5 py-2 text-xs font-bold text-white transition shadow-2xs"
            >
              <Save className="h-4 w-4 text-blue-400" />
              <span>Save Record</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
