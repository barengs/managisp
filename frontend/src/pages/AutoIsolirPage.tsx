import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  CalendarCheck,
  Play,
  RefreshCw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import {
  api,
  IsolirRunReport,
  PppBillingStatus,
  PppIsolirLog,
  PppIsolirSettings,
  PppProfile,
  PppSecret,
} from '../lib/api';
import { Modal } from '../components/Modal';
import { TablePagination, usePagination } from '../components/TablePagination';

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toTimeInputValue(iso: string | null | undefined): string {
  if (!iso) return '00:00';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '00:00';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function computeMonthlyEffectiveCutoff(dueDay: number, graceDays: number): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const lastDay = new Date(y, m + 1, 0).getDate();
  const clamped = Math.max(1, Math.min(dueDay || 1, lastDay));
  const d = new Date(y, m, clamped + Math.max(0, graceDays || 0), 0, 0, 0);
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'long', year: 'numeric' });
}

function billingStatusBadge(status: PppBillingStatus, isIsolated: boolean) {
  if (isIsolated || status === 'isolated') {
    return (
      <span className="px-1.5 py-0.5 rounded-xs text-[10px] font-semibold bg-rose-950 text-rose-300 border border-rose-800/70">
        TERISOLIR
      </span>
    );
  }
  switch (status) {
    case 'active':
      return (
        <span className="px-1.5 py-0.5 rounded-xs text-[10px] font-medium bg-emerald-950 text-emerald-300 border border-emerald-800/60">
          Aktif
        </span>
      );
    case 'grace_period':
      return (
        <span className="px-1.5 py-0.5 rounded-xs text-[10px] font-medium bg-amber-950 text-amber-300 border border-amber-800/60">
          Masa Tenggang
        </span>
      );
    case 'overdue_isolate':
      return (
        <span className="px-1.5 py-0.5 rounded-xs text-[10px] font-semibold bg-rose-950 text-rose-300 border border-rose-800/60">
          Siap Isolir
        </span>
      );
    case 'exempt':
      return (
        <span className="px-1.5 py-0.5 rounded-xs text-[10px] font-medium bg-sky-950 text-sky-300 border border-sky-800/60">
          Bebas Isolir
        </span>
      );
    default:
      return (
        <span className="px-1.5 py-0.5 rounded-xs text-[10px] bg-slate-800 text-slate-400">
          Belum Diatur
        </span>
      );
  }
}

function defaultSettings(routerId: number): PppIsolirSettings {
  return {
    id: 0,
    router_id: routerId,
    enabled: false,
    billing_cycle_type: 'fixed_date',
    default_due_day: 20,
    grace_days: 3,
    billing_period_days: 30,
    isolir_action: 'change_profile',
    isolir_profile: 'ISOLIR',
    isolir_comment_prefix: '[ISOLIR]',
    auto_kick_active: true,
    check_interval_min: 15,
    cutoff_at: null,
    isolate_unpaid_without_date: true,
    last_run_at: null,
    last_run_summary: null,
    updated_at: new Date().toISOString(),
  };
}

