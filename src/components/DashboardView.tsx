import React, { useState } from 'react';
import { SlidersHorizontal, Table2 } from 'lucide-react';
import { store } from '../services/store';
import { Register } from '../types';
import { Logo } from './Logo';
import { formatCount, shortRegisterName } from './ui';

interface DashboardViewProps {
  onSelectRegister: (code: string) => void;
  onSelectView: (view: string) => void;
}

// Aplikasi hanya memuat sejumlah ini catatan riwayat terbaru.
const AUDIT_LOG_LIMIT = 500;

export const DashboardView: React.FC<DashboardViewProps> = ({ onSelectRegister, onSelectView }) => {
  const [firstFiveOnly, setFirstFiveOnly] = useState(true);
  const [showExtra, setShowExtra] = useState(true);

  const registers = store.getRegisters();
  const mainRegisters = registers.filter((r) => r.category === 'B1-B19');
  const extraRegisters = registers.filter((r) => r.category === 'Register Tambahan');
  const auditCount = store.getAuditLogs().length;

  const counts = new Map(registers.map((r) => [r.id, store.getRegisterRecordCount(r.id)]));
  const total = [...counts.values()].reduce((sum, n) => sum + n, 0);
  const largest = Math.max(1, ...counts.values());

  const registerList = (list: Register[]) => (
    <div className="reg-list">
      {list.map((reg) => {
        const count = counts.get(reg.id) ?? 0;
        return (
          <button key={reg.code} type="button" title={reg.name} onClick={() => onSelectRegister(reg.code)}>
            <span className="font-semibold text-brand-dark">{reg.code}</span>
            <span className="truncate">{shortRegisterName(reg.name)}</span>
            <span className="reg-bar">
              <i style={{ width: `${Math.round((count / largest) * 100)}%` }} />
            </span>
            <span className="text-right font-medium">{formatCount(count)}</span>
          </button>
        );
      })}
      {list.length % 2 === 1 && <span aria-hidden="true" className="max-[1100px]:hidden" />}
    </div>
  );

  return (
    <div className="space-y-7">
      <div className="hero">
        <div className="hero-main">
          <div>
            <h1>Sistem Register Data &amp; Rekapitulasi Perkara</h1>
            <p>
              Kelola register B1–B19 dan {extraRegisters.length} register tambahan dalam satu tempat. Kolom register
              dan susunan rekapitulasi dapat disesuaikan tanpa mengubah aplikasi.
            </p>
            <div className="flex flex-wrap gap-2.5">
              <button type="button" className="btn btn-primary !px-4 !py-2.5" onClick={() => onSelectView('rekap')}>
                <Table2 className="h-[18px] w-[18px]" />
                Buka rekap
              </button>
              <button
                type="button"
                className="btn btn-on-dark !px-4 !py-2.5"
                onClick={() => onSelectView('rekap_settings')}
              >
                <SlidersHorizontal className="h-[18px] w-[18px]" />
                Atur kolom
              </button>
            </div>
          </div>
          <Logo />
        </div>
        <dl className="hero-facts">
          <div>
            <dt>Data tersimpan</dt>
            <dd>{formatCount(total)}</dd>
          </div>
          <div>
            <dt>Register</dt>
            <dd>{formatCount(registers.length)}</dd>
            <small>
              {mainRegisters.length} utama, {extraRegisters.length} tambahan
            </small>
          </div>
          <div>
            <dt>Kolom rekap aktif</dt>
            <dd>{formatCount(store.getRekapConfigs().length)}</dd>
          </div>
          <div>
            <dt>Riwayat perubahan</dt>
            <dd>{auditCount >= AUDIT_LOG_LIMIT ? `${AUDIT_LOG_LIMIT}+` : formatCount(auditCount)}</dd>
          </div>
        </dl>
      </div>

      <section>
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <h2 className="section-title">Register utama</h2>
          <div className="segmented">
            <button type="button" aria-pressed={firstFiveOnly} onClick={() => setFirstFiveOnly(true)}>
              B1–B5
            </button>
            <button type="button" aria-pressed={!firstFiveOnly} onClick={() => setFirstFiveOnly(false)}>
              Semua
            </button>
          </div>
        </div>
        {registerList(firstFiveOnly ? mainRegisters.slice(0, 5) : mainRegisters)}
      </section>

      <section>
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <h2 className="section-title">Register tambahan</h2>
          <button type="button" className="btn-link" aria-expanded={showExtra} onClick={() => setShowExtra(!showExtra)}>
            {showExtra ? 'Sembunyikan' : 'Tampilkan'}
          </button>
        </div>
        {showExtra && registerList(extraRegisters)}
      </section>
    </div>
  );
};
