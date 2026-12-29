import React, { useEffect, useRef, useState } from 'react';
import {
  Download,
  ExternalLink,
  FileText,
  Loader2,
  Printer,
  Scissors,
  X,
} from 'lucide-react';
import type { VoucherRenderData } from './VoucherRenderer';
import {
  GeneratedVoucherPdf,
  generateVoucherPdfA4,
  getPresetGrid,
  mapTemplateSlugToPreset,
  PdfOrientation,
  VOUCHER_PDF_PRESETS,
  VoucherPdfPreset,
} from '../lib/voucherPdf';

interface VoucherPdfPreviewModalProps {
  open: boolean;
  onClose: () => void;
  vouchers: VoucherRenderData[];
  initialTemplateSlug?: string;
  initialShowQr?: boolean;
  batchLabel?: string;
  routerLabel?: string;
}

export const VoucherPdfPreviewModal: React.FC<VoucherPdfPreviewModalProps> = ({
  open,
  onClose,
  vouchers,
  initialTemplateSlug = 'default',
  initialShowQr = true,
  batchLabel,
  routerLabel,
}) => {
  const initialPreset = mapTemplateSlugToPreset(initialTemplateSlug);
  const initialGrid = getPresetGrid(initialPreset, 'portrait');

  const [preset, setPreset] = useState<VoucherPdfPreset>(initialPreset);
  const [orientation, setOrientation] = useState<PdfOrientation>('portrait');
  const [cols, setCols] = useState<number>(initialGrid.cols);
  const [rows, setRows] = useState<number>(initialGrid.rows);
  const [showQr, setShowQr] = useState<boolean>(initialShowQr);
  const [showCutGuides, setShowCutGuides] = useState<boolean>(true);

  const [generating, setGenerating] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfMeta, setPdfMeta] = useState<GeneratedVoucherPdf | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const activeUrlRef = useRef<string | null>(null);

  // Sync preset when modal opens with a new initialTemplateSlug
  useEffect(() => {
    if (!open) return;
    const p = mapTemplateSlugToPreset(initialTemplateSlug);
    const g = getPresetGrid(p, 'portrait');
    setPreset(p);
    setOrientation('portrait');
    setCols(g.cols);
    setRows(g.rows);
    setShowQr(initialShowQr);
  }, [open, initialTemplateSlug, initialShowQr]);

  // Revoke object URL on unmount
  useEffect(() => {
    return () => {
      if (activeUrlRef.current) {
        URL.revokeObjectURL(activeUrlRef.current);
        activeUrlRef.current = null;
      }
    };
  }, []);

  // Generate A4 multi-page PDF whenever open or layout options change
  useEffect(() => {
    if (!open || vouchers.length === 0) return;

    let cancelled = false;
    setGenerating(true);
    setErrMsg(null);

    const timer = window.setTimeout(async () => {
      try {
        const result = await generateVoucherPdfA4(vouchers, {
          preset,
          orientation,
          cols,
          rows,
          showQr,
          showCutGuides,
          batchLabel,
          routerLabel,
        });
        if (cancelled) return;

        const nextUrl = URL.createObjectURL(result.blob);
        if (activeUrlRef.current) {
          URL.revokeObjectURL(activeUrlRef.current);
        }
        activeUrlRef.current = nextUrl;
        setPdfUrl(nextUrl);
        setPdfMeta(result);
      } catch (err: unknown) {
        if (!cancelled) {
          setErrMsg(err instanceof Error ? err.message : 'Gagal membuat PDF voucher');
        }
      } finally {
        if (!cancelled) setGenerating(false);
      }
    }, 60);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, vouchers, preset, orientation, cols, rows, showQr, showCutGuides, batchLabel, routerLabel]);

  if (!open) return null;

  const handlePresetChange = (nextPreset: VoucherPdfPreset) => {
    setPreset(nextPreset);
    const g = getPresetGrid(nextPreset, orientation);
    setCols(g.cols);
    setRows(g.rows);
  };

  const handleOrientationChange = (nextOri: PdfOrientation) => {
    setOrientation(nextOri);
    const g = getPresetGrid(preset, nextOri);
    setCols(g.cols);
    setRows(g.rows);
  };

  const handleDownload = () => {
    if (!pdfUrl || !pdfMeta) return;
    const a = document.createElement('a');
    a.href = pdfUrl;
    a.download = pdfMeta.filename;
    a.click();
  };

  const handlePrintPdf = () => {
    if (!pdfUrl) return;
    try {
      const win = iframeRef.current?.contentWindow;
      if (win) {
        win.focus();
        win.print();
        return;
      }
    } catch {
      // Fallback below
    }
    window.open(pdfUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/95 flex flex-col">
      {/* Top Toolbar */}
      <div className="bg-slate-900 border-b border-slate-800 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-sky-400" />
            <div>
              <div className="text-sm font-bold text-white">Preview PDF Voucher (A4 Multi-Halaman)</div>
              <div className="text-[11px] text-slate-400">
                {pdfMeta
                  ? `A4 ${orientation === 'portrait' ? 'Portrait' : 'Landscape'} • ${pdfMeta.totalVouchers} voucher • ${pdfMeta.totalPages} halaman (${pdfMeta.perPage}/hal • ${pdfMeta.cardWidthMm.toFixed(1)}×${pdfMeta.cardHeightMm.toFixed(1)} mm) • Anti Terpotong`
                  : `${vouchers.length} voucher disiapkan...`}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={preset}
              onChange={(e) => handlePresetChange(e.target.value as VoucherPdfPreset)}
              className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-slate-200"
            >
              {VOUCHER_PDF_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>

            <select
              value={orientation}
              onChange={(e) => handleOrientationChange(e.target.value as PdfOrientation)}
              className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-slate-200"
            >
              <option value="portrait">A4 Portrait</option>
              <option value="landscape">A4 Landscape</option>
            </select>

            <div className="flex items-center gap-1 bg-slate-950 border border-slate-700 rounded-xs px-2 py-1">
              <span className="text-slate-400">Grid:</span>
              <input
                type="number"
                min={1}
                max={8}
                value={cols}
                onChange={(e) => setCols(Math.max(1, Math.min(8, Number(e.target.value) || 1)))}
                title="Jumlah Kolom per Halaman A4"
                className="w-10 bg-slate-900 border border-slate-700 rounded-xs px-1 py-0.5 text-center text-white"
              />
              <span className="text-slate-500">×</span>
              <input
                type="number"
                min={1}
                max={14}
                value={rows}
                onChange={(e) => setRows(Math.max(1, Math.min(14, Number(e.target.value) || 1)))}
                title="Jumlah Baris per Halaman A4"
                className="w-10 bg-slate-900 border border-slate-700 rounded-xs px-1 py-0.5 text-center text-white"
              />
            </div>

            <label className="flex items-center gap-1.5 px-2 py-1.5 rounded-xs bg-slate-950 border border-slate-800 cursor-pointer text-slate-200">
              <input
                type="checkbox"
                checked={showQr}
                onChange={(e) => setShowQr(e.target.checked)}
                className="accent-sky-500"
              />
              QR Code
            </label>

            <label className="flex items-center gap-1.5 px-2 py-1.5 rounded-xs bg-slate-950 border border-slate-800 cursor-pointer text-slate-200">
              <input
                type="checkbox"
                checked={showCutGuides}
                onChange={(e) => setShowCutGuides(e.target.checked)}
                className="accent-sky-500"
              />
              <Scissors className="w-3 h-3 text-slate-400" />
              Garis Potong
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={handlePrintPdf}
            disabled={!pdfUrl || generating}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> Cetak PDF
          </button>
          <button
            type="button"
            onClick={handleDownload}
            disabled={!pdfUrl || generating}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Download PDF
          </button>
          {pdfUrl && (
            <a
              href={pdfUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-200"
              title="Buka PDF di Tab Baru"
            >
              <ExternalLink className="w-3.5 h-3.5" /> Tab Baru
            </a>
          )}
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xs bg-slate-800 hover:bg-rose-900/70 text-slate-200 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" /> Tutup
          </button>
        </div>
      </div>

      {/* Direct PDF Viewer Body */}
      <div className="flex-1 relative bg-slate-900/60 overflow-hidden flex flex-col">
        {errMsg && (
          <div className="m-4 p-3 rounded-xs bg-rose-950/70 border border-rose-800 text-rose-200 text-xs">
            {errMsg}
          </div>
        )}

        {generating && (
          <div className="absolute inset-0 z-10 bg-slate-950/70 flex items-center justify-center gap-2 text-sm text-sky-300">
            <Loader2 className="w-5 h-5 animate-spin" />
            Membuat preview PDF A4 ({vouchers.length} voucher)...
          </div>
        )}

        {pdfUrl ? (
          <iframe
            ref={iframeRef}
            src={`${pdfUrl}#toolbar=1&navpanes=0&view=FitH`}
            title="Preview PDF Voucher A4"
            className="w-full h-full border-0 bg-slate-800"
          />
        ) : (
          !generating && (
            <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
              Tidak ada voucher untuk dicetak.
            </div>
          )
        )}
      </div>
    </div>
  );
};
