import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import type { VoucherRenderData } from '../components/VoucherRenderer';

export type VoucherPdfPreset = 'default' | 'small' | 'large' | 'thermal';
export type PdfOrientation = 'portrait' | 'landscape';

export interface VoucherPdfOptions {
  preset: VoucherPdfPreset;
  orientation: PdfOrientation;
  cols: number;
  rows: number;
  marginMm?: number;
  gapMm?: number;
  showQr: boolean;
  showCutGuides: boolean;
  batchLabel?: string;
  routerLabel?: string;
}

export interface VoucherPdfPresetMeta {
  id: VoucherPdfPreset;
  label: string;
  description: string;
  portrait: { cols: number; rows: number };
  landscape: { cols: number; rows: number };
}

export const VOUCHER_PDF_PRESETS: VoucherPdfPresetMeta[] = [
  {
    id: 'default',
    label: 'Standar A4 (4×8)',
    description: '32 voucher/halaman, seimbang & mudah dibaca',
    portrait: { cols: 4, rows: 8 },
    landscape: { cols: 6, rows: 5 },
  },
  {
    id: 'small',
    label: 'Kompak Hemat (5×10)',
    description: '50 voucher/halaman, hemat kertas A4',
    portrait: { cols: 5, rows: 10 },
    landscape: { cols: 7, rows: 7 },
  },
  {
    id: 'large',
    label: 'Besar (3×7)',
    description: '21 voucher/halaman, kode & QR ekstra jelas',
    portrait: { cols: 3, rows: 7 },
    landscape: { cols: 5, rows: 4 },
  },
  {
    id: 'thermal',
    label: 'Gaya Struk A4 (4×6)',
    description: '24 voucher/halaman, gaya struk vertikal rapi',
    portrait: { cols: 4, rows: 6 },
    landscape: { cols: 6, rows: 4 },
  },
];

export function getPresetGrid(
  preset: VoucherPdfPreset,
  orientation: PdfOrientation,
): { cols: number; rows: number } {
  const found = VOUCHER_PDF_PRESETS.find((p) => p.id === preset) || VOUCHER_PDF_PRESETS[0];
  return orientation === 'landscape' ? found.landscape : found.portrait;
}

export function mapTemplateSlugToPreset(slug: string): VoucherPdfPreset {
  if (slug === 'small') return 'small';
  if (slug === 'thermal') return 'thermal';
  if (slug === 'large') return 'large';
  return 'default';
}

export interface GeneratedVoucherPdf {
  blob: Blob;
  filename: string;
  totalVouchers: number;
  totalPages: number;
  perPage: number;
  cols: number;
  rows: number;
  pageWidthMm: number;
  pageHeightMm: number;
  cardWidthMm: number;
  cardHeightMm: number;
}

interface LoadedLogo {
  dataUrl: string;
  format: 'PNG' | 'JPEG';
  aspectRatio: number;
}

async function loadLogoAsset(url: string | null | undefined): Promise<LoadedLogo | null> {
  if (!url) return null;
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    const format: 'PNG' | 'JPEG' = blob.type.includes('jpeg') || blob.type.includes('jpg') ? 'JPEG' : 'PNG';
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read logo'));
      reader.readAsDataURL(blob);
    });
    const aspectRatio = await new Promise<number>((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1);
      img.onerror = () => resolve(1);
      img.src = dataUrl;
    });
    return { dataUrl, format, aspectRatio };
  } catch {
    return null;
  }
}

/** Ellipsizes a string so it fits strictly within maxWidthMm at the current jsPDF font settings. */
function fitText(doc: jsPDF, text: string, maxWidthMm: number): string {
  const clean = text.trim();
  if (!clean || maxWidthMm <= 1) return '';
  if (doc.getTextWidth(clean) <= maxWidthMm) return clean;
  const ellipsis = '…';
  let lo = 0;
  let hi = clean.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const cand = clean.slice(0, mid) + ellipsis;
    if (doc.getTextWidth(cand) <= maxWidthMm) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo > 0 ? clean.slice(0, lo) + ellipsis : '';
}

