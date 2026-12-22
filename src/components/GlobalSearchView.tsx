import React, { useState, useEffect, useMemo } from 'react';
import { Search, BookOpen, ArrowRight, CornerDownRight, Database, CheckCircle2, Loader2 } from 'lucide-react';
import { store, subscribeStore } from '../services/store';
import { SearchResult } from '../types';

interface GlobalSearchViewProps {
  onSelectRegisterRecord: (registerCode: string, recordId: string) => void;
}

export const GlobalSearchView: React.FC<GlobalSearchViewProps> = ({
  onSelectRegisterRecord,
}) => {
  // Input dikendalikan langsung (tanpa menunggu pencarian) supaya ketikan
  // tidak pernah macet; pencarian dijalankan setelah jeda singkat.
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [, setTick] = useState(0);
  const [loadingIndex, setLoadingIndex] = useState(() => !store.areAllRecordsLoaded());
  const recordsVersion = store.getRecordsVersion();

  useEffect(() => subscribeStore(() => setTick((t) => t + 1)), []);

  // Global search butuh indeks semua records; dimuat lazy saat halaman dibuka.
  useEffect(() => {
    let alive = true;
    if (!store.areAllRecordsLoaded()) {
      setLoadingIndex(true);
      store
        .ensureAllRecords()
        .catch(() => {})
        .finally(() => {
          if (alive) setLoadingIndex(false);
        });
    }
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setDebouncedQuery('');
      setIsSearching(false);
      return;
    }
    setIsSearching(true);
    const timer = setTimeout(() => {
      setDebouncedQuery(trimmed);
      setIsSearching(false);
    }, 250);
    return () => clearTimeout(timer);
  }, [query]);

  const MAX_RESULTS = 100;
  const search = useMemo(
    () => store.searchGlobal(debouncedQuery, MAX_RESULTS),
    [debouncedQuery, recordsVersion]
  );
  const results = search.results;

  // Group search results by register code
  const groupedResults: Record<string, SearchResult[]> = {};
  results.forEach((res) => {
    if (!groupedResults[res.registerCode]) {
      groupedResults[res.registerCode] = [];
    }
    groupedResults[res.registerCode].push(res);
  });

  return (
    <div className="p-6 space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="border-b border-gray-200 pb-4">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight text-[#1a1c1e]">
            Global Search & Cross-Registry Extraction
          </h1>
          <span className="bg-blue-500/10 px-2 py-0.5 text-[10px] font-bold text-blue-600 rounded border border-blue-200 font-mono">
            37 Registers Index
          </span>
        </div>
        <p className="mt-1 text-xs text-gray-500 font-medium">
          Global index query across names, document numbers, police report numbers, suspects, and custom fields.
        </p>
      </div>

      {/* Search Input Box */}
      <div className="relative shadow-xs rounded-xl bg-white border border-gray-300 p-2 flex items-center">
        <Search className="h-5 w-5 text-blue-600 ml-3 shrink-0" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search by reporter name, suspect, LP number, or key term..."
          className="w-full bg-transparent px-4 py-2 text-xs font-bold text-[#1a1c1e] outline-none placeholder:font-normal placeholder:text-gray-400"
          autoFocus
        />
        {query && (
          <button
            onClick={() => setQuery('')}
            className="text-xs font-bold font-mono text-gray-400 hover:text-gray-700 mr-3"
          >
            CLEAR
          </button>
        )}
      </div>

      {/* Search Stats */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-gray-500">
        <span className="flex items-center gap-2">
          {isSearching || loadingIndex ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-600" />
              {loadingIndex ? 'Memuat indeks pencarian...' : 'Mencari...'}
            </>
          ) : (
            <>
              Matching records: <strong className="text-gray-900 font-bold">{search.total}</strong> entries found for keyword "{debouncedQuery}"
            </>
          )}
        </span>
        <span>
          {search.truncated
            ? `Menampilkan ${results.length} hasil pertama — perjelas kata kunci`
            : 'Registry Index: Active'}
        </span>
      </div>

      {/* Results List Grouped by Register */}
      <div className="space-y-6">
        {loadingIndex ? (
          <div className="p-12 text-center rounded-xl border border-gray-200 bg-white">
            <Loader2 className="mx-auto h-8 w-8 text-blue-500 animate-spin mb-2" />
            <p className="font-bold text-gray-700 text-xs">Memuat indeks pencarian…</p>
            <p className="text-xs text-gray-400 mt-1">
              Menarik data dari seluruh register untuk pencarian lintas register.
            </p>
          </div>
        ) : Object.keys(groupedResults).length === 0 ? (
          <div className="p-12 text-center rounded-xl border border-gray-200 bg-white">
            <Database className="mx-auto h-10 w-10 text-gray-300 mb-2" />
            <p className="font-bold text-gray-700 text-xs">No matching database records found</p>
            <p className="text-xs text-gray-400 mt-1">
              Try alternative keywords like "Budi", "LP", "Andi", "001", or "Fajar".
            </p>
          </div>
        ) : (
          Object.entries(groupedResults).map(([regCode, items]) => {
            const regName = items[0]?.registerName || regCode;

            return (
              <div
                key={regCode}
                className="rounded-xl border border-gray-200 bg-white shadow-xs overflow-hidden"
              >
                {/* Register Group Header */}
                <div className="bg-[#141414] px-4 py-3 text-white flex items-center justify-between border-b border-[#2d2d2d]">
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-blue-500 px-2 py-0.5 text-xs font-bold text-white font-mono">
                      {regCode}
                    </span>
                    <span className="text-xs font-bold tracking-tight">{regName}</span>
                  </div>
                  <span className="text-xs text-blue-400 font-mono font-bold">
                    {items.length} Matches
                  </span>
                </div>

                {/* Matches Table */}
                <div className="divide-y divide-gray-100">
                  {items.map((item, idx) => (
                    <div
                      key={idx}
                      onClick={() => onSelectRegisterRecord(regCode, item.recordId)}
                      className="p-4 hover:bg-blue-50/70 cursor-pointer transition flex flex-col md:flex-row md:items-center justify-between gap-3 group"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <CornerDownRight className="h-4 w-4 text-blue-600 shrink-0" />
                          <span className="text-xs font-bold text-gray-800">
                            {item.fieldLabel} ({item.fieldKey}):
                          </span>
                          <span className="rounded bg-blue-50 px-2 py-0.5 text-xs font-bold text-blue-900 border border-blue-200 font-mono">
                            {item.value}
                          </span>
                        </div>

                        {/* Preview other values of the record */}
                        <div className="pl-6 text-[11px] text-gray-500 flex flex-wrap gap-x-4 gap-y-1 font-mono">
                          {Object.entries(item.recordValues).map(([k, v]) => {
                            if (k === item.fieldKey || !v) return null;
                            return (
                              <span key={k}>
                                <strong className="text-gray-700">{k}:</strong> {String(v)}
                              </span>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 text-xs font-bold text-blue-600 group-hover:translate-x-1 transition-transform shrink-0 font-mono">
                        <span>VIEW RECORD</span>
                        <ArrowRight className="h-4 w-4" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