export const AutoIsolirPage: React.FC = () => {
  const { routerId } = useParams();
  const rid = Number(routerId);

  const [settings, setSettings] = useState<PppIsolirSettings>(() => defaultSettings(rid));
  const [profiles, setProfiles] = useState<PppProfile[]>([]);
  const [secrets, setSecrets] = useState<PppSecret[]>([]);
  const [logs, setLogs] = useState<PppIsolirLog[]>([]);

  const [bulkMonths, setBulkMonths] = useState(1);
  const [bulkOnlyUnconfigured, setBulkOnlyUnconfigured] = useState(true);
  const [cutoffDate, setCutoffDate] = useState('');
  const [cutoffTime, setCutoffTime] = useState('00:00');
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PppBillingStatus>('all');
  const [running, setRunning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showConfigModal, setShowConfigModal] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const load = async () => {
    setErrMsg(null);
    const [stRes, profRes, secRes, logRes] = await Promise.allSettled([
      api<PppIsolirSettings>(`/api/routers/${rid}/ppp/isolir/settings`),
      api<PppProfile[]>(`/api/routers/${rid}/ppp/profiles`),
      api<PppSecret[]>(`/api/routers/${rid}/ppp/secrets`),
      api<PppIsolirLog[]>(`/api/routers/${rid}/ppp/isolir/logs`),
    ]);

    const errors: string[] = [];
    if (stRes.status === 'fulfilled') {
      setSettings(stRes.value);
      setCutoffDate(toDateInputValue(stRes.value.cutoff_at));
      setCutoffTime(toTimeInputValue(stRes.value.cutoff_at));
    } else {
      errors.push(stRes.reason instanceof Error ? stRes.reason.message : 'Gagal memuat pengaturan isolir');
    }
    if (profRes.status === 'fulfilled') setProfiles(profRes.value);
    if (secRes.status === 'fulfilled') setSecrets(secRes.value);
    if (logRes.status === 'fulfilled') setLogs(logRes.value);
    if (errors.length > 0) setErrMsg(errors[0]);
  };

  useEffect(() => {
    setSettings(defaultSettings(rid));
    load().catch((e) => setErrMsg(e instanceof Error ? e.message : 'Gagal memuat pengaturan Auto Isolir'));
  }, [rid]);

  const stats = useMemo(() => {
    let active = 0;
    let grace = 0;
    let overdue = 0;
    let isolated = 0;
    let exempt = 0;
    let unconfigured = 0;
    for (const s of secrets) {
      if (s.is_isolated || s.billing_status === 'isolated') isolated++;
      else if (s.billing_status === 'active') active++;
      else if (s.billing_status === 'grace_period') grace++;
      else if (s.billing_status === 'overdue_isolate') overdue++;
      else if (s.billing_status === 'exempt') exempt++;
      else unconfigured++;
    }
    return { total: secrets.length, active, grace, overdue, isolated, exempt, unconfigured };
  }, [secrets]);

  const filteredSecrets = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return secrets.filter((s) => {
      if (statusFilter !== 'all') {
        if (statusFilter === 'isolated') {
          if (!s.is_isolated && s.billing_status !== 'isolated') return false;
        } else if (s.billing_status !== statusFilter) {
          return false;
        }
      }
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.nama_pengguna || '').toLowerCase().includes(q) ||
        (s.no_hp || '').toLowerCase().includes(q) ||
        s.profile.toLowerCase().includes(q)
      );
    });
  }, [secrets, searchText, statusFilter]);

  const secretsPagination = usePagination(filteredSecrets, 25);
  const logsPagination = usePagination(logs, 25);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    setSaving(true);
    setStatusMsg(null);
    setErrMsg(null);
    try {
      const payload = {
        ...settings,
        cutoff_at: cutoffDate ? `${cutoffDate}T${cutoffTime || '00:00'}:00+07:00` : null,
      };
      const saved = await api<PppIsolirSettings>(`/api/routers/${rid}/ppp/isolir/settings`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
      setSettings(saved);
      setCutoffDate(toDateInputValue(saved.cutoff_at));
      setCutoffTime(toTimeInputValue(saved.cutoff_at));
      setStatusMsg('Pengaturan Auto Isolir PPPoE berhasil disimpan dan berlaku untuk seluruh pengguna router ini.');
      setShowConfigModal(false);
      await load();
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan auto isolir');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleExempt = async (s: PppSecret) => {
    setErrMsg(null);
    try {
      await api(`/api/routers/${rid}/ppp/secrets/${encodeURIComponent(s.id)}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: s.name,
          password: s.password,
          service: s.service,
          profile: s.profile,
          remote_address: s.remote_address,
          comment: s.comment,
          disabled: s.disabled,
          nama_pengguna: s.nama_pengguna,
          alamat: s.alamat,
          no_hp: s.no_hp,
          lat: s.lat,
          lang: s.lang,
          auto_isolir_exempt: !s.auto_isolir_exempt,
          paid_until: s.paid_until,
          billing_cycle_day: s.billing_cycle_day,
          monthly_price: s.monthly_price,
        }),
      });
      setStatusMsg(
        !s.auto_isolir_exempt
          ? `${s.name} ditandai bebas auto-isolir (VIP).`
          : `${s.name} kembali diikutkan dalam aturan auto-isolir.`,
      );
      await load();
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal mengubah status pengecualian');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <ShieldAlert className="w-6 h-6 text-amber-400" />
            Pengaturan Auto Isolir PPPoE
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Atur periode pembayaran, masa tenggang, dan tindakan isolir otomatis terpusat di satu menu untuk seluruh pelanggan PPPoE.
          </p>
        </div>
        <button
          onClick={() => load().catch((e) => setErrMsg(e instanceof Error ? e.message : 'Gagal memuat ulang'))}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-sm font-medium cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" /> Refresh
        </button>
      </div>

      {errMsg && (
        <div className="p-3 rounded-xs bg-rose-950/70 border border-rose-800 text-rose-200 text-sm">
          {errMsg}
        </div>
      )}

      {statusMsg && (
        <div className="p-3 rounded-xs bg-slate-900 border border-sky-800 text-sky-200 text-sm">
          {statusMsg}
        </div>
      )}

      {/* Ringkasan Status Pelanggan */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-3">
          <div className="text-slate-400">Total PPPoE</div>
          <div className="text-xl font-bold text-white mt-0.5">{stats.total}</div>
        </div>
        <div className="bg-slate-900 border border-emerald-900/60 rounded-xs p-3">
          <div className="text-emerald-400">Aktif / Lunas</div>
          <div className="text-xl font-bold text-emerald-300 mt-0.5">{stats.active}</div>
        </div>
        <div className="bg-slate-900 border border-amber-900/60 rounded-xs p-3">
          <div className="text-amber-400">Masa Tenggang</div>
          <div className="text-xl font-bold text-amber-300 mt-0.5">{stats.grace}</div>
        </div>
        <div className="bg-slate-900 border border-orange-900/60 rounded-xs p-3">
          <div className="text-orange-400">Siap Isolir</div>
          <div className="text-xl font-bold text-orange-300 mt-0.5">{stats.overdue}</div>
        </div>
        <div className="bg-slate-900 border border-rose-900/60 rounded-xs p-3">
          <div className="text-rose-400">Terisolir</div>
          <div className="text-xl font-bold text-rose-300 mt-0.5">{stats.isolated}</div>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-3">
          <div className="text-slate-400">Belum Diatur / VIP</div>
          <div className="text-xl font-bold text-slate-200 mt-0.5">
            {stats.unconfigured} <span className="text-xs font-normal text-sky-400">/ {stats.exempt} VIP</span>
          </div>
        </div>
      </div>

      {/* Ringkasan Konfigurasi Auto Isolir + Tombol Buka Modal */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <h2 className="text-base font-semibold">Konfigurasi Auto Isolir &amp; Tanggal Batas Pembatasan</h2>
            <p className="text-xs text-slate-400">
              Berlaku terpusat untuk seluruh pelanggan PPPoE pada router ini.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-2.5 py-1 rounded-xs text-xs font-semibold border ${
                settings.enabled
                  ? 'bg-emerald-950 text-emerald-300 border-emerald-800'
                  : 'bg-slate-950 text-slate-400 border-slate-700'
              }`}
            >
              {settings.enabled ? 'Auto Isolir Aktif' : 'Auto Isolir Nonaktif'}
            </span>
            <button
              type="button"
              onClick={() => setShowConfigModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-xs font-semibold cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" /> Atur Tanggal Batas &amp; Konfigurasi
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="bg-slate-950/60 border border-slate-800 rounded-xs p-3">
            <div className="text-slate-400">Tanggal Batas Pembatasan</div>
            <div className="font-semibold text-amber-300 mt-0.5">
              {settings.billing_cycle_type === 'fixed_date'
                ? cutoffDate
                  ? `${cutoffDate} ${cutoffTime || '00:00'} WIB`
                  : 'Belum ditentukan'
                : settings.billing_cycle_type === 'fixed_day'
                ? computeMonthlyEffectiveCutoff(settings.default_due_day, settings.grace_days)
                : `Per ${settings.billing_period_days} hari (+${settings.grace_days} hr grace)`}
            </div>
          </div>
          <div className="bg-slate-950/60 border border-slate-800 rounded-xs p-3">
            <div className="text-slate-400">Tindakan Isolir</div>
            <div className="font-semibold text-slate-200 mt-0.5">
              {settings.isolir_action === 'disable_secret'
                ? 'Nonaktifkan Secret PPP'
                : `Ganti Profile → ${settings.isolir_profile}`}
              {settings.auto_kick_active ? ' (+ Kick Aktif)' : ''}
            </div>
          </div>
          <div className="bg-slate-950/60 border border-slate-800 rounded-xs p-3">
            <div className="text-slate-400">Interval Pengecekan</div>
            <div className="font-semibold text-slate-200 mt-0.5">
              Setiap {settings.check_interval_min} menit
            </div>
          </div>
        </div>

        {settings.last_run_at && (
          <div className="text-xs text-slate-400 bg-slate-950/60 border border-slate-800 rounded-xs px-3 py-2">
            Pengecekan terakhir: {new Date(settings.last_run_at).toLocaleString('id-ID')} —{' '}
            <span className="text-slate-200">{settings.last_run_summary}</span>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={running}
            onClick={async () => {
              setRunning(true);
              setErrMsg(null);
              try {
                const res = await api<IsolirRunReport>(`/api/routers/${rid}/ppp/isolir/run?dry_run=true`, {
                  method: 'POST',
                });
                setStatusMsg(
                  res.affected_names.length > 0
                    ? `${res.message}. Kandidat jatuh tempo: ${res.affected_names.join(', ')}`
                    : res.message,
                );
              } catch (err: unknown) {
                setErrMsg(err instanceof Error ? err.message : 'Simulasi gagal');
              } finally {
                setRunning(false);
              }
            }}
            className="px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-xs font-medium cursor-pointer"
          >
            Simulasi Cek (Dry Run)
          </button>
          <button
            type="button"
            disabled={running}
            onClick={async () => {
              if (!confirm('Jalankan pengecekan dan eksekusi auto-isolir sekarang?')) return;
              setRunning(true);
              setErrMsg(null);
              try {
                const res = await api<IsolirRunReport>(`/api/routers/${rid}/ppp/isolir/run`, {
                  method: 'POST',
                });
                setStatusMsg(res.message);
                await load();
              } catch (err: unknown) {
                setErrMsg(err instanceof Error ? err.message : 'Eksekusi gagal');
              } finally {
                setRunning(false);
              }
            }}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-amber-600 hover:bg-amber-500 text-xs font-semibold cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" /> Jalankan Isolir Sekarang
          </button>
        </div>
      </div>

      {/* Modal Konfigurasi Global Auto Isolir */}
      <Modal
        open={showConfigModal}
        onClose={() => setShowConfigModal(false)}
        title="Pengaturan Global Auto Isolir & Tanggal Batas"
        subtitle="Atur tanggal batas pembatasan, masa tenggang, dan tindakan otomatis pada MikroTik."
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <span className="text-xs text-slate-400">Status Scheduler Auto Isolir</span>
            <label className="flex items-center gap-2 px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
              />
              <span className={settings.enabled ? 'text-emerald-400 font-semibold' : 'text-slate-300'}>
                {settings.enabled ? 'Auto Isolir Aktif' : 'Auto Isolir Nonaktif'}
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Mode Tanggal Batas Pembatasan</label>
              <select
                value={settings.billing_cycle_type}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    billing_cycle_type: e.target.value as 'fixed_date' | 'fixed_day' | 'per_user',
                  })
                }
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value="fixed_date">Tanggal Batas Spesifik (Pilih Tanggal)</option>
                <option value="fixed_day">Tanggal Tetap Bulanan (Berulang Tiap Bulan)</option>
                <option value="per_user">Periode Interval Hari (Per 30 Hari / Custom)</option>
              </select>
            </div>

            {settings.billing_cycle_type === 'fixed_date' ? (
              <>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Tanggal Batas Pembatasan (Pemutusan) *
                  </label>
                  <input
                    type="date"
                    required
                    value={cutoffDate}
                    onChange={(e) => setCutoffDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Jam Eksekusi Putus/Nonaktif</label>
                  <input
                    type="time"
                    value={cutoffTime}
                    onChange={(e) => setCutoffTime(e.target.value)}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                  />
                </div>
              </>
            ) : settings.billing_cycle_type === 'fixed_day' ? (
              <>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Tanggal Jatuh Tempo Bulanan (1–31)</label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={settings.default_due_day}
                    onChange={(e) => setSettings({ ...settings, default_due_day: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Masa Tenggang / Grace Period (Hari)</label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={settings.grace_days}
                    onChange={(e) => setSettings({ ...settings, grace_days: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                  />
                </div>
              </>
            ) : (
              <>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Durasi Periode Standar (Hari)</label>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={settings.billing_period_days}
                    onChange={(e) =>
                      setSettings({ ...settings, billing_period_days: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Masa Tenggang / Grace Period (Hari)</label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={settings.grace_days}
                    onChange={(e) => setSettings({ ...settings, grace_days: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs text-slate-400 mb-1">Aksi Saat Isolir</label>
              <select
                value={settings.isolir_action}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    isolir_action: e.target.value as 'change_profile' | 'disable_secret',
                  })
                }
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value="change_profile">Ubah ke Profile Isolir (Redirect / Limit)</option>
                <option value="disable_secret">Nonaktifkan Secret PPP (Disable)</option>
              </select>
            </div>

            {settings.isolir_action === 'change_profile' && (
              <div>
                <label className="block text-xs text-slate-400 mb-1">Profile Isolir MikroTik</label>
                <input
                  list="auto-isolir-profiles-list"
                  value={settings.isolir_profile}
                  onChange={(e) => setSettings({ ...settings, isolir_profile: e.target.value })}
                  placeholder="ISOLIR"
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
                <datalist id="auto-isolir-profiles-list">
                  <option value="ISOLIR" />
                  {profiles.map((p) => (
                    <option key={p.id} value={p.name} />
                  ))}
                </datalist>
              </div>
            )}

            <div>
              <label className="block text-xs text-slate-400 mb-1">Interval Pengecekan Otomatis</label>
              <select
                value={settings.check_interval_min}
                onChange={(e) =>
                  setSettings({ ...settings, check_interval_min: Number(e.target.value) })
                }
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value={5}>Setiap 5 menit</option>
                <option value={15}>Setiap 15 menit</option>
                <option value={30}>Setiap 30 menit</option>
                <option value={60}>Setiap 1 jam</option>
                <option value={360}>Setiap 6 jam</option>
                <option value={1440}>Setiap 24 jam</option>
              </select>
            </div>

            {settings.billing_cycle_type !== 'per_user' && (
              <div className="md:col-span-3 rounded-xs bg-amber-950/30 border border-amber-800/50 px-3 py-2.5 text-xs text-amber-200 space-y-2">
                <div>
                  {settings.billing_cycle_type === 'fixed_date' ? (
                    cutoffDate ? (
                      <>
                        <strong>Tanggal Batas Pembatasan:</strong> Pada{' '}
                        <span className="font-semibold underline">
                          {new Date(`${cutoffDate}T${cutoffTime || '00:00'}:00`).toLocaleString('id-ID', {
                            dateStyle: 'full',
                            timeStyle: 'short',
                          })}
                        </span>
                        , jaringan pelanggan PPPoE yang belum lunas akan otomatis diputus / dinonaktifkan.
                      </>
                    ) : (
                      'Pilih tanggal batas pembatasan agar sistem tahu kapan harus memutus/menonaktifkan pelanggan.'
                    )
                  ) : (
                    <>
                      <strong>Tanggal Batas Pembatasan Bulan Ini:</strong>{' '}
                      <span className="font-semibold underline">
                        {computeMonthlyEffectiveCutoff(settings.default_due_day, settings.grace_days)}
                      </span>{' '}
                      (Jatuh tempo tgl {settings.default_due_day} + {settings.grace_days} hari tenggang).
                    </>
                  )}
                </div>
                <label className="flex items-center gap-2 cursor-pointer text-amber-100">
                  <input
                    type="checkbox"
                    checked={settings.isolate_unpaid_without_date}
                    onChange={(e) =>
                      setSettings({ ...settings, isolate_unpaid_without_date: e.target.checked })
                    }
                  />
                  <span>
                    Ikut putus/isolir pelanggan yang belum memiliki catatan tanggal bayar (`paid_until`) saat mencapai tanggal batas pembatasan
                  </span>
                </label>
              </div>
            )}

            <label className="flex items-center gap-2 pt-1 text-xs text-slate-300 cursor-pointer md:col-span-3">
              <input
                type="checkbox"
                checked={settings.auto_kick_active}
                onChange={(e) => setSettings({ ...settings, auto_kick_active: e.target.checked })}
              />
              <span>
                Putus sesi PPP aktif secara otomatis (`/ppp/active/remove`) saat isolir maupun buka isolir agar profile langsung berubah di router
              </span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setShowConfigModal(false)}
              className="px-4 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-sm cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-sm font-semibold cursor-pointer"
            >
              {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Terapkan Periode Pembayaran Secara Massal */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-3">
        <div>
          <h2 className="text-base font-semibold">Aktifkan Periode Pembayaran Massal</h2>
          <p className="text-xs text-slate-400">
            Terapkan periode jatuh tempo otomatis ke semua pelanggan sekaligus sesuai aturan global di atas (tanpa perlu mengatur pelanggan satu per satu).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <select
            value={bulkMonths}
            onChange={(e) => setBulkMonths(Number(e.target.value))}
            className="px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
          >
            <option value={1}>1 Periode Berjalan</option>
            <option value={2}>2 Periode</option>
            <option value={3}>3 Periode</option>
          </select>
          <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={bulkOnlyUnconfigured}
              onChange={(e) => setBulkOnlyUnconfigured(e.target.checked)}
            />
            <span>Hanya pelanggan yang belum memiliki periode aktif</span>
          </label>
          <button
            type="button"
            onClick={async () => {
              setErrMsg(null);
              try {
                const res = await api<{ updated_count: number }>(`/api/routers/${rid}/ppp/secrets/bulk-period`, {
                  method: 'POST',
                  body: JSON.stringify({ months: bulkMonths, only_unconfigured: bulkOnlyUnconfigured }),
                });
                setStatusMsg(`${res.updated_count} pelanggan PPPoE berhasil diatur periode pembayarannya.`);
                await load();
              } catch (err: unknown) {
                setErrMsg(err instanceof Error ? err.message : 'Gagal menerapkan periode massal');
              }
            }}
            className="px-4 py-2 rounded-xs bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold cursor-pointer"
          >
            Terapkan ke Pelanggan
          </button>
        </div>
      </div>

      {/* Monitoring Status & Aksi Pelanggan PPPoE */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Status Periode &amp; Isolir Pelanggan ({filteredSecrets.length})</h2>
            <p className="text-xs text-slate-400">
              Catat perpanjangan pembayaran (+1 periode), kecualikan VIP, atau isolir/buka isolir dari satu tempat.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
              <input
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="Cari secret / nama..."
                className="pl-9 pr-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-xs"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | PppBillingStatus)}
              className="px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-xs"
            >
              <option value="all">Semua Status</option>
              <option value="active">Aktif</option>
              <option value="grace_period">Masa Tenggang</option>
              <option value="overdue_isolate">Siap Isolir</option>
              <option value="isolated">Terisolir</option>
              <option value="exempt">Bebas Isolir (VIP)</option>
              <option value="unconfigured">Belum Diatur</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800 text-xs">
              <tr>
                <th className="p-3">Aksi Cepat</th>
                <th className="p-3">Username PPP</th>
                <th className="p-3">Pelanggan</th>
                <th className="p-3">Profile Saat Ini</th>
                <th className="p-3">Berlaku Sampai</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {secretsPagination.paginatedItems.map((s) => (
                <tr key={s.id} className="hover:bg-slate-800/30">
                  <td className="p-3 flex items-center gap-2.5">
                    <button
                      title="Bayar / Perpanjang 1 Periode"
                      onClick={async () => {
                        setErrMsg(null);
                        try {
                          const res = await api<{ unisolated: boolean; paid_until: string }>(
                            `/api/routers/${rid}/ppp/secrets/${encodeURIComponent(s.id)}/pay`,
                            { method: 'POST', body: JSON.stringify({ months: 1 }) },
                          );
                          setStatusMsg(
                            res.unisolated
                              ? `${s.name} lunas hingga ${toDateInputValue(res.paid_until)} & isolir otomatis dibuka.`
                              : `${s.name} diperpanjang hingga ${toDateInputValue(res.paid_until)}.`,
                          );
                          await load();
                        } catch (err: unknown) {
                          setErrMsg(err instanceof Error ? err.message : 'Gagal mencatat pembayaran');
                        }
                      }}
                      className="text-emerald-400 hover:text-emerald-300 cursor-pointer"
                    >
                      <CalendarCheck className="w-4 h-4" />
                    </button>
                    <button
                      title={s.is_isolated ? 'Buka Isolir Manual' : 'Isolir Manual'}
                      onClick={async () => {
                        setErrMsg(null);
                        try {
                          const act = s.is_isolated ? 'unisolir' : 'isolir';
                          await api(`/api/routers/${rid}/ppp/secrets/${encodeURIComponent(s.id)}/isolir?action=${act}`, {
                            method: 'POST',
                          });
                          setStatusMsg(s.is_isolated ? `Isolir ${s.name} dibuka.` : `${s.name} diisolir.`);
                          await load();
                        } catch (err: unknown) {
                          setErrMsg(err instanceof Error ? err.message : 'Gagal mengubah status isolir');
                        }
                      }}
                      className={`${s.is_isolated ? 'text-cyan-400' : 'text-orange-400'} cursor-pointer`}
                    >
                      {s.is_isolated ? <ShieldCheck className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
                    </button>
                    <button
                      title={s.auto_isolir_exempt ? 'Hapus pengecualian VIP' : 'Kecualikan dari Auto Isolir (VIP)'}
                      onClick={() => handleToggleExempt(s)}
                      className={`${s.auto_isolir_exempt ? 'text-sky-400' : 'text-slate-500 hover:text-slate-300'} cursor-pointer`}
                    >
                      <ShieldOff className="w-4 h-4" />
                    </button>
                  </td>
                  <td className="p-3 font-medium">{s.name}</td>
                  <td className="p-3 text-xs">
                    <div className="text-slate-200">{s.nama_pengguna || '—'}</div>
                    {s.no_hp && <div className="text-slate-400">{s.no_hp}</div>}
                  </td>
                  <td className="p-3 text-xs">
                    <span>{s.profile}</span>
                    {s.is_isolated && s.original_profile && (
                      <span className="block text-[11px] text-slate-400">
                        Asli: {s.original_profile}
                      </span>
                    )}
                  </td>
                  <td className="p-3 text-xs text-slate-300">
                    {s.paid_until ? toDateInputValue(s.paid_until) : '—'}
                  </td>
                  <td className="p-3">{billingStatusBadge(s.billing_status, s.is_isolated)}</td>
                </tr>
              ))}
              {filteredSecrets.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-500 text-xs">
                    Tidak ada pelanggan PPPoE yang sesuai filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <TablePagination
            page={secretsPagination.page}
            pageSize={secretsPagination.pageSize}
            totalItems={secretsPagination.totalItems}
            totalPages={secretsPagination.totalPages}
            startItem={secretsPagination.startItem}
            endItem={secretsPagination.endItem}
            onPageChange={secretsPagination.setPage}
            onPageSizeChange={secretsPagination.setPageSize}
          />
        </div>
      </div>

      {/* Riwayat Aktivitas Isolir & Pembayaran */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-3">
        <h2 className="text-base font-semibold">Riwayat Eksekusi Auto Isolir &amp; Pembayaran ({logs.length})</h2>
        <div className="border border-slate-800 rounded-xs overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-2.5">Waktu</th>
                <th className="p-2.5">Secret</th>
                <th className="p-2.5">Aksi</th>
                <th className="p-2.5">Profile</th>
                <th className="p-2.5">Keterangan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {logsPagination.paginatedItems.map((l) => (
                <tr key={l.id}>
                  <td className="p-2.5 text-slate-400 whitespace-nowrap">
                    {new Date(l.created_at).toLocaleString('id-ID')}
                  </td>
                  <td className="p-2.5 font-medium">{l.secret_name}</td>
                  <td className="p-2.5">
                    <span
                      className={`px-1.5 py-0.5 rounded-xs font-medium ${
                        l.action === 'isolir'
                          ? 'bg-rose-950 text-rose-300'
                          : l.action === 'unisolir'
                          ? 'bg-emerald-950 text-emerald-300'
                          : 'bg-sky-950 text-sky-300'
                      }`}
                    >
                      {l.action}
                    </span>
                  </td>
                  <td className="p-2.5 text-slate-300">
                    {l.previous_profile || '—'} → {l.new_profile || '—'}
                  </td>
                  <td className="p-2.5 text-slate-400">{l.reason}</td>
                </tr>
              ))}
              {logs.length === 0 && (
                <tr>
                  <td colSpan={5} className="p-4 text-center text-slate-500">
                    Belum ada aktivitas isolir atau perpanjangan periode.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <TablePagination
            page={logsPagination.page}
            pageSize={logsPagination.pageSize}
            totalItems={logsPagination.totalItems}
            totalPages={logsPagination.totalPages}
            startItem={logsPagination.startItem}
            endItem={logsPagination.endItem}
            onPageChange={logsPagination.setPage}
            onPageSizeChange={logsPagination.setPageSize}
          />
        </div>
      </div>
    </div>
  );
};
