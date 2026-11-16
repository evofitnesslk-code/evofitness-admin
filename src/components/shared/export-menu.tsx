'use client';

import { FileSpreadsheet, FileText } from 'lucide-react';
import { exportCsv, exportPdf, type ExportOptions } from '@/lib/export';

const button =
  'inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#27272A] px-3.5 text-sm text-[#D4D4D8] hover:border-[#3F3F46] hover:text-[#F4F4F5] disabled:cursor-not-allowed disabled:opacity-50';

/**
 * Excel (CSV) and PDF download buttons for any table. Pass the rows that are
 * currently shown (after filtering) so the download matches the screen.
 */
export function ExportMenu<T>(props: ExportOptions<T>) {
  const empty = props.rows.length === 0;
  return (
    <div className="flex flex-wrap gap-2 print:hidden">
      <button type="button" className={button} disabled={empty} onClick={() => exportCsv(props)}>
        <FileSpreadsheet className="h-4 w-4" />
        Excel
      </button>
      <button type="button" className={button} disabled={empty} onClick={() => exportPdf(props)}>
        <FileText className="h-4 w-4" />
        PDF
      </button>
    </div>
  );
}
