import { jsPDF } from 'jspdf';
import { formatCurrency } from './api';

export function escapeCsvCell(val: string | number | null | undefined): string {
  const s = val == null ? '' : String(val);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/** Downloads a UTF-8 CSV file with BOM so Excel renders Indonesian text properly. */
export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>,
): void {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.endsWith('.csv') ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface PdfColumn {
  header: string;
  width: number; // relative weight or mm (auto-scaled to usable width)
  align?: 'left' | 'right' | 'center';
}

export interface PdfSection {
  title?: string;
  columns: PdfColumn[];
  rows: Array<Array<string | number>>;
  totalsRow?: Array<string | number>;
}

export interface PdfReportOptions {
  companyName: string;
  title: string;
  subtitle: string;
  filename: string;
  orientation?: 'portrait' | 'landscape';
  statusBadge?: { label: string; ok: boolean };
  summaryCards?: Array<{ label: string; value: string }>;
  sections: PdfSection[];
}

export function fmtRpPlain(value: number): string {
  return formatCurrency(value, 'Rp');
}

/** Generates a crisp multi-page A4 PDF accounting report via jsPDF. */
export function exportAccountingPdf(opts: PdfReportOptions): void {
  const orientation = opts.orientation || 'portrait';
  const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const usableWidth = pageWidth - marginX * 2;
  const footerReserve = 12;

  let y = 14;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - footerReserve) {
      doc.addPage();
      y = 14;
    }
  };

  // Document header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(opts.companyName || 'ManagISP', marginX, y);

  const printedAt = `Dicetak: ${new Date().toLocaleString('id-ID')}`;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(printedAt, pageWidth - marginX, y, { align: 'right' });
  y += 6;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(2, 132, 199);
  doc.text(opts.title, marginX, y);

  if (opts.statusBadge) {
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    const bw = doc.getTextWidth(opts.statusBadge.label) + 6;
    const bx = pageWidth - marginX - bw;
    if (opts.statusBadge.ok) {
      doc.setFillColor(220, 252, 231);
      doc.setTextColor(21, 128, 61);
    } else {
      doc.setFillColor(254, 226, 226);
      doc.setTextColor(185, 28, 28);
    }
    doc.roundedRect(bx, y - 4.5, bw, 6, 1, 1, 'F');
    doc.text(opts.statusBadge.label, bx + bw / 2, y - 0.5, { align: 'center' });
  }
  y += 5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(opts.subtitle, marginX, y);
  y += 3;

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.4);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 5;

  // Summary cards
  if (opts.summaryCards && opts.summaryCards.length > 0) {
    const gap = 3;
    const count = opts.summaryCards.length;
    const cardW = (usableWidth - gap * (count - 1)) / count;
    ensureSpace(14);
    opts.summaryCards.forEach((c, idx) => {
      const cx = marginX + idx * (cardW + gap);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.rect(cx, y, cardW, 12, 'FD');
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(100, 116, 139);
      doc.text(c.label, cx + 2.5, y + 4.2);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(15, 23, 42);
      doc.text(c.value, cx + 2.5, y + 9.2);
    });
    y += 16;
  }

  // Sections / Tables
  for (const section of opts.sections) {
    const totalWeight = section.columns.reduce((acc, c) => acc + c.width, 0);
    const colWidths = section.columns.map((c) => (c.width / totalWeight) * usableWidth);
    const colX: number[] = [];
    let runningX = marginX;
    for (const w of colWidths) {
      colX.push(runningX);
      runningX += w;
    }

    const drawHeader = () => {
      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(203, 213, 225);
      doc.rect(marginX, y, usableWidth, 6.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(51, 65, 85);
      section.columns.forEach((col, i) => {
        const tx =
          col.align === 'right'
            ? colX[i] + colWidths[i] - 1.5
            : col.align === 'center'
            ? colX[i] + colWidths[i] / 2
            : colX[i] + 1.5;
        doc.text(col.header, tx, y + 4.4, { align: col.align || 'left' });
      });
      y += 6.5;
    };

    ensureSpace(16);
    if (section.title) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text(section.title, marginX, y + 3);
      y += 5;
    }
    drawHeader();

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.1);

    if (section.rows.length === 0) {
      ensureSpace(7);
      doc.setTextColor(100, 116, 139);
      doc.text('Tidak ada data pada periode ini.', marginX + 2, y + 4.5);
      doc.setDrawColor(226, 232, 240);
      doc.line(marginX, y + 6.5, pageWidth - marginX, y + 6.5);
      y += 6.5;
    } else {
      for (const row of section.rows) {
        const wrappedCells = section.columns.map((col, i) => {
          const text = row[i] == null ? '' : String(row[i]);
          return doc.splitTextToSize(text, Math.max(colWidths[i] - 3, 6)) as string[];
        });
        const maxLines = Math.max(...wrappedCells.map((arr) => arr.length), 1);
        const rowH = Math.max(5.5, maxLines * 3.2 + 2.2);

        if (y + rowH > pageHeight - footerReserve) {
          doc.addPage();
          y = 14;
          drawHeader();
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7.1);
        }

        doc.setTextColor(30, 41, 59);
        section.columns.forEach((col, i) => {
          const lines = wrappedCells[i];
          const tx =
            col.align === 'right'
              ? colX[i] + colWidths[i] - 1.5
              : col.align === 'center'
              ? colX[i] + colWidths[i] / 2
              : colX[i] + 1.5;
          lines.forEach((ln, lineIdx) => {
            doc.text(ln, tx, y + 3.8 + lineIdx * 3.2, { align: col.align || 'left' });
          });
        });

        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.15);
        doc.line(marginX, y + rowH, pageWidth - marginX, y + rowH);
        y += rowH;
      }
    }

    if (section.totalsRow) {
      ensureSpace(7);
      doc.setFillColor(241, 245, 249);
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.3);
      doc.rect(marginX, y, usableWidth, 6.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.3);
      doc.setTextColor(15, 23, 42);
      section.columns.forEach((col, i) => {
        const val = section.totalsRow?.[i] == null ? '' : String(section.totalsRow[i]);
        const tx =
          col.align === 'right'
            ? colX[i] + colWidths[i] - 1.5
            : col.align === 'center'
            ? colX[i] + colWidths[i] / 2
            : colX[i] + 1.5;
        doc.text(val, tx, y + 4.4, { align: col.align || 'left' });
      });
      y += 6.5;
    }

    y += 5;
  }

  // Page numbers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `Halaman ${p} dari ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 6,
      { align: 'right' },
    );
    doc.text(opts.title, marginX, pageHeight - 6);
  }

  doc.save(opts.filename.endsWith('.pdf') ? opts.filename : `${opts.filename}.pdf`);
}
