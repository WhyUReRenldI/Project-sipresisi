import React, { useState, useMemo } from 'react';
import { RegisterField, RecordItem } from '../types';
import { store, subscribeStore } from '../services/store';
import { isCheckedValue } from '../utils/fieldValue';
import { Dialog, RegisterOptions, formatCount } from './ui';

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

  const formatTime = (iso?: string) => (iso ? new Date(iso).toLocaleString('id-ID') : '-');

  return (
    <Dialog
      title={initialRecord ? `Ubah data ${registerCode}` : `Tambah data ${registerCode}`}
      size="wide"
      keepOnEscape
      onClose={onClose}
    >
      <p className="muted mt-0.5">{registerName}</p>
      <p className="muted mt-2 text-[13px]">
        {initialRecord ? (
          <>
            Dibuat {initialRecord.createdBy}, {formatTime(initialRecord.createdAt)}.
            {initialRecord.updatedBy &&
              ` Terakhir diubah ${initialRecord.updatedBy}, ${formatTime(initialRecord.updatedAt)}.`}
          </>
        ) : (
          <>Dicatat atas nama {currentUser?.name || 'Petugas Operator'}.</>
        )}
      </p>

      {registerCode !== 'B1' && (
        <section className="mt-5 rounded-xl bg-canvas p-4">
          <h3 className="section-title">Rujukan perkara</h3>
          <p className="muted text-[13px]">
            Hubungkan dengan data di register lain supaya tampil dalam satu baris rekap.
          </p>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <label className="form-field">
              Register asal
              <select
                className="input"
                value={refRegisterCode}
                onChange={(e) => {
                  setRefRegisterCode(e.target.value);
                  setRefOptions([]);
                  setRefTotal(0);
                  setRefRecordId('');
                  setRefKeyValue('');
                  setSearchWord('');
                }}
              >
                <RegisterOptions registers={availableRegisters} />
              </select>
            </label>
            <label className="form-field">
              Saring daftar
              <input
                type="search"
                className="input"
                value={searchWord}
                onChange={(e) => setSearchWord(e.target.value)}
                placeholder="Nomor LP, tahanan, atau nama"
              />
            </label>
          </div>
          <label className="form-field mt-4">
            Data rujukan
            <select className="input" value={refRecordId} onChange={(e) => handleSelectRefRecord(e.target.value)}>
              <option value="">Pilih data ({formatCount(refTotal)} tersedia)</option>
              {refRecordId && !refOptions.some((r) => r.id === refRecordId) && (
                <option value={refRecordId}>{refKeyValue || refRecordId}</option>
              )}
              {refOptions.map((r) => (
                <option key={r.id} value={r.id}>
                  {store.getRecordKeySummary(r).label}
                </option>
              ))}
            </select>
          </label>
          {refTotal > refOptions.length && (
            <p className="form-hint">
              Menampilkan {refOptions.length} dari {formatCount(refTotal)} data. Saring daftar untuk mempersempit.
            </p>
          )}
          {refKeyValue && (
            <p className="mt-3">
              Terhubung ke <b>{refKeyValue}</b> ({refRegisterCode})
              <button
                type="button"
                className="btn-link is-danger ml-1.5"
                onClick={() => {
                  setRefRecordId('');
                  setRefKeyValue('');
                }}
              >
                Hapus rujukan
              </button>
            </p>
          )}
        </section>
      )}

      <form onSubmit={handleSubmit} className="mt-5">
        <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2">
          {fields.map((field) => {
            const val = formValues[field.fieldKey] ?? '';
            const label = (
              <>
                {field.fieldLabel}
                {field.groupHeader && <span className="muted font-normal"> ({field.groupHeader})</span>}
                {field.isRequired && <span className="muted font-normal"> wajib</span>}
              </>
            );

            // Nomor urut diisi sistem dan tidak bisa diubah.
            if (field.fieldKey === 'no_urut') {
              return (
                <label key={field.id} className="form-field">
                  {field.fieldLabel}
                  <span className="muted font-normal"> otomatis</span>
                  <input type="text" readOnly disabled value={val} className="input" />
                </label>
              );
            }

            if (field.fieldType === 'boolean') {
              return (
                <div key={field.id} className="form-field">
                  {label}
                  <label className="check input !flex">
                    <input
                      type="checkbox"
                      checked={isCheckedValue(val)}
                      onChange={(e) => handleChange(field.fieldKey, e.target.checked)}
                    />
                    {isCheckedValue(val) ? 'Sudah' : 'Belum'}
                  </label>
                </div>
              );
            }

            return (
              <label key={field.id} className={`form-field ${field.fieldType === 'textarea' ? 'sm:col-span-2' : ''}`}>
                {label}
                {field.fieldType === 'textarea' ? (
                  <textarea
                    rows={3}
                    className="input"
                    value={val}
                    onChange={(e) => handleChange(field.fieldKey, e.target.value)}
                    placeholder={`Masukkan ${field.fieldLabel.toLowerCase()}`}
                  />
                ) : field.fieldType === 'select' ? (
                  <select
                    className="input"
                    value={val}
                    onChange={(e) => handleChange(field.fieldKey, e.target.value)}
                  >
                    <option value="">Pilih</option>
                    {(field.options || []).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                ) : field.fieldType === 'date' ? (
                  <input
                    type="date"
                    className="input"
                    value={val}
                    onChange={(e) => handleChange(field.fieldKey, e.target.value)}
                  />
                ) : (
                  <input
                    type={field.fieldType === 'number' ? 'number' : 'text'}
                    className="input"
                    value={val}
                    onChange={(e) => handleChange(field.fieldKey, e.target.value)}
                    placeholder={`Masukkan ${field.fieldLabel.toLowerCase()}`}
                  />
                )}
              </label>
            );
          })}
        </div>

        <div className="dialog-actions sticky -bottom-6 -mx-6 -mb-6 border-t border-line bg-white px-6 py-3.5">
          <button type="button" className="btn" onClick={onClose}>
            Batal
          </button>
          <button type="submit" className="btn btn-primary">
            {initialRecord ? 'Simpan perubahan' : 'Simpan data'}
          </button>
        </div>
      </form>
    </Dialog>
  );
};
