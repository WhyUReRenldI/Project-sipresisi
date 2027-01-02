import React, { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  ChevronRight,
  FolderPlus,
  Home,
  PanelLeft,
  Search,
  SlidersHorizontal,
  Table2,
  X,
} from 'lucide-react';
import { store, subscribeStore } from '../services/store';
import { Register } from '../types';
import { t } from '../utils/i18n';
import { Logo } from './Logo';
import { shortRegisterName } from './ui';

interface SidebarProps {
  activeView: string;
  onSelectView: (view: string) => void;
  selectedRegisterCode?: string;
  onSelectRegister: (code: string) => void;
  isRail: boolean;
  onToggleRail: () => void;
  isMobile: boolean;
  isOpen: boolean;
  onCloseMobile: () => void;
}

type GroupId = 'main' | 'extra' | 'admin';

const ADMIN_VIEWS = ['column_config', 'rekap_settings', 'audit', 'users', 'import_export', 'database'];

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  onSelectView,
  selectedRegisterCode,
  onSelectRegister,
  isRail,
  onToggleRail,
  isMobile,
  isOpen,
  onCloseMobile,
}) => {
  const [openGroups, setOpenGroups] = useState<Record<GroupId, boolean>>({
    main: true,
    extra: false,
    admin: false,
  });
  const [fly, setFly] = useState<{ id: GroupId; top: number } | null>(null);
  const flyRef = useRef<HTMLDivElement>(null);
  const [, setTick] = useState(0);

  useEffect(() => {
    const unsub = subscribeStore(() => setTick((n) => n + 1));
    const handleLangChange = () => setTick((n) => n + 1);
    window.addEventListener('language_changed', handleLangChange);
    return () => {
      unsub();
      window.removeEventListener('language_changed', handleLangChange);
    };
  }, []);

  const registers = store.getRegisters();
  const mainRegisters = registers.filter((r) => r.category === 'B1-B19');
  const extraRegisters = registers.filter((r) => r.category !== 'B1-B19');
  const isAdmin = store.getCurrentUser()?.role === 'ADMIN';

  const currentGroup: GroupId | null =
    activeView === 'register'
      ? mainRegisters.some((r) => r.code === selectedRegisterCode)
        ? 'main'
        : 'extra'
      : ADMIN_VIEWS.includes(activeView)
        ? 'admin'
        : null;

  // Grup dari halaman yang sedang dibuka selalu terlihat.
  useEffect(() => {
    if (currentGroup) setOpenGroups((g) => ({ ...g, [currentGroup]: true }));
  }, [currentGroup, selectedRegisterCode]);

  useEffect(() => {
    if (!fly) return;
    const el = flyRef.current;
    if (el) {
      const top = Math.max(8, Math.min(fly.top, window.innerHeight - el.offsetHeight - 8));
      if (top !== fly.top) setFly({ ...fly, top });
    }
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element;
      if (!target.closest('.side-fly, [data-side-group]')) setFly(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setFly(null);
      document.querySelector<HTMLElement>(`[data-side-group="${fly.id}"]`)?.focus();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [fly]);

  useEffect(() => {
    if (!isRail) setFly(null);
  }, [isRail]);

  useEffect(() => {
    if (!isMobile || !isOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCloseMobile();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [isMobile, isOpen, onCloseMobile]);

  const pick = (action: () => void) => {
    action();
    setFly(null);
    onCloseMobile();
  };

  const topItem = (view: string, label: string, Icon: typeof Home) => (
    <button
      type="button"
      className="side-item"
      aria-current={activeView === view ? 'page' : undefined}
      title={isRail ? label : undefined}
      aria-label={isRail ? label : undefined}
      onClick={() => pick(() => onSelectView(view))}
    >
      <Icon className="h-5 w-5" strokeWidth={1.7} />
      {!isRail && <span className="side-label">{label}</span>}
    </button>
  );

  const registerItems = (list: Register[]) =>
    list.map((reg) => (
      <button
        key={reg.code}
        type="button"
        className="side-item"
        aria-current={activeView === 'register' && selectedRegisterCode === reg.code ? 'page' : undefined}
        title={reg.name}
        onClick={() =>
          pick(() => {
            onSelectRegister(reg.code);
            onSelectView('register');
          })
        }
      >
        <span className="side-code">{reg.code}</span>
        <span className="side-label">{shortRegisterName(reg.name)}</span>
      </button>
    ));

  const adminItems = () =>
    (
      [
        ['column_config', t('nav.configure_columns'), true],
        ['rekap_settings', t('nav.rekap_settings'), true],
        ['audit', t('nav.audit_trails'), false],
        ['users', t('nav.user_management'), false],
        ['import_export', t('nav.import_export'), false],
        ['database', t('nav.database'), true],
      ] as Array<[string, string, boolean]>
    )
      .filter(([, , adminOnly]) => isAdmin || !adminOnly)
      .map(([view, label]) => (
        <button
          key={view}
          type="button"
          className="side-item"
          aria-current={activeView === view ? 'page' : undefined}
          onClick={() => pick(() => onSelectView(view))}
        >
          <span className="side-label">{label}</span>
        </button>
      ));

  const groups: Record<
    GroupId,
    { label: string; icon: typeof Home; count?: number; items: () => React.ReactNode }
  > = {
    main: {
      label: t('nav.primary_registers'),
      icon: BookOpen,
      count: mainRegisters.length,
      items: () => registerItems(mainRegisters),
    },
    extra: {
      label: t('nav.extra_registers'),
      icon: FolderPlus,
      count: extraRegisters.length,
      items: () => registerItems(extraRegisters),
    },
    admin: { label: t('nav.sys_admin'), icon: SlidersHorizontal, items: adminItems },
  };

  const renderGroup = (id: GroupId) => {
    const { label, icon: Icon, count, items } = groups[id];
    const expanded = isRail ? fly?.id === id : openGroups[id];
    return (
      <div key={id}>
        <button
          type="button"
          data-side-group={id}
          className={`side-item ${currentGroup === id ? 'has-current' : ''}`}
          aria-expanded={expanded}
          title={isRail ? label : undefined}
          aria-label={isRail ? label : undefined}
          onClick={(e) => {
            if (!isRail) {
              setOpenGroups((g) => ({ ...g, [id]: !g[id] }));
              return;
            }
            const top = e.currentTarget.getBoundingClientRect().top;
            setFly(fly?.id === id ? null : { id, top });
          }}
        >
          <Icon className="h-5 w-5" strokeWidth={1.7} />
          {!isRail && (
            <>
              <span className="side-label">{label}</span>
              {count !== undefined && <span className="side-count">{count}</span>}
              <ChevronRight className="side-chevron h-4 w-4" />
            </>
          )}
        </button>
        {!isRail && openGroups[id] && <div className="side-sub">{items()}</div>}
      </div>
    );
  };

  const toggleLabel = isMobile ? t('nav.close_menu') : isRail ? t('nav.expand') : t('nav.collapse');

  return (
    <>
      {isMobile && isOpen && <div className="side-veil" onClick={onCloseMobile} />}
      <nav aria-label="Menu utama" className={`side ${isOpen ? 'is-open' : ''}`}>
        <div className="side-brand">
          {!isRail && (
            <>
              <Logo alt="" />
              <b>{t('app.title')}</b>
            </>
          )}
          <button
            type="button"
            className="side-toggle"
            title={toggleLabel}
            aria-label={toggleLabel}
            onClick={isMobile ? onCloseMobile : onToggleRail}
          >
            {isMobile ? <X className="h-5 w-5" /> : <PanelLeft className="h-5 w-5" strokeWidth={1.7} />}
          </button>
        </div>
        <div className="side-scroll">
          {topItem('dashboard', t('nav.dashboard'), Home)}
          {topItem('rekap', t('nav.rekap'), Table2)}
          {topItem('search', t('nav.search'), Search)}
          <div className="side-sep" />
          {renderGroup('main')}
          {renderGroup('extra')}
          <div className="side-sep" />
          {renderGroup('admin')}
        </div>
      </nav>
      {isRail && fly && (
        <div ref={flyRef} className="side-fly" style={{ top: fly.top }}>
          <p>{groups[fly.id].label}</p>
          {groups[fly.id].items()}
        </div>
      )}
    </>
  );
};
