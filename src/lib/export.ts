import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

/**
 * Browser-side table export shared by every list and report.
 *
 * Describe the table once with `ExportColumn`s and hand the same definition to
 * `exportCsv` (opens in Excel) or `exportPdf` (printable, white background).
 */
export interface ExportColumn<T> {
  header: string;
  /** Cell value. Numbers are written raw to CSV and formatted in the PDF. */
  value: (row: T) => string | number | null | undefined;
  align?: 'left' | 'right';
  /** Format numeric cells as money (2 decimals, thousands separators) in the PDF. */
  money?: boolean;
}

export interface ExportOptions<T> {
  /** File name without extension, e.g. "expenses-2026-11". */
  filename: string;
  /** Report title printed at the top of the PDF. */
  title: string;
  /** Second line under the title, typically the filter/date range used. */
  subtitle?: string;
  columns: ExportColumn<T>[];
  rows: T[];
  /** Optional totals row appended to both formats; one cell per column. */
  footer?: Array<string | number | null>;
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // Neutralise spreadsheet formula injection from user-entered text.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function money(value: number): string {
  return value.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function pdfCell(value: string | number | null | undefined, isMoney?: boolean): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return isMoney ? money(value) : String(value);
  return value;
}

export function exportCsv<T>({ filename, columns, rows, footer }: ExportOptions<T>) {
  const lines = [
    columns.map((c) => csvCell(c.header)).join(','),
    ...rows.map((row) => columns.map((c) => csvCell(c.value(row))).join(',')),
  ];
  if (footer) lines.push(footer.map((cell) => csvCell(cell)).join(','));
  // BOM so Excel reads UTF-8 correctly.
  download(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }), `${filename}.csv`);
}

export function exportPdf<T>({ filename, title, subtitle, columns, rows, footer }: ExportOptions<T>) {
  const doc = new jsPDF({ format: 'a4', unit: 'mm', orientation: columns.length > 6 ? 'landscape' : 'portrait' });
  const width = doc.internal.pageSize.getWidth();

  doc.setFillColor(184, 134, 11); // deep goldenrod accent for print
  doc.rect(14, 12, width - 28, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(9, 9, 11);
  doc.text('EVO FITNESS', 14, 21);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(90, 90, 90);
  doc.text('Balapokuna Road, Colombo 5', 14, 25.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(9, 9, 11);
  doc.text(title, width - 14, 21, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(90, 90, 90);
  if (subtitle) doc.text(subtitle, width - 14, 25.5, { align: 'right' });

  autoTable(doc, {
    startY: 31,
    head: [columns.map((c) => c.header)],
    body: rows.map((row) => columns.map((c) => pdfCell(c.value(row), c.money))),
    foot: footer ? [footer.map((cell, i) => pdfCell(cell, columns[i]?.money))] : undefined,
    showFoot: 'lastPage',
    styles: { font: 'helvetica', fontSize: 8, cellPadding: 1.8, textColor: [9, 9, 11], lineColor: [225, 225, 225], lineWidth: 0.1 },
    headStyles: { fillColor: [9, 9, 11], textColor: [255, 255, 255], fontStyle: 'bold' },
    footStyles: { fillColor: [245, 245, 245], textColor: [9, 9, 11], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: [250, 250, 250] },
    columnStyles: Object.fromEntries(
      columns.map((c, i) => [i, { halign: c.align ?? (c.money ? 'right' : 'left') }])
    ),
    margin: { left: 14, right: 14 },
    didDrawPage: () => {
      const height = doc.internal.pageSize.getHeight();
      doc.setFontSize(7);
      doc.setTextColor(120, 120, 120);
      doc.text(`Generated ${new Date().toLocaleString('en-GB')}`, 14, height - 8);
      doc.text(`Page ${doc.getNumberOfPages()}`, width - 14, height - 8, { align: 'right' });
    },
  });

  doc.save(`${filename}.pdf`);
}
