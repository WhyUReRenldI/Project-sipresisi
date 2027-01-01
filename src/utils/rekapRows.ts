export type RekapSortMode = 'default' | 'seq_asc' | 'seq_desc' | 'date_desc' | 'date_asc';

export interface RekapRowsFilter {
  search?: string;
  startDate?: string;
  endDate?: string;
  sortMode?: RekapSortMode;
}

const DATE_RE = /\d{4}-\d{2}-\d{2}/;

const firstDate = (row: Record<string, string>): string | undefined =>
  Object.values(row).find((v) => typeof v === 'string' && DATE_RE.test(v));

/**
 * Filter + urut baris rekap di browser. Hanya dipakai bila RPC app_rekap_page
 * belum terpasang; aturannya sama dengan versi SQL.
 */
export function filterAndSortRekapRows(
  rows: Array<Record<string, string>>,
  q: RekapRowsFilter
): Array<Record<string, string>> {
  const search = (q.search || '').toLowerCase();
  const filtered = rows.filter((row) => {
    if (q.startDate || q.endDate) {
      const date = (firstDate(row) || '').substring(0, 10);
      if (!date) return false;
      if (q.startDate && date < q.startDate) return false;
      if (q.endDate && date > q.endDate) return false;
    }
    if (!search) return true;
    return Object.entries(row).some(
      ([key, val]) => key !== '_rowIndex' && String(val).toLowerCase().includes(search)
    );
  });

  const index = (r: Record<string, string>) => Number(r._rowIndex) || 0;
  const time = (r: Record<string, string>) => new Date(firstDate(r) || '1970-01-01').getTime() || 0;
  return filtered.sort((a, b) => {
    if (q.sortMode === 'seq_desc') return index(b) - index(a);
    if (q.sortMode === 'date_desc') return time(b) - time(a);
    if (q.sortMode === 'date_asc') return time(a) - time(b);
    return index(a) - index(b);
  });
}
