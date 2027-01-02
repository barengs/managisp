import React, { useEffect, useMemo, useState } from 'react';
import {
  Bluetooth,
  Cable,
  CheckCircle2,
  Pencil,
  Plug,
  Plus,
  Printer,
  RefreshCw,
  Star,
  Trash2,
  Usb,
  Wifi,
  AlertTriangle,
  Clock,
} from 'lucide-react';
import { api } from '../lib/api';
import {
  buildTestReceipt,
  collectBrowserPrinterReports,
  connectionTypeLabel,
  DEFAULT_PRINTER_CONFIG,
  isTcpConnectionType,
  pairDeviceForConnectionType,
  parseDeviceMeta,
  PaperSize,
  PrinterCategory,
  PrinterConnectionType,
  PrinterEntityDto,
  printerEntityToConfig,
  PrinterFormPayload,
  PrinterPrintResult,
  printReceipt,
  printReceiptViaBrowser,
  ReceiptFontSize,
  syncDefaultPrinterToLocal,
} from '../lib/printer';
import { AlertBanner, Modal, PageHeader, StatCard } from '../components';
import { useAppSelector } from '../store';

type CategoryFilter = 'all' | PrinterCategory;

const WIRELESS_TYPES: { id: PrinterConnectionType; label: string; desc: string }[] = [
  { id: 'wifi_tcp', label: 'WiFi TCP (Port 9100)', desc: 'Printer thermal/ESC-POS terhubung WiFi jaringan lokal' },
  { id: 'webbluetooth', label: 'Bluetooth (BLE)', desc: 'Printer thermal portable via Web Bluetooth browser' },
];

const WIRED_TYPES: { id: PrinterConnectionType; label: string; desc: string }[] = [
  { id: 'lan_tcp', label: 'LAN TCP (Port 9100)', desc: 'Printer thermal/ESC-POS terhubung kabel Ethernet LAN' },
  { id: 'webusb', label: 'WebUSB', desc: 'Printer thermal USB langsung tanpa dialog cetak OS' },
  { id: 'webserial', label: 'WebSerial / COM', desc: 'Printer kabel USB-Serial / virtual COM port' },
  { id: 'browser', label: 'Browser / OS Print', desc: 'Printer driver OS (USB/LAN/WiFi/PDF via dialog browser)' },
];

const emptyForm: PrinterFormPayload = {
  name: '',
  location: '',
  connection_category: 'wireless',
  connection_type: 'wifi_tcp',
  host: '',
  port: 9100,
  baud_rate: 9600,
  device_meta_json: null,
  paper_size: '58mm',
  font_size: 'normal',
  margin_mm: 2,
  copies: 1,
  feed_lines: 3,
  auto_cut: true,
  auto_open_after_payment: true,
  auto_print_after_payment: false,
  show_cashier: true,
  show_notes: true,
  show_discount_breakdown: true,
  show_credit_balance: true,
  show_journal_ref: true,
  header_title: '',
  header_address: '',
  header_phone: '',
  footer_message: DEFAULT_PRINTER_CONFIG.footerMessage,
  is_default: false,
  is_active: true,
};

function connIcon(ct: PrinterConnectionType) {
  switch (ct) {
    case 'wifi_tcp':
      return <Wifi className="w-3.5 h-3.5" />;
    case 'webbluetooth':
      return <Bluetooth className="w-3.5 h-3.5" />;
    case 'lan_tcp':
      return <Cable className="w-3.5 h-3.5" />;
    case 'webusb':
      return <Usb className="w-3.5 h-3.5" />;
    case 'webserial':
      return <Plug className="w-3.5 h-3.5" />;
    default:
      return <Printer className="w-3.5 h-3.5" />;
  }
}

