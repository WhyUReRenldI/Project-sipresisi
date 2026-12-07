import React, { useState } from 'react';
import { History, Shield, Filter, Search, User, Clock } from 'lucide-react';
import { store } from '../services/store';

export const AuditLogView: React.FC = () => {
  const [searchTerm, setSearchTerm] = useState('');
  const logs = store.getAuditLogs();

  const filteredLogs = logs.filter((log) => {
    if (!searchTerm) return true;
    const q = searchTerm.toLowerCase();
    return (
      log.userName.toLowerCase().includes(q) ||
      log.action.toLowerCase().includes(q) ||
      log.registerCode.toLowerCase().includes(q) ||
      log.details.toLowerCase().includes(q)
    );
  });

  return (
    <div className="p-6 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="border-b border-gray-200 pb-4">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-[#1a1c1e]">
            System Audit Trail & Event Logs
          </h1>
          <span className="bg-blue-500/10 px-2 py-0.5 text-[10px] font-bold text-blue-600 rounded border border-blue-200 font-mono">
            Security & Compliance
          </span>
        </div>
        <p className="mt-1 text-xs text-gray-500 font-medium">
          Automated event recording for create, update, delete, and rekap configuration mutations.
        </p>
      </div>

      {/* Filter Bar */}
      <div className="flex items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search by username, register code, or event details..."
            className="w-full rounded-lg border border-gray-200 bg-white pl-9 pr-4 py-2 text-xs font-medium focus:border-blue-500 focus:outline-none shadow-2xs"
          />
        </div>

        <span className="text-xs text-gray-500 font-mono">
          Total <strong className="text-gray-900">{filteredLogs.length}</strong> audit event entries
        </span>
      </div>

      {/* Audit Log Data Grid */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden flex flex-col">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-gray-50 border-b border-gray-200 text-gray-800">
                <th className="w-12 px-4 py-3 text-center border-r border-gray-200 font-bold uppercase text-[10px] text-gray-400">
                  NO
                </th>
                <th className="p-4 border-r border-gray-200 w-40 text-[10px] font-bold text-gray-400 uppercase">
                  TIMESTAMP
                </th>
                <th className="p-4 border-r border-gray-200 w-44 text-[10px] font-bold text-gray-400 uppercase">
                  USER
                </th>
                <th className="p-4 border-r border-gray-200 w-28 text-[10px] font-bold text-gray-400 uppercase">
                  ACTION
                </th>
                <th className="p-4 border-r border-gray-200 w-24 text-[10px] font-bold text-gray-400 uppercase">
                  REGISTER
                </th>
                <th className="p-4 text-[10px] font-bold text-gray-400 uppercase">
                  EVENT DETAILS
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 font-mono text-[11px] text-gray-800">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-8 text-center text-gray-400">
                    No audit logs recorded yet.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log, idx) => (
                  <tr key={log.id} className="border-b border-gray-100 hover:bg-blue-50/70 transition-colors">
                    <td className="p-4 text-center text-gray-400 border-r border-gray-100 font-bold">
                      {idx + 1}
                    </td>

                    <td className="p-4 text-[11px] text-gray-500 border-r border-gray-100">
                      {new Date(log.timestamp).toLocaleString('id-ID')}
                    </td>

                    <td className="p-4 border-r border-gray-100 font-medium text-gray-900 font-sans">
                      <div className="flex items-center gap-1.5">
                        <User className="h-3.5 w-3.5 text-gray-400" />
                        <span className="font-bold">{log.userName}</span>
                        <span className="text-[10px] bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded font-mono uppercase">
                          {log.userRole}
                        </span>
                      </div>
                    </td>

                    <td className="p-4 border-r border-gray-100">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[10px] font-bold ${
                          log.action === 'CREATE'
                            ? 'bg-emerald-100 text-emerald-800'
                            : log.action === 'UPDATE'
                            ? 'bg-blue-100 text-blue-800'
                            : log.action === 'DELETE'
                            ? 'bg-red-100 text-red-800'
                            : 'bg-purple-100 text-purple-800'
                        }`}
                      >
                        {log.action}
                      </span>
                    </td>

                    <td className="p-4 border-r border-gray-100 font-bold text-blue-600">
                      {log.registerCode}
                    </td>

                    <td className="p-4 text-gray-800 font-sans">{log.details}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Footer Technical Metadata */}
        <div className="h-10 bg-gray-50 border-t border-gray-200 px-4 flex items-center justify-between text-[10px] text-gray-500 font-bold uppercase font-mono">
          <span>Audit Log Engine: Active | Records: {filteredLogs.length}</span>
          <div className="flex gap-2 text-gray-400">
            <span>Security Log Status: Verified</span>
          </div>
        </div>
      </div>
    </div>
  );
};
