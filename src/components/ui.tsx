import React, { useEffect, useId, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Loader2 } from 'lucide-react';
import { Register } from '../types';

export const formatCount = (n: number) => n.toLocaleString('id-ID');

/** "Buku Register Laporan Polisi" -> "Laporan Polisi", untuk daftar yang sempit. */
export const shortRegisterName = (name: string) => name.replace(/^(Buku )?Register /i, '') || name;

export const PageHead: React.FC<{
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
}> = ({ title, description, children }) => (
  <div className="flex flex-wrap items-start justify-between gap-4">
    <div>
      <h1 className="page-title">{title}</h1>
      {description && <p className="muted mt-0.5 max-w-[72ch]">{description}</p>}
    </div>
    {children && <div className="flex flex-wrap items-center gap-2.5">{children}</div>}
  </div>
);

export const Notice: React.FC<{
  type?: 'ok' | 'error' | 'warn';
  className?: string;
  children: React.ReactNode;
}> = ({ type = 'warn', className = '', children }) => (
  <div
    role={type === 'error' ? 'alert' : 'status'}
    className={`notice ${type === 'ok' ? 'is-ok' : type === 'error' ? 'is-error' : ''} ${className}`}
  >
    {children}
  </div>
);

export const Spinner: React.FC<{ className?: string }> = ({ className = 'h-5 w-5' }) => (
  <Loader2 aria-hidden="true" className={`animate-spin text-brand ${className}`} />
);

export const AccessDenied: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="panel mx-auto mt-12 max-w-lg p-6 text-center">
    <h1 className="section-title">Halaman khusus administrator</h1>
    <p className="muted mt-1">{children}</p>
  </div>
);

interface DialogProps {
  title: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  size?: 'normal' | 'wide' | 'full';
  /** Form panjang: Escape tidak menutup, supaya ketikan tidak hilang. */
  keepOnEscape?: boolean;
  flush?: boolean;
}

export const Dialog: React.FC<DialogProps> = ({
  title,
  onClose,
  children,
  size = 'normal',
  keepOnEscape = false,
  flush = false,
}) => {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof el.showModal === 'function') {
      if (!el.open) el.showModal();
    } else {
      el.setAttribute('open', '');
    }
    return () => {
      if (typeof el.close === 'function' && el.open) el.close();
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={`dialog ${size === 'wide' ? 'is-wide' : size === 'full' ? 'is-full' : ''} ${flush ? 'is-flush' : ''}`}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        if (!keepOnEscape) onClose();
      }}
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return;
        e.preventDefault();
        if (!keepOnEscape) onClose();
      }}
    >
      <h2 id={titleId} className={flush ? 'sr-only' : 'dialog-title'}>
        {title}
      </h2>
      {children}
    </dialog>
  );
};

export const ConfirmDialog: React.FC<{
  title: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  danger?: boolean;
  busy?: boolean;
  children: React.ReactNode;
}> = ({ title, confirmLabel, onConfirm, onClose, danger = true, busy = false, children }) => (
  <Dialog title={title} onClose={onClose}>
    <div className="muted mt-2 space-y-3">{children}</div>
    <div className="dialog-actions">
      <button type="button" className="btn" onClick={onClose} disabled={busy}>
        Batal
      </button>
      <button
        type="button"
        className={`btn ${danger ? 'btn-danger' : 'btn-primary'}`}
        onClick={onConfirm}
        disabled={busy}
      >
        {confirmLabel}
      </button>
    </div>
  </Dialog>
);

const dayLabel = (iso: string) => iso.split('-').reverse().join('/');