/** Picks the largest font size <= maxPt (and >= minPt) so text fits within maxWidthMm. */
function fitFontSize(doc: jsPDF, text: string, maxWidthMm: number, maxPt: number, minPt: number): number {
  let pt = maxPt;
  while (pt > minPt) {
    doc.setFontSize(pt);
    if (doc.getTextWidth(text) <= maxWidthMm) return pt;
    pt -= 0.5;
  }
  doc.setFontSize(minPt);
  return minPt;
}

/** Draws a pure-vector QR code directly into jsPDF (crisp at any DPI, zero blur). */
function drawVectorQr(doc: jsPDF, content: string, x: number, y: number, sizeMm: number) {
  try {
    const qr = QRCode.create(content, { errorCorrectionLevel: 'L' });
    const count = qr.modules.size;
    if (count <= 0) return;

    // Quiet zone box
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(215, 218, 224);
    doc.setLineWidth(0.18);
    doc.rect(x, y, sizeMm, sizeMm, 'FD');

    const pad = Math.max(0.5, sizeMm * 0.06);
    const inner = sizeMm - pad * 2;
    const cell = inner / count;
    const overlap = 0.015; // prevents white hairlines between adjacent modules

    doc.setFillColor(15, 23, 42);
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.modules.get(r, c)) {
          doc.rect(x + pad + c * cell, y + pad + r * cell, cell + overlap, cell + overlap, 'F');
        }
      }
    }
  } catch {
    // Ignore invalid QR input defensively
  }
}

