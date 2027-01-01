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
import { DatabaseView } from './components/DatabaseView';

export default function App() {
  const [currentUser, setCurrentUser] = useState(() => store.getCurrentUser());
  const [isAuth, setIsAuth] = useState(() => store.isAuthenticated());
  const [activeView, setActiveView] = useState('dashboard');
  const [selectedRegisterCode, setSelectedRegisterCode] = useState('B1');
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  useEffect(() => {
    const unsub = subscribeStore(() => {
      setCurrentUser(store.getCurrentUser());
      setIsAuth(store.isAuthenticated());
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
    void store.logout();
    setActiveView('dashboard');
  };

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

  // Seluruh data dibaca dari database: tunggu pemuatan pertama selesai agar
  // tabel tidak tampil kosong lalu terisi.
  if (!store.isInitialized()) {
    const sync = store.getSyncState();
    return (
      <div className="min-h-screen w-full bg-[#0d0f12] text-slate-200 flex flex-col items-center justify-center gap-4 p-6">
        <div className="h-10 w-10 rounded-full border-2 border-slate-700 border-t-blue-500 animate-spin" />
        <div className="text-center space-y-1">
          <p className="text-sm font-bold">Memuat data register…</p>
          <p className="text-xs text-slate-400">
            Mengambil data terbaru dari pusat data.
          </p>
          {sync.lastError && (
            <p className="text-xs text-amber-300 max-w-md">{sync.lastError}</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => void store.refreshAll()}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold"
          >
            Coba Lagi
          </button>
          <button
            onClick={() => {
              void store.logout();
              setActiveView('dashboard');
            }}
            className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold"
          >
            Keluar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-100 font-sans text-slate-800 antialiased">
      <div className="flex flex-col w-full h-full">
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

            {activeView === 'database' && (
              currentUser?.role === 'ADMIN' ? (
                <DatabaseView />
              ) : (
                <div className="p-8 text-center bg-white rounded-xl border border-red-200 text-red-600 font-bold max-w-lg mx-auto my-12 shadow-xs">
                  🚫 Akses Ditolak: Halaman Database & SQL hanya untuk Admin Utama.
                </div>
              )
            )}

            {activeView === 'import_export' && <ImportExportModal />}
          </main>
        </div>
      </div>
    </div>
  );
}
