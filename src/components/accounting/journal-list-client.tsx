'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Plus, Search } from 'lucide-react';
import type { JournalListRow } from '@/types/accounting';
import { fmtMoney, sourceLabel } from '@/types/accounting';
import { formatDate } from '@/lib/utils';
import { FileSpreadsheet, FileText } from 'lucide-react';
import { exportJournalEntries } from '@/app/actions/accounting';
import { exportCsv, exportPdf, type ExportOptions } from '@/lib/export';

const input =
  'min-h-11 rounded-xl border border-[#27272A] bg-[#09090B] px-3 text-sm text-[#F4F4F5] [color-scheme:dark]';

interface Filters {
  from: string;
  to: string;
  source: string;
  q: string;
  page: number;
}

export function JournalListClient({
  rows,
  total,
  pageSize,
  sources,
  filters,
}: {
  rows: JournalListRow[];
  total: number;
  pageSize: number;
  sources: string[];
  filters: Filters;
}) {
  const router = useRouter();
  const [f, setF] = useState(filters);
  const [exporting, setExporting] = useState<'Excel' | 'PDF' | null>(null);
  const [exportNote, setExportNote] = useState('');
  const invalid = Boolean(f.from && f.to && f.from > f.to);
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const filtered = Boolean(filters.from || filters.to || filters.source || filters.q);

  async function runExport(kind: 'Excel' | 'PDF') {
    setExporting(kind);
    setExportNote('');
    const res = await exportJournalEntries({ from: filters.from, to: filters.to, source: filters.source, q: filters.q });
    setExporting(null);
    if (res.error) {
      setExportNote(`Export failed: ${res.error}`);
      return;
    }
    const options: ExportOptions<JournalListRow> = {
      filename: 'journal',
      title: 'Journal',
      subtitle: `${filtered ? 'Filtered' : 'All entries'} - ${res.rows.length} ${res.rows.length === 1 ? 'entry' : 'entries'}${res.capped ? ' (first 10,000 only)' : ''}`,
      rows: res.rows,
      columns: [
        { header: 'Entry', value: (r) => r.entry_number },
        { header: 'Date', value: (r) => r.entry_date },
        { header: 'Memo', value: (r) => r.memo },
        { header: 'Source', value: (r) => sourceLabel(r.source_type) },
        { header: 'Total', value: (r) => r.total, align: 'right', money: true },
      ],
    };
    if (kind === 'Excel') exportCsv(options);
    else exportPdf(options);
    if (res.capped) setExportNote('The export holds the first 10,000 matching entries. Narrow the dates to export the rest.');
  }

  function go(next: Filters) {
    const q = new URLSearchParams();
    if (next.from) q.set('from', next.from);
    if (next.to) q.set('to', next.to);
    if (next.source) q.set('source', next.source);
    if (next.q.trim()) q.set('q', next.q.trim());
    if (next.page > 1) q.set('page', String(next.page));
    router.push(`/accounting/journal${q.size ? `?${q}` : ''}`);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[#A1A1AA]">
          Every money movement is recorded here as a journal entry. Entries from payments, expenses and sales are created
          automatically.
        </p>
        <Link
          href="/accounting/journal/new"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#E5B842] px-4 text-sm font-semibold text-[#09090B] hover:bg-[#F5D061]"
        >
          <Plus className="h-4 w-4" /> New journal entry
        </Link>
      </div>

      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (!invalid) go({ ...f, page: 1 });
        }}
      >
        <label className="text-[11px] text-[#A1A1AA]">
          From
          <input type="date" className={`${input} mt-1 block`} value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
        </label>
        <label className="text-[11px] text-[#A1A1AA]">
          To
          <input type="date" className={`${input} mt-1 block`} value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
        </label>
        <label className="text-[11px] text-[#A1A1AA]">
          Source
          <select className={`${input} mt-1 block`} value={f.source} onChange={(e) => setF({ ...f, source: e.target.value })}>
            <option value="">All sources</option>
            {sources.map((s) => (
              <option key={s} value={s}>
                {sourceLabel(s)}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-[180px] flex-1 text-[11px] text-[#A1A1AA]">
          Search
          <span className="relative mt-1 block">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
            <input
              className={`${input} w-full pl-9`}
              placeholder="Memo or entry number"
              value={f.q}
              onChange={(e) => setF({ ...f, q: e.target.value })}
            />
          </span>
        </label>
        <button type="submit" disabled={invalid} className="min-h-11 rounded-xl bg-[#E5B842] px-4 text-sm font-semibold text-[#09090B] hover:bg-[#F5D061] disabled:opacity-50">
          Apply
        </button>
        {filtered && (
          <button
            type="button"
            className="min-h-11 rounded-xl border border-[#27272A] px-4 text-sm text-[#D4D4D8] hover:border-[#3F3F46]"
            onClick={() => {
              const clear = { from: '', to: '', source: '', q: '', page: 1 };
              setF(clear);
              go(clear);
            }}
          >
            Clear
          </button>
        )}
        {invalid && <p className="w-full text-[11px] text-[#EF4444]">“From” must be on or before “To”.</p>}
      </form>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[#A1A1AA]">
          {total} {total === 1 ? 'entry' : 'entries'}
          {total > pageSize && ` - page ${filters.page} of ${pages}`}
        </p>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {(['Excel', 'PDF'] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              disabled={exporting !== null || total === 0}
              onClick={() => runExport(kind)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#27272A] px-3.5 text-sm text-[#D4D4D8] hover:border-[#3F3F46] hover:text-[#F4F4F5] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {kind === 'Excel' ? <FileSpreadsheet className="h-4 w-4" /> : <FileText className="h-4 w-4" />}
              {exporting === kind ? 'Preparing...' : kind}
            </button>
          ))}
        </div>
      </div>

      {exportNote && <p className="text-xs text-[#F59E0B]">{exportNote}</p>}

      {rows.length === 0 ? (
        <div className="rounded-2xl border border-[#27272A] bg-[#121214] p-10 text-center text-sm text-[#A1A1AA]">
          {filtered ? 'No entries match these filters.' : 'No journal entries yet.'}
        </div>
      ) : (
        <div className="card-luxury overflow-hidden rounded-2xl border border-[#27272A] bg-[#121214]">
          <ul className="divide-y divide-[#27272A]">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={`/accounting/journal/${r.id}`} className="flex min-h-[56px] flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 hover:bg-[#18181B]">
                  <span className="w-20 text-xs font-semibold tabular-nums text-[#F5D061]">{r.entry_number}</span>
                  <span className="w-24 text-xs text-[#A1A1AA]">{formatDate(r.entry_date)}</span>
                  <span className="min-w-0 flex-1 truncate text-sm text-[#F4F4F5]">{r.memo}</span>
                  <span className="flex items-center gap-1.5">
                    <span className="rounded-full border border-[#3F3F46] px-2 py-0.5 text-[10px] text-[#A1A1AA]">{sourceLabel(r.source_type)}</span>
                    {r.reversed && <span className="rounded-full border border-[#F59E0B]/40 px-2 py-0.5 text-[10px] text-[#F59E0B]">Reversed</span>}
                  </span>
                  <span className="w-28 text-right text-sm tabular-nums text-[#F4F4F5]">{fmtMoney(r.total)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between">
          <button
            type="button"
            disabled={filters.page <= 1}
            onClick={() => go({ ...filters, page: filters.page - 1 })}
            className="min-h-11 rounded-xl border border-[#27272A] px-4 text-sm text-[#D4D4D8] disabled:opacity-40"
          >
            Previous
          </button>
          <button
            type="button"
            disabled={filters.page >= pages}
            onClick={() => go({ ...filters, page: filters.page + 1 })}
            className="min-h-11 rounded-xl border border-[#27272A] px-4 text-sm text-[#D4D4D8] disabled:opacity-40"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
