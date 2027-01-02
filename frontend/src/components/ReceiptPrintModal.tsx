import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Printer,
  Settings,
  X,
} from 'lucide-react';
import { api, formatCurrency } from '../lib/api';
import {
  buildReceiptText,
  connectionTypeLabel,
  isTcpConnectionType,
  loadPrinterConfig,
  PrinterConfig,
  PrinterEntityDto,
  printerEntityToConfig,
  printerModeLabel,
  PrinterPrintResult,
  printReceipt,
  printReceiptViaBrowser,
  ReceiptData,
  receiptDataToEscPosPayload,
} from '../lib/printer';
import { PrinterConfigModal } from './PrinterConfigModal';

interface Props {
  receipt: ReceiptData | null;
  onClose: () => void;
  onConfigChanged?: (cfg: PrinterConfig) => void;
}

export const ReceiptPrintModal: React.FC<Props> = ({
  receipt,
  onClose,
  onConfigChanged,
}) => {
  const [cfg, setCfg] = useState<PrinterConfig>(() => loadPrinterConfig());
  const [dbPrinters, setDbPrinters] = useState<PrinterEntityDto[]>([]);
  const [selectedPrinterId, setSelectedPrinterId] = useState<string>('');
  const [showConfig, setShowConfig] = useState(false);
  const [printing, setPrinting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [printErr, setPrintErr] = useState<string | null>(null);
  const [printOk, setPrintOk] = useState<string | null>(null);

  useEffect(() => {
    if (receipt) {
      setCfg(loadPrinterConfig());
      setPrintErr(null);
      setPrintOk(null);
      setCopied(false);
      api<PrinterEntityDto[]>('/api/printers')
        .then((list) => {
          const active = list.filter((p) => p.is_active);
          setDbPrinters(active);
          const def = active.find((p) => p.is_default) || active[0];
          if (def) {
            setSelectedPrinterId(String(def.id));
            setCfg(printerEntityToConfig(def));
          } else {
            setSelectedPrinterId('');
          }
        })
        .catch(() => {
          setDbPrinters([]);
          setSelectedPrinterId('');
        });
    }
  }, [receipt]);

  useEffect(() => {
    if (!receipt || showConfig) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [receipt, showConfig, onClose]);

  if (!receipt) return null;

  const isThermal = cfg.paperSize === '58mm' || cfg.paperSize === '80mm';
  const cur = receipt.currency || 'Rp';
  const title = (cfg.headerTitle.trim() || receipt.businessName || 'SabaLink').toUpperCase();
  const previewMaxWidth =
    cfg.paperSize === '58mm'
      ? 'max-w-[270px]'
      : cfg.paperSize === '80mm'
      ? 'max-w-[340px]'
      : 'max-w-md';

  const selectedDbPrinter =
    selectedPrinterId ? dbPrinters.find((p) => String(p.id) === selectedPrinterId) || null : null;
  const isSelectedTcp = Boolean(
    selectedDbPrinter && isTcpConnectionType(selectedDbPrinter.connection_type),
  );

  const handlePrint = async (forceBrowser = false) => {
    setPrinting(true);
    setPrintErr(null);
    setPrintOk(null);
    try {
      if (forceBrowser) {
        await printReceiptViaBrowser(receipt, cfg);
        setPrintOk('Dialog cetak browser dibuka.');
      } else if (selectedDbPrinter && isTcpConnectionType(selectedDbPrinter.connection_type)) {
        const res = await api<PrinterPrintResult>(
          `/api/printers/${selectedDbPrinter.id}/print-receipt`,
          {
            method: 'POST',
            body: JSON.stringify({ receipt: receiptDataToEscPosPayload(receipt) }),
          },
        );
        setPrintOk(
          `Struk terkirim ke ${selectedDbPrinter.name} (${res.bytes_sent} bytes${
            res.latency_ms != null ? `, ${res.latency_ms}ms` : ''
          }).`,
        );
      } else {
        await printReceipt(receipt, cfg);
        setPrintOk(
          cfg.mode === 'browser'
            ? 'Dialog cetak browser dibuka.'
            : `Struk terkirim ke ${selectedDbPrinter?.name || cfg.pairedDevice?.name || printerModeLabel(cfg.mode)}.`,
        );
      }
    } catch (err: unknown) {
      setPrintErr(err instanceof Error ? err.message : 'Gagal mencetak struk.');
    } finally {
      setPrinting(false);
    }
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(buildReceiptText(receipt, cfg));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setPrintErr('Tidak dapat menyalin teks ke clipboard.');
    }
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 overflow-y-auto no-print"
        onClick={onClose}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="bg-slate-900 border border-slate-700 rounded-xs w-full max-w-lg shadow-2xl overflow-hidden text-sm my-auto"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800">
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Printer className="w-4 h-4 text-sky-400" /> Struk Pembayaran
              </h2>
              <p className="text-[11px] text-slate-400 mt-0.5 font-mono">
                {cfg.paperSize.toUpperCase()} •{' '}
                {selectedDbPrinter
                  ? `${selectedDbPrinter.name} (${connectionTypeLabel(selectedDbPrinter.connection_type)})`
                  : `${printerModeLabel(cfg.mode)}${cfg.pairedDevice ? ` (${cfg.pairedDevice.name})` : ''}`}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-xs text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Pemilih Printer Terpusat (jika ada printer DB) */}
          {dbPrinters.length > 0 && (
            <div className="px-5 pt-3 flex items-center gap-2 text-xs">
              <span className="text-slate-400 shrink-0">Printer Tujuan:</span>
              <select
                value={selectedPrinterId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedPrinterId(val);
                  const found = dbPrinters.find((p) => String(p.id) === val);
                  if (found) {
                    setCfg(printerEntityToConfig(found));
                  } else {
                    setCfg(loadPrinterConfig());
                  }
                }}
                className="flex-1 px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-slate-100"
              >
                {dbPrinters.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {connectionTypeLabel(p.connection_type)} ({p.paper_size.toUpperCase()})
                    {p.is_default ? ' ★ Default' : ''}
                  </option>
                ))}
                <option value="">Profil Lokal Browser (localStorage)</option>
              </select>
            </div>
          )}

          {/* Alerts */}
          {(printOk || printErr) && (
            <div className="px-5 pt-3">
              {printOk && (
                <div className="p-2 rounded-xs bg-emerald-950/70 border border-emerald-800 text-emerald-200 text-xs flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 shrink-0" /> {printOk}
                </div>
              )}
              {printErr && (
                <div className="p-2 rounded-xs bg-rose-950/70 border border-rose-800 text-rose-200 text-xs flex items-start justify-between gap-2">
                  <div className="flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{printErr}</span>
                  </div>
                  {(cfg.mode !== 'browser' || isSelectedTcp) && (
                    <button
                      type="button"
                      onClick={() => handlePrint(true)}
                      className="px-2 py-0.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-white shrink-0 cursor-pointer"
                    >
                      Cetak Browser
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Live Receipt Preview */}
          <div className="p-5 bg-slate-950/70 max-h-[60vh] overflow-y-auto">
            <div
              className={`${previewMaxWidth} mx-auto bg-white text-black rounded-xs shadow-lg p-4 ${
                isThermal ? 'font-mono text-[11px]' : 'font-sans text-xs'
              } leading-snug space-y-1.5`}
            >
              <div className="text-center space-y-0.5">
                <div className="font-extrabold text-sm tracking-wide">{title}</div>
                {cfg.headerAddress.trim() && (
                  <div className="text-[10px] text-slate-700">{cfg.headerAddress.trim()}</div>
                )}
                {cfg.headerPhone.trim() && (
                  <div className="text-[10px] text-slate-700">WA/Telp: {cfg.headerPhone.trim()}</div>
                )}
                <div className="font-bold pt-1 text-[11px]">
                  {receipt.isTest ? '*** TEST PRINT ***' : 'BUKTI PEMBAYARAN'}
                </div>
                {cfg.copies > 1 && (
                  <div className="text-[10px] text-slate-600">({cfg.copies} salinan)</div>
                )}
              </div>

              <div className="border-t-2 border-black my-1.5" />

              <div className="flex justify-between gap-2">
                <span className="text-slate-700">No. Struk</span>
                <span className="font-bold text-right">{receipt.receiptNumber}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-700">Tanggal</span>
                <span className="text-right">{new Date(receipt.paidAt).toLocaleString('id-ID')}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-700">Pelanggan</span>
                <span className="font-bold text-right">{receipt.customerLabel}</span>
              </div>
              {receipt.customerUsername && receipt.customerUsername !== receipt.customerLabel && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-700">Username</span>
                  <span className="text-right break-all">{receipt.customerUsername}</span>
                </div>
              )}
              {receipt.packageName && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-700">Paket</span>
                  <span className="text-right">{receipt.packageName}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-slate-700">Metode</span>
                <span className="uppercase text-right">{receipt.paymentMethod}</span>
              </div>
              {cfg.showCashier && receipt.cashierName && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-700">Kasir</span>
                  <span className="text-right">{receipt.cashierName}</span>
                </div>
              )}
              {cfg.showJournalRef && receipt.journalEntryNumber && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-700">Ref Jurnal</span>
                  <span className="text-right">{receipt.journalEntryNumber}</span>
                </div>
              )}

              <div className="border-t border-dashed border-black my-1.5" />

              {cfg.showDiscountBreakdown && (receipt.discountAmount || 0) > 0 && (
                <>
                  <div className="flex justify-between gap-2">
                    <span>Subtotal</span>
                    <span>
                      {formatCurrency(
                        receipt.grossAmount || receipt.amountPaid + (receipt.discountAmount || 0),
                        cur,
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>Diskon</span>
                    <span>-{formatCurrency(receipt.discountAmount || 0, cur)}</span>
                  </div>
                </>
              )}
              {cfg.showCreditBalance && (receipt.creditUsed || 0) > 0 && (
                <div className="flex justify-between gap-2">
                  <span>Pakai Saldo</span>
                  <span>{formatCurrency(receipt.creditUsed || 0, cur)}</span>
                </div>
              )}
              {cfg.showCreditBalance && (receipt.creditAdded || 0) > 0 && (
                <div className="flex justify-between gap-2">
                  <span>Masuk Saldo</span>
                  <span>+{formatCurrency(receipt.creditAdded || 0, cur)}</span>
                </div>
              )}

              <div className="flex justify-between gap-2 font-extrabold text-sm pt-1">
                <span>TOTAL BAYAR</span>
                <span>{formatCurrency(receipt.amountPaid, cur)}</span>
              </div>

              {cfg.showCreditBalance && receipt.newCreditBalance !== undefined && (
                <div className="flex justify-between gap-2">
                  <span>Saldo Akhir</span>
                  <span>{formatCurrency(receipt.newCreditBalance, cur)}</span>
                </div>
              )}

              {receipt.unisolated && (
                <div className="border border-black text-center font-bold py-0.5 text-[10px] mt-1">
                  Status: Isolir dibuka otomatis
                </div>
              )}

              {cfg.showNotes && receipt.notes?.trim() && (
                <>
                  <div className="border-t border-dashed border-black my-1.5" />
                  <div className="text-[10px] break-words">Catatan: {receipt.notes.trim()}</div>
                </>
              )}

              <div className="border-t-2 border-black my-1.5" />
              {cfg.footerMessage.trim() && (
                <div className="text-center text-[10px] whitespace-pre-line">
                  {cfg.footerMessage.trim()}
                </div>
              )}
            </div>
          </div>

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-t border-slate-800 bg-slate-900">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowConfig(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" /> Atur Printer
              </button>
              <button
                type="button"
                onClick={handleCopyText}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Disalin!' : 'Salin Teks'}
              </button>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={printing}
                onClick={() => handlePrint(false)}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                {printing ? 'Mencetak...' : 'Cetak Struk'}
              </button>
            </div>
          </div>
        </div>
      </div>

      <PrinterConfigModal
        open={showConfig}
        onClose={() => setShowConfig(false)}
        businessName={receipt.businessName}
        onSaved={(next) => {
          setCfg(next);
          onConfigChanged?.(next);
        }}
      />
    </>
  );
};
