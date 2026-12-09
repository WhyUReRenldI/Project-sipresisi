import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  TableProperties,
  Search,
  Settings,
  History,
  Users,
  FileSpreadsheet,
  ChevronRight,
  ChevronDown,
  BookOpen,
  FolderPlus,
  SlidersHorizontal,
  Database as DatabaseIcon,
} from 'lucide-react';
import { store, subscribeStore } from '../services/store';
import { getSupabaseProjectRef, isSupabaseConfigured } from '../lib/supabase';
import { t } from '../utils/i18n';

interface SidebarProps {
  activeView: string;
  onSelectView: (view: string) => void;
  selectedRegisterCode?: string;
  onSelectRegister: (code: string) => void;
  isOpen?: boolean;
  onCloseMobile?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  onSelectView,
  selectedRegisterCode,
  onSelectRegister,
  isOpen = false,
  onCloseMobile,
}) => {
  const [bGroupOpen, setBGroupOpen] = useState(true);
  const [rGroupOpen, setRGroupOpen] = useState(false);
  const [, setTick] = useState(0);

  useEffect(() => {
    const unsub = subscribeStore(() => setTick((t) => t + 1));
    const handleLangChange = () => setTick((t) => t + 1);
    window.addEventListener('language_changed', handleLangChange);
    return () => {
      unsub();
      window.removeEventListener('language_changed', handleLangChange);
    };
  }, []);

  const registers = store.getRegisters();
  const bRegisters = registers.filter((r) => r.category === 'B1-B19');
  const rRegisters = registers.filter((r) => r.category !== 'B1-B19');

  const currentUser = store.getCurrentUser();

  const handleItemClick = (action: () => void) => {
    action();
    if (onCloseMobile) onCloseMobile();
  };

  return (
    <>
      {/* Mobile Drawer Backdrop */}
      {isOpen && (
        <div
          onClick={onCloseMobile}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs lg:hidden transition-opacity"
        />
      )}

      {/* Sidebar Main Container */}
      <aside
        className={`fixed lg:static top-16 bottom-0 left-0 z-40 w-64 bg-[#141414] text-white border-r border-[#2d2d2d] flex flex-col h-[calc(100vh-4rem)] select-none shrink-0 transition-transform duration-300 ${
          isOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="flex-1 overflow-y-auto p-3 space-y-5 custom-scrollbar">
          {/* Main Navigation Section */}
          <div>
            <p className="px-3 text-[10px] uppercase tracking-wider text-gray-500 font-bold italic mb-2">
              System Engine
            </p>
            <nav className="space-y-0.5">
              <button
                onClick={() => handleItemClick(() => onSelectView('dashboard'))}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded text-xs font-bold transition-all ${
                  activeView === 'dashboard'
                    ? 'bg-blue-600/10 border-l-4 border-blue-500 text-blue-400'
                    : 'hover:bg-white/5 text-gray-400 hover:text-white'
                }`}
              >
                <LayoutDashboard className="h-4 w-4" />
                <span>{t('nav.dashboard')}</span>
              </button>

              <button
                onClick={() => handleItemClick(() => onSelectView('rekap'))}
                className={`w-full flex items-center justify-between px-3 py-2 rounded text-xs font-bold transition-all ${
                  activeView === 'rekap'
                    ? 'bg-blue-600/10 border-l-4 border-blue-500 text-blue-400'
                    : 'hover:bg-white/5 text-gray-400 hover:text-white'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <TableProperties className="h-4 w-4 text-blue-400" />
                  <span>{t('nav.rekap')}</span>
                </div>
                <span className="bg-blue-500/20 text-blue-400 text-[9px] font-bold px-1 rounded uppercase font-mono">
                  INTI
                </span>
              </button>

              <button
                onClick={() => handleItemClick(() => onSelectView('search'))}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded text-xs font-bold transition-all ${
                  activeView === 'search'
                    ? 'bg-blue-600/10 border-l-4 border-blue-500 text-blue-400'
                    : 'hover:bg-white/5 text-gray-400 hover:text-white'
                }`}
              >
                <Search className="h-4 w-4" />
                <span>{t('nav.search')}</span>
              </button>
            </nav>
          </div>

          {/* Group 1: Primary Registers (B1 - B19) */}
          <div>
            <button
              onClick={() => setBGroupOpen(!bGroupOpen)}
              className="w-full px-3 flex items-center justify-between text-[10px] uppercase tracking-wider text-gray-500 font-bold italic mb-2 hover:text-gray-300 transition"
            >
              <div className="flex items-center gap-1.5">
                <BookOpen className="h-3.5 w-3.5 text-blue-400" />
                <span>{t('nav.primary_registers')} ({bRegisters.length})</span>
              </div>
              {bGroupOpen ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>

            {bGroupOpen && (
              <div className="space-y-0.5 pl-1 max-h-72 overflow-y-auto pr-1 custom-scrollbar">
                {bRegisters.map((reg) => {
                  const isSelected =
                    activeView === 'register' && selectedRegisterCode === reg.code;
                  return (
                    <button
                      key={reg.id}
                      onClick={() =>
                        handleItemClick(() => {
                          onSelectRegister(reg.code);
                          onSelectView('register');
                        })
                      }
                      className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded text-xs font-medium text-left transition-all ${
                        isSelected
                          ? 'bg-blue-600/10 border-l-4 border-blue-500 text-blue-400 font-bold pl-2'
                          : 'hover:bg-white/5 text-gray-400 hover:text-gray-200'
                      }`}
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span className="font-mono font-bold text-blue-400 text-[11px] shrink-0">
                          {reg.code}
                        </span>
                        <span className="truncate text-[11px]">{reg.name}</span>
                      </div>
                      {isSelected && (
                        <span className="text-[9px] bg-blue-500/20 px-1 rounded text-blue-300 font-mono shrink-0">
                          Active
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Group 2: Register Tambahan (R20 - R37) */}
          <div>
            <button
              onClick={() => setRGroupOpen(!rGroupOpen)}
              className="w-full px-3 flex items-center justify-between text-[10px] uppercase tracking-wider text-gray-500 font-bold italic mb-2 hover:text-gray-300 transition"
            >
              <div className="flex items-center gap-1.5">
                <FolderPlus className="h-3.5 w-3.5 text-emerald-400" />
                <span>{t('nav.extra_registers')} ({rRegisters.length})</span>
              </div>
              {rGroupOpen ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </button>

            {rGroupOpen && (
              <div className="space-y-0.5 pl-1 max-h-72 overflow-y-auto pr-1 custom-scrollbar">
                {rRegisters.map((reg) => {
                  const isSelected =
                    activeView === 'register' && selectedRegisterCode === reg.code;
                  return (
                    <button
                      key={reg.id}
                      onClick={() =>
                        handleItemClick(() => {
                          onSelectRegister(reg.code);
                          onSelectView('register');
                        })
                      }
                    className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded text-xs font-medium text-left transition-all ${
                      isSelected
                        ? 'bg-emerald-600/10 border-l-4 border-emerald-500 text-emerald-400 font-bold pl-2'
                        : 'hover:bg-white/5 text-gray-400 hover:text-gray-200'
                    }`}
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span className="font-mono font-bold text-emerald-400 text-[11px] shrink-0">
                        {reg.code}
                      </span>
                      <span className="truncate text-[11px]">{reg.name}</span>
                    </div>
                    {isSelected && (
                      <span className="text-[9px] bg-emerald-500/20 px-1 rounded text-emerald-300 font-mono shrink-0">
                        Active
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* System Administration & Settings */}
        <div className="pt-2 border-t border-[#2d2d2d]">
          <p className="px-3 text-[10px] uppercase tracking-wider text-gray-500 font-bold italic mb-2">
            {t('nav.sys_admin')}
          </p>
          <nav className="space-y-0.5">
            {currentUser?.role === 'ADMIN' && (
              <>
                <button
                  onClick={() => handleItemClick(() => onSelectView('column_config'))}
                  className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded text-xs font-medium transition-all ${
                    activeView === 'column_config'
                      ? 'bg-blue-600/10 border-l-4 border-blue-500 text-blue-400 font-bold'
                      : 'hover:bg-white/5 text-gray-400 hover:text-white'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-blue-400" />
                  <span>Konfigurasi Kolom Register (B1–R37)</span>
                </button>

                <button
                  onClick={() => handleItemClick(() => onSelectView('rekap_settings'))}
                  className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded text-xs font-medium transition-all ${
                    activeView === 'rekap_settings'
                      ? 'bg-amber-600/10 border-l-4 border-amber-500 text-amber-400 font-bold'
                      : 'hover:bg-white/5 text-gray-400 hover:text-white'
                  }`}
                >
                  <TableProperties className="h-3.5 w-3.5 text-amber-400" />
                  <span>Konfigurasi Rekap Dinamis (B1–B19)</span>
                </button>
              </>
            )}

            <button
              onClick={() => handleItemClick(() => onSelectView('audit'))}
              className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded text-xs font-medium transition-all ${
                activeView === 'audit'
                  ? 'bg-white/10 text-white font-bold'
                  : 'hover:bg-white/5 text-gray-400 hover:text-white'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              <span>{t('nav.audit_trails')}</span>
            </button>

            <button
              onClick={() => handleItemClick(() => onSelectView('users'))}
              className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded text-xs font-medium transition-all ${
                activeView === 'users'
                  ? 'bg-white/10 text-white font-bold'
                  : 'hover:bg-white/5 text-gray-400 hover:text-white'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>{t('nav.user_management')}</span>
            </button>

            <button
              onClick={() => handleItemClick(() => onSelectView('import_export'))}
              className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded text-xs font-medium transition-all ${
                activeView === 'import_export'
                  ? 'bg-white/10 text-white font-bold'
                  : 'hover:bg-white/5 text-gray-400 hover:text-white'
              }`}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>{t('nav.import_export')}</span>
            </button>

            {currentUser?.role === 'ADMIN' && (
              <button
                onClick={() => handleItemClick(() => onSelectView('database'))}
                className={`w-full flex items-center gap-2.5 px-3 py-1.5 rounded text-xs font-medium transition-all ${
                  activeView === 'database'
                    ? 'bg-white/10 text-white font-bold'
                    : 'hover:bg-white/5 text-gray-400 hover:text-white'
                }`}
              >
                <DatabaseIcon className="h-3.5 w-3.5 text-emerald-400" />
                <span>Database & SQL</span>
              </button>
            )}
          </nav>
        </div>
      </div>

      {/* Footer System Status Info */}
      <div className="p-4 bg-[#0d0d0d] text-[10px] font-mono text-gray-400 border-t border-[#2d2d2d] space-y-1">
        <div className="flex items-center justify-between">
          <span>DATABASE:</span>
          <span className={isSupabaseConfigured() ? 'text-emerald-400 font-bold' : 'text-amber-400 font-bold'}>
            {isSupabaseConfigured() ? 'SUPABASE' : 'BELUM DIATUR'}
          </span>
        </div>
        <div className="flex items-center justify-between text-gray-500">
          <span>PROJECT:</span>
          <span className="text-gray-300 truncate max-w-[130px]">{getSupabaseProjectRef() || '—'}</span>
        </div>
        <div className="flex items-center justify-between text-gray-500">
          <span>ANTREAN SYNC:</span>
          <span className="text-gray-300">{store.getSyncState().pending} item</span>
        </div>
      </div>
    </aside>
  </>
);
};