function drawStandardOrCompactCard(
  doc: jsPDF,
  v: VoucherRenderData,
  x: number,
  y: number,
  w: number,
  h: number,
  showQr: boolean,
  isCompact: boolean,
  logo: LoadedLogo | null,
) {
  const isVc = v.username === v.password;
  const pad = isCompact ? 1.3 : 1.7;

  // Card background & crisp border
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(0.28);
  doc.roundedRect(x, y, w, h, 0.9, 0.9, 'FD');

  // Header band
  const headerH = Math.max(4.0, Math.min(6.2, h * 0.2));
  doc.setFillColor(241, 245, 249);
  doc.rect(x + 0.15, y + 0.15, w - 0.3, headerH - 0.15, 'F');
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.18);
  doc.line(x, y + headerH, x + w, y + headerH);

  let titleX = x + pad;
  if (logo) {
    const logoH = Math.max(2.6, headerH - 1.4);
    const logoW = Math.min(logoH * logo.aspectRatio, w * 0.24);
    try {
      doc.addImage(logo.dataUrl, logo.format, titleX, y + (headerH - logoH) / 2, logoW, logoH);
      titleX += logoW + 1.0;
    } catch {
      // ignore image decode error
    }
  }

  // Right-side number badge
  const numStr = `[${v.num}]`;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isCompact ? 5.8 : 6.6);
  doc.setTextColor(100, 116, 139);
  const numW = doc.getTextWidth(numStr);
  const headerBaseline = y + headerH * 0.68;
  doc.text(numStr, x + w - pad - numW, headerBaseline);

  // Hotspot name
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isCompact ? 6.4 : 7.4);
  doc.setTextColor(15, 23, 42);
  const availTitleW = Math.max(4, x + w - pad - numW - 1.2 - titleX);
  doc.text(fitText(doc, v.hotspot_name || 'Hotspot', availTitleW), titleX, headerBaseline);

  // Footer band
  const footerH = Math.max(5.2, Math.min(8.2, h * 0.26));
  const footerY = y + h - footerH;
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.18);
  doc.line(x, footerY, x + w, footerY);

  // Meta line: validity / time / data + price
  const metaParts = [
    v.validity,
    v.time_limit && v.time_limit !== '0' ? v.time_limit : '',
    v.data_limit,
  ]
    .map((s) => s.trim())
    .filter(Boolean);
  const metaLeft = metaParts.join(' • ');
  const priceStr = (v.price || '').trim();

  const metaBaseline = footerY + footerH * 0.46;
  const dnsBaseline = footerY + footerH * 0.86;

  if (priceStr) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(isCompact ? 6.6 : 7.6);
    doc.setTextColor(15, 23, 42);
    const priceW = doc.getTextWidth(priceStr);
    doc.text(priceStr, x + w - pad - priceW, metaBaseline);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isCompact ? 5.8 : 6.6);
    doc.setTextColor(51, 65, 85);
    const leftW = Math.max(4, w - pad * 2 - priceW - 1.2);
    doc.text(fitText(doc, metaLeft || v.profile, leftW), x + pad, metaBaseline);
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isCompact ? 5.8 : 6.6);
    doc.setTextColor(51, 65, 85);
    doc.text(fitText(doc, metaLeft || v.profile, w - pad * 2), x + pad, metaBaseline);
  }

  // DNS / login hint
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isCompact ? 5.4 : 6.0);
  doc.setTextColor(100, 116, 139);
  const dnsText = fitText(doc, v.dns_name || 'hotspot.local', w - pad * 2);
  doc.text(dnsText, x + w / 2, dnsBaseline, { align: 'center' });

  // Body area between header and footer
  const bodyY = y + headerH + 0.8;
  const bodyH = Math.max(6, footerY - bodyY - 0.8);

  const qrSize = showQr ? Math.min(bodyH, w * (isCompact ? 0.31 : 0.32)) : 0;
  const credX = x + pad;
  const credW = showQr ? Math.max(8, w - pad * 2 - qrSize - 1.5) : w - pad * 2;

  if (showQr && qrSize >= 6) {
    const qrX = x + w - pad - qrSize;
    const qrY = bodyY + (bodyH - qrSize) / 2;
    const loginUrl = `http://${v.dns_name}/login?username=${encodeURIComponent(v.username)}&password=${encodeURIComponent(v.password)}`;
    drawVectorQr(doc, loginUrl, qrX, qrY, qrSize);
  }

  if (isVc) {
    // Single Voucher Code mode
    const labelH = Math.min(3.0, bodyH * 0.25);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(isCompact ? 5.2 : 5.8);
    doc.setTextColor(100, 116, 139);
    doc.text('KODE VOUCHER', credX + credW / 2, bodyY + labelH * 0.78, { align: 'center' });

    const boxY = bodyY + labelH + 0.4;
    const boxH = Math.max(5.2, bodyH - labelH - 0.8);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(71, 85, 105);
    doc.setLineWidth(0.22);
    doc.setLineDashPattern([0.9, 0.7], 0);
    doc.roundedRect(credX, boxY, credW, boxH, 0.6, 0.6, 'FD');
    doc.setLineDashPattern([], 0);

    doc.setFont('courier', 'bold');
    const maxPt = isCompact ? 9.5 : 11.5;
    const chosenPt = fitFontSize(doc, v.username, credW - 1.6, maxPt, 6.2);
    doc.setFontSize(chosenPt);
    doc.setTextColor(15, 23, 42);
    const textCenterY = boxY + boxH / 2 + chosenPt * 0.12;
    doc.text(fitText(doc, v.username, credW - 1.2), credX + credW / 2, textCenterY, { align: 'center' });
  } else {
    // Username & Password mode
    const rowH = bodyH / 2;
    const rows = [
      { lbl: 'U:', val: v.username },
      { lbl: 'P:', val: v.password },
    ];
    rows.forEach((r, idx) => {
      const ry = bodyY + idx * rowH;
      const base = ry + rowH * 0.68;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(isCompact ? 6.0 : 6.8);
      doc.setTextColor(100, 116, 139);
      doc.text(r.lbl, credX + 0.4, base);

      const lblW = doc.getTextWidth(r.lbl) + 1.1;
      doc.setFont('courier', 'bold');
      const maxPt = isCompact ? 7.6 : 9.2;
      const chosenPt = fitFontSize(doc, r.val, credW - lblW - 0.6, maxPt, 5.8);
      doc.setFontSize(chosenPt);
      doc.setTextColor(15, 23, 42);
      doc.text(fitText(doc, r.val, credW - lblW - 0.5), credX + lblW, base);

      if (idx === 0) {
        doc.setDrawColor(226, 232, 240);
        doc.setLineWidth(0.15);
        doc.line(credX, ry + rowH, credX + credW, ry + rowH);
      }
    });
  }
}

