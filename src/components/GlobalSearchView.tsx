import React, { useState, useEffect } from 'react';
import { Search } from 'lucide-react';
import { store, GlobalSearchResult } from '../services/store';
import { SearchResult } from '../types';
import { Notice, PageHead, Spinner, formatCount } from './ui';

interface GlobalSearchViewProps {
  onSelectRegisterRecord: (registerCode: string, recordId: string) => void;
}

const MAX_RESULTS = 100;
const EMPTY_RESULT: GlobalSearchResult = { results: [], total: 0, truncated: false };

const Highlight: React.FC<{ text: string; query: string }> = ({ text, query }) => {
  const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + query.length)}</mark>
      {text.slice(at + query.length)}
    </>
  );
};

export const GlobalSearchView: React.FC<GlobalSearchViewProps> = ({
  onSelectRegisterRecord,
}) => {
  // Input dikendalikan langsung (tanpa menunggu pencarian) supaya ketikan
  // tidak pernah macet; pencarian dijalankan setelah jeda singkat.
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState<GlobalSearchResult>(EMPTY_RESULT);

  // Dicari di database; hanya hasil yang cocok yang diunduh.
  useEffect(() => {
    const trimmed = query.trim();
    setError(null);
    if (!trimmed) {
      setDebouncedQuery('');
      setSearch(EMPTY_RESULT);
      setIsSearching(false);
      return;
    }
    let cancelled = false;
    setIsSearching(true);
    const timer = setTimeout(() => {
      store
        .searchGlobalRemote(trimmed, MAX_RESULTS)
        .then((res) => {
          if (cancelled) return;
          setSearch(res);
          setDebouncedQuery(trimmed);
        })
        .catch((err) => {
          if (cancelled) return;
          console.warn('Pencarian gagal:', err);
          setSearch(EMPTY_RESULT);
          setError('Pencarian gagal. Periksa koneksi lalu coba lagi.');
        })
        .finally(() => {
          if (!cancelled) setIsSearching(false);
        });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const results = search.results;

  // Group search results by register code
  const groupedResults: Record<string, SearchResult[]> = {};
  results.forEach((res) => {
    if (!groupedResults[res.registerCode]) {
      groupedResults[res.registerCode] = [];
    }
    groupedResults[res.registerCode].push(res);
  });

  const groups = Object.entries(groupedResults);
  const status = !query.trim()
    ? 'Ketik kata kunci untuk mulai mencari.'
    : isSearching
      ? 'Mencari…'
      : error
        ? ''
        : search.total === 0
          ? `Tidak ada hasil untuk "${debouncedQuery}". Coba kata yang lebih pendek, atau sebagian nomor saja.`
          : search.truncated
            ? `${formatCount(search.total)} hasil. Menampilkan ${formatCount(results.length)} pertama; perjelas kata kunci untuk mempersempit.`
            : `${formatCount(search.total)} hasil di ${groups.length} register`;

  return (
    <div>
      <PageHead
        title="Cari"
        description="Mencari di semua register sekaligus: nama, nomor LP, nomor surat, tersangka."
      />

      <div className="find mt-5">
        <Search className="h-5 w-5 shrink-0" />
        <input
          type="text"
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Nama, nomor LP, atau kata kunci"
          aria-label="Kata kunci"
        />
        {isSearching && <Spinner />}
        {query && (
          <button type="button" className="btn-link" onClick={() => setQuery('')}>
            Hapus
          </button>
        )}
      </div>

      <p className="muted mt-3.5" aria-live="polite">
        {status}
      </p>
      {error && <Notice type="error">{error}</Notice>}

      {groups.map(([regCode, items]) => (
        <section key={regCode} className="panel mt-5">
          <div className="flex items-center justify-between gap-3 px-5 py-3.5">
            <h2 className="flex items-center gap-2.5 font-semibold">
              <span className="chip">{regCode}</span>
              {items[0]?.registerName || regCode}
            </h2>
            <span className="muted shrink-0 text-xs">{items.length} hasil</span>
          </div>
          {items.map((item, idx) => {
            const others = Object.entries(item.recordValues)
              .filter(([k, v]) => k !== item.fieldKey && !k.startsWith('_') && v)
              .map(([, v]) => String(v))
              .join(', ');
            return (
              <button
                key={idx}
                type="button"
                className="hit"
                onClick={() => onSelectRegisterRecord(regCode, item.recordId)}
              >
                <span className="min-w-0">
                  <span className="muted text-xs">{item.fieldLabel}</span>{' '}
                  <span className="font-medium">
                    <Highlight text={String(item.value)} query={debouncedQuery} />
                  </span>
                  {others && (
                    <span className="muted mt-1 line-clamp-2 text-xs">
                      <Highlight text={others} query={debouncedQuery} />
                    </span>
                  )}
                </span>
                <span className="font-medium text-brand-dark">Buka data</span>
              </button>
            );
          })}
        </section>
      ))}
    </div>
  );
};
