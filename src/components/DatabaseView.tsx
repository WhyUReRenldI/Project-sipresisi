import React, { useEffect, useMemo, useState } from 'react';
import {
  SUPABASE_TABLES,
  SUPABASE_SQL_SCHEMA,
  SUPABASE_SQL_SEED,
  SUPABASE_SQL_ALL,
  checkDatabaseHealth,
  getSupabaseProjectRef,
  getSupabaseUrl,
  isSupabaseConfigured,
  DatabaseHealth,
  SupabaseTable,
} from '../lib/supabase';
import { store, subscribeStore } from '../services/store';
import { Notice, PageHead, formatCount } from './ui';

const TABLE_LABEL: Record<SupabaseTable, string> = {
  users: 'Akun pengguna',
  registers: 'Daftar register',
  fields: 'Kolom register',
  records: 'Data register',
  audit_logs: 'Riwayat perubahan',
  rekap_configs: 'Kolom rekap',
  import_batches: 'Riwayat impor',
};

type SqlTab = 'all' | 'schema' | 'seed';

export const DatabaseView: React.FC = () => {
  const [health, setHealth] = useState<DatabaseHealth | null>(store.getDatabaseHealth());
  const [checking, setChecking] = useState(false);
  const [tab, setTab] = useState<SqlTab>('all');
  const [copied, setCopied] = useState<SqlTab | null>(null);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState<'sync' | null>(null);
  const [, forceTick] = useState(0);

  const configured = isSupabaseConfigured();
  const projectRef = getSupabaseProjectRef();
  const sync = store.getSyncState();

  const refreshHealth = async () => {
    if (!configured) return;
    setChecking(true);
    try {
      const next = await checkDatabaseHealth();
      setHealth(next);
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    void refreshHealth();
    const unsub = subscribeStore(() => forceTick((n) => n + 1));
    return unsub;
  }, []);

  const sqlText = useMemo(() => {
    if (tab === 'schema') return SUPABASE_SQL_SCHEMA;
    if (tab === 'seed') return SUPABASE_SQL_SEED;
    return SUPABASE_SQL_ALL;
  }, [tab]);

  const copySql = async () => {
    try {
      await navigator.clipboard.writeText(sqlText);
      setCopied(tab);
      setTimeout(() => setCopied(null), 2500);
    } catch {
      setMessage({ type: 'err', text: 'Browser menolak menyalin. Gunakan tombol Unduh.' });
    }
  };

  const downloadSql = () => {
    const blob = new Blob([sqlText], { type: 'text/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = tab === 'schema' ? '01_schema.sql' : tab === 'seed' ? '02_seed_catalog.sql' : 'sisbinops_supabase.sql';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleSync = async () => {
    setBusy('sync');
    setMessage(null);
    try {
      await store.refreshAll();
      await refreshHealth();
      setMessage({ type: 'ok', text: 'Data terbaru sudah dimuat.' });
    } catch (e: any) {
      setMessage({ type: 'err', text: e?.message || 'Data gagal dimuat ulang. Coba lagi.' });
    } finally {
      setBusy(null);
    }
  };

  const missing = health?.missing ?? [...SUPABASE_TABLES];
  const allReady = missing.length === 0;

  const status = !configured ? 'Belum diatur' : !health ? 'Memeriksa…' : allReady ? 'Siap' : 'Tabel belum lengkap';

  return (
    <div className="space-y-5">
      <PageHead title="Database" description="Status sambungan ke Supabase dan skrip pemasangannya.">
        <button type="button" className="btn" onClick={() => void refreshHealth()} disabled={checking || !configured}>
          {checking ? 'Memeriksa…' : 'Periksa ulang'}
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void handleSync()}
          disabled={busy !== null || !configured}
        >
          {busy === 'sync' ? 'Memuat…' : 'Muat ulang data'}
        </button>
      </PageHead>

      {message && <Notice type={message.type === 'ok' ? 'ok' : 'error'}>{message.text}</Notice>}
      {sync.lastError && <Notice type="error">{sync.lastError}</Notice>}
      {configured && health && !allReady && (
        <Notice>
          <b>Tabel belum lengkap:</b> {missing.join(', ')}. Jalankan skrip "Semua" di bawah lewat SQL Editor di
          dasbor Supabase, lalu pilih "Periksa ulang".
        </Notice>
      )}

      <dl className="panel facts">
        <div>
          <dt>Sambungan</dt>
          <dd>{status}</dd>
        </div>
        <div>
          <dt>Proyek</dt>
          <dd className="break-words" title={getSupabaseUrl() || undefined}>
            {projectRef || 'Belum diatur'}
          </dd>
        </div>
        <div>
          <dt>Login</dt>
          <dd>{health?.authReady ? 'Aktif' : 'Belum terpasang'}</dd>
        </div>
        <div>
          <dt>Terakhir dimuat</dt>
          <dd>{sync.lastSyncAt ? new Date(sync.lastSyncAt).toLocaleTimeString('id-ID') : 'Belum pernah'}</dd>
        </div>
      </dl>

      <section className="panel">
        <div className="panel-head">
          <h2 className="section-title">Tabel</h2>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Isi</th>
                <th>Nama tabel</th>
                <th>Status</th>
                <th className="!text-right">Baris</th>
              </tr>
            </thead>
            <tbody>
              {SUPABASE_TABLES.map((t) => {
                const ok = health?.tables?.[t] ?? false;
                const count = health?.counts?.[t];
                return (
                  <tr key={t}>
                    <td className="font-medium">{TABLE_LABEL[t]}</td>
                    <td className="muted">{t}</td>
                    <td className={health && !ok ? 'text-danger' : ''}>{!health ? '…' : ok ? 'Ada' : 'Belum ada'}</td>
                    <td className="text-right">{ok && typeof count === 'number' ? formatCount(count) : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2 className="section-title">Skrip pemasangan</h2>
            <p className="muted text-[13px]">
              Untuk pemasangan baru, jalankan "Semua" di SQL Editor Supabase. Aman dijalankan ulang.
            </p>
          </div>
          <div className="flex gap-2.5">
            <button type="button" className="btn" onClick={() => void copySql()}>
              {copied === tab ? 'Tersalin' : 'Salin'}
            </button>
            <button type="button" className="btn" onClick={downloadSql}>
              Unduh
            </button>
          </div>
        </div>
        <div className="p-5">
          <div className="segmented">
            {(
              [
                ['all', 'Semua'],
                ['schema', 'Skema'],
                ['seed', 'Katalog'],
              ] as Array<[SqlTab, string]>
            ).map(([key, label]) => (
              <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>
                {label}
              </button>
            ))}
          </div>
          <pre
            tabIndex={0}
            className="mt-3 max-h-[420px] overflow-auto rounded-lg border border-line bg-canvas p-4 text-xs leading-relaxed"
          >
            {sqlText}
          </pre>
        </div>
      </section>
    </div>
  );
};
