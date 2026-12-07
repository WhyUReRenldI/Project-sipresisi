import React, { useState } from 'react';
import {
  X,
  Database,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  Code2,
  ExternalLink,
  ShieldCheck,
  RefreshCw,
  Layers,
  Zap,
} from 'lucide-react';
import {
  isSupabaseConfigured,
  getSupabaseUrl,
  getSupabaseAnonKey,
  saveCustomSupabaseCredentials,
  fetchRecordsFromSupabase,
  SUPABASE_SQL_SCHEMA,
} from '../lib/supabase';
import { store } from '../services/store';

interface SupabaseModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const SupabaseModal: React.FC<SupabaseModalProps> = ({ isOpen, onClose }) => {
  const [copied, setCopied] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');

  const [inputUrl, setInputUrl] = useState(getSupabaseUrl());
  const [inputKey, setInputKey] = useState(getSupabaseAnonKey());

  if (!isOpen) return null;

  const isConnected = isSupabaseConfigured();
  const currentUrl = getSupabaseUrl();

  const handleCopySQL = () => {
    navigator.clipboard.writeText(SUPABASE_SQL_SCHEMA);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  };

  const handleSaveCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputUrl.trim() || !inputKey.trim()) {
      alert('Mohon isi Supabase URL dan Anon Key!');
      return;
    }
    saveCustomSupabaseCredentials(inputUrl, inputKey);
    setSyncing(true);
    await store.initSupabaseSync();
    setSyncing(false);

    // Test if tables exist
    const testFetch = await fetchRecordsFromSupabase();
    if (testFetch === null) {
      setSyncMsg('⚠️ PERHATIAN: URL & Key tersimpan, TAPI tabel "records" belum dibuat di Supabase! Mohon jalankan Skema SQL di Langkah #2 pada SQL Editor Supabase.');
    } else {
      setSyncMsg('✓ Berhasil menyimpan kredensial dan menyingkronkan database Supabase!');
      setTimeout(() => setSyncMsg(''), 5000);
    }
  };

  const handleForceSync = async () => {
    setSyncing(true);
    setSyncMsg('');
    await store.initSupabaseSync();
    setSyncing(false);

    const testFetch = await fetchRecordsFromSupabase();
    if (testFetch === null) {
      setSyncMsg('⚠️ PERHATIAN: Tabel "records" belum ditemukan di Supabase! Mohon salin & jalankan Skema SQL di Langkah #2 pada SQL Editor Supabase Anda.');
    } else {
      setSyncMsg('✓ Berhasil melakukan sinkronisasi ulang data dengan database Supabase!');
      setTimeout(() => setSyncMsg(''), 4000);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs font-sans">
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl bg-[#12151c] text-slate-100 shadow-2xl border border-slate-800 overflow-hidden">
        {/* Header */}
        <div className="p-5 bg-[#181c24] border-b border-slate-800 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3">
            <div className={`p-2.5 rounded-xl border ${isConnected ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30' : 'bg-amber-500/10 text-amber-400 border-amber-500/30'}`}>
              <Database className="h-6 w-6" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-white font-mono">
                  SINKRONISASI DATABASE SUPABASE
                </h2>
                <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${isConnected ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' : 'bg-amber-500/20 text-amber-300 border-amber-500/40'}`}>
                  {isConnected ? 'TERKONEKSI' : 'SIAP DIHUBUNGKAN'}
                </span>
              </div>
              <p className="text-xs text-slate-400 font-mono mt-0.5">
                Integrasi otomatis CRUD & Jejak Audit (*Audit Log*) dari semua akun terdaftar.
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
          {/* Status Indicator Card */}
          <div className={`p-4 rounded-xl border ${isConnected ? 'bg-emerald-950/30 border-emerald-500/40 text-emerald-200' : 'bg-slate-900 border-slate-800 text-slate-300'}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 font-mono font-bold text-sm text-white">
                  {isConnected ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                      <span>Supabase Realtime Database Aktif</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-4 w-4 text-amber-400" />
                      <span>Belum Menambahkan Kunci API Supabase</span>
                    </>
                  )}
                </div>
                <p className="text-xs leading-relaxed text-slate-300 font-mono">
                  {isConnected
                    ? `Terhubung ke: ${currentUrl.slice(0, 35)}... Seluruh tindakan CRUD & audit log dari semua pengguna akan tersimpan secara otomatis.`
                    : 'Aplikasi saat ini menggunakan penyimpanan lokal. Tambahkan variabel lingkungan Supabase untuk mengaktifkan sinkronisasi database antar-akun.'}
                </p>
              </div>

              {isConnected && (
                <button
                  onClick={handleForceSync}
                  disabled={syncing}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-mono font-bold text-xs rounded-lg transition flex items-center gap-1.5 shrink-0"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  <span>{syncing ? 'Menyingkron...' : 'Sinkron Sekarang'}</span>
                </button>
              )}
            </div>

            {syncMsg && (
              <div className="mt-3 p-2 rounded bg-emerald-900/60 border border-emerald-500/50 text-emerald-200 font-mono text-[11px]">
                {syncMsg}
              </div>
            )}
          </div>

          {/* Guide Step 1: Input or Environment Variables */}
          <div className="space-y-4 bg-[#181c24] p-4 rounded-xl border border-slate-800">
            <h3 className="text-xs font-bold text-amber-400 font-mono uppercase tracking-wider flex items-center gap-2">
              <Zap className="h-4 w-4" />
              <span>1. KONEKSIKAN SUPABASE UNTUK SINKRONISASI LINTAS LAPTOP/DEVICE</span>
            </h3>

            <form onSubmit={handleSaveCredentials} className="space-y-3 bg-[#0d0f14] p-3.5 rounded-xl border border-slate-800 font-mono text-xs">
              <p className="text-slate-300 text-[11px] leading-relaxed">
                Masukkan <strong className="text-white">Supabase URL</strong> dan <strong className="text-white">Anon Key</strong> Anda di bawah ini agar semua laptop/perangkat yang membuka link publik secara otomatis sinkron secara <span className="text-emerald-400 font-bold">Realtime</span>:
              </p>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  SUPABASE URL:
                </label>
                <input
                  type="text"
                  value={inputUrl}
                  onChange={(e) => setInputUrl(e.target.value)}
                  placeholder="https://xxxx.supabase.co"
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-emerald-400 font-mono text-xs focus:outline-none focus:border-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  SUPABASE ANON KEY:
                </label>
                <input
                  type="password"
                  value={inputKey}
                  onChange={(e) => setInputKey(e.target.value)}
                  placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                  className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-slate-700 text-emerald-400 font-mono text-xs focus:outline-none focus:border-emerald-500"
                />
              </div>
              <button
                type="submit"
                disabled={syncing}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-lg transition flex items-center justify-center gap-2 text-xs"
              >
                <Database className="h-4 w-4" />
                <span>{syncing ? 'Menghubungkan...' : 'Simpan & Hubungkan Database Realtime'}</span>
              </button>
            </form>

            <div className="bg-[#0d0f14] p-3 rounded-lg border border-slate-800 space-y-2 font-mono text-[11px]">
              <div className="flex items-center justify-between text-slate-300 border-b border-slate-800 pb-2">
                <span className="font-bold text-blue-400">Atau Atur Permanen di Environment Variables Server:</span>
                <span className="text-slate-500">Ikon ⚙️ Settings / Secrets</span>
              </div>
              <div className="space-y-1 text-slate-400">
                <div>Nama Variabel 1: <strong className="text-emerald-400">VITE_SUPABASE_URL</strong></div>
                <div>Nama Variabel 2: <strong className="text-emerald-400">VITE_SUPABASE_ANON_KEY</strong></div>
              </div>
            </div>
          </div>

          {/* Guide Step 2: Auto SQL Schema */}
          <div className="space-y-3 bg-[#181c24] p-4 rounded-xl border border-slate-800">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-blue-400 font-mono uppercase tracking-wider flex items-center gap-2">
                <Code2 className="h-4 w-4" />
                <span>2. SKEMA DDL TABEL SUPABASE (AUTO SYNC)</span>
              </h3>

              <button
                onClick={handleCopySQL}
                className="px-3 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-mono font-bold text-xs flex items-center gap-1.5 transition shadow-xs"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-300" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Tersalin!' : 'Salin Skema SQL'}</span>
              </button>
            </div>

            <p className="text-slate-300 leading-relaxed">
              Jalankan query SQL berikut di menu **SQL Editor** dashboard Supabase Anda untuk menyiapkan tabel `users`, `records`, dan `audit_logs`:
            </p>

            <pre className="p-3 bg-[#0d0f14] rounded-lg border border-slate-800 text-emerald-400 font-mono text-[10px] overflow-x-auto max-h-48 custom-scrollbar">
              {SUPABASE_SQL_SCHEMA}
            </pre>
          </div>

          {/* Guide Step 3: Automated Actions Logged */}
          <div className="space-y-2 bg-[#181c24] p-4 rounded-xl border border-slate-800 text-slate-300">
            <h3 className="text-xs font-bold text-emerald-400 font-mono uppercase tracking-wider flex items-center gap-2">
              <ShieldCheck className="h-4 w-4" />
              <span>3. FITUR OTOMATISASI OTOMATIS (SINKRONISASI AKUN)</span>
            </h3>
            <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-300 font-mono">
              <li><strong>Otomatis Sinkron CRUD Record:</strong> Setiap penambahan, pengubahan, atau penghapusan berkas register (B1-R37) dari akun manapun akan langsung tersimpan di Supabase.</li>
              <li><strong>Otomatis Log Aktivitas (*Audit Log*):</strong> Semua riwayat login, ubah password, dan aksi CRUD disertai nama user & NRP akan tersimpan di Supabase.</li>
              <li><strong>Multi-User Realtime:</strong> Perubahan data dari User A akan langsung tercermin di layar User B tanpa perlu refresh halaman.</li>
            </ul>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 bg-[#181c24] border-t border-slate-800 flex items-center justify-between text-slate-400 font-mono text-xs">
          <span>Akses Supabase Terenkripsi • Web API Standard</span>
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