function statusBadge(p: PrinterEntityDto) {
  if (p.last_status === 'online') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs text-[10px] font-semibold bg-emerald-950 text-emerald-300 border border-emerald-800/70">
        <CheckCircle2 className="w-3 h-3" />
        Online{p.last_latency_ms != null ? ` · ${p.last_latency_ms}ms` : ''}
      </span>
    );
  }
  if (p.last_status === 'paired') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs text-[10px] font-semibold bg-sky-950 text-sky-300 border border-sky-800/70">
        <Plug className="w-3 h-3" /> Terhubung
      </span>
    );
  }
  if (p.last_status === 'offline') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs text-[10px] font-semibold bg-rose-950 text-rose-300 border border-rose-800/70">
        <AlertTriangle className="w-3 h-3" /> Offline
      </span>
    );
  }
  const needsPair = ['webbluetooth', 'webusb', 'webserial'].includes(p.connection_type);
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs text-[10px] font-semibold bg-amber-950 text-amber-300 border border-amber-800/70">
      <Clock className="w-3 h-3" /> {needsPair ? 'Perlu Pairing' : 'Belum Dicek'}
    </span>
  );
}

export const PrintersPage: React.FC = () => {
  const authProfile = useAppSelector((s) => s.auth.profile);
  const companyName = authProfile?.tenant?.company_name || 'SabaLink';

  const [printers, setPrinters] = useState<PrinterEntityDto[]>([]);
  const [filterCat, setFilterCat] = useState<CategoryFilter>('all');
  const [loading, setLoading] = useState(false);
  const [syncingAll, setSyncingAll] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Modal Create / Edit
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<PrinterEntityDto | null>(null);
  const [form, setForm] = useState<PrinterFormPayload>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [pairingModal, setPairingModal] = useState(false);

  // Delete Confirm
  const [deleteTarget, setDeleteTarget] = useState<PrinterEntityDto | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const list = await api<PrinterEntityDto[]>('/api/printers');
      setPrinters(list);
      syncDefaultPrinterToLocal(list);
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal memuat daftar printer');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const kpis = useMemo(() => {
    const wireless = printers.filter((p) => p.connection_category === 'wireless').length;
    const wired = printers.filter((p) => p.connection_category === 'wired').length;
    const syncedOnline = printers.filter(
      (p) => p.last_status === 'online' || p.last_status === 'paired',
    ).length;
    const def = printers.find((p) => p.is_default);
    return {
      total: printers.length,
      wireless,
      wired,
      syncedOnline,
      defaultName: def ? def.name : 'Belum diatur',
    };
  }, [printers]);

  const filteredPrinters = useMemo(
    () =>
      filterCat === 'all'
        ? printers
        : printers.filter((p) => p.connection_category === filterCat),
    [printers, filterCat],
  );

  const openCreate = () => {
    setEditing(null);
    setForm({
      ...emptyForm,
      is_default: printers.length === 0,
      header_title: companyName,
    });
    setShowModal(true);
  };

  const openEdit = (p: PrinterEntityDto) => {
    setEditing(p);
    setForm({
      name: p.name,
      location: p.location || '',
      connection_category: p.connection_category,
      connection_type: p.connection_type,
      host: p.host || '',
      port: p.port || 9100,
      baud_rate: p.baud_rate || 9600,
      device_meta_json: p.device_meta_json,
      paper_size: p.paper_size,
      font_size: p.font_size,
      margin_mm: p.margin_mm,
      copies: p.copies,
      feed_lines: p.feed_lines,
      auto_cut: p.auto_cut,
      auto_open_after_payment: p.auto_open_after_payment,
      auto_print_after_payment: p.auto_print_after_payment,
      show_cashier: p.show_cashier,
      show_notes: p.show_notes,
      show_discount_breakdown: p.show_discount_breakdown,
      show_credit_balance: p.show_credit_balance,
      show_journal_ref: p.show_journal_ref,
      header_title: p.header_title,
      header_address: p.header_address,
      header_phone: p.header_phone,
      footer_message: p.footer_message,
      is_default: p.is_default,
      is_active: p.is_active,
    });
    setShowModal(true);
  };

  const handleSyncAll = async () => {
    setSyncingAll(true);
    setErrMsg(null);
    setMsg(null);
    try {
      const browserReports = await collectBrowserPrinterReports(printers);
      const updated = await api<PrinterEntityDto[]>('/api/printers/sync-all', {
        method: 'POST',
        body: JSON.stringify({ browser_reports: browserReports }),
      });
      setPrinters(updated);
      syncDefaultPrinterToLocal(updated);
      const onlineCnt = updated.filter(
        (p) => p.last_status === 'online' || p.last_status === 'paired',
      ).length;
      setMsg(
        `Sinkronisasi selesai: ${onlineCnt}/${updated.length} printer online / terhubung.`,
      );
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal menyinkronkan printer');
    } finally {
      setSyncingAll(false);
    }
  };

  const handleSyncOne = async (p: PrinterEntityDto) => {
    setBusyId(p.id);
    setErrMsg(null);
    setMsg(null);
    try {
      let body: Record<string, unknown> = {};
      if (!isTcpConnectionType(p.connection_type)) {
        const [rep] = await collectBrowserPrinterReports([p]);
        if (rep) body = { ...rep };
      }
      const updated = await api<PrinterEntityDto>(`/api/printers/${p.id}/sync`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setPrinters((prev) => {
        const next = prev.map((x) => (x.id === updated.id ? updated : x));
        syncDefaultPrinterToLocal(next);
        return next;
      });
      setMsg(
        `Printer "${updated.name}" tersinkron (${updated.last_status}${
          updated.last_latency_ms != null ? ` · ${updated.last_latency_ms}ms` : ''
        }).`,
      );
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : `Gagal sinkronisasi "${p.name}"`);
    } finally {
      setBusyId(null);
    }
  };

  const handlePairExisting = async (p: PrinterEntityDto) => {
    setBusyId(p.id);
    setErrMsg(null);
    setMsg(null);
    try {
      const meta = await pairDeviceForConnectionType(p.connection_type);
      const metaJson = JSON.stringify(meta);
      const updated = await api<PrinterEntityDto>(`/api/printers/${p.id}/sync`, {
        method: 'POST',
        body: JSON.stringify({
          printer_id: p.id,
          last_status: 'paired',
          device_meta_json: metaJson,
          last_error: null,
        }),
      });
      setPrinters((prev) => {
        const next = prev.map((x) => (x.id === updated.id ? updated : x));
        syncDefaultPrinterToLocal(next);
        return next;
      });
      setMsg(`Perangkat "${meta.name}" berhasil dipasangkan ke printer "${p.name}".`);
    } catch (err: unknown) {
      const text = err instanceof Error ? err.message : 'Gagal pairing perangkat';
      if (!/cancel|abort|no port|no device/i.test(text)) {
        setErrMsg(text);
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleTestPrint = async (p: PrinterEntityDto) => {
    setBusyId(p.id);
    setErrMsg(null);
    setMsg(null);
    try {
      if (isTcpConnectionType(p.connection_type)) {
        const res = await api<PrinterPrintResult>(`/api/printers/${p.id}/print-test`, {
          method: 'POST',
        });
        setPrinters((prev) => prev.map((x) => (x.id === res.printer.id ? res.printer : x)));
        setMsg(
          `Test print TCP terkirim ke "${p.name}" (${res.bytes_sent} bytes${
            res.latency_ms != null ? `, ${res.latency_ms}ms` : ''
          }).`,
        );
      } else {
        const cfg = printerEntityToConfig(p);
        const testReceipt = buildTestReceipt(p.header_title || companyName);
        await printReceipt(testReceipt, cfg);
        setMsg(`Test print dikirim ke "${p.name}" (${connectionTypeLabel(p.connection_type)}).`);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : `Test print "${p.name}" gagal`;
      setErrMsg(message);
      // Reload status after TCP failure
      if (isTcpConnectionType(p.connection_type)) {
        load();
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleSetDefault = async (p: PrinterEntityDto) => {
    setBusyId(p.id);
    setErrMsg(null);
    try {
      await api<PrinterEntityDto>(`/api/printers/${p.id}/set-default`, { method: 'POST' });
      await load();
      setMsg(`Printer "${p.name}" ditetapkan sebagai default perusahaan.`);
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal menetapkan printer default');
    } finally {
      setBusyId(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrMsg(null);
    try {
      const payload: PrinterFormPayload = {
        ...form,
        name: form.name.trim(),
        location: form.location?.trim() || null,
        host: isTcpConnectionType(form.connection_type) ? form.host?.trim() || null : null,
        port: Number(form.port) || 9100,
        baud_rate: Number(form.baud_rate) || 9600,
        margin_mm: Number(form.margin_mm) || 0,
        copies: Math.min(5, Math.max(1, Number(form.copies) || 1)),
        feed_lines: Math.min(10, Math.max(0, Number(form.feed_lines) || 0)),
      };
      if (editing) {
        await api(`/api/printers/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setMsg(`Printer "${payload.name}" diperbarui.`);
      } else {
        await api('/api/printers', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setMsg(`Printer "${payload.name}" berhasil ditambahkan.`);
      }
      setShowModal(false);
      await load();
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal menyimpan printer');
    } finally {
      setSaving(false);
    }
  };

  const typeOptions =
    form.connection_category === 'wireless' ? WIRELESS_TYPES : WIRED_TYPES;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Manajemen Printer"
        subtitle="Kelola dan sinkronkan banyak printer lintas kasir & teknisi — mendukung Wireless (WiFi TCP / Bluetooth) dan Wired (LAN TCP / USB / Serial / OS)."
        icon={<Printer className="w-6 h-6 text-sky-400" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleSyncAll}
              disabled={syncingAll || loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xs bg-emerald-700 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
              {syncingAll ? 'Menyinkronkan...' : 'Sinkronkan Semua Printer'}
            </button>
            <button
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Tambah Printer
            </button>
          </div>
        }
      />

      {errMsg && <AlertBanner variant="error" message={errMsg} onDismiss={() => setErrMsg(null)} />}
      {msg && <AlertBanner variant="info" message={msg} onDismiss={() => setMsg(null)} />}

      {/* KPI Ringkas */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatCard label="Total Printer" value={`${kpis.total}`} tone="sky" />
        <StatCard label="Wireless (WiFi / BT)" value={`${kpis.wireless}`} tone="sky" />
        <StatCard label="Wired (LAN / USB / OS)" value={`${kpis.wired}`} tone="amber" />
        <StatCard label="Online / Tersinkron" value={`${kpis.syncedOnline}`} tone="emerald" />
        <StatCard label="Printer Default" value={kpis.defaultName} tone="emerald" />
      </div>

      {/* Filter Kategori */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 border border-slate-800 rounded-xs p-3 text-xs">
        <div className="flex gap-1 bg-slate-950 p-1 rounded-xs border border-slate-800">
          {(
            [
              ['all', `Semua (${printers.length})`],
              ['wireless', `Wireless (${kpis.wireless})`],
              ['wired', `Wired (${kpis.wired})`],
            ] as [CategoryFilter, string][]
          ).map(([k, lbl]) => (
            <button
              key={k}
              onClick={() => setFilterCat(k)}
              className={`px-3 py-1 rounded-xs font-medium cursor-pointer ${
                filterCat === k ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>
        <button
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Muat Ulang
        </button>
      </div>

      {/* Daftar Kartu Printer */}
      {filteredPrinters.length === 0 ? (
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-10 text-center space-y-3 text-xs text-slate-400">
          <Printer className="w-8 h-8 text-slate-600 mx-auto" />
          <div>Belum ada printer terdaftar pada kategori ini.</div>
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-white font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> Tambah Printer Pertama
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredPrinters.map((p) => {
            const meta = parseDeviceMeta(p.device_meta_json);
            const isTcp = isTcpConnectionType(p.connection_type);
            const needsPair = ['webbluetooth', 'webusb', 'webserial'].includes(p.connection_type);
            const busy = busyId === p.id;
            return (
              <div
                key={p.id}
                className={`bg-slate-900 border rounded-xs p-4 space-y-3 text-xs transition-colors ${
                  p.is_default ? 'border-sky-600/70' : 'border-slate-800'
                } ${!p.is_active ? 'opacity-65' : ''}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-bold text-sm text-white truncate">{p.name}</span>
                      {p.is_default && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs text-[10px] font-semibold bg-sky-950 text-sky-300 border border-sky-700/70">
                          <Star className="w-2.5 h-2.5 fill-sky-400" /> Default
                        </span>
                      )}
                      {!p.is_active && (
                        <span className="px-1.5 py-0.5 rounded-xs text-[10px] bg-slate-800 text-slate-400">
                          Nonaktif
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {p.location || 'Lokasi belum ditentukan'}
                    </div>
                  </div>
                  {statusBadge(p)}
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-xs border font-semibold ${
                      p.connection_category === 'wireless'
                        ? 'bg-indigo-950/70 text-indigo-300 border-indigo-800/60'
                        : 'bg-slate-800 text-slate-200 border-slate-700'
                    }`}
                  >
                    {p.connection_category === 'wireless' ? (
                      <Wifi className="w-3 h-3" />
                    ) : (
                      <Cable className="w-3 h-3" />
                    )}
                    {p.connection_category === 'wireless' ? 'Wireless' : 'Wired'}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-slate-950 border border-slate-800 text-slate-200 font-mono">
                    {connIcon(p.connection_type)} {connectionTypeLabel(p.connection_type)}
                  </span>
                  <span className="px-2 py-0.5 rounded-xs bg-slate-950 border border-slate-800 text-slate-300 font-mono uppercase">
                    {p.paper_size}
                  </span>
                </div>

                <div className="rounded-xs bg-slate-950 border border-slate-800/90 p-2.5 space-y-1 text-[11px]">
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">{isTcp ? 'Alamat Jaringan' : 'Perangkat'}</span>
                    <span className="font-mono text-slate-100 text-right truncate">
                      {isTcp
                        ? `${p.host || '-'}:${p.port}`
                        : meta?.name ||
                          (p.connection_type === 'browser'
                            ? 'Dialog Printer Browser/OS'
                            : 'Belum dipasangkan')}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-400">Sinkron Terakhir</span>
                    <span className="text-slate-300">
                      {p.last_synced_at
                        ? new Date(p.last_synced_at).toLocaleString('id-ID')
                        : 'Belum pernah'}
                    </span>
                  </div>
                  {p.last_error && (
                    <div className="text-[10px] text-rose-300 pt-0.5 break-words">
                      Info: {p.last_error}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      disabled={busy}
                      onClick={() => handleSyncOne(p)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-slate-100 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${busy ? 'animate-spin' : ''}`} /> Sinkronkan
                    </button>
                    {needsPair && (
                      <button
                        disabled={busy}
                        onClick={() => handlePairExisting(p)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-xs bg-indigo-900/70 hover:bg-indigo-800 disabled:opacity-40 text-indigo-200 cursor-pointer"
                      >
                        <Plug className="w-3 h-3" /> Pair Perangkat
                      </button>
                    )}
                    <button
                      disabled={busy}
                      onClick={() => handleTestPrint(p)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-xs bg-emerald-800/80 hover:bg-emerald-700 disabled:opacity-40 text-emerald-100 cursor-pointer"
                    >
                      <Printer className="w-3 h-3" /> Test Print
                    </button>
                    {!isTcp && p.connection_type !== 'browser' && (
                      <button
                        type="button"
                        onClick={() =>
                          printReceiptViaBrowser(
                            buildTestReceipt(p.header_title || companyName),
                            printerEntityToConfig(p),
                          )
                        }
                        className="px-2 py-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                        title="Fallback cetak uji via dialog browser"
                      >
                        OS Print
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    {!p.is_default && (
                      <button
                        disabled={busy}
                        onClick={() => handleSetDefault(p)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-xs bg-sky-950 hover:bg-sky-900 border border-sky-800/70 text-sky-300 cursor-pointer"
                      >
                        <Star className="w-3 h-3" /> Default
                      </button>
                    )}
                    <button
                      onClick={() => openEdit(p)}
                      className="p-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-sky-300 cursor-pointer"
                      title="Edit"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setDeleteTarget(p)}
                      className="p-1.5 rounded-xs bg-slate-800 hover:bg-rose-900/70 text-rose-400 cursor-pointer"
                      title="Hapus"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* MODAL TAMBAH / EDIT PRINTER */}
      <Modal
        open={showModal}
        onClose={() => setShowModal(false)}
        title={editing ? `Edit Printer: ${editing.name}` : 'Tambah Printer Baru'}
        subtitle="Pilih kategori Wireless atau Wired lalu sesuaikan alamat jaringan / pairing perangkat serta format struk."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSave} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Nama Printer *</label>
              <input
                required
                placeholder="mis. Thermal Kasir Depan"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Lokasi / Perangkat</label>
              <input
                placeholder="mis. Kasir Utama / Teknisi Lapangan"
                value={form.location || ''}
                onChange={(e) => setForm({ ...form, location: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
          </div>

          {/* Kategori Wireless / Wired */}
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { id: 'wireless', label: 'Wireless (WiFi / Bluetooth)', icon: Wifi },
                { id: 'wired', label: 'Wired (LAN / USB / Serial / OS)', icon: Cable },
              ] as const
            ).map((c) => {
              const Icon = c.icon;
              const active = form.connection_category === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    const nextType: PrinterConnectionType =
                      c.id === 'wireless' ? 'wifi_tcp' : 'lan_tcp';
                    setForm({
                      ...form,
                      connection_category: c.id,
                      connection_type: nextType,
                      device_meta_json: null,
                    });
                  }}
                  className={`p-2.5 rounded-xs border text-left flex items-center gap-2 cursor-pointer ${
                    active
                      ? 'bg-sky-950/70 border-sky-500 text-white font-semibold'
                      : 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-600'
                  }`}
                >
                  <Icon className={`w-4 h-4 ${active ? 'text-sky-400' : 'text-slate-500'}`} />
                  {c.label}
                </button>
              );
            })}
          </div>

          {/* Tipe Koneksi */}
          <div>
            <label className="block text-slate-400 mb-1">Tipe Koneksi *</label>
            <select
              value={form.connection_type}
              onChange={(e) =>
                setForm({
                  ...form,
                  connection_type: e.target.value as PrinterConnectionType,
                })
              }
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              {typeOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label} — {opt.desc}
                </option>
              ))}
            </select>
          </div>

          {/* Konfigurasi Koneksi Dinamis */}
          {isTcpConnectionType(form.connection_type) && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-xs bg-slate-950 border border-slate-800">
              <div className="sm:col-span-2">
                <label className="block text-slate-400 mb-1">IP / Hostname Printer *</label>
                <input
                  required
                  placeholder="mis. 192.168.1.100"
                  value={form.host || ''}
                  onChange={(e) => setForm({ ...form, host: e.target.value })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-900 border border-slate-700 font-mono"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Port ESC/POS *</label>
                <input
                  type="number"
                  required
                  min={1}
                  max={65535}
                  value={form.port}
                  onChange={(e) => setForm({ ...form, port: Number(e.target.value) || 9100 })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-900 border border-slate-700 font-mono"
                />
              </div>
            </div>
          )}

          {['webbluetooth', 'webusb', 'webserial'].includes(form.connection_type) && (
            <div className="p-3 rounded-xs bg-slate-950 border border-slate-800 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-slate-400 text-[11px]">Perangkat Paired di Browser</div>
                  <div className="font-mono font-semibold text-white">
                    {parseDeviceMeta(form.device_meta_json)?.name || 'Belum dipasangkan'}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={pairingModal}
                  onClick={async () => {
                    setPairingModal(true);
                    setErrMsg(null);
                    try {
                      const meta = await pairDeviceForConnectionType(form.connection_type);
                      setForm((prev) => ({
                        ...prev,
                        device_meta_json: JSON.stringify(meta),
                      }));
                    } catch (err: unknown) {
                      const text = err instanceof Error ? err.message : 'Gagal pairing';
                      if (!/cancel|abort|no port|no device/i.test(text)) {
                        setErrMsg(text);
                      }
                    } finally {
                      setPairingModal(false);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white font-semibold cursor-pointer"
                >
                  <Plug className="w-3.5 h-3.5" /> {pairingModal ? 'Memilih...' : 'Pair Perangkat Sekarang'}
                </button>
              </div>
              {form.connection_type === 'webserial' && (
                <div className="pt-2 border-t border-slate-800 max-w-[180px]">
                  <label className="block text-[10px] text-slate-400 mb-1">Baud Rate</label>
                  <select
                    value={form.baud_rate}
                    onChange={(e) => setForm({ ...form, baud_rate: Number(e.target.value) })}
                    className="w-full px-2 py-1 rounded-xs bg-slate-900 border border-slate-700 font-mono"
                  >
                    {[9600, 19200, 38400, 57600, 115200].map((b) => (
                      <option key={b} value={b}>{b}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Pengaturan Kertas */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Ukuran Kertas</label>
              <select
                value={form.paper_size}
                onChange={(e) => setForm({ ...form, paper_size: e.target.value as PaperSize })}
                className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value="58mm">58mm Thermal</option>
                <option value="80mm">80mm Thermal</option>
                <option value="a5">A5</option>
                <option value="a4">A4</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Ukuran Font</label>
              <select
                value={form.font_size}
                onChange={(e) => setForm({ ...form, font_size: e.target.value as ReceiptFontSize })}
                className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value="small">Kecil</option>
                <option value="normal">Normal</option>
                <option value="large">Besar</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Salinan</label>
              <input
                type="number"
                min={1}
                max={5}
                value={form.copies}
                onChange={(e) => setForm({ ...form, copies: Number(e.target.value) || 1 })}
                className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Feed Akhir</label>
              <input
                type="number"
                min={0}
                max={10}
                value={form.feed_lines}
                onChange={(e) => setForm({ ...form, feed_lines: Number(e.target.value) || 0 })}
                className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700 font-mono"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-3 rounded-xs bg-slate-950 border border-slate-800">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.auto_cut} onChange={(e) => setForm({ ...form, auto_cut: e.target.checked })} />
              Auto Cut (ESC/POS)
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.auto_open_after_payment} onChange={(e) => setForm({ ...form, auto_open_after_payment: e.target.checked })} />
              Buka Struk Otomatis
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.auto_print_after_payment} onChange={(e) => setForm({ ...form, auto_print_after_payment: e.target.checked })} />
              Cetak Langsung Saat Bayar
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.show_cashier} onChange={(e) => setForm({ ...form, show_cashier: e.target.checked })} />
              Tampilkan Kasir
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.show_discount_breakdown} onChange={(e) => setForm({ ...form, show_discount_breakdown: e.target.checked })} />
              Rincian Diskon
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.show_credit_balance} onChange={(e) => setForm({ ...form, show_credit_balance: e.target.checked })} />
              Info Saldo
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.show_journal_ref} onChange={(e) => setForm({ ...form, show_journal_ref: e.target.checked })} />
              Ref. Jurnal
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.show_notes} onChange={(e) => setForm({ ...form, show_notes: e.target.checked })} />
              Catatan Bayar
            </label>
            <label className="flex items-center gap-2 cursor-pointer text-sky-300 font-semibold">
              <input type="checkbox" checked={form.is_default} onChange={(e) => setForm({ ...form, is_default: e.target.checked })} />
              Jadikan Default
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-400 mb-1">Judul Usaha di Struk</label>
              <input
                value={form.header_title}
                onChange={(e) => setForm({ ...form, header_title: e.target.value })}
                placeholder={companyName}
                className="w-full px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">No. HP / WA CS</label>
              <input
                value={form.header_phone}
                onChange={(e) => setForm({ ...form, header_phone: e.target.value })}
                placeholder="0812-xxxx-xxxx"
                className="w-full px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-slate-400 mb-1">Alamat Kantor / POP</label>
              <input
                value={form.header_address}
                onChange={(e) => setForm({ ...form, header_address: e.target.value })}
                placeholder="Jl. Merdeka No. 10..."
                className="w-full px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-slate-400 mb-1">Footer Struk</label>
              <textarea
                rows={2}
                value={form.footer_message}
                onChange={(e) => setForm({ ...form, footer_message: e.target.value })}
                className="w-full px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setShowModal(false)}
              className="px-4 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan Printer'}
            </button>
          </div>
        </form>
      </Modal>

      {/* MODAL HAPUS */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={deleteTarget ? `Hapus Printer "${deleteTarget.name}"?` : ''}
        subtitle="Printer akan dihapus dari daftar terpusat perusahaan."
        maxWidthClass="max-w-md"
      >
        <div className="flex justify-end gap-2 pt-3 border-t border-slate-800 text-xs">
          <button
            onClick={() => setDeleteTarget(null)}
            className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer"
          >
            Batal
          </button>
          <button
            onClick={async () => {
              if (!deleteTarget) return;
              try {
                await api(`/api/printers/${deleteTarget.id}`, { method: 'DELETE' });
                setMsg(`Printer "${deleteTarget.name}" dihapus.`);
                setDeleteTarget(null);
                await load();
              } catch (err: unknown) {
                setErrMsg(err instanceof Error ? err.message : 'Gagal menghapus printer');
              }
            }}
            className="px-4 py-2 rounded-xs bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer"
          >
            Hapus Printer
          </button>
        </div>
      </Modal>
    </div>
  );
};
