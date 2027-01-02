import React, { useEffect, useMemo, useState } from 'react';
import {
  Bluetooth,
  CheckCircle2,
  Plug,
  Printer,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Usb,
  AlertTriangle,
} from 'lucide-react';
import {
  buildTestReceipt,
  DEFAULT_PRINTER_CONFIG,
  getPrinterCapabilities,
  listAuthorizedPrinters,
  loadPrinterConfig,
  pairWebBluetoothPrinter,
  pairWebSerialPrinter,
  pairWebUsbPrinter,
  PairedDeviceMeta,
  PaperSize,
  PrinterConfig,
  PrinterMode,
  printerModeLabel,
  printReceipt,
  printReceiptViaBrowser,
  ReceiptFontSize,
  savePrinterConfig,
} from '../lib/printer';
import { Modal } from './Modal';

interface PanelProps {
  businessName?: string;
  onSaved?: (cfg: PrinterConfig) => void;
  onMessage?: (msg: string) => void;
  onError?: (msg: string) => void;
  compact?: boolean;
}

export const PrinterConfigPanel: React.FC<PanelProps> = ({
  businessName = 'SabaLink',
  onSaved,
  onMessage,
  onError,
  compact = false,
}) => {
  const [cfg, setCfg] = useState<PrinterConfig>(() => loadPrinterConfig());
  const [authorized, setAuthorized] = useState<PairedDeviceMeta[]>([]);
  const [pairing, setPairing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [statusErr, setStatusErr] = useState<string | null>(null);

  const caps = useMemo(() => getPrinterCapabilities(), []);

  const refreshAuthorized = async (mode: PrinterMode) => {
    try {
      const list = await listAuthorizedPrinters(mode);
      setAuthorized(list);
    } catch {
      setAuthorized([]);
    }
  };

  useEffect(() => {
    refreshAuthorized(cfg.mode);
  }, [cfg.mode]);

  const showOk = (m: string) => {
    setStatusErr(null);
    setStatusMsg(m);
    onMessage?.(m);
  };

  const showErr = (m: string) => {
    setStatusMsg(null);
    setStatusErr(m);
    onError?.(m);
  };

  const handlePair = async () => {
    setPairing(true);
    setStatusErr(null);
    setStatusMsg(null);
    try {
      let device: PairedDeviceMeta;
      if (cfg.mode === 'webserial') {
        device = await pairWebSerialPrinter();
      } else if (cfg.mode === 'webusb') {
        device = await pairWebUsbPrinter();
      } else if (cfg.mode === 'webbluetooth') {
        device = await pairWebBluetoothPrinter();
      } else {
        showOk('Mode Browser Print menggunakan printer default OS/browser saat dialog cetak muncul.');
        return;
      }
      const next = { ...cfg, pairedDevice: device };
      setCfg(next);
      savePrinterConfig(next);
      await refreshAuthorized(cfg.mode);
      showOk(`Printer dikenali & disimpan: ${device.name}`);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Gagal menghubungkan printer.';
      if (!/cancel|abort|no port|no device/i.test(message)) {
        showErr(message);
      } else {
        setStatusErr('Pemilihan printer dibatalkan.');
      }
    } finally {
      setPairing(false);
    }
  };

  const handleSave = () => {
    savePrinterConfig(cfg);
    onSaved?.(cfg);
    showOk('Konfigurasi printer & struk berhasil disimpan di browser ini.');
  };

  const handleTestPrint = async () => {
    setTesting(true);
    setStatusErr(null);
    setStatusMsg(null);
    try {
      const testReceipt = buildTestReceipt(cfg.headerTitle.trim() || businessName);
      savePrinterConfig(cfg);
      await printReceipt(testReceipt, cfg);
      showOk(`Test print dikirim via ${printerModeLabel(cfg.mode)}.`);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal melakukan test print.';
      showErr(msg);
    } finally {
      setTesting(false);
    }
  };

  const handleReset = () => {
    const next = { ...DEFAULT_PRINTER_CONFIG };
    setCfg(next);
    savePrinterConfig(next);
    onSaved?.(next);
    showOk('Konfigurasi printer dikembalikan ke default.');
  };

  const modeUnsupported =
    (cfg.mode === 'webserial' && !caps.webSerial) ||
    (cfg.mode === 'webusb' && !caps.webUsb) ||
    (cfg.mode === 'webbluetooth' && !caps.webBluetooth);

  return (
    <div className={compact ? 'space-y-4 text-xs' : 'bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4 text-xs'}>
      {!compact && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              <Printer className="w-4 h-4 text-sky-400" /> Konfigurasi Printer Browser &amp; Struk Pembayaran
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Pengaturan tersimpan per browser/komputer kasir. Mendukung dialog cetak OS, serta koneksi langsung thermal ESC/POS (Web Serial, WebUSB, Web Bluetooth).
            </p>
          </div>
          <span className="px-2 py-0.5 rounded-xs bg-sky-950 border border-sky-800 text-sky-300 font-mono text-[10px]">
            {cfg.paperSize.toUpperCase()} • {printerModeLabel(cfg.mode)}
          </span>
        </div>
      )}

      {statusMsg && (
        <div className="p-2.5 rounded-xs bg-emerald-950/60 border border-emerald-800 text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}
      {statusErr && (
        <div className="p-2.5 rounded-xs bg-rose-950/60 border border-rose-800 text-rose-200 flex items-start justify-between gap-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{statusErr}</span>
          </div>
          {cfg.mode !== 'browser' && (
            <button
              type="button"
              onClick={() => printReceiptViaBrowser(buildTestReceipt(cfg.headerTitle || businessName), cfg)}
              className="px-2 py-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-100 shrink-0 cursor-pointer"
            >
              Cetak via Browser
            </button>
          )}
        </div>
      )}

      {/* Mode Koneksi Printer */}
      <div className="space-y-2">
        <label className="block text-slate-300 font-semibold">Mode Koneksi Printer</label>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {(
            [
              { id: 'browser', label: 'Browser Print (OS)', sub: 'Semua printer USB/LAN/WiFi/PDF', icon: Printer, supported: true },
              { id: 'webserial', label: 'Web Serial', sub: 'USB-Serial / COM / BT SPP', icon: Plug, supported: caps.webSerial },
              { id: 'webusb', label: 'WebUSB', sub: 'Thermal USB (ESC/POS)', icon: Usb, supported: caps.webUsb },
              { id: 'webbluetooth', label: 'Web Bluetooth', sub: 'Thermal BLE (Mobile/PC)', icon: Bluetooth, supported: caps.webBluetooth },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = cfg.mode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setCfg({ ...cfg, mode: item.id as PrinterMode })}
                className={`p-2.5 rounded-xs border text-left transition-colors cursor-pointer ${
                  active
                    ? 'bg-sky-950/70 border-sky-500 text-white'
                    : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold flex items-center gap-1.5">
                    <Icon className={`w-3.5 h-3.5 ${active ? 'text-sky-400' : 'text-slate-400'}`} />
                    {item.label}
                  </span>
                  {!item.supported && (
                    <span className="text-[9px] px-1 rounded-xs bg-amber-950 text-amber-300 border border-amber-800">
                      N/A
                    </span>
                  )}
                </div>
                <div className="text-[10px] text-slate-400 mt-1">{item.sub}</div>
              </button>
            );
          })}
        </div>

        {cfg.mode !== 'browser' && (
          <div className="rounded-xs bg-slate-950 border border-slate-800 p-3 space-y-2.5">
            {modeUnsupported && (
              <div className="text-amber-300 text-[11px] flex items-start gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>
                  Browser ini belum mendukung {printerModeLabel(cfg.mode)}
                  {!caps.isSecureContext ? ' (pastikan akses via HTTPS atau localhost)' : ''}. Gunakan Chrome/Edge/Opera atau pilih mode <strong>Browser Print (OS)</strong>.
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[11px] text-slate-400">Printer Terdeteksi / Tersimpan</div>
                <div className="font-mono font-semibold text-white">
                  {cfg.pairedDevice ? cfg.pairedDevice.name : authorized[0]?.name || 'Belum ada printer dipasangkan'}
                </div>
                {authorized.length > 0 && (
                  <div className="text-[10px] text-emerald-400">
                    {authorized.length} perangkat diizinkan browser
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={pairing || modeUnsupported}
                  onClick={handlePair}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white font-semibold cursor-pointer"
                >
                  <Plug className="w-3.5 h-3.5" /> {pairing ? 'Memilih...' : 'Pilih / Kenali Printer'}
                </button>
                <button
                  type="button"
                  onClick={() => refreshAuthorized(cfg.mode)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                  title="Cek ulang printer tersimpan"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Cek
                </button>
                {cfg.pairedDevice && (
                  <button
                    type="button"
                    onClick={() => {
                      const next = { ...cfg, pairedDevice: null };
                      setCfg(next);
                      savePrinterConfig(next);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xs bg-rose-950/70 hover:bg-rose-900/70 text-rose-300 border border-rose-800/60 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Lupakan
                  </button>
                )}
              </div>
            </div>

            {cfg.mode === 'webserial' && (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-800">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Baud Rate</label>
                  <select
                    value={cfg.baudRate}
                    onChange={(e) => setCfg({ ...cfg, baudRate: Number(e.target.value) })}
                    className="w-full px-2 py-1 rounded-xs bg-slate-900 border border-slate-700 font-mono"
                  >
                    {[9600, 19200, 38400, 57600, 115200].map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Feed Baris Akhir</label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={cfg.feedLines}
                    onChange={(e) => setCfg({ ...cfg, feedLines: Number(e.target.value) || 0 })}
                    className="w-full px-2 py-1 rounded-xs bg-slate-900 border border-slate-700 font-mono"
                  />
                </div>
                <label className="flex items-center gap-2 pt-4 cursor-pointer text-slate-200">
                  <input
                    type="checkbox"
                    checked={cfg.autoCut}
                    onChange={(e) => setCfg({ ...cfg, autoCut: e.target.checked })}
                  />
                  Auto Cut (ESC/POS)
                </label>
              </div>
            )}

            {(cfg.mode === 'webusb' || cfg.mode === 'webbluetooth') && (
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-800">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-1">Feed Baris Akhir</label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={cfg.feedLines}
                    onChange={(e) => setCfg({ ...cfg, feedLines: Number(e.target.value) || 0 })}
                    className="w-full px-2 py-1 rounded-xs bg-slate-900 border border-slate-700 font-mono"
                  />
                </div>
                <label className="flex items-center gap-2 pt-4 cursor-pointer text-slate-200">
                  <input
                    type="checkbox"
                    checked={cfg.autoCut}
                    onChange={(e) => setCfg({ ...cfg, autoCut: e.target.checked })}
                  />
                  Auto Cut (ESC/POS)
                </label>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Format Kertas & Tampilan */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div>
          <label className="block text-slate-400 mb-1">Ukuran Kertas</label>
          <select
            value={cfg.paperSize}
            onChange={(e) => setCfg({ ...cfg, paperSize: e.target.value as PaperSize })}
            className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
          >
            <option value="58mm">Thermal 58mm</option>
            <option value="80mm">Thermal 80mm</option>
            <option value="a5">A5 / Setengah A4</option>
            <option value="a4">A4 Standar</option>
          </select>
        </div>
        <div>
          <label className="block text-slate-400 mb-1">Ukuran Font</label>
          <select
            value={cfg.fontSize}
            onChange={(e) => setCfg({ ...cfg, fontSize: e.target.value as ReceiptFontSize })}
            className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
          >
            <option value="small">Kecil</option>
            <option value="normal">Normal</option>
            <option value="large">Besar</option>
          </select>
        </div>
        <div>
          <label className="block text-slate-400 mb-1">Margin (mm)</label>
          <input
            type="number"
            min={0}
            max={20}
            value={cfg.marginMm}
            onChange={(e) => setCfg({ ...cfg, marginMm: Number(e.target.value) || 0 })}
            className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700 font-mono"
          />
        </div>
        <div>
          <label className="block text-slate-400 mb-1">Jumlah Salinan</label>
          <input
            type="number"
            min={1}
            max={5}
            value={cfg.copies}
            onChange={(e) => setCfg({ ...cfg, copies: Math.min(5, Math.max(1, Number(e.target.value) || 1)) })}
            className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700 font-mono"
          />
        </div>
      </div>

      {/* Perilaku Saat Pembayaran & Konten */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-xs bg-slate-950 border border-slate-800">
        <label className="flex items-center gap-2 cursor-pointer text-slate-200">
          <input
            type="checkbox"
            checked={cfg.autoOpenAfterPayment}
            onChange={(e) => setCfg({ ...cfg, autoOpenAfterPayment: e.target.checked })}
          />
          Buka struk otomatis setelah bayar
        </label>
        <label className="flex items-center gap-2 cursor-pointer text-slate-200">
          <input
            type="checkbox"
            checked={cfg.autoPrintAfterPayment}
            onChange={(e) => setCfg({ ...cfg, autoPrintAfterPayment: e.target.checked })}
          />
          Langsung cetak otomatis setelah bayar
        </label>
        <label className="flex items-center gap-2 cursor-pointer text-slate-300">
          <input
            type="checkbox"
            checked={cfg.showCashier}
            onChange={(e) => setCfg({ ...cfg, showCashier: e.target.checked })}
          />
          Tampilkan nama kasir / operator
        </label>
        <label className="flex items-center gap-2 cursor-pointer text-slate-300">
          <input
            type="checkbox"
            checked={cfg.showDiscountBreakdown}
            onChange={(e) => setCfg({ ...cfg, showDiscountBreakdown: e.target.checked })}
          />
          Tampilkan rincian diskon
        </label>
        <label className="flex items-center gap-2 cursor-pointer text-slate-300">
          <input
            type="checkbox"
            checked={cfg.showCreditBalance}
            onChange={(e) => setCfg({ ...cfg, showCreditBalance: e.target.checked })}
          />
          Tampilkan pemakaian / sisa saldo
        </label>
        <label className="flex items-center gap-2 cursor-pointer text-slate-300">
          <input
            type="checkbox"
            checked={cfg.showJournalRef}
            onChange={(e) => setCfg({ ...cfg, showJournalRef: e.target.checked })}
          />
          Tampilkan nomor referensi jurnal
        </label>
        <label className="flex items-center gap-2 cursor-pointer text-slate-300">
          <input
            type="checkbox"
            checked={cfg.showNotes}
            onChange={(e) => setCfg({ ...cfg, showNotes: e.target.checked })}
          />
          Tampilkan catatan pembayaran
        </label>
      </div>

      {/* Identitas Header & Footer Struk */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-slate-400 mb-1">Judul Usaha di Struk (opsional)</label>
          <input
            value={cfg.headerTitle}
            onChange={(e) => setCfg({ ...cfg, headerTitle: e.target.value })}
            placeholder={businessName}
            className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
          />
        </div>
        <div>
          <label className="block text-slate-400 mb-1">No. HP / WhatsApp CS (opsional)</label>
          <input
            value={cfg.headerPhone}
            onChange={(e) => setCfg({ ...cfg, headerPhone: e.target.value })}
            placeholder="0812-xxxx-xxxx"
            className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-slate-400 mb-1">Alamat Kantor / POP (opsional)</label>
          <input
            value={cfg.headerAddress}
            onChange={(e) => setCfg({ ...cfg, headerAddress: e.target.value })}
            placeholder="Jl. Merdeka No. 10, Kecamatan..."
            className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-slate-400 mb-1">Pesan Footer Struk</label>
          <textarea
            rows={2}
            value={cfg.footerMessage}
            onChange={(e) => setCfg({ ...cfg, footerMessage: e.target.value })}
            className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
          />
        </div>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800">
        <button
          type="button"
          onClick={handleReset}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" /> Reset Default
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={testing}
            onClick={handleTestPrint}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xs bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white font-semibold cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> {testing ? 'Mencetak...' : 'Test Print'}
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-white font-semibold cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" /> Simpan Pengaturan
          </button>
        </div>
      </div>
    </div>
  );
};

interface ModalProps {
  open: boolean;
  onClose: () => void;
  businessName?: string;
  onSaved?: (cfg: PrinterConfig) => void;
}

export const PrinterConfigModal: React.FC<ModalProps> = ({
  open,
  onClose,
  businessName,
  onSaved,
}) => {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Konfigurasi Printer Browser & Struk"
      subtitle="Atur ukuran kertas thermal/A4, koneksi printer langsung (Web Serial/USB/Bluetooth), dan perilaku cetak otomatis saat pembayaran."
      maxWidthClass="max-w-3xl"
    >
      <PrinterConfigPanel
        compact
        businessName={businessName}
        onSaved={(cfg) => {
          onSaved?.(cfg);
        }}
      />
    </Modal>
  );
};
