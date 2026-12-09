import React, { useEffect, useMemo, useState } from 'react';
import {
  Database,
  RefreshCw,
  Copy,
  Check,
  Download,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Code2,
  Server,
  UploadCloud,
  ShieldCheck,
  ListChecks,
} from 'lucide-react';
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

const TABLE_LABEL: Record<SupabaseTable, string> = {
  users: 'Akun petugas',
  registers: 'Buku register',
  fields: 'Kolom register',
  records: 'Data entri',
  audit_logs: 'Audit log',
  rekap_configs: 'Kolom rekap',
};

type SqlTab = 'all' | 'schema' | 'seed';

export const DatabaseView: React.FC = () => {
  const [health, setHealth] = useState<DatabaseHealth | null>(store.getDatabaseHealth());
  const [checking, setChecking] = useState(false);
  const [tab, setTab] = useState<SqlTab>('all');
  const [copied, setCopied] = useState<SqlTab | null>(null);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [busy, setBusy] = useState<'sync' | 'push' | null>(null);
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
      setMessage({ type: 'err', text: 'Browser menolak akses clipboard. Gunakan tombol Unduh.' });
    }
  };

  const downloadSql = () => {
    const blob = new Blob([sqlText], { type: 'text/sql;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = tab === 'schema' ? '01_schema.sql' : tab === 'seed' ? '02_seed_catalog.sql' : 'sipresisi_supabase.sql';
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
      setMessage({ type: 'ok', text: 'Data ditarik ulang dari Supabase.' });
    } catch (e: any) {
      setMessage({ type: 'err', text: e?.message || 'Gagal sinkronisasi.' });
    } finally {
      setBusy(null);
    }
  };

  const handlePush = async () => {
    setBusy('push');
    setMessage(null);
    try {
      const res = await store.pushAllToSupabase();
      setMessage({ type: res.success ? 'ok' : 'err', text: res.message });
      await refreshHealth();
    } finally {
      setBusy(null);
    }
  };

  const missing = health?.missing ?? [...SUPABASE_TABLES];
  const allReady = missing.length === 0;

  return (
    <div className="p-4 sm:p-6 space-y-5 max-w-6xl mx-auto font-sans">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-200 pb-4">
        <div className="flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-[#141414] text-blue-400 flex items-center justify-center border border-[#2d2d2d]">
            <Database className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-[#1a1c1e]">Database & SQL</h1>
            <p className="text-xs text-gray-500 font-medium">
              Skema, status tabel, dan antrean sinkronisasi Supabase untuk seluruh data aplikasi.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => void refreshHealth()}
            disabled={checking || !configured}
            className="px-3 py-2 rounded-lg border border-gray-300 bg-white text-xs font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-50 flex items-center gap-2"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
            <span>Cek Ulang</span>
          </button>
          <button
            onClick={() => void handleSync()}
            disabled={busy !== null || !configured}
            className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold disabled:opacity-50 flex items-center gap-2"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busy === 'sync' ? 'animate-spin' : ''}`} />
            <span>Sinkron Sekarang</span>
          </button>
        </div>
      </div>

      {message && (
        <div
          className={`p-3 rounded-lg border text-xs font-medium flex items-start gap-2 ${
            message.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {message.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          )}
          <span>{message.text}</span>
        </div>
      )}

      {/* Connection summary */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-white rounded-xl border border-gray-200 p-5 shadow-2xs space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-gray-700 font-mono flex items-center gap-2">
              <Server className="h-4 w-4 text-blue-600" />
              Status Koneksi
            </h2>
            <span
              className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                !configured
                  ? 'bg-gray-100 text-gray-600 border-gray-300'
                  : allReady
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-300'
                    : 'bg-amber-50 text-amber-700 border-amber-300'
              }`}
            >
              {!configured ? 'BELUM DIATUR' : allReady ? 'SIAP' : 'PERLU MIGRASI'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs font-mono">
            <div className="rounded-lg bg-gray-50 border border-gray-200 p-3">
              <div className="text-gray-500 text-[10px] uppercase">Proyek</div>
              <div className="text-gray-900 font-bold truncate">{projectRef || '—'}</div>
              <div className="text-gray-400 truncate text-[10px]">{getSupabaseUrl() || 'URL belum diatur'}</div>
            </div>
            <div className="rounded-lg bg-gray-50 border border-gray-200 p-3">
              <div className="text-gray-500 text-[10px] uppercase">Login aman (RPC)</div>
              <div className={health?.authReady ? 'text-emerald-700 font-bold' : 'text-amber-700 font-bold'}>
                {health?.authReady ? 'app_login aktif' : 'Belum terpasang'}
              </div>
              <div className="text-gray-400 text-[10px]">Password = hash bcrypt di server</div>
            </div>
          </div>

          {!allReady && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900 space-y-1">
              <div className="font-bold flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4" />
                Tabel belum lengkap: {missing.map((t) => `public.${t}`).join(', ')}
              </div>
              <p className="text-[11px]">
                Buka Supabase Dashboard → SQL Editor, lalu jalankan skrip di panel kanan (tab
                “Semua”). Setelah itu tekan <strong>Cek Ulang</strong>.
              </p>
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-2xs space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-gray-700 font-mono flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Sinkronisasi
          </h2>
          <div className="text-xs font-mono text-gray-700 space-y-1.5">
            <div className="flex justify-between">
              <span className="text-gray-500">Terakhir</span>
              <span>{sync.lastSyncAt ? new Date(sync.lastSyncAt).toLocaleTimeString('id-ID') : '—'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Antrean</span>
              <span className={sync.pending > 0 ? 'text-amber-700 font-bold' : 'text-emerald-700 font-bold'}>
                {sync.pending} item
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-gray-500">Mode</span>
              <span>{configured ? 'Supabase (utama)' : 'Lokal'}</span>
            </div>
          </div>
          {sync.lastError && (
            <p className="text-[11px] text-red-600 font-mono leading-snug">{sync.lastError}</p>
          )}
          <button
            onClick={() => void handlePush()}
            disabled={busy !== null || !configured || !allReady}
            className="w-full py-2 rounded-lg border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold disabled:opacity-50 flex items-center justify-center gap-2"
          >
            <UploadCloud className="h-4 w-4" />
            {busy === 'push' ? 'Mengirim...' : 'Kirim Data Lokal ke Supabase'}
          </button>
        </div>
      </div>

      {/* Tables */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-2xs space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-gray-700 font-mono flex items-center gap-2">
          <ListChecks className="h-4 w-4 text-blue-600" />
          Tabel Aplikasi
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {SUPABASE_TABLES.map((t) => {
            const ok = health?.tables?.[t] ?? false;
            const count = health?.counts?.[t];
            return (
              <div
                key={t}
                className={`rounded-lg border p-3 flex items-center justify-between gap-2 ${
                  ok ? 'border-emerald-200 bg-emerald-50/40' : 'border-red-200 bg-red-50/40'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-mono text-xs font-bold text-gray-900 truncate">public.{t}</div>
                  <div className="text-[10px] text-gray-500 truncate">{TABLE_LABEL[t]}</div>
                </div>
                <div className="text-right shrink-0">
                  {ok ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600 ml-auto" />
                  ) : (
                    <XCircle className="h-4 w-4 text-red-500 ml-auto" />
                  )}
                  <div className="text-[10px] font-mono text-gray-500">
                    {ok ? `${count ?? '—'} baris` : 'belum ada'}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* SQL editor */}
      <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-2xs space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-gray-700 font-mono flex items-center gap-2">
              <Code2 className="h-4 w-4 text-blue-600" />
              Skrip SQL Supabase
            </h2>
            <p className="text-[11px] text-gray-500 mt-1">
              Copy → Supabase Dashboard → SQL Editor → New query → Run. Skrip idempotent, aman
              diulang. Jalankan <strong>Semua</strong> untuk instalasi baru.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => void copySql()}
              className="px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold flex items-center gap-2"
            >
              {copied === tab ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copied === tab ? 'Tersalin' : 'Salin SQL'}
            </button>
            <button
              onClick={downloadSql}
              className="px-3 py-2 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 text-xs font-bold flex items-center gap-2"
            >
              <Download className="h-3.5 w-3.5" />
              Unduh
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 bg-gray-100 rounded-lg p-1 w-fit">
          {(
            [
              ['all', 'Semua (skema + seed)'],
              ['schema', '01 Skema'],
              ['seed', '02 Katalog'],
            ] as Array<[SqlTab, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setTab(key)}
              className={`px-3 py-1.5 rounded-md text-[11px] font-bold transition ${
                tab === key ? 'bg-white text-gray-900 shadow-2xs' : 'text-gray-500 hover:text-gray-800'
              }`}
            >
              {label}
            </button>
          ))}
          <span className="px-2 text-[10px] font-mono text-gray-400">
            {(sqlText.length / 1024).toFixed(1)} KB
          </span>
        </div>

        <pre className="p-4 bg-[#0d0f14] rounded-lg border border-slate-800 text-emerald-300 font-mono text-[10.5px] leading-relaxed overflow-auto max-h-[420px] custom-scrollbar">
          {sqlText}
        </pre>
      </div>
    </div>
  );
};
