import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { AccessDenied, Notice, Spinner } from './components/ui';

const RAIL_KEY = 'sidebar_rail_v1';
const mobileQuery = window.matchMedia('(max-width: 800px)');

export default function App() {
  const [currentUser, setCurrentUser] = useState(() => store.getCurrentUser());
  const [isAuth, setIsAuth] = useState(() => store.isAuthenticated());
  const [activeView, setActiveView] = useState('dashboard');
  const [selectedRegisterCode, setSelectedRegisterCode] = useState('B1');
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [isMobile, setIsMobile] = useState(mobileQuery.matches);
  const [railPreferred, setRailPreferred] = useState(() => {
    try {
      return localStorage.getItem(RAIL_KEY) === '1';
    } catch {
      return false;
    }
  });
  const isRail = railPreferred && !isMobile;
  const mainRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const onChange = () => {
      setIsMobile(mobileQuery.matches);
      setIsMobileSidebarOpen(false);
    };
    mobileQuery.addEventListener('change', onChange);
    return () => mobileQuery.removeEventListener('change', onChange);
  }, []);

  const closeMobileSidebar = useCallback(() => setIsMobileSidebarOpen(false), []);

  const toggleRail = () => {
    const next = !railPreferred;
    setRailPreferred(next);
    try {
      localStorage.setItem(RAIL_KEY, next ? '1' : '0');
    } catch {
      // Pilihan hanya berlaku sampai halaman dimuat ulang.
    }
  };

  // Halaman baru selalu dibaca dari atas.
  useEffect(() => {
    mainRef.current?.scrollTo(0, 0);
  }, [activeView, selectedRegisterCode]);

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
      <div className="flex min-h-dvh flex-col items-center justify-center gap-5 p-6 text-center">
        <Spinner className="h-8 w-8" />
        <div>
          <h1 className="section-title">Memuat data register</h1>
          <p className="muted">Mengambil data terbaru dari pusat data.</p>
        </div>
        {sync.lastError && (
          <Notice type="error" className="max-w-md">
            {sync.lastError}
          </Notice>
        )}
        <div className="flex gap-2.5">
          <button type="button" className="btn btn-primary" onClick={() => void store.refreshAll()}>
            Coba lagi
          </button>
          <button type="button" className="btn" onClick={handleLogout}>
            Keluar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`shell ${isRail ? 'is-rail' : ''}`}>
      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        selectedRegisterCode={selectedRegisterCode}
        onSelectRegister={setSelectedRegisterCode}
        isRail={isRail}
        onToggleRail={toggleRail}
        isMobile={isMobile}
        isOpen={isMobileSidebarOpen}
        onCloseMobile={closeMobileSidebar}
      />

      <main className="shell-main" ref={mainRef}>
        <Navbar
          currentUser={currentUser}
          onOpenGlobalSearch={() => setActiveView('search')}
          onLogout={handleLogout}
          isMobile={isMobile}
          onOpenMenu={() => setIsMobileSidebarOpen(true)}
        />
        <div className="page">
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
              <AccessDenied>Minta administrator bila Anda perlu membukanya.</AccessDenied>
            )
          )}

          {activeView === 'rekap_settings' && (
            currentUser?.role === 'ADMIN' ? (
              <RekapSettingsModal
                onClose={() => setActiveView('rekap')}
              />
            ) : (
              <AccessDenied>Minta administrator bila Anda perlu membukanya.</AccessDenied>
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
              <AccessDenied>Minta administrator bila Anda perlu membukanya.</AccessDenied>
            )
          )}

          {activeView === 'import_export' && <ImportExportModal />}
        </div>
      </main>
    </div>
  );
}
