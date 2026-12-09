import React, { useState, useEffect } from 'react';
import { Database, ShieldCheck, Search, RefreshCw, UserCheck, ChevronDown, LogOut, Globe, Menu, X, RotateCcw, Save, Check } from 'lucide-react';
import { store } from '../services/store';
import { User } from '../types';
import { getLanguage, setLanguage, t, Language } from '../utils/i18n';
import { isSupabaseConfigured } from '../lib/supabase';
import { SupabaseModal } from './SupabaseModal';

interface NavbarProps {
  currentUser: User;
  onOpenGlobalSearch: () => void;
  onSelectView: (view: string) => void;
  onLogout: () => void;
  isMobileSidebarOpen?: boolean;
  onToggleMobileSidebar?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentUser,
  onOpenGlobalSearch,
  onSelectView,
  onLogout,
  isMobileSidebarOpen = false,
  onToggleMobileSidebar,
}) => {
  const [lang, setLangState] = useState<Language>(getLanguage());
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [supabaseModalOpen, setSupabaseModalOpen] = useState(false);
  const isSupabaseActive = isSupabaseConfigured();

  useEffect(() => {
    const handleLangChange = () => setLangState(getLanguage());
    window.addEventListener('language_changed', handleLangChange);
    return () => window.removeEventListener('language_changed', handleLangChange);
  }, []);

  const handleToggleLanguage = () => {
    const nextLang = lang === 'id' ? 'en' : 'id';
    setLanguage(nextLang);
  };

  const confirmResetData = () => {
    store.resetToDefaultData();
    setResetModalOpen(false);
    window.location.reload();
  };

  return (
    <>
      <header className="sticky top-0 z-30 flex h-16 w-full items-center justify-between border-b border-gray-200 bg-white px-3 sm:px-6 text-[#1a1c1e] shadow-xs">
        {/* Left: Mobile Menu Toggle & Brand Title */}
        <div className="flex items-center gap-2 sm:gap-3">
          {/* Mobile Sidebar Toggle Button */}
          {onToggleMobileSidebar && (
            <button
              onClick={onToggleMobileSidebar}
              className="lg:hidden p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 transition focus:outline-none"
              title="Buka / Tutup Menu Navigasi"
              aria-label="Toggle navigation menu"
            >
              {isMobileSidebarOpen ? <X className="h-5 w-5 text-blue-600" /> : <Menu className="h-5 w-5 text-slate-700" />}
            </button>
          )}

          <div className="relative flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-900 shadow-xs border border-slate-700">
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
            <div className="flex items-center gap-1.5">
              <h1 className="text-xs sm:text-sm font-black tracking-tight text-[#1a1c1e] font-mono truncate max-w-[160px] sm:max-w-none">
                {t('app.title')}
              </h1>
              <span className="hidden rounded bg-blue-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white sm:inline-block font-mono shadow-xs">
                 {store.getRegisters().length} REGISTER
              </span>
            </div>
            <p className="text-[9px] sm:text-[10px] text-gray-500 font-mono truncate max-w-[160px] sm:max-w-none">
              {t('app.subtitle')}
            </p>
          </div>
        </div>

        {/* Middle Global Search Bar (Desktop) */}
        <div
          onClick={onOpenGlobalSearch}
          className="hidden md:flex items-center bg-gray-100 rounded-full px-4 py-2 w-64 lg:w-96 border border-gray-200 cursor-pointer hover:bg-gray-100/80 hover:border-gray-300 transition-all shadow-2xs"
        >
          <Search className="h-4 w-4 text-gray-400 shrink-0" />
          <span className="text-xs text-gray-500 ml-2 truncate flex-1">
            {t('common.search')} Budi, LP, SPDP, Tahanan...
          </span>
          <kbd className="rounded bg-white px-1.5 py-0.5 text-[10px] font-mono font-bold text-gray-400 border border-gray-200 shadow-2xs">
            Ctrl + K
          </kbd>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Mobile Search Button */}
          <button
            onClick={onOpenGlobalSearch}
            className="md:hidden p-2 rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 transition"
            title="Cari Data Global"
          >
            <Search className="h-4 w-4" />
          </button>

          {/* Language Switcher */}
          <button
            onClick={handleToggleLanguage}
            className="flex items-center gap-1 bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 rounded-lg px-2 py-1.5 text-[11px] font-mono font-bold transition shadow-2xs"
            title="Switch Language / Ganti Bahasa"
          >
            <Globe className="h-3.5 w-3.5 text-blue-600" />
            <span>{lang === 'id' ? 'ID' : 'EN'}</span>
          </button>

          {/* Supabase Integration Button */}
          <button
            onClick={() => setSupabaseModalOpen(true)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-mono font-bold transition shadow-2xs cursor-pointer border ${
              isSupabaseActive
                ? 'bg-emerald-50 text-emerald-700 border-emerald-300 hover:bg-emerald-100'
                : 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
            }`}
            title="Koneksi & status database Supabase"
          >
            <Database className={`h-3.5 w-3.5 ${isSupabaseActive ? 'text-emerald-600' : 'text-slate-500'}`} />
            <span className="hidden sm:inline">
              Supabase: {isSupabaseActive ? 'TERHUBUNG' : 'BELUM'}
            </span>
          </button>

          {/* Active User Identity Info */}
          <div className="hidden sm:flex items-center gap-2 bg-gray-50 rounded-lg px-2.5 py-1.5 border border-gray-200">
            <ShieldCheck className={`h-4 w-4 ${currentUser.role === 'ADMIN' ? 'text-amber-600' : 'text-blue-600'}`} />
            <div className="text-xs">
              <span className="font-extrabold text-gray-900 truncate max-w-[100px] inline-block">{currentUser.name}</span>
              <span
                className={`ml-1 px-1 py-0.5 rounded text-[9px] font-mono font-bold ${
                  currentUser.role === 'ADMIN'
                    ? 'bg-amber-100 text-amber-800 border border-amber-300'
                    : 'bg-blue-100 text-blue-800 border border-blue-200'
                }`}
              >
                {currentUser.role === 'ADMIN' ? t('app.role.admin') : t('app.role.user')}
              </span>
            </div>
          </div>

          {/* Reset System Button */}
          <button
            onClick={() => setResetModalOpen(true)}
            className="p-1.5 text-slate-500 hover:text-red-600 hover:bg-red-50 border border-transparent hover:border-red-200 rounded-lg transition"
            title="Reset Data Ke Default Staging"
          >
            <RefreshCw className="h-4 w-4" />
          </button>

          {/* Logout Button */}
          <button
            onClick={onLogout}
            className="px-2.5 py-1.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 rounded-lg text-xs font-bold font-mono flex items-center gap-1 transition shadow-2xs"
            title={t('app.logout')}
          >
            <LogOut className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{t('app.logout')}</span>
          </button>
        </div>
      </header>

      {/* Reset System Confirmation Modal */}
      {resetModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-fade-in">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center gap-3 text-red-600">
              <div className="p-3 bg-red-100 rounded-xl">
                <RotateCcw className="h-6 w-6" />
              </div>
              <div>
                <h3 className="text-base font-black text-slate-900">Reset Seluruh Database System</h3>
                <p className="text-xs text-slate-500">Setel ulang data dan konfigurasi ke posisi awal</p>
              </div>
            </div>
            <p className="text-xs text-slate-700 leading-relaxed bg-red-50 p-3 rounded-xl border border-red-100 font-medium">
              Tindakan ini hanya menghapus <strong>cache lokal di browser ini</strong> (register,
              kolom, data, rekap, dan audit yang tersimpan sementara). Data di Supabase{' '}
              <strong>tidak dihapus</strong>; aplikasi akan menariknya kembali setelah reload.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                onClick={() => setResetModalOpen(false)}
                className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition"
              >
                Batal
              </button>
              <button
                onClick={confirmResetData}
                className="px-5 py-2 text-xs font-bold text-white bg-red-600 hover:bg-red-700 rounded-xl shadow-md transition"
              >
                Ya, Reset Seluruh System
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Supabase Status & Setup Modal */}
      <SupabaseModal
        isOpen={supabaseModalOpen}
        onClose={() => setSupabaseModalOpen(false)}
      />
    </>
  );
};