/** Satu tombol; rentang tanggal dipilih di dalam dialog. */
export const DateRangeFilter: React.FC<{
  start: string;
  end: string;
  onChange: (start: string, end: string) => void;
}> = ({ start, end, onChange }) => {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [error, setError] = useState('');
  const active = !!(start || end);
  const label = !active
    ? 'Filter tanggal'
    : start && end
      ? `${dayLabel(start)} sampai ${dayLabel(end)}`
      : start
        ? `Dari ${dayLabel(start)}`
        : `Sampai ${dayLabel(end)}`;

  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        className={`btn ${active ? 'btn-active' : ''}`}
        onClick={() => {
          setFrom(start);
          setTo(end);
          setError('');
          setOpen(true);
        }}
      >
        {label}
      </button>
      {active && (
        <button type="button" className="btn-link" onClick={() => onChange('', '')}>
          Hapus filter
        </button>
      )}
      {open && (
        <Dialog title="Filter tanggal" onClose={() => setOpen(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (from && to && from > to) {
                setError('Tanggal "Sampai" harus sama atau setelah "Dari".');
                return;
              }
              onChange(from, to);
              setOpen(false);
            }}
          >
            <div className="mt-4 grid grid-cols-2 gap-3.5">
              <label className="form-field">
                Dari
                <input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} />
              </label>
              <label className="form-field">
                Sampai
                <input type="date" className="input" value={to} onChange={(e) => setTo(e.target.value)} />
              </label>
            </div>
            <p className="form-error mt-3 min-h-[21px]" aria-live="polite">
              {error}
            </p>
            <div className="dialog-actions !mt-2">
              <button type="button" className="btn" onClick={() => setOpen(false)}>
                Batal
              </button>
              <button type="submit" className="btn btn-primary">
                Terapkan
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
};

/** Urutan, jumlah baris, dan pindah halaman di bawah tabel. */
export const TableFooter: React.FC<{
  sortOptions: Array<[string, string]>;
  sort: string;
  onSort: (value: string) => void;
  pageSize: number;
  onPageSize: (value: number) => void;
  page: number;
  totalPages: number;
  onPage: (page: number) => void;
  from: number;
  to: number;
  total: number;
}> = ({ sortOptions, sort, onSort, pageSize, onPageSize, page, totalPages, onPage, from, to, total }) => (
  <div className="panel-foot">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <label>
        Urutkan{' '}
        <select className="input ml-1" value={sort} onChange={(e) => onSort(e.target.value)}>
          {sortOptions.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        Baris{' '}
        <select className="input ml-1" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
          {[10, 20, 50, 100].map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </label>
      <span>{total === 0 ? '0 data' : `${formatCount(from)}–${formatCount(to)} dari ${formatCount(total)} data`}</span>
    </div>
    <nav aria-label="Halaman tabel" className="flex flex-wrap items-center gap-2">
      <button type="button" className="btn-link" disabled={page <= 1} onClick={() => onPage(1)}>
        Pertama
      </button>
      <button type="button" className="btn" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Sebelumnya
      </button>
      <span>
        Halaman {formatCount(page)} dari {formatCount(totalPages)}
      </span>
      <button type="button" className="btn" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
        Berikutnya
      </button>
      <button type="button" className="btn-link" disabled={page >= totalPages} onClick={() => onPage(totalPages)}>
        Terakhir
      </button>
    </nav>
  </div>
);

export const Switch: React.FC<{ checked: boolean; label: string; onChange: () => void }> = ({
  checked,
  label,
  onChange,
}) => (
  <button type="button" role="switch" aria-checked={checked} aria-label={label} title={checked ? 'Aktif' : 'Nonaktif'} className="switch" onClick={onChange} />
);

export const MoveButtons: React.FC<{
  name: string;
  index: number;
  count: number;
  onUp: () => void;
  onDown: () => void;
}> = ({ name, index, count, onUp, onDown }) => (
  <span className="inline-flex gap-1">
    <button type="button" className="btn btn-icon" aria-label={`Geser ${name} ke atas`} disabled={index === 0} onClick={onUp}>
      <ArrowUp className="h-4 w-4" />
    </button>
    <button
      type="button"
      className="btn btn-icon"
      aria-label={`Geser ${name} ke bawah`}
      disabled={index === count - 1}
      onClick={onDown}
    >
      <ArrowDown className="h-4 w-4" />
    </button>
  </span>
);

export const Tabs = <T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: Array<[T, string]>;
  value: T;
  onChange: (value: T) => void;
}) => (
  <div className="tabs" role="tablist">
    {tabs.map(([key, label]) => (
      <button key={key} type="button" role="tab" aria-selected={key === value} onClick={() => onChange(key)}>
        {label}
      </button>
    ))}
  </div>
);

export const RegisterOptions: React.FC<{ registers: Register[]; valueKey?: 'code' | 'id' }> = ({
  registers,
  valueKey = 'code',
}) => {
  const main = registers.filter((r) => r.category === 'B1-B19');
  const extra = registers.filter((r) => r.category !== 'B1-B19');
  const options = (list: Register[]) =>
    list.map((r) => (
      <option key={r.id} value={r[valueKey]}>
        {r.code} {shortRegisterName(r.name)}
      </option>
    ));
  return (
    <>
      <optgroup label="Register utama">{options(main)}</optgroup>
      <optgroup label="Register tambahan">{options(extra)}</optgroup>
    </>
  );
};

interface HeaderField {
  id: string;
  fieldKey: string;
  fieldLabel: string;
  groupHeader?: string;
}

/** Judul tabel register: kolom yang bergrup mendapat baris judul kedua. */
export const FieldHeader: React.FC<{
  fields: HeaderField[];
  before?: string;
  after?: string[];
}> = ({ fields, before, after = [] }) => {
  const top: Array<{ key: string; title: string; span: number; isGroup: boolean; narrow: boolean }> = [];
  fields.forEach((f) => {
    const last = top[top.length - 1];
    if (f.groupHeader && last?.isGroup && last.title === f.groupHeader) last.span++;
    else top.push({ key: f.id, title: f.groupHeader || f.fieldLabel, span: 1, isGroup: !!f.groupHeader, narrow: f.fieldKey === 'no_urut' });
  });
  const grouped = fields.filter((f) => f.groupHeader);
  const rows = grouped.length > 0 ? 2 : 1;
  return (
    <thead>
      <tr>
        {before && (
          <th rowSpan={rows} className="is-narrow">
            {before}
          </th>
        )}
        {top.map((c) => (
          <th
            key={c.key}
            colSpan={c.span}
            rowSpan={c.isGroup ? 1 : rows}
            className={c.isGroup ? 'is-group' : c.narrow ? 'is-narrow' : ''}
          >
            {c.title}
          </th>
        ))}
        {after.map((label, i) => (
          <th key={i} rowSpan={rows}>
            {label || <span className="sr-only">Tindakan</span>}
          </th>
        ))}
      </tr>
      {rows === 2 && (
        <tr>
          {grouped.map((f) => (
            <th key={f.id}>{f.fieldLabel}</th>
          ))}
        </tr>
      )}
    </thead>
  );
};

export const EmptyRow: React.FC<{ colSpan: number; children: React.ReactNode }> = ({ colSpan, children }) => (
  <tr>
    <td colSpan={colSpan} className="!py-12 text-center">
      {children}
    </td>
  </tr>
);
