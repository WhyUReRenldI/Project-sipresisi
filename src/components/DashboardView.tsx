import React, { useState } from 'react';
import {
  TableProperties,
  BookOpen,
  Database,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  SlidersHorizontal,
  FolderOpen,
  Sparkles,
  FolderPlus,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { store } from '../services/store';
import { t } from '../utils/i18n';

interface DashboardViewProps {
  onSelectRegister: (code: string) => void;
  onSelectView: (view: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  onSelectRegister,
  onSelectView,
}) => {
  const [bMode, setBMode] = useState<'b5' | 'b19'>('b5');
  const [showRGroup, setShowRGroup] = useState<boolean>(true);

  const registers = store.getRegisters();
  const rekapConfigs = store.getRekapConfigs();
  const auditLogs = store.getAuditLogs();

  // Calculate total records across all registers
  let totalRecordsCount = 0;
  registers.forEach((reg) => {
    totalRecordsCount += store.getRecords(reg.id).length;
  });

  const bRegisters = registers.filter((r) => r.category === 'B1-B19');
  const displayBRegisters = bMode === 'b5' ? bRegisters.slice(0, 5) : bRegisters;

  const rRegisters = registers.filter((r) => r.category === 'Register Tambahan');

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Top Banner */}
      <div className="relative overflow-hidden rounded-xl bg-[#141414] p-6 text-white shadow-md border border-[#2d2d2d]">
        <div className="relative z-10 max-w-3xl space-y-3">
          <div className="inline-flex items-center gap-2 rounded bg-blue-500/20 px-2.5 py-1 text-[11px] font-bold text-blue-400 border border-blue-500/30 font-mono">
            <Sparkles className="h-3.5 w-3.5 text-blue-400" />
            <span>SYSTEM ENGINE v2.5 • {registers.length} REGISTER TERSINKRON SUPABASE</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Technical Data Register & Dynamic Extraction System
          </h1>
          <p className="text-xs text-gray-300 leading-relaxed font-normal">
            Kelola data register B1–B19 dan 18 register tambahan secara efisien dengan
            fitur <strong className="text-blue-400 font-bold">Dynamic Field Engine</strong> dan{' '}
            <strong className="text-blue-400 font-bold">Dynamic Rekapitulasi</strong> tanpa perlu re-deploy / compile ulang.
          </p>
          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              onClick={() => onSelectView('rekap')}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white rounded text-xs font-bold flex items-center gap-2 transition shadow-xs"
            >
              <TableProperties className="h-4 w-4" />
              <span>{t('nav.rekap')}</span>
            </button>
            <button
              onClick={() => onSelectView('rekap_settings')}
              className="px-4 py-2 border border-[#3d3d3d] bg-white/5 hover:bg-white/10 text-white rounded text-xs font-bold flex items-center gap-2 transition"
            >
              <SlidersHorizontal className="h-4 w-4 text-blue-400" />
              <span>{t('nav.configure_columns')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="bg-[#eef2f7] border border-blue-100 p-4 rounded-lg flex items-center gap-4 shadow-2xs">
          <div className="w-10 h-10 bg-blue-500 text-white rounded flex items-center justify-center font-bold shrink-0">
            <BookOpen className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[10px] font-bold text-blue-600 uppercase tracking-wider">
              REGISTER TERDAFTAR
            </div>
            <div className="text-xl font-bold text-[#1a1c1e] font-mono">{registers.length} Registers</div>
            <div className="text-[10px] text-gray-500 font-medium">
              {bRegisters.length} Primary + {rRegisters.length} Extra
            </div>
          </div>
        </div>

        <div className="bg-[#eef2f7] border border-blue-100 p-4 rounded-lg flex items-center gap-4 shadow-2xs">
          <div className="w-10 h-10 bg-orange-500 text-white rounded flex items-center justify-center font-bold shrink-0">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[10px] font-bold text-orange-600 uppercase tracking-wider">
              TOTAL RECORD DATA
            </div>
            <div className="text-xl font-bold text-[#1a1c1e] font-mono">{totalRecordsCount} Entries</div>
            <div className="text-[10px] text-gray-500 font-medium">Tersimpan di Supabase</div>
          </div>
        </div>

        <div className="bg-[#eef2f7] border border-blue-100 p-4 rounded-lg flex items-center gap-4 shadow-2xs">
          <div className="w-10 h-10 bg-green-500 text-white rounded flex items-center justify-center font-bold shrink-0">
            <TableProperties className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[10px] font-bold text-green-600 uppercase tracking-wider">
              ACTIVE REKAP COLUMNS
            </div>
            <div className="text-xl font-bold text-[#1a1c1e] font-mono">{rekapConfigs.length} Columns</div>
            <div className="text-[10px] text-gray-500 font-medium">Dynamic Configured</div>
          </div>
        </div>

        <div className="bg-[#eef2f7] border border-blue-100 p-4 rounded-lg flex items-center gap-4 shadow-2xs">
          <div className="w-10 h-10 bg-purple-500 text-white rounded flex items-center justify-center font-bold shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <div className="text-[10px] font-bold text-purple-600 uppercase tracking-wider">
              AUDIT LOG TRAILS
            </div>
            <div className="text-xl font-bold text-[#1a1c1e] font-mono">{auditLogs.length} Events</div>
            <div className="text-[10px] text-gray-500 font-medium">User Audit Engine</div>
          </div>
        </div>
      </div>

      {/* Primary Registers (B1 - B19) Quick Access Section */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-3">
          <div>
            <h2 className="text-sm font-bold text-[#1a1c1e] uppercase tracking-wider flex items-center gap-2">
              <FolderOpen className="h-4 w-4 text-blue-600" />
              <span>Primary Registers ({bMode === 'b5' ? 'B1 – B5 Quick' : 'B1 – B19 Lengkap'})</span>
            </h2>
            <p className="text-xs text-gray-500 font-medium mt-0.5">
              Akses cepat data input, edit, hapus, dan ekstraksi kolom register utama.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-gray-500 font-bold">Tampilkan:</span>
            <button
              onClick={() => setBMode('b5')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition font-mono border ${
                bMode === 'b5'
                  ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                  : 'bg-gray-100 text-gray-600 border-gray-200 hover:bg-gray-200'
              }`}
            >
              B1 – B5 (5 Quick)
            </button>
            <button
              onClick={() => setBMode('b19')}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition font-mono border ${
                bMode === 'b19'
                  ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                  : 'bg-gray-100 text-gray-600 border-gray-200 hover:bg-gray-200'
              }`}
            >
              B1 – B19 (19 Lengkap)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
          {displayBRegisters.map((reg) => {
            const recordsCount = store.getRecords(reg.id).length;

            return (
              <div
                key={reg.code}
                onClick={() => {
                  onSelectRegister(reg.code);
                  onSelectView('register');
                }}
                className="group cursor-pointer rounded-lg border border-gray-200 bg-gray-50/60 p-4 hover:bg-blue-50/50 hover:border-blue-400 transition-all flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="rounded bg-blue-500/10 px-2 py-0.5 text-xs font-bold text-blue-600 font-mono border border-blue-200">
                      {reg.code}
                    </span>
                    <span className="text-[10px] font-mono font-bold text-gray-500">
                      {recordsCount} rows
                    </span>
                  </div>
                  <h3 className="mt-2 text-xs font-bold text-[#1a1c1e] line-clamp-2 group-hover:text-blue-600 transition">
                    {reg.name}
                  </h3>
                </div>
                <div className="mt-4 flex items-center text-[11px] font-bold text-blue-600 group-hover:translate-x-1 transition-transform">
                  <span>Open Data Grid</span>
                  <ArrowRight className="ml-1 h-3.5 w-3.5" />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Additional Registers (R20 - R37) Quick Access Section */}
      <div className="bg-white rounded-xl border border-gray-200 p-6 shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
          <div>
            <h2 className="text-sm font-bold text-[#1a1c1e] uppercase tracking-wider flex items-center gap-2">
              <FolderPlus className="h-4 w-4 text-emerald-600" />
              <span>Register Tambahan (R20 – R37 • {rRegisters.length} Registers)</span>
            </h2>
            <p className="text-xs text-gray-500 font-medium mt-0.5">
              Daftar register tambahan sektor spesifik R20 hingga R37.
            </p>
          </div>

          <button
            onClick={() => setShowRGroup(!showRGroup)}
            className="flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 rounded-lg border border-gray-200 transition font-mono"
          >
            <span>{showRGroup ? 'Sembunyikan' : 'Tampilkan R20-R37'}</span>
            {showRGroup ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </div>

        {showRGroup && (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 animate-in fade-in duration-200">
            {rRegisters.map((reg) => {
              const recordsCount = store.getRecords(reg.id).length;

              return (
                <div
                  key={reg.code}
                  onClick={() => {
                    onSelectRegister(reg.code);
                    onSelectView('register');
                  }}
                  className="group cursor-pointer rounded-lg border border-gray-200 bg-emerald-50/20 p-4 hover:bg-emerald-50/60 hover:border-emerald-400 transition-all flex flex-col justify-between"
                >
                  <div>
                    <div className="flex items-center justify-between">
                      <span className="rounded bg-emerald-500/10 px-2 py-0.5 text-xs font-bold text-emerald-700 font-mono border border-emerald-200">
                        {reg.code}
                      </span>
                      <span className="text-[10px] font-mono font-bold text-gray-500">
                        {recordsCount} rows
                      </span>
                    </div>
                    <h3 className="mt-2 text-xs font-bold text-[#1a1c1e] line-clamp-2 group-hover:text-emerald-700 transition">
                      {reg.name}
                    </h3>
                  </div>
                  <div className="mt-4 flex items-center text-[11px] font-bold text-emerald-700 group-hover:translate-x-1 transition-transform">
                    <span>Open Data Grid</span>
                    <ArrowRight className="ml-1 h-3.5 w-3.5" />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Dynamic Rekap Testing Verification Guide */}
      <div className="rounded-xl border border-blue-200 bg-blue-50/30 p-6 space-y-3">
        <div className="flex items-center gap-2 text-blue-900">
          <CheckCircle2 className="h-5 w-5 text-blue-600" />
          <h2 className="text-xs font-bold uppercase tracking-wider font-mono">
            PANDUAN VERIFIKASI: REGISTER & REKAP DINAMIS
          </h2>
        </div>
        <p className="text-xs text-gray-700 leading-relaxed font-medium">
          Pengujian fleksibilitas skema register dan rekapitulasi tanpa mengubah kode program:
        </p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="bg-white p-3 rounded-lg border border-blue-100 space-y-1">
            <span className="font-bold text-blue-800 font-mono text-[11px]">1. B1 - B19 & R20 - R37 Access</span>
            <p className="text-gray-600 text-[11px]">Gunakan dropdown toggle untuk membuka akses kilat {registers.length} register di dashboard.</p>
          </div>
          <div className="bg-white p-3 rounded-lg border border-blue-100 space-y-1">
            <span className="font-bold text-blue-800 font-mono text-[11px]">2. Auto Sequencing</span>
            <p className="text-gray-600 text-[11px]">Nomor urut register teratur otomatis (001, 002... 1000) tanpa lompat.</p>
          </div>
          <div className="bg-white p-3 rounded-lg border border-blue-100 space-y-1">
            <span className="font-bold text-blue-800 font-mono text-[11px]">3. Sort & Translation</span>
            <p className="text-gray-600 text-[11px]">Dukungan Bahasa Indonesia / English dan pengurutan berdasarkan tanggal / nomor urut.</p>
          </div>
        </div>
      </div>
    </div>
  );
};
