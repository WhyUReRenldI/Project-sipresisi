import React, { useState } from 'react';
import {
  Shield,
  KeyRound,
  UserCheck,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  User,
  BadgeCheck,
  Lock,
  ArrowRight,
  ShieldAlert,
  Building2,
  Fingerprint,
} from 'lucide-react';
import { store } from '../services/store';
import { User as UserType } from '../types';

interface LoginFormViewProps {
  onLoginSuccess: () => void;
}

export const LoginFormView: React.FC<LoginFormViewProps> = ({ onLoginSuccess }) => {
  const users = store.getUsers();
  const adminUser = users.find((u) => u.role === 'ADMIN') || users[0];
  const regularUsers = users.filter((u) => u.role === 'USER');

  const [email, setEmail] = useState('admin1');
  const [password, setPassword] = useState('admin');
  const [showPassword, setShowPassword] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleManualLogin = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setIsLoading(true);

    setTimeout(() => {
      const res = store.login(email, password);
      setIsLoading(false);
      if (res.success) {
        onLoginSuccess();
      } else {
        setErrorMsg(res.message);
      }
    }, 400);
  };

  const handleSelectUsername = (user: UserType) => {
    setEmail(user.email);
    setPassword('');
    setErrorMsg('');
  };

  return (
    <div className="min-h-screen w-full bg-[#0d0f12] text-slate-100 flex flex-col justify-between font-sans selection:bg-blue-600 selection:text-white">
      {/* Top Bar Header */}
      <div className="w-full bg-[#14171d] border-b border-slate-800/80 px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3.5">
          <div className="relative flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-900 shadow-md border border-slate-700">
            <img
              src="/app_logo.jpg?v=data_v2"
              alt="Logo Konsep Data Register"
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
          <BadgeCheck className="h-4 w-4 text-emerald-400" />
          <span>Sistem Aktif • Akses Terenkripsi</span>
        </div>
      </div>

      {/* Main Container */}
      <div className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 flex flex-col justify-center my-auto">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          
          {/* Left Column: Formal Login Box */}
          <div className="lg:col-span-5 flex flex-col justify-between bg-[#14171d] p-6 sm:p-8 rounded-2xl border border-slate-800 shadow-2xl relative overflow-hidden">
            <div className="absolute -top-24 -right-24 w-48 h-48 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />

            <div>
              <div className="flex items-center justify-between mb-6">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-500/10 text-blue-400 border border-blue-500/20 text-xs font-mono font-bold">
                  <Lock className="h-3.5 w-3.5" /> LOGIN PETUGAS
                </span>
                <span className="text-[11px] font-mono text-slate-400">Ver. 2.4.0</span>
              </div>

              <h2 className="text-2xl font-bold text-white tracking-tight mb-2">
                Masuk ke Portal Reskrim
              </h2>
              <p className="text-xs text-slate-400 leading-relaxed mb-6 font-mono">
                Silakan masukkan kredensial akun terdaftar Anda untuk mengelola berkas register perkara.
              </p>

              {errorMsg && (
                <div className="mb-5 p-3.5 rounded-xl bg-red-950/80 border border-red-500/40 text-red-300 text-xs flex items-start gap-2.5 font-mono">
                  <ShieldAlert className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <form onSubmit={handleManualLogin} className="space-y-4">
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
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="contoh: admin1 atau user1"
                      className="w-full bg-slate-900/90 border border-slate-700/80 rounded-xl pl-10 pr-4 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 font-mono transition"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold font-mono text-slate-300 uppercase tracking-wider mb-1.5">
                    Kata Sandi / Password
                  </label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <KeyRound className="h-4 w-4" />
                    </div>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Masukkan kata sandi..."
                      className="w-full bg-slate-900/90 border border-slate-700/80 rounded-xl pl-10 pr-10 py-2.5 text-xs text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500 font-mono transition"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-200"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="w-full mt-2 py-3 px-4 bg-blue-600 hover:bg-blue-500 text-white font-bold text-xs rounded-xl shadow-lg shadow-blue-600/30 flex items-center justify-center gap-2 transition-all font-mono"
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
              </form>
            </div>

            <div className="mt-8 pt-4 border-t border-slate-800 text-[11px] text-slate-500 font-mono text-center">
              Akses khusus personel terotorisasi Mabes / Polda / Polres Polri.
            </div>
          </div>

          {/* Right Column: Preset Accounts Demo Panel (1 Admin Utama + 6 User Biasa) */}
          <div className="lg:col-span-7 flex flex-col justify-between space-y-4">
            <div className="bg-[#14171d] p-6 rounded-2xl border border-slate-800 shadow-xl space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2 font-mono uppercase">
                    <Building2 className="h-4 w-4 text-blue-400" />
                    <span>DAFTAR AKUN DEPARTEMEN / UNIT KERJA TERDAFTAR</span>
                  </h3>
                  <p className="text-xs text-slate-400 font-mono mt-0.5">
                    Informasi akun per unit kerja. Klik kartu untuk mengisikan Username, kata sandi terproteksi dan wajib diketik manual.
                  </p>
                </div>
                <span className="self-start sm:self-auto bg-blue-500/10 text-blue-400 text-[10px] font-mono px-2.5 py-1 rounded border border-blue-500/20 font-bold">
                  7 AKUN DEPARTEMEN
                </span>
              </div>

              {/* SECTION 1: ADMIN UTAMA CARD (1 AKUN) */}
              <div>
                <div className="text-[10px] font-bold font-mono text-slate-400 uppercase tracking-widest mb-2 flex items-center gap-1.5">
                  <Shield className="h-3.5 w-3.5 text-amber-400" />
                  <span>AKUN ADMIN UTAMA (HAK AKSES PENUH):</span>
                </div>

                {adminUser && (
                  <div
                    onClick={() => handleSelectUsername(adminUser)}
                    className="group cursor-pointer p-4 rounded-xl bg-gradient-to-r from-amber-950/20 via-slate-900 to-slate-900 border border-amber-500/40 hover:border-amber-400 transition-all shadow-md flex items-center justify-between"
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300 font-bold border border-amber-400/40 text-lg shrink-0">
                        👑
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h4 className="text-sm font-bold text-white group-hover:text-amber-300 transition">
                            {adminUser.name}
                          </h4>
                          <span className="bg-amber-500/20 text-amber-300 text-[10px] font-mono font-extrabold px-2 py-0.5 rounded border border-amber-400/30">
                            ADMIN UTAMA
                          </span>
                        </div>
                        <p className="text-xs text-slate-400 font-mono mt-0.5">
                          {adminUser.department} • NRP: {adminUser.nrp}
                        </p>
                        <p className="text-[11px] text-slate-400 font-mono mt-1">
                          Username: <span className="font-bold text-white">{adminUser.email}</span> | Password: <span className="font-bold text-amber-400">••••••••</span>
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="px-3 py-1.5 rounded-lg bg-slate-800 text-amber-400 border border-amber-500/40 font-bold text-xs font-mono flex items-center gap-1 group-hover:bg-amber-500 group-hover:text-slate-950 transition shrink-0"
                    >
                      <span>ISIKAN USERNAME</span>
                    </button>
                  </div>
                )}
              </div>

              {/* SECTION 2: 6 USER BIASA CARDS */}
              <div>
                <div className="text-[10px] font-bold font-mono text-slate-400 uppercase tracking-widest mb-2 flex items-center gap-1.5">
                  <UserCheck className="h-3.5 w-3.5 text-blue-400" />
                  <span>6 AKUN USER OPERATOR (SUBDIT & SATUAN):</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {regularUsers.map((usr, idx) => (
                    <div
                      key={usr.id}
                      onClick={() => handleSelectUsername(usr)}
                      className="group cursor-pointer p-3 rounded-xl bg-slate-900/80 border border-slate-800 hover:border-blue-500/60 hover:bg-slate-800/80 transition-all flex flex-col justify-between space-y-2 shadow-sm"
                    >
                      <div className="flex items-start justify-between">
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-600/20 text-blue-400 font-bold border border-blue-500/30 text-xs shrink-0">
                            U{idx + 1}
                          </div>
                          <div>
                            <h5 className="text-xs font-bold text-white group-hover:text-blue-300 transition">
                              {usr.name}
                            </h5>
                            <p className="text-[10px] text-slate-400 font-mono">
                              NRP: {usr.nrp || '8500112'}
                            </p>
                          </div>
                        </div>
                        <span className="bg-slate-800 text-slate-400 text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border border-slate-700">
                          USER BIASA
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-300 font-mono bg-slate-950/60 px-2.5 py-1.5 rounded border border-slate-800/60 flex items-center justify-between">
                        <div>
                          <span className="block text-slate-300 font-medium truncate max-w-[140px]">{usr.department}</span>
                          <span className="text-[10px] text-slate-500 font-mono">Pass: ••••••••</span>
                        </div>
                        <span className="text-blue-400 font-bold group-hover:underline text-[10px] shrink-0 ml-1">
                          PILIH USER &rarr;
                        </span>
                      </div>
                    </div>
                  ))}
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
