import React, { useState } from 'react';
import {
  X,
  Database,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Code2,
  ShieldCheck,
  RefreshCw,
  TerminalSquare,
  HardDrive,
} from 'lucide-react';
import {
  isSupabaseConfigured,
  getSupabaseUrl,
  fetchRecordsFromSupabase,
  SUPABASE_SQL_SCHEMA,
} from '../lib/supabase';
import { store } from '../services/store';

interface SupabaseModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SupabaseModal: React.FC<SupabaseModalProps> = ({ isOpen, onClose }) => {
  const [copied, setCopied] = useState<'schema' | 'migration' | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');

  if (!isOpen) return null;

  const isConnected = isSupabaseConfigured();
  const currentUrl = getSupabaseUrl();

  const handleCopy = (text: string, kind: 'schema' | 'migration') => {
    navigator.clipboard.writeText(text);
    setCopied(kind);
    setTimeout(() => setCopied(null), 2500);
  };

  const handleForceSync = async () => {
    setSyncing(true);
    setSyncMsg('');
    await store.initSupabaseSync();
    setSyncing(false);

    const testFetch = await fetchRecordsFromSupabase();
    if (testFetch === null) {
      setSyncMsg(
        '⚠️ Tabel "records" belum ditemukan di Supabase! Jalankan migration SQL pada Langkah #2.'
      );
    } else {
      setSyncMsg('✓ Data berhasil dimuat ulang dari Supabase.');
      setTimeout(() => setSyncMsg(''), 4000);
    }
  };

  const migrationCommand = `# 1. Install Supabase CLI
npm install -g supabase

# 2. Login & link project
supabase login
supabase link --project-ref <PROJECT_REF>

# 3. Jalankan migration (schema + seed data awal)
supabase db push

# Atau tanpa CLI: buka SQL Editor Supabase,
# lalu jalankan file:
#   supabase/migrations/20261210000000_init_schema.sql
#   supabase/migrations/20261210000001_seed_initial_data.sql
#   supabase/migrations/20261210000002_migrate_local_data.sql`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs font-sans">
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-[#12151c] text-slate-100 shadow-2xl border border-slate-800 overflow-hidden">
        {/* Header */}
        <div className="p-5 bg-[#181c24] border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div
              className={`p-2.5 rounded-xl border ${
                isConnected
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                  : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
              }`}
            >
              <Database className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-white font-mono">
                  DATABASE SUPABASE
                </h2>
                <span
                  className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                    isConnected
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  }`}
                >
                  {isConnected ? 'TERKONEKSI' : 'BELUM DIKONFIGURASI'}
                </span>
              </div>
              <p className="text-xs text-slate-400 font-mono mt-0.5">
                Supabase adalah satu-satunya database. Tidak ada data bisnis yang disimpan di
                localStorage.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-6 custom-scrollbar text-xs">
          {/* Status */}
          <div
            className={`p-4 rounded-xl border ${
              isConnected
                ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200'
                : 'bg-slate-900 border-slate-800 text-slate-300'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 font-mono font-bold text-sm text-white">
                  {isConnected ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      <span>Supabase Terhubung</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-4 w-4 text-amber-400" />
                      <span>Kredensial Supabase Belum Diatur</span>
                    </>
                  )}
                </div>
                <p className="text-xs leading-relaxed text-slate-300 font-mono">
                  {isConnected
                    ? `Terhubung ke: ${currentUrl.slice(0, 40)}... Semua user, register, kolom, data, rekap, dan audit log dibaca/ditulis langsung ke Supabase.`
                    : 'Atur VITE_SUPABASE_URL dan VITE_SUPABASE_ANON_KEY pada environment variables, lalu restart aplikasi.'}
                </p>
              </div>

              {isConnected && (
                <button
                  onClick={handleForceSync}
                  disabled={syncing}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-mono font-bold text-xs rounded-lg transition flex items-center gap-1.5 shrink-0"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  <span>{syncing ? 'Memuat...' : 'Muat Ulang'}</span>
                </button>
              )}
            </div>

            {syncMsg && (
              <div className="mt-3 p-2 rounded bg-emerald-900/60 border border-emerald-500/50 text-emerald-200 font-mono text-[11px]">
                {syncMsg}
              </div>
            )}
          </div>

