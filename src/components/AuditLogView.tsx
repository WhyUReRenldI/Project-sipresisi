import React, { useState } from 'react';
import { store } from '../services/store';
import { EmptyRow, PageHead, formatCount } from './ui';

const ACTION_LABEL: Record<string, string> = {
  CREATE: 'Tambah',
  UPDATE: 'Ubah',
  DELETE: 'Hapus',
  IMPORT: 'Impor',
  EXPORT: 'Ekspor',
  REKAP_CONFIG: 'Atur rekap',
};

const actionLabel = (action: string, source = '') => {
  if (source === 'AUTH') return action === 'DELETE' ? 'Keluar' : 'Masuk';
  return (
    ACTION_LABEL[action] ?? action.charAt(0) + action.slice(1).toLowerCase().replace(/_/g, ' ')
  );
};

// Kode yang bukan register, dari catatan login dan pengaturan.
const SOURCE_LABEL: Record<string, string> = {
  AUTH: 'Login',
  USER_SETTING: 'Pengguna',
  REKAP: 'Rekap',
};

export const AuditLogView: React.FC = () => {
  const [searchTerm, setSearchTerm] = useState('');
  const logs = store.getAuditLogs();

  const filteredLogs = logs.filter((log) => {
    if (!searchTerm) return true;
    const q = searchTerm.toLowerCase();
    return (
      log.userName.toLowerCase().includes(q) ||
      log.action.toLowerCase().includes(q) ||
      actionLabel(log.action, log.registerCode).toLowerCase().includes(q) ||
      log.registerCode.toLowerCase().includes(q) ||
      log.details.toLowerCase().includes(q)
    );
  });

  return (
    <div>
      <PageHead title="Riwayat perubahan" description="Siapa mengubah apa, dan kapan. Tercatat otomatis." />
      <div className="panel mt-5">
        <div className="panel-tools">
          <input
            type="search"
            className="input w-80"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari nama, register, atau rincian"
            aria-label="Cari riwayat"
          />
          <span className="muted text-[13px]">
            {searchTerm
              ? `${formatCount(filteredLogs.length)} dari ${formatCount(logs.length)} catatan terbaru`
              : `${formatCount(logs.length)} catatan terbaru`}
          </span>
        </div>
        <div className="table-wrap">
          <table className="data-table min-w-[820px]">
            <thead>
              <tr>
                <th>No</th>
                <th>Waktu</th>
                <th>Pengguna</th>
                <th>Tindakan</th>
                <th>Register</th>
                <th>Rincian</th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.length === 0 ? (
                <EmptyRow colSpan={6}>
                  <p className="muted">{searchTerm ? 'Tidak ada catatan yang cocok.' : 'Belum ada perubahan tercatat.'}</p>
                </EmptyRow>
              ) : (
                filteredLogs.map((log, idx) => (
                  <tr key={log.id}>
                    <td className="muted">{idx + 1}</td>
                    <td className="whitespace-nowrap">{new Date(log.timestamp).toLocaleString('id-ID')}</td>
                    <td>
                      {log.userName}
                      <div className="muted text-xs">{log.userRole === 'ADMIN' ? 'Administrator' : 'Operator'}</div>
                    </td>
                    <td className={`font-medium ${log.action === 'DELETE' && log.registerCode !== 'AUTH' ? 'text-danger' : ''}`}>
                      {actionLabel(log.action, log.registerCode)}
                    </td>
                    <td>{SOURCE_LABEL[log.registerCode] ?? (log.registerCode && <span className="chip">{log.registerCode}</span>)}</td>
                    <td>{log.details}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
