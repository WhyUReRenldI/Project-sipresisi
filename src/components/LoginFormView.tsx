import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  KeyRound,
  Eye,
  EyeOff,
  User,
  Lock,
  ArrowRight,
  ShieldAlert,
  BookOpen,
  Users,
  LifeBuoy,
} from 'lucide-react';
import { store } from '../services/store';
import { isLoginServiceReachable, isSupabaseConfigured } from '../lib/supabase';

interface LoginFormViewProps {
  onLoginSuccess: () => void;
}

export const LoginFormView: React.FC<LoginFormViewProps> = ({ onLoginSuccess }) => {
  const [loginName, setLoginName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState(() => store.getSessionNotice() ?? '');
  const [isLoading, setIsLoading] = useState(false);

  const configured = isSupabaseConfigured();
  const [systemStatus, setSystemStatus] = useState<'checking' | 'ready' | 'offline'>(
    configured ? 'checking' : 'offline'
  );

  // Data belum boleh dimuat sebelum masuk, jadi yang diperiksa layanan login.
  useEffect(() => {
    if (!configured) return;
    let active = true;
    const check = async () => {
      const ok = await isLoginServiceReachable();
      if (active) setSystemStatus(ok ? 'ready' : 'offline');
      return ok;
    };
    void check();
    const timer = setInterval(() => {
      void check().then((ok) => ok && clearInterval(timer));
    }, 15_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [configured]);

  const handleManualLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setIsLoading(true);

    try {
      const res = await store.login(loginName, password);
      if (res.success) {
        setPassword('');
        onLoginSuccess();
        return;
      }
      setErrorMsg(res.message);
    } catch {
      setErrorMsg('Login gagal. Silakan coba lagi atau hubungi administrator unit.');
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
          <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white shadow-md border border-slate-600 ring-1 ring-white/10">
            <img
              src="/app_logo.png?v=sibinops"
              alt="Logo Polri — SISBINOPS"
              referrerPolicy="no-referrer"
              className="h-full w-full object-contain p-0.5"
              onError={(e) => {
                (e.target as HTMLImageElement).src = '/logo_polri.png?v=sibinops';
              }}
            />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-black tracking-wider text-white uppercase font-mono">
                SISBINOPS
              </h1>
              <span className="hidden sm:inline-block bg-amber-500/20 text-amber-300 font-extrabold text-[10px] font-mono px-2 py-0.5 rounded border border-amber-500/30">
                POLRI DIGITAL PORTAL
              </span>
            </div>
            <p className="text-[11px] text-blue-400 font-bold font-mono tracking-tight">
              SISTEM INFORMASI PEMBINAAN OPERASI • REGISTER & REKAPITULASI 37 PERKARA RESKRIM POLRI
            </p>
          </div>
        </div>

        <div className="hidden sm:flex items-center gap-2 bg-slate-800/60 px-3 py-1.5 rounded-full border border-slate-700/60 text-xs font-mono text-slate-300">
          <span
            className={`h-2 w-2 rounded-full ${
              systemStatus === 'ready'
                ? 'bg-emerald-400'
                : systemStatus === 'checking'
                  ? 'bg-amber-400 animate-pulse'
                  : 'bg-rose-400'
            }`}
          />
          <span>
            {systemStatus === 'ready'
              ? 'Sistem siap'
              : systemStatus === 'checking'
                ? 'Memeriksa sistem…'
                : 'Sistem tidak tersedia'}
          </span>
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
                <span className="text-[11px] font-mono text-slate-400">Ver. 2.5.1</span>
              </div>

              <h2 className="text-2xl font-bold text-white tracking-tight mb-2">
                Masuk ke Portal Reskrim
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed mb-6">
                Gunakan username dan kata sandi yang diberikan administrator unit Anda.
              </p>

              {errorMsg && (
                <div className="mb-5 p-3.5 rounded-xl bg-red-950/80 border border-red-500/40 text-red-300 text-xs flex items-start gap-2.5">
                  <ShieldAlert className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                  <span className="block">{errorMsg}</span>
                </div>
              )}

              <form onSubmit={handleManualLogin} className="space-y-4" autoComplete="off">
                <div>
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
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
                      className="w-full bg-slate-900/90 border border-slate-700/80 rounded-xl pl-10 pr-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1.5">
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
                      className="w-full bg-slate-900/90 border border-slate-700/80 rounded-xl pl-10 pr-10 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 transition"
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
                  className="w-full mt-2 py-3 px-4 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-700 disabled:text-slate-400 text-white font-bold text-xs rounded-xl shadow-lg shadow-blue-600/30 flex items-center justify-center gap-2 transition-all"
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
                  <p className="text-[11px] text-amber-300 text-center">
                    Sistem belum siap digunakan. Silakan hubungi administrator unit.
                  </p>
                )}
              </form>
            </div>

            <div className="mt-8 pt-4 border-t border-slate-800 text-[11px] text-slate-500 text-center">
              Akses khusus personel terotorisasi Mabes / Polda / Polres Polri.
            </div>
          </div>

          {/* Right Column: informasi portal untuk pengguna */}
          <div className="lg:col-span-7 flex flex-col justify-between space-y-4">
            <div className="bg-[#14171d] p-6 rounded-2xl border border-slate-800 shadow-xl space-y-5">
              <div className="border-b border-slate-800 pb-3">
                <h3 className="text-sm font-bold text-white flex items-center gap-2 uppercase tracking-wide">
                  <BookOpen className="h-4 w-4 text-blue-400" />
                  <span>INFORMASI PORTAL</span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Panduan singkat sebelum mengelola berkas register perkara.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-blue-400 text-[11px] font-bold uppercase">
                    <Users className="h-4 w-4" />
                    <span>Akun Petugas</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Satu akun untuk satu petugas. Jangan meminjamkan akun — semua aktivitas tercatat
                    atas nama pemegang akun.
                  </p>
                </div>

                <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-emerald-400 text-[11px] font-bold uppercase">
                    <ShieldCheck className="h-4 w-4" />
                    <span>Keamanan Sesi</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Sesi berakhir otomatis setelah 8 jam. Selalu keluar (Logout) sebelum
                    meninggalkan komputer.
                  </p>
                </div>

                <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-amber-400 text-[11px] font-bold uppercase">
                    <BookOpen className="h-4 w-4" />
                    <span>Buku Register</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    B1–B19 untuk register utama, R20–R37 untuk register tambahan. Gunakan menu
                    Register di sisi kiri.
                  </p>
                </div>

                <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-4 space-y-1.5">
                  <div className="flex items-center gap-2 text-slate-300 text-[11px] font-bold uppercase">
                    <LifeBuoy className="h-4 w-4" />
                    <span>Bantuan</span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    Lupa kata sandi, akun terkunci, atau data tidak muncul? Hubungi administrator
                    unit Reskrim Anda.
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-4 text-[11px] text-slate-400 leading-relaxed">
                <span className="text-slate-200 font-bold">Catatan:</span> seluruh data register
                tersimpan terpusat dan hanya dapat diubah oleh petugas yang berwenang. Perubahan
                langsung tersinkron ke seluruh perangkat.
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