          {/* Step 1: env */}
          <div className="space-y-3 bg-[#181c24] p-4 rounded-xl border border-slate-800">
            <h3 className="text-xs font-bold text-amber-400 font-mono uppercase tracking-wider flex items-center gap-2">
              <TerminalSquare className="h-4 w-4" />
              <span>1. KONFIGURASI ENVIRONMENT</span>
            </h3>
            <div className="bg-[#0d0f14] p-3 rounded-lg border border-slate-800 space-y-2 font-mono text-[11px]">
              <div className="text-slate-400">Buat file <strong className="text-white">.env</strong> di root project:</div>
              <pre className="text-emerald-400 whitespace-pre-wrap">{`VITE_SUPABASE_URL="https://xxxx.supabase.co"
VITE_SUPABASE_ANON_KEY="eyJhbGciOiJIUzI1NiIs..."`}</pre>
              <div className="text-slate-500 pt-1">
                Kredensial hanya dibaca dari environment. Form penyimpanan kredensial di browser
                sudah dihapus.
              </div>
            </div>
          </div>

          {/* Step 2: SQL schema */}
          <div className="space-y-3 bg-[#181c24] p-4 rounded-xl border border-slate-800">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-blue-400 font-mono uppercase tracking-wider flex items-center gap-2">
                <Code2 className="h-4 w-4" />
                <span>2. SKEMA TABEL (MIGRATION SQL)</span>
              </h3>

              <button
                onClick={() => handleCopy(SUPABASE_SQL_SCHEMA, 'schema')}
                className="px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-mono font-bold text-xs flex items-center gap-1.5 transition shadow-xs"
              >
                {copied === 'schema' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-300" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copied === 'schema' ? 'Tersalin!' : 'Salin Skema SQL'}</span>
              </button>
            </div>

            <p className="text-slate-300 leading-relaxed">
              Jalankan skema berikut di <strong>SQL Editor</strong> Supabase. Skema lengkap beserta
              seed data awal tersedia di folder <code className="text-emerald-400">supabase/migrations/</code>.
            </p>

            <pre className="p-3 bg-[#0d0f14] rounded-lg border border-slate-800 text-emerald-400 font-mono text-[10px] overflow-x-auto max-h-48 custom-scrollbar">
              {SUPABASE_SQL_SCHEMA}
            </pre>
          </div>

          {/* Step 3: migration CLI */}
          <div className="space-y-3 bg-[#181c24] p-4 rounded-xl border border-slate-800">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-purple-400 font-mono uppercase tracking-wider flex items-center gap-2">
                <HardDrive className="h-4 w-4" />
                <span>3. CARA MENJALANKAN MIGRATION</span>
              </h3>
              <button
                onClick={() => handleCopy(migrationCommand, 'migration')}
                className="px-3 py-1.5 rounded bg-purple-600 hover:bg-purple-500 text-white font-mono font-bold text-xs flex items-center gap-1.5 transition shadow-xs"
              >
                {copied === 'migration' ? (
                  <Check className="h-3.5 w-3.5 text-emerald-300" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                <span>{copied === 'migration' ? 'Tersalin!' : 'Salin Perintah'}</span>
              </button>
            </div>
            <pre className="p-3 bg-[#0d0f14] rounded-lg border border-slate-800 text-purple-300 font-mono text-[10px] overflow-x-auto whitespace-pre-wrap">
              {migrationCommand}
            </pre>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Migration <code className="text-emerald-400">migrate_local_data.sql</code> menyediakan
              cara memindahkan data lama dari browser (localStorage) ke Supabase. Setelah migration,
              aplikasi tidak lagi menulis ke localStorage.
            </p>
          </div>

          {/* Step 4: guarantees */}
          <div className="space-y-2 bg-[#181c24] p-4 rounded-xl border border-slate-800 text-slate-300">
            <h3 className="text-xs font-bold text-emerald-400 font-mono uppercase tracking-wider flex items-center gap-2">
              <ShieldCheck className="h-4 w-4" />
              <span>4. JAMINAN ARSITEKTUR DATA</span>
            </h3>
            <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-300 font-mono">
              <li><strong>Single source of truth:</strong> seluruh data bisnis dibaca dari tabel Supabase.</li>
              <li><strong>Write-through:</strong> setiap create/update/delete langsung menulis ke Supabase.</li>
              <li><strong>Tanpa localStorage:</strong> browser hanya menyimpan ID sesi login (sessionStorage).</li>
              <li><strong>Multi-device:</strong> Realtime + polling menjaga cache memori tetap sinkron.</li>
            </ul>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-[#181c24] border-t border-slate-800 flex items-center justify-between text-slate-400 font-mono text-xs">
          <span>Supabase PostgreSQL • Realtime Enabled</span>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-white font-bold rounded-lg transition"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
