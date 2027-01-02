import React, { useEffect, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { store } from '../services/store';
import { isLoginServiceReachable, isSupabaseConfigured } from '../lib/supabase';
import { Logo } from './Logo';
import { Notice } from './ui';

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
    <div className="login">
      <div className="login-side">
        <Logo />
        <p>Register dan rekapitulasi perkara Reskrim</p>
        <small>Biro Pembinaan Operasi, Kepolisian Negara Republik Indonesia</small>
      </div>

      <form className="login-form" onSubmit={handleManualLogin} autoComplete="off">
        <h1 className="page-title">Masuk ke SISBINOPS</h1>
        <p className="muted mt-0.5">Gunakan akun yang diberikan administrator unit Anda.</p>

        {errorMsg && (
          <Notice type="error" className="mt-5">
            {errorMsg}
          </Notice>
        )}
        {!configured ? (
          <Notice className="mt-5">Sistem belum siap digunakan. Silakan hubungi administrator unit.</Notice>
        ) : (
          systemStatus === 'offline' && (
            <Notice className="mt-5">
              Layanan login belum bisa dihubungi. Periksa koneksi internet; sistem mencoba lagi otomatis.
            </Notice>
          )
        )}

        <label className="form-field mt-5">
          Nama pengguna atau email
          <input
            type="text"
            className="input"
            required
            autoFocus
            autoComplete="username"
            value={loginName}
            onChange={(e) => setLoginName(e.target.value)}
          />
        </label>

        <div className="form-field mt-4">
          <label htmlFor="login-password">Kata sandi</label>
          <div className="relative">
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              className="input !pr-11"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              className="muted absolute inset-y-0 right-0 grid w-11 place-items-center rounded-lg"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <button type="submit" className="btn btn-primary mt-6 w-full !py-2.5" disabled={isLoading || !configured}>
          {isLoading ? 'Memeriksa akun…' : 'Masuk'}
        </button>

        <p className="muted mt-6 text-[13px]">
          Semua aktivitas tercatat atas nama pemegang akun. Sesi berakhir setelah 8 jam. Lupa kata sandi atau akun
          terkunci? Hubungi administrator unit Anda.
        </p>
      </form>
    </div>
  );
};
