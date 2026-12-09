import React, { useEffect, useState } from 'react';
import {
  Shield,
  KeyRound,
  AlertCircle,
  Eye,
  EyeOff,
  User,
  Lock,
  ArrowRight,
  ShieldAlert,
  ShieldCheck,
  Database,
  Server,
  Fingerprint,
} from 'lucide-react';
import { store } from '../services/store';
import { isSupabaseConfigured, getSupabaseProjectRef } from '../lib/supabase';

interface LoginFormViewProps {
  onLoginSuccess: () => void;
}

export const LoginFormView: React.FC<LoginFormViewProps> = ({ onLoginSuccess }) => {
  const [loginName, setLoginName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [needsMigration, setNeedsMigration] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const configured = isSupabaseConfigured();
  const projectRef = getSupabaseProjectRef();
  const [dbOnline, setDbOnline] = useState(() => store.getSyncState().online);

  useEffect(() => {
    const timer = setInterval(() => setDbOnline(store.getSyncState().online), 4000);
    return () => clearInterval(timer);
  }, []);

  const handleManualLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setNeedsMigration(false);
    setIsLoading(true);

    try {
      const res = await store.login(loginName, password);
      if (res.success) {
        setPassword('');
        onLoginSuccess();
        return;
      }
      setErrorMsg(res.message);
      setNeedsMigration(Boolean(res.needsMigration));
    } catch (err: any) {
      setErrorMsg(err?.message || 'Login gagal. Coba lagi.');
    } finally {
      setIsLoading(false);
      setPassword('');
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#0d0f12] text-slate-100 flex flex-col justify-between font-sans selection:bg-blue-600 selection:text-white">
      {/* Top Bar Header */}
      <div className="w-full bg-[#14171d] border-b border-slate-800/80 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3.5">
          <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-900 shadow-md border border-slate-700">
            <img
              src="/app_logo.jpg?v=data_v2"
              alt="Logo SI-PRESISI"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
              onError={(e) => {
                const target = e.target as HTMLImageElement;
                if (!target.dataset.triedFallback) {
                  target.dataset.triedFallback = 'true';
                  target.src = '/app_logo.png?v=data_v2';
                }
              }}
            />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-black tracking-wider text-white uppercase font-mono">
                SI-PRESISI RESKRIM 37
              </h1>
              <span className="hidden sm:inline-block bg-amber-500/20 text-amber-300 font-extrabold text-[10px] font-mono px-2 py-0.5 rounded border border-amber-500/30">
                POLRI DIGITAL PORTAL
              </span>
            </div>
            <p className="text-[11px] text-blue-400 font-bold font-mono tracking-tight">
              SISTEM INFORMASI REGISTER & REKAPITULASI 37 PERKARA RESKRIM POLRI
            </p>
          </div>
        </div>

        <div className="hidden sm:flex items-center gap-2 bg-slate-800/60 px-3 py-1.5 rounded-full border border-slate-700/60 text-xs font-mono text-slate-300">
          <Database className={`h-4 w-4 ${dbOnline ? 'text-emerald-400' : 'text-amber-400'}`} />
          <span>{dbOnline ? 'Database terhubung' : 'Menunggu database'}</span>
        </div>
      </div>

      {/* Main Container */}
      <div className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 flex flex-col justify-center my-auto">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left Column: Login Box */}
          <div className="lg:col-span-5 flex flex-col justify-between bg-[#14171d] p-6 sm:p-8 rounded-2xl border border-slate-800 shadow-2xl relative overflow-hidden">
            <div className="absolute -top-24 -right-24 w-48 h-48 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />

            <div>
              <div className="flex items-center justify-between mb-6">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-500/10 text-blue-400 border border-blue-500/20 text-xs font-mono font-bold">
                  <Lock className="h-3.5 w-3.5" /> LOGIN PETUGAS
                </span>
                <span className="text-[11px] font-mono text-slate-400">Ver. 2.5.0</span>
              </div>

              <h2 className="text-2xl font-bold text-white tracking-tight mb-2">
                Masuk ke Portal Reskrim
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed mb-6 font-mono">
                Kredensial diverifikasi langsung oleh server database. Password tidak disimpan di
                browser.
              </p>

              {errorMsg && (
                <div className="mb-5 p-3.5 rounded-xl bg-red-950/80 border border-red-500/40 text-red-300 text-xs flex items-start gap-2.5 font-mono">
                  <ShieldAlert className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <span className="block">{errorMsg}</span>
                    {needsMigration && (
                      <span className="block text-[11px] text-amber-300">
                        Admin: jalankan <strong>supabase/sql/01_schema.sql</strong> lalu{' '}
                        <strong>02_seed_catalog.sql</strong> di Supabase SQL Editor.
                      </span>
                    )}
                  </div>
                </div>
              )}

              <form onSubmit={handleManualLogin} className="space-y-4" autoComplete="off">
                <div>
                  <label className="block text-xs font-bold font-mono text-slate-300 uppercase tracking-wider mb-1.5">
                    Username
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <User className="h-4 w-4" />
                    </div>
                    <input
                      type="text"
                      required
                      autoFocus
                      autoComplete="username"
                      value={loginName}
                      onChange={(e) => setLoginName(e.target.value)}
                      placeholder="Username terdaftar"
                      className="w-full bg-slate-900/90 border border-slate-700/80 rounded-xl pl-10 pr-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 font-mono transition"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold font-mono text-slate-300 uppercase tracking-wider mb-1.5">
                    Kata Sandi
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <KeyRound className="h-4 w-4" />
                    </div>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan kata sandi..."
                      className="w-full bg-slate-900/90 border border-slate-700/80 rounded-xl pl-10 pr-10 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 font-mono transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-200"
                      aria-label="Tampilkan kata sandi"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoading || !configured}
                  className="w-full mt-2 py-3 px-4 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 disabled:text-slate-400 text-white font-bold text-xs rounded-xl shadow-lg shadow-blue-600/30 flex items-center justify-center gap-2 transition-all font-mono"
                >
                  {isLoading ? (
                    <span>Memverifikasi Akses...</span>
                  ) : (
                    <>
                      <span>MASUK SEKARANG</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>

                {!configured && (
                  <div className="p-3 rounded-lg bg-amber-950/40 border border-amber-500/40 text-amber-200 text-[11px] font-mono flex items-start gap-2">
                    <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                    <span>
                      Database Supabase belum dikonfigurasi. Atur <strong>VITE_SUPABASE_URL</strong>{' '}
                      dan <strong>VITE_SUPABASE_ANON_KEY</strong> pada environment server.
                    </span>
                  </div>
                )}
              </form>
            </div>

            <div className="mt-8 pt-4 border-t border-slate-800 text-[11px] text-slate-500 font-mono text-center">
              Akses khusus personel terotorisasi Mabes / Polda / Polres Polri.
            </div>
          </div>

          {/* Right Column: status sistem (tanpa daftar akun) */}
          <div className="lg:col-span-7 flex flex-col justify-between space-y-4">
            <div className="bg-[#14171d] p-6 rounded-2xl border border-slate-800 shadow-xl space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2 font-mono uppercase">
                    <Server className="h-4 w-4 text-blue-400" />
                    <span>STATUS SISTEM & KEAMANAN AKSES</span>
                  </h3>
                  <p className="text-xs text-slate-400 font-mono mt-0.5">
                    Seluruh data register tersimpan di database Supabase, bukan di perangkat.
                  </p>
                </div>
                <span
                  className={`self-start sm:self-auto text-[10px] font-mono px-2.5 py-1 rounded border font-bold ${
                    dbOnline
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                      : 'bg-amber-500/10 text-amber-300 border-amber-500/30'
                  }`}
                >
                  {dbOnline ? 'DATABASE ONLINE' : 'DATABASE OFFLINE'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-emerald-400 font-mono text-[11px] font-bold uppercase">
                    <ShieldCheck className="h-4 w-4" />
                    <span>Verifikasi Server</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Password dicocokkan sebagai hash bcrypt di PostgreSQL lewat RPC{' '}
                    <code className="text-slate-300">app_login</code>. Browser tidak pernah menerima
                    hash atau password.
                  </p>
                </div>

                <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-blue-400 font-mono text-[11px] font-bold uppercase">
                    <Fingerprint className="h-4 w-4" />
                    <span>Sesi Terbatas</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Sesi berlaku 8 jam dan hanya berisi identitas petugas — tanpa password, tanpa
                    flag autentikasi yang bisa dipalsukan manual.
                  </p>
                </div>

                <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-amber-400 font-mono text-[11px] font-bold uppercase">
                    <Database className="h-4 w-4" />
                    <span>Sumber Data Tunggal</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Register, kolom, data entri, rekap, akun, dan audit log semuanya tersimpan di
                    tabel Supabase. Tidak ada data contoh yang ditanam di kode aplikasi.
                  </p>
                </div>

                <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-slate-300 font-mono text-[11px] font-bold uppercase">
                    <Shield className="h-4 w-4" />
                    <span>Jejak Audit</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Setiap login, tambah, ubah, dan hapus dicatat dengan nama petugas, NRP, dan
                    waktu kejadian pada tabel <code className="text-slate-300">audit_logs</code>.
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-4 font-mono text-[11px] text-slate-400 space-y-1">
                <div className="flex items-center justify-between">
                  <span>Proyek Supabase</span>
                  <span className="text-slate-200">{projectRef || '—'}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Status sinkronisasi</span>
                  <span className={dbOnline ? 'text-emerald-400' : 'text-amber-300'}>
                    {dbOnline ? 'Tersambung' : 'Menunggu koneksi'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span>Antrean perubahan lokal</span>
                  <span className="text-slate-200">{store.getSyncState().pending} item</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Footer Info */}
      <div className="w-full bg-[#14171d] border-t border-slate-800/80 px-4 py-3 text-center text-xs text-slate-500 font-mono">
        Biro Pembinaan Operasi (Ro Binops) • Kepolisian Negara Republik Indonesia © 2026
      </div>
    </div>
  );
};