function drawThermalStyleCard(
  doc: jsPDF,
  v: VoucherRenderData,
  x: number,
  y: number,
  w: number,
  h: number,
  showQr: boolean,
  logo: LoadedLogo | null,
) {
  const isVc = v.username === v.password;
  const pad = 1.8;

  // Dashed receipt card
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(51, 65, 85);
  doc.setLineWidth(0.24);
  doc.setLineDashPattern([1.2, 0.8], 0);
  doc.rect(x, y, w, h, 'FD');
  doc.setLineDashPattern([], 0);

  let curY = y + pad;
  const cx = x + w / 2;

  if (logo) {
    const logoH = 3.6;
    const logoW = Math.min(logoH * logo.aspectRatio, w * 0.4);
    try {
      doc.addImage(logo.dataUrl, logo.format, cx - logoW / 2, curY, logoW, logoH);
      curY += logoH + 1.0;
    } catch {
      // ignore
    }
  }

  doc.setFont('courier', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(15, 23, 42);
  doc.text(fitText(doc, v.hotspot_name || 'Hotspot', w - pad * 2), cx, curY + 2.4, { align: 'center' });
  curY += 3.6;

  // Dashed divider
  doc.setDrawColor(148, 163, 184);
  doc.setLineWidth(0.18);
  doc.setLineDashPattern([0.8, 0.8], 0);
  doc.line(x + pad, curY, x + w - pad, curY);
  doc.setLineDashPattern([], 0);
  curY += 2.6;

  if (isVc) {
    doc.setFont('courier', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(71, 85, 105);
    doc.text(`VOUCHER #${v.num}`, cx, curY, { align: 'center' });
    curY += 3.4;

    doc.setFont('courier', 'bold');
    const pt = fitFontSize(doc, v.username, w - pad * 2 - 1, 11.0, 6.8);
    doc.setFontSize(pt);
    doc.setTextColor(15, 23, 42);
    doc.text(fitText(doc, v.username, w - pad * 2), cx, curY, { align: 'center' });
    curY += 3.0;
  } else {
    doc.setFont('courier', 'bold');
    const uLine = `U: ${v.username}`;
    const pLine = `P: ${v.password}`;
    const pt = Math.min(
      fitFontSize(doc, uLine, w - pad * 2, 8.6, 6.0),
      fitFontSize(doc, pLine, w - pad * 2, 8.6, 6.0),
    );
    doc.setFontSize(pt);
    doc.setTextColor(15, 23, 42);
    doc.text(fitText(doc, uLine, w - pad * 2), cx, curY + 0.5, { align: 'center' });
    curY += 3.2;
    doc.text(fitText(doc, pLine, w - pad * 2), cx, curY + 0.5, { align: 'center' });
    curY += 3.0;
  }

  // Validity & price
  const meta = [v.validity, v.time_limit && v.time_limit !== '0' ? v.time_limit : '', v.data_limit]
    .filter(Boolean)
    .join(' ');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.2);
  doc.setTextColor(51, 65, 85);
  doc.text(fitText(doc, `${meta || v.profile}${v.price ? ` • ${v.price}` : ''}`, w - pad * 2), cx, curY + 0.5, {
    align: 'center',
  });
  curY += 2.2;

  const dnsReserve = 3.6;
  const availQrH = y + h - pad - dnsReserve - curY;
  if (showQr && availQrH >= 7.5) {
    const qrSize = Math.min(availQrH, w * 0.48, 17);
    const loginUrl = `http://${v.dns_name}/login?username=${encodeURIComponent(v.username)}&password=${encodeURIComponent(v.password)}`;
    drawVectorQr(doc, loginUrl, cx - qrSize / 2, curY + (availQrH - qrSize) / 2, qrSize);
  }

  doc.setFont('courier', 'normal');
  doc.setFontSize(5.8);
  doc.setTextColor(100, 116, 139);
  doc.text(fitText(doc, `http://${v.dns_name || 'hotspot.local'}`, w - pad * 2), cx, y + h - pad - 0.5, {
    align: 'center',
  });
}

function drawCutGuides(
  doc: jsPDF,
  margin: number,
  cols: number,
  rows: number,
  cardW: number,
  cardH: number,
  gap: number,
) {
  doc.setDrawColor(190, 198, 210);
  doc.setLineWidth(0.12);
  doc.setLineDashPattern([1.5, 1.5], 0);

  const gridRight = margin + cols * cardW + (cols - 1) * gap;
  const gridBottom = margin + rows * cardH + (rows - 1) * gap;

  // Vertical cut guides centered in horizontal gaps
  for (let c = 1; c < cols; c++) {
    const gx = margin + c * cardW + (c - 0.5) * gap;
    doc.line(gx, margin - 2, gx, gridBottom + 2);
  }
  // Horizontal cut guides centered in vertical gaps
  for (let r = 1; r < rows; r++) {
    const gy = margin + r * cardH + (r - 0.5) * gap;
    doc.line(margin - 2, gy, gridRight + 2, gy);
  }

  doc.setLineDashPattern([], 0);
}

export async function generateVoucherPdfA4(
  vouchers: VoucherRenderData[],
  options: VoucherPdfOptions,
): Promise<GeneratedVoucherPdf> {
  const orientation = options.orientation;
  const pageWidthMm = orientation === 'landscape' ? 297 : 210;
  const pageHeightMm = orientation === 'landscape' ? 210 : 297;
  const margin = Math.max(4, Math.min(20, options.marginMm ?? 8));
  const gap = Math.max(1.5, Math.min(10, options.gapMm ?? 3));
  const footerBandMm = 5;

  const cols = Math.max(1, Math.min(8, Math.round(options.cols)));
  const rows = Math.max(1, Math.min(14, Math.round(options.rows)));

  const usableW = pageWidthMm - margin * 2;
  const usableH = pageHeightMm - margin * 2 - footerBandMm;
  const cardWidthMm = (usableW - (cols - 1) * gap) / cols;
  const cardHeightMm = (usableH - (rows - 1) * gap) / rows;

  const perPage = cols * rows;
  const totalPages = Math.max(1, Math.ceil(vouchers.length / perPage));

  const firstLogoUrl = vouchers.find((v) => v.logo_url)?.logo_url;
  const logo = await loadLogoAsset(firstLogoUrl);

  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  doc.setProperties({
    title: `Voucher Hotspot A4 (${vouchers.length} voucher)`,
    creator: 'ManagISP / SabaLink',
  });

  for (let p = 0; p < totalPages; p++) {
    if (p > 0) {
      doc.addPage('a4', orientation);
    }

    const start = p * perPage;
    const pageItems = vouchers.slice(start, start + perPage);

    if (options.showCutGuides && pageItems.length > 1) {
      const usedRows = Math.ceil(pageItems.length / cols);
      drawCutGuides(doc, margin, cols, usedRows, cardWidthMm, cardHeightMm, gap);
    }

    pageItems.forEach((v, idxOnPage) => {
      const col = idxOnPage % cols;
      const row = Math.floor(idxOnPage / cols);
      const cx = margin + col * (cardWidthMm + gap);
      const cy = margin + row * (cardHeightMm + gap);

      if (options.preset === 'thermal') {
        drawThermalStyleCard(doc, v, cx, cy, cardWidthMm, cardHeightMm, options.showQr, logo);
      } else {
        const isCompact = options.preset === 'small' || cardHeightMm < 28 || cardWidthMm < 40;
        drawStandardOrCompactCard(
          doc,
          v,
          cx,
          cy,
          cardWidthMm,
          cardHeightMm,
          options.showQr,
          isCompact,
          logo,
        );
      }
    });

    // Subtle page footer strictly below the card grid
    const footerY = pageHeightMm - margin + 1.5;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    const leftLabel = [
      options.routerLabel || vouchers[0]?.hotspot_name || 'Hotspot',
      options.batchLabel ? `Batch: ${options.batchLabel}` : '',
      `Total: ${vouchers.length} voucher`,
    ]
      .filter(Boolean)
      .join('  •  ');
    doc.text(fitText(doc, leftLabel, usableW * 0.72), margin, footerY);
    doc.text(
      `Halaman ${p + 1} / ${totalPages}  (A4 ${cols}×${rows})`,
      pageWidthMm - margin,
      footerY,
      { align: 'right' },
    );
  }

  const blob = doc.output('blob');
  const safeBatch = (options.batchLabel || options.routerLabel || 'voucher')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const filename = `voucher-a4-${safeBatch || 'batch'}-${vouchers.length}pcs.pdf`;

  return {
    blob,
    filename,
    totalVouchers: vouchers.length,
    totalPages,
    perPage,
    cols,
    rows,
    pageWidthMm,
    pageHeightMm,
    cardWidthMm,
    cardHeightMm,
  };
}
