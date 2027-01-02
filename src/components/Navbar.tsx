import React, { useState, useEffect } from 'react';
import { LogOut, Menu, RefreshCw } from 'lucide-react';
import { store } from '../services/store';
import { User } from '../types';
import { getLanguage, setLanguage, t, Language } from '../utils/i18n';
import { ConfirmDialog } from './ui';

interface NavbarProps {
  currentUser: User;
  onOpenGlobalSearch: () => void;
  onLogout: () => void;
  isMobile: boolean;
  onOpenMenu: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentUser,
  onOpenGlobalSearch,
  onLogout,
  isMobile,
  onOpenMenu,
}) => {
  const [lang, setLangState] = useState<Language>(getLanguage());
  const [resetModalOpen, setResetModalOpen] = useState(false);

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
    <header className="topbar">
      {isMobile && (
        <button
          type="button"
          className="btn btn-icon"
          onClick={onOpenMenu}
          title={t('nav.open_menu')}
          aria-label={t('nav.open_menu')}
        >
          <Menu className="h-5 w-5" />
        </button>
      )}

      <button type="button" className="topbar-search" onClick={onOpenGlobalSearch}>
        <span className="truncate">{t('nav.search_hint')}</span>
        {!isMobile && <span className="shrink-0">Ctrl K</span>}
      </button>

      <div className="ml-auto flex items-center gap-2">
        {!isMobile && (
          <div className="mr-2 text-right leading-tight">
            <div className="font-medium">{currentUser.name}</div>
            <div className="muted text-xs">
              {currentUser.role === 'ADMIN' ? t('app.role.admin') : t('app.role.user')}
            </div>
          </div>
        )}
        <button
          type="button"
          className="btn !px-2.5"
          onClick={handleToggleLanguage}
          title={t('nav.switch_language')}
          aria-label={t('nav.switch_language')}
        >
          {lang === 'id' ? 'ID' : 'EN'}
        </button>
        <button
          type="button"
          className="btn !px-2.5"
          onClick={() => setResetModalOpen(true)}
          title={t('nav.reload')}
          aria-label={t('nav.reload')}
        >
          <RefreshCw className="h-4 w-4" />
        </button>
        <button type="button" className="btn max-sm:!px-2.5" onClick={onLogout} aria-label={t('app.logout')}>
          {isMobile ? <LogOut className="h-4 w-4" /> : t('app.logout')}
        </button>
      </div>

      {resetModalOpen && (
        <ConfirmDialog
          title="Muat ulang data?"
          confirmLabel="Muat ulang"
          danger={false}
          onConfirm={confirmResetData}
          onClose={() => setResetModalOpen(false)}
        >
          <p>
            Salinan sementara di browser ini dibersihkan, lalu data terbaru diambil dari pusat data. Data asli
            tidak dihapus.
          </p>
        </ConfirmDialog>
      )}
    </header>
  );
};
