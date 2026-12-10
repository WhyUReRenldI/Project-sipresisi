import React, { useState, useEffect } from 'react';
import { store, subscribeStore } from './services/store';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import { RekapView } from './components/RekapView';
import { RekapSettingsModal } from './components/RekapSettingsModal';
import { RegisterView } from './components/RegisterView';
import { GlobalSearchView } from './components/GlobalSearchView';
import { AuditLogView } from './components/AuditLogView';
import { UserManagementView } from './components/UserManagementView';
import { ImportExportModal } from './components/ImportExportModal';
import { LoginFormView } from './components/LoginFormView';
import { RegisterColumnConfigView } from './components/RegisterColumnConfigView';

export default function App() {
  const [currentUser, setCurrentUser] = useState(() => store.getCurrentUser());
  const [isAuth, setIsAuth] = useState(() => store.isAuthenticated());
  const [isReady, setIsReady] = useState(() => store.isReady());
  const [syncError, setSyncError] = useState<string | null>(() => store.getSyncError());
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [activeView, setActiveView] = useState('dashboard');
  const [selectedRegisterCode, setSelectedRegisterCode] = useState('B1');
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  useEffect(() => {
    // Re-read synchronously in case initialization already completed before
    // this effect subscribed to store notifications.
    setCurrentUser(store.getCurrentUser());
    setIsAuth(store.isAuthenticated());
    setIsReady(store.isReady());
    setSyncError(store.getSyncError());

    void store.initialize();

    const unsub = subscribeStore(() => {
      setCurrentUser(store.getCurrentUser());
      setIsAuth(store.isAuthenticated());
      setIsReady(store.isReady());
      setSyncError(store.getSyncError());
    });
    return unsub;
  }, []);

  // Ctrl+K keyboard shortcut to open Global Search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setActiveView('search');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleSelectRegisterRecordFromSearch = (registerCode: string, recordId: string) => {
    setSelectedRegisterCode(registerCode);
    setActiveView('register');
  };

  const handleLogout = () => {
    store.logout();
    setActiveView('dashboard');
  };

  if (!isReady) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-slate-950 text-slate-100 font-sans">
        <div className="flex flex-col items-center gap-4">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-slate-600 border-t-blue-500" />
          <div className="text-center">
            <p className="text-sm font-bold font-mono tracking-wider text-white">
              MENGHUBUNGKAN KE DATABASE SUPABASE
            </p>
            <p className="mt-1 text-xs font-mono text-slate-400">
              Memuat data register dari server...
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuth || !currentUser) {
    return (
      <LoginFormView
        onLoginSuccess={() => {
          setIsAuth(true);
          setCurrentUser(store.getCurrentUser());
        }}
      />
    );
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-100 font-sans text-slate-800 antialiased">
      <div className="flex flex-col w-full h-full">
        {syncError && !bannerDismissed && (
          <div className="flex items-start justify-between gap-3 border-b border-amber-300 bg-amber-50 px-4 py-2 text-xs text-amber-900">
            <div className="flex items-start gap-2">
              <span className="font-bold">Database warning:</span>
              <span>{syncError}</span>
              {store.isUsingFallback() && (
                <span className="font-mono text-[10px] text-amber-700">
                  (mode data bawaan, tidak dipersist)
                </span>
              )}
            </div>
            <button
              onClick={() => setBannerDismissed(true)}
              className="shrink-0 font-bold text-amber-700 hover:text-amber-900"
              aria-label="Tutup peringatan"
            >
              ✕
            </button>
          </div>
        )}
        {/* Top Navigation */}
        <Navbar
          currentUser={currentUser}
          onOpenGlobalSearch={() => setActiveView('search')}
          onSelectView={setActiveView}
          onLogout={handleLogout}
          isMobileSidebarOpen={isMobileSidebarOpen}
          onToggleMobileSidebar={() => setIsMobileSidebarOpen(!isMobileSidebarOpen)}
        />

        {/* Body Content Area with Sidebar */}
        <div className="flex flex-1 overflow-hidden relative">
          {/* Sidebar */}
          <Sidebar
            activeView={activeView}
            onSelectView={setActiveView}
            selectedRegisterCode={selectedRegisterCode}
            onSelectRegister={setSelectedRegisterCode}
            isOpen={isMobileSidebarOpen}
            onCloseMobile={() => setIsMobileSidebarOpen(false)}
          />

          {/* Main View Area */}
          <main className="flex-1 overflow-y-auto bg-slate-50/70 p-2 sm:p-4 custom-scrollbar">
            {activeView === 'dashboard' && (
              <DashboardView
                onSelectRegister={(code) => {
                  setSelectedRegisterCode(code);
                  setActiveView('register');
                }}
                onSelectView={setActiveView}
              />
            )}

            {activeView === 'rekap' && (
              <RekapView
                onOpenSettings={() => setActiveView('rekap_settings')}
                onSelectRegister={(code) => {
                  setSelectedRegisterCode(code);
                  setActiveView('register');
                }}
              />
            )}

            {activeView === 'column_config' && (
              currentUser?.role === 'ADMIN' ? (
                <RegisterColumnConfigView />
              ) : (
                <div className="p-8 text-center bg-white rounded-xl border border-red-200 text-red-600 font-bold max-w-lg mx-auto my-12 shadow-xs">
                  🚫 Akses Ditolak: Fitur Konfigurasi Kolom Register hanya dapat diakses oleh Admin Utama.
                </div>
              )
            )}

            {activeView === 'rekap_settings' && (
              currentUser?.role === 'ADMIN' ? (
                <RekapSettingsModal
                  onClose={() => setActiveView('rekap')}
                  isModal={false}
                />
              ) : (
                <div className="p-8 text-center bg-white rounded-xl border border-red-200 text-red-600 font-bold max-w-lg mx-auto my-12 shadow-xs">
                  🚫 Akses Ditolak: Fitur Konfigurasi Kolom Rekapitulasi hanya dapat diakses oleh Admin Utama.
                </div>
              )
            )}

            {activeView === 'register' && (
              <RegisterView registerCode={selectedRegisterCode} />
            )}

            {activeView === 'search' && (
              <GlobalSearchView
                onSelectRegisterRecord={handleSelectRegisterRecordFromSearch}
              />
            )}

            {activeView === 'audit' && <AuditLogView />}

            {activeView === 'users' && <UserManagementView />}

            {activeView === 'import_export' && <ImportExportModal />}
          </main>
        </div>
      </div>
    </div>
  );
}
