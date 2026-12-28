import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Activity,
  Cable,
  Calendar,
  Cpu,
  DollarSign,
  LineChart as LineChartIcon,
  MapPin,
  Network,
  Power,
  RefreshCw,
  Search,
  Server,
  Shield,
  Thermometer,
  Ticket,
  Users,
  Wifi,
  WifiOff,
  Zap,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Badge, DataColumn, DataTable } from '../components';
import { RebootReconnectModal } from '../components/RebootReconnectModal';
import { useRouterTelemetry } from '../hooks/useRouterTelemetry';
import {
  api,
  formatBps,
  formatCurrency,
  PppSecret,
  RouterHistoryResponse,
  RouterItem,
} from '../lib/api';

type InactiveFilter = 'all' | 'offline' | 'isolated' | 'disabled';

export const DashboardPage: React.FC = () => {
  const { routerId } = useParams();
  const rid = routerId ? Number(routerId) : null;
  const { connected, iface, traffic, resource, stats, pppStats, logs, error, switchInterface } =
    useRouterTelemetry(rid);

  const [router, setRouter] = useState<RouterItem | null>(null);
  const [interfaces, setInterfaces] = useState<string[]>([]);
  const [income, setIncome] = useState({
    today_count: 0,
    today_income: 0,
    month_count: 0,
    month_income: 0,
  });
  const [pppSecrets, setPppSecrets] = useState<PppSecret[]>([]);
  const [activePppNames, setActivePppNames] = useState<string[]>([]);
  const [pppLoading, setPppLoading] = useState(false);
  const [pppFetchError, setPppFetchError] = useState<string | null>(null);
  const [pppSearch, setPppSearch] = useState('');
  const [pppFilter, setPppFilter] = useState<InactiveFilter>('all');
  const [rebooting, setRebooting] = useState(false);
  const [showRebootModal, setShowRebootModal] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [chartMode, setChartMode] = useState<'live' | 'history'>('live');
  const [historyRange, setHistoryRange] = useState<'1h' | '6h' | '24h' | '7d' | '30d'>('24h');
  const [historyData, setHistoryData] = useState<RouterHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  const handleReboot = async () => {
    if (!rid) return;
    const targetName = router?.hotspot_name || router?.session_name || `#${rid}`;
    if (!confirm(`Yakin ingin reboot MikroTik "${targetName}" sekarang?`)) return;
    setRebooting(true);
    setActionMsg(null);
    try {
      await api(`/api/routers/${rid}/system/reboot`, { method: 'POST' });
      setActionMsg(`Perintah reboot terkirim ke ${targetName}. Menunggu router kembali online...`);
      setShowRebootModal(true);
    } catch (err: unknown) {
      setActionMsg(err instanceof Error ? err.message : 'Gagal mengirim perintah reboot.');
    } finally {
      setRebooting(false);
    }
  };

  const loadInactivePpp = useCallback(
    async (silent = false) => {
      if (!rid) return;
      if (!silent) setPppLoading(true);
      try {
        const [secretsRes, activeRes] = await Promise.all([
          api<PppSecret[]>(`/api/routers/${rid}/ppp/secrets`),
          api<Array<Record<string, string>>>(`/api/routers/${rid}/ppp/active`),
        ]);
        setPppSecrets(secretsRes);
        setActivePppNames(
          activeRes.map((r) => (r.name || '').trim().toLowerCase()).filter(Boolean),
        );
        setPppFetchError(null);
      } catch (err: unknown) {
        setPppFetchError(
          err instanceof Error
            ? err.message
            : 'Gagal memuat sesi aktif PPPoE dari MikroTik.',
        );
      } finally {
        if (!silent) setPppLoading(false);
      }
    },
    [rid],
  );

  useEffect(() => {
    if (!rid) return;
    api<RouterItem>(`/api/routers/${rid}`).then(setRouter).catch(() => {});
    api<Array<{ name: string }>>(`/api/routers/${rid}/interfaces`)
      .then((rows) => setInterfaces(rows.map((r) => r.name).filter(Boolean)))
      .catch(() => {});
    api<typeof income>(`/api/routers/${rid}/reports/live`)
      .then(setIncome)
      .catch(() => {});
    loadInactivePpp(false);
    const timer = window.setInterval(() => loadInactivePpp(true), 30000);
    return () => window.clearInterval(timer);
  }, [rid, loadInactivePpp]);

  useEffect(() => {
    if (!rid || chartMode !== 'history') return;
    setHistoryLoading(true);
    api<RouterHistoryResponse>(`/api/noc/routers/${rid}/history?range=${historyRange}`)
      .then(setHistoryData)
      .catch(() => {})
      .finally(() => setHistoryLoading(false));
  }, [rid, chartMode, historyRange]);

  const historyChartRows = useMemo(
    () =>
      (historyData?.samples || []).map((s) => {
        const d = new Date(s.recorded_at);
        const time =
          historyRange === '7d' || historyRange === '30d'
            ? d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })
            : d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false });
        return {
          time,
          tx: s.tx_bps ?? 0,
          rx: s.rx_bps ?? 0,
          cpu: s.cpu_load ?? 0,
          mem: s.memory_used_pct ?? 0,
          latency: s.latency_ms ?? 0,
          temp: s.temperature_c ?? null,
        };
      }),
    [historyData, historyRange],
  );

  const cur = router?.currency || 'Rp';

  const inactivePppList = useMemo(() => {
    if (pppFetchError) return [];
    const activeSet = new Set(activePppNames);
    return pppSecrets.filter((s) => {
      const svc = (s.service || 'pppoe').trim().toLowerCase();
      if (svc !== '' && svc !== 'pppoe' && svc !== 'any') return false;
      return !activeSet.has(s.name.trim().toLowerCase());
    });
  }, [pppSecrets, activePppNames, pppFetchError]);

  const filteredInactivePpp = useMemo(() => {
    const q = pppSearch.trim().toLowerCase();
    return inactivePppList.filter((s) => {
      if (pppFilter === 'isolated' && !s.is_isolated) return false;
      if (pppFilter === 'disabled' && !s.disabled) return false;
      if (pppFilter === 'offline' && (s.is_isolated || s.disabled)) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        (s.nama_pengguna || '').toLowerCase().includes(q) ||
        (s.no_hp || '').toLowerCase().includes(q) ||
        (s.alamat || '').toLowerCase().includes(q) ||
        s.profile.toLowerCase().includes(q) ||
        (s.comment || '').toLowerCase().includes(q)
      );
    });
  }, [inactivePppList, pppSearch, pppFilter]);

  const inactiveColumns: DataColumn<PppSecret>[] = [
    {
      key: 'name',
      header: 'Username PPP',
      render: (s) => (
        <div className="space-y-1">
          <div className="font-mono font-semibold text-white">{s.name}</div>
          <div className="flex flex-wrap gap-1">
            {s.is_free && (
              <span className="px-1.5 py-0.5 rounded-xs text-[10px] font-semibold bg-purple-950 text-purple-300 border border-purple-800/70">
                BEBAS BIAYA
              </span>
            )}
            {s.is_isolated && <Badge tone="danger">TERISOLIR</Badge>}
            {s.disabled && <Badge tone="warning">DISABLED</Badge>}
          </div>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Pelanggan & Kontak',
      render: (s) => (
        <div>
          <div className="text-slate-200 font-medium">{s.nama_pengguna || '—'}</div>
          {s.no_hp && <div className="text-[11px] text-slate-400">{s.no_hp}</div>}
          {s.alamat && <div className="text-[11px] text-slate-500 max-w-xs truncate">{s.alamat}</div>}
        </div>
      ),
    },
    {
      key: 'profile',
      header: 'Paket / Profile',
      render: (s) => (
        <div>
          <span className="px-1.5 py-0.5 rounded-xs bg-slate-800 text-sky-300 font-mono text-[11px]">
            {s.profile || 'default'}
          </span>
          {s.monthly_price ? (
            <div className="text-[11px] text-slate-400 mt-0.5">
              {formatCurrency(s.monthly_price, cur)}/bln
            </div>
          ) : null}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status Koneksi',
      render: (s) =>
        s.disabled ? (
          <Badge tone="warning">Disabled</Badge>
        ) : s.is_isolated ? (
          <Badge tone="danger">Terisolir (Offline)</Badge>
        ) : (
          <Badge tone="neutral">Offline / Nonaktif</Badge>
        ),
    },
    {
      key: 'billing',
      header: 'Status Billing',
      render: (s) => {
        if (s.is_free) {
          return (
            <span className="px-1.5 py-0.5 rounded-xs text-[10px] font-medium bg-purple-950 text-purple-300 border border-purple-800/70">
              Bebas Biaya
            </span>
          );
        }
        switch (s.billing_status) {
          case 'isolated':
            return <Badge tone="danger">Terisolir</Badge>;
          case 'overdue_isolate':
            return <Badge tone="danger">Lewat Jatuh Tempo</Badge>;
          case 'grace_period':
            return <Badge tone="warning">Masa Tenggang</Badge>;
          case 'active':
            return <Badge tone="success">Aktif (Terbayar)</Badge>;
          case 'exempt':
            return <Badge tone="info">Bebas Isolir</Badge>;
          default:
            return <Badge tone="neutral">Belum Diatur</Badge>;
        }
      },
    },
    {
      key: 'info',
      header: 'Remote IP / Catatan',
      render: (s) => (
        <div className="text-[11px] text-slate-400">
          <div>{s.remote_address || '—'}</div>
          {s.comment && <div className="text-slate-500 max-w-xs truncate">{s.comment}</div>}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <RebootReconnectModal
          open={showRebootModal}
          routerId={rid}
          routerName={router?.hotspot_name || router?.session_name || `Router #${rid}`}
          onClose={() => setShowRebootModal(false)}
          onReconnected={(reconnectedId, latencyMs) => {
            setActionMsg(
              `MikroTik #${reconnectedId} tersambung kembali${latencyMs != null ? ` (${latencyMs} ms)` : ''}.`,
            );
            api<RouterItem>(`/api/routers/${reconnectedId}`).then(setRouter).catch(() => {});
            api<Array<{ name: string }>>(`/api/routers/${reconnectedId}/interfaces`)
              .then((rows) => setInterfaces(rows.map((r) => r.name).filter(Boolean)))
              .catch(() => {});
            api<typeof income>(`/api/routers/${reconnectedId}/reports/live`)
              .then(setIncome)
              .catch(() => {});
            loadInactivePpp(false);
          }}
        />
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            Dashboard {router?.hotspot_name || ''}
            <span
              className={`text-xs px-2 py-0.5 rounded-xs border ${
                connected
                  ? 'bg-emerald-950/70 border-emerald-700 text-emerald-300'
                  : 'bg-amber-950/70 border-amber-700 text-amber-300'
              }`}
            >
              {connected ? 'WS Live' : 'Connecting...'}
            </span>
          </h1>
          {error && <p className="text-xs text-rose-400 mt-1">{error}</p>}
          {actionMsg && <p className="text-xs text-amber-300 mt-1">{actionMsg}</p>}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleReboot}
            disabled={rebooting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
          >
            <Power className="w-3.5 h-3.5" /> {rebooting ? 'Rebooting...' : 'Reboot MikroTik'}
          </button>
        </div>
      </div>

      {/* Row 1: Router System Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 flex items-center gap-3">
          <div className="p-3 rounded-xs bg-sky-500/10 text-sky-400">
            <Calendar className="w-5 h-5" />
          </div>
          <div className="text-sm">
            <div className="text-slate-400 text-xs">System Date & Time</div>
            <div className="font-semibold">
              {resource ? `${resource.date} ${resource.time}` : '—'}
            </div>
            <div className="text-xs text-slate-400">Uptime: {resource?.uptime || '—'}</div>
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 flex items-center gap-3">
          <div className="p-3 rounded-xs bg-indigo-500/10 text-indigo-400">
            <Server className="w-5 h-5" />
          </div>
          <div className="text-sm">
            <div className="text-slate-400 text-xs">Hardware & RouterOS</div>
            <div className="font-semibold">
              {resource ? `${resource.board_name} (${resource.model || 'CHR/x86'})` : '—'}
            </div>
            <div className="text-xs text-slate-400">RouterOS: {resource?.version || '—'}</div>
          </div>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 flex items-center gap-3">
          <div className="p-3 rounded-xs bg-emerald-500/10 text-emerald-400">
            <Cpu className="w-5 h-5" />
          </div>
          <div className="text-sm min-w-0">
            <div className="text-slate-400 text-xs">Resources &amp; Hardware Health</div>
            <div className="font-semibold flex flex-wrap items-center gap-2">
              <span>CPU: {resource ? `${resource.cpu_load}%` : router?.last_cpu_load != null ? `${router.last_cpu_load}%` : '—'}</span>
              {(resource?.temperature_c ?? router?.last_temperature_c) != null && (
                <span className="inline-flex items-center gap-0.5 text-amber-300 text-xs">
                  <Thermometer className="w-3.5 h-3.5" />
                  {(resource?.temperature_c ?? router?.last_temperature_c)!.toFixed(1)}°C
                </span>
              )}
              {(resource?.voltage_v ?? router?.last_voltage_v) != null && (
                <span className="inline-flex items-center gap-0.5 text-sky-300 text-xs">
                  <Zap className="w-3.5 h-3.5" />
                  {(resource?.voltage_v ?? router?.last_voltage_v)!.toFixed(1)}V
                </span>
              )}
            </div>
            <div className="text-xs text-slate-400">
              RAM: {resource?.free_memory || '—'} | HDD: {resource?.free_hdd || '—'}
              {router?.last_latency_ms != null ? ` | ${router.last_latency_ms} ms` : ''}
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Monitoring-First Action Cards & Traffic/History */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Link
              to={`/r/${rid}/ppp`}
              className="bg-indigo-600/20 border border-indigo-500/30 hover:border-indigo-400 rounded-xs p-4 transition"
            >
              <div className="text-2xl font-bold">{pppStats.active_count}</div>
              <div className="text-xs text-indigo-300 flex items-center gap-1 mt-1">
                <Shield className="w-3.5 h-3.5" /> PPPoE Active ({pppStats.total_secrets})
              </div>
            </Link>
            <Link
              to={`/r/${rid}/vlans`}
              className="bg-sky-600/20 border border-sky-500/30 hover:border-sky-400 rounded-xs p-4 transition"
            >
              <div className="text-lg font-bold">VLAN</div>
              <div className="text-xs text-sky-300 flex items-center gap-1 mt-1">
                <Network className="w-3.5 h-3.5" /> Monitoring VLAN
              </div>
            </Link>
            <Link
              to={`/r/${rid}/olts`}
              className="bg-emerald-600/20 border border-emerald-500/30 hover:border-emerald-400 rounded-xs p-4 transition"
            >
              <div className="text-lg font-bold">OLT</div>
              <div className="text-xs text-emerald-300 flex items-center gap-1 mt-1">
                <Cable className="w-3.5 h-3.5" /> OLT &amp; Redaman ONU
              </div>
            </Link>
            <Link
              to="/topology"
              className="bg-purple-600/20 border border-purple-500/30 hover:border-purple-400 rounded-xs p-4 transition"
            >
              <div className="text-lg font-bold">NOC</div>
              <div className="text-xs text-purple-300 flex items-center gap-1 mt-1">
                <MapPin className="w-3.5 h-3.5" /> Peta &amp; Topologi
              </div>
            </Link>
          </div>

          {router?.hotspot_enabled !== false && (
            <div className="grid grid-cols-3 gap-3">
              <Link
                to={`/r/${rid}/active`}
                className="bg-slate-900 border border-slate-800 hover:border-sky-500/50 rounded-xs p-3 flex items-center justify-between transition"
              >
                <span className="text-xs text-slate-400 flex items-center gap-1.5">
                  <Wifi className="w-3.5 h-3.5 text-sky-400" /> Hotspot Active
                </span>
                <span className="font-bold text-white">{stats.active_count}</span>
              </Link>
              <Link
                to={`/r/${rid}/users`}
                className="bg-slate-900 border border-slate-800 hover:border-emerald-500/50 rounded-xs p-3 flex items-center justify-between transition"
              >
                <span className="text-xs text-slate-400 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-emerald-400" /> Hotspot Users
                </span>
                <span className="font-bold text-white">{stats.total_users}</span>
              </Link>
              <Link
                to={`/r/${rid}/users?action=generate`}
                className="bg-slate-900 border border-slate-800 hover:border-rose-500/50 rounded-xs p-3 flex items-center justify-between transition"
              >
                <span className="text-xs text-slate-400 flex items-center gap-1.5">
                  <Ticket className="w-3.5 h-3.5 text-rose-400" /> Voucher
                </span>
                <span className="text-xs text-rose-300 font-semibold">Generate →</span>
              </Link>
            </div>
          )}

          {/* Live vs Historical Traffic & Resource Chart */}
          <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold flex items-center gap-2 text-sm">
                {chartMode === 'live' ? (
                  <>
                    <Activity className="w-4 h-4 text-sky-400" />
                    Live Traffic ({iface || 'Loading...'})
                  </>
                ) : (
                  <>
                    <LineChartIcon className="w-4 h-4 text-indigo-400" />
                    Grafik Historis ({historyRange.toUpperCase()})
                  </>
                )}
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="flex bg-slate-950 p-0.5 rounded-xs border border-slate-800">
                  <button
                    type="button"
                    onClick={() => setChartMode('live')}
                    className={`px-2.5 py-1 rounded-xs cursor-pointer ${
                      chartMode === 'live' ? 'bg-sky-600 text-white font-semibold' : 'text-slate-400'
                    }`}
                  >
                    Live WS
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMode('history')}
                    className={`px-2.5 py-1 rounded-xs cursor-pointer ${
                      chartMode === 'history' ? 'bg-indigo-600 text-white font-semibold' : 'text-slate-400'
                    }`}
                  >
                    Historis
                  </button>
                </div>

                {chartMode === 'live' && interfaces.length > 0 && (
                  <select
                    value={iface}
                    onChange={(e) => switchInterface(e.target.value)}
                    className="bg-slate-950 border border-slate-700 rounded-xs px-2.5 py-1 text-xs"
                  >
                    {interfaces.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                )}

                {chartMode === 'history' && (
                  <div className="flex gap-1">
                    {(['1h', '6h', '24h', '7d', '30d'] as const).map((rng) => (
                      <button
                        key={rng}
                        type="button"
                        onClick={() => setHistoryRange(rng)}
                        className={`px-2 py-1 rounded-xs cursor-pointer ${
                          historyRange === rng
                            ? 'bg-sky-600 text-white font-semibold'
                            : 'bg-slate-950 border border-slate-800 text-slate-400'
                        }`}
                      >
                        {rng}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {chartMode === 'live' ? (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={traffic}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="time" stroke="#64748b" fontSize={11} />
                    <YAxis
                      stroke="#64748b"
                      fontSize={11}
                      tickFormatter={(v) => formatBps(Number(v))}
                    />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155' }}
                      formatter={(value: unknown) => formatBps(Number(value))}
                    />
                    <Area type="monotone" dataKey="tx" name="Tx" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.2} />
                    <Area type="monotone" dataKey="rx" name="Rx" stroke="#34d399" fill="#34d399" fillOpacity={0.2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : historyLoading ? (
              <div className="h-64 flex items-center justify-center text-xs text-slate-400">
                Memuat data historis router...
              </div>
            ) : historyChartRows.length === 0 ? (
              <div className="h-64 flex items-center justify-center text-xs text-slate-500 text-center px-6">
                Belum ada sampel historis pada rentang ini. Background NOC Poller merekam otomatis setiap 60 detik.
              </div>
            ) : (
              <div className="space-y-4">
                {historyData?.summary && (
                  <div className="flex flex-wrap gap-4 text-xs text-slate-300 bg-slate-950 border border-slate-800 rounded-xs px-3 py-2">
                    <span>Uptime: <strong>{historyData.summary.uptime_pct ?? '—'}%</strong></span>
                    <span>Avg Latency: <strong>{historyData.summary.avg_latency_ms ?? '—'} ms</strong></span>
                    <span>Peak CPU: <strong>{historyData.summary.peak_cpu ?? '—'}%</strong></span>
                    {historyData.summary.peak_temp_c != null && (
                      <span>Peak Suhu: <strong>{historyData.summary.peak_temp_c.toFixed(1)}°C</strong></span>
                    )}
                  </div>
                )}
                <div className="h-48 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={historyChartRows}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="time" stroke="#64748b" fontSize={10} />
                      <YAxis stroke="#64748b" fontSize={10} tickFormatter={(v) => formatBps(Number(v))} />
                      <Tooltip
                        contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: 12 }}
                        formatter={(value: unknown) => formatBps(Number(value))}
                      />
                      <Area type="monotone" dataKey="tx" name="Tx" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.2} />
                      <Area type="monotone" dataKey="rx" name="Rx" stroke="#34d399" fill="#34d399" fillOpacity={0.2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
                <div className="h-40 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={historyChartRows}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="time" stroke="#64748b" fontSize={10} />
                      <YAxis stroke="#64748b" fontSize={10} domain={[0, 100]} />
                      <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: 12 }} />
                      <ReferenceLine y={85} stroke="#f43f5e" strokeDasharray="3 3" />
                      <Line type="monotone" dataKey="cpu" name="CPU %" stroke="#f59e0b" dot={false} strokeWidth={2} />
                      <Line type="monotone" dataKey="mem" name="RAM %" stroke="#818cf8" dot={false} strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Optional Voucher Income + Router Logs */}
        <div className="space-y-6">
          {router?.hotspot_enabled !== false && router?.live_report !== false && (
            <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 flex items-center gap-3">
              <div className="p-3 rounded-xs bg-emerald-500/10 text-emerald-400">
                <DollarSign className="w-5 h-5" />
              </div>
              <div className="text-sm">
                <div className="text-slate-400 text-xs">Income Voucher (Synced DB)</div>
                <div className="font-semibold">
                  Hari ini ({income.today_count} vcr): {formatCurrency(income.today_income, cur)}
                </div>
                <div className="text-xs text-slate-300">
                  Bulan ini ({income.month_count} vcr): {formatCurrency(income.month_income, cur)}
                </div>
              </div>
            </div>
          )}

          <div className="bg-slate-900 border border-slate-800 rounded-xs p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-sm">Hotspot Log (20 Terbaru)</h3>
              <Link to={`/r/${rid}/active`} className="text-xs text-sky-400 hover:underline">
                Lihat Semua
              </Link>
            </div>
            <div className="max-h-72 overflow-y-auto space-y-2 text-xs">
              {logs.map((l, idx) => (
                <div key={idx} className="p-2 rounded-xs bg-slate-950 border border-slate-800/80">
                  <div className="flex justify-between text-slate-400">
                    <span className="font-medium text-sky-300">{l.user_ip}</span>
                    <span>{l.time}</span>
                  </div>
                  <div className="text-slate-300 mt-0.5">{l.message}</div>
                </div>
              ))}
              {logs.length === 0 && (
                <p className="text-slate-500 text-center py-6">Menunggu log dari WebSocket...</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: Pelanggan PPPoE Nonaktif (Di bawah statistik traffic) */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 border border-slate-800 rounded-xs p-4">
          <div>
            <h2 className="font-semibold text-base flex items-center gap-2">
              <WifiOff className="w-4 h-4 text-rose-400" />
              Pelanggan PPPoE Nonaktif ({pppFetchError ? '—' : filteredInactivePpp.length})
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Daftar secret PPPoE yang sedang tidak terkoneksi di MikroTik (offline, terisolir, atau disabled).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
              <input
                placeholder="Cari nama, username, HP, profil..."
                value={pppSearch}
                onChange={(e) => setPppSearch(e.target.value)}
                className="pl-8 pr-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 w-60"
              />
            </div>
            <select
              value={pppFilter}
              onChange={(e) => setPppFilter(e.target.value as InactiveFilter)}
              className="px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
            >
              <option value="all">Semua Nonaktif ({inactivePppList.length})</option>
              <option value="offline">Offline Biasa</option>
              <option value="isolated">Terisolir</option>
              <option value="disabled">Disabled</option>
            </select>
            <button
              type="button"
              onClick={() => loadInactivePpp(false)}
              disabled={pppLoading}
              className="flex items-center gap-1 px-3 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${pppLoading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <Link
              to={`/r/${rid}/ppp`}
              className="px-3 py-1.5 rounded-xs bg-indigo-600/20 border border-indigo-500/40 text-indigo-300 hover:border-indigo-400 font-medium"
            >
              Kelola PPP
            </Link>
          </div>
        </div>

        {pppFetchError ? (
          <div className="p-4 rounded-xs bg-amber-950/50 border border-amber-800 text-amber-200 text-xs flex items-center justify-between gap-3">
            <span>Tidak dapat memuat daftar PPPoE nonaktif: {pppFetchError}</span>
            <button
              type="button"
              onClick={() => loadInactivePpp(false)}
              className="px-3 py-1 rounded-xs bg-amber-800/60 hover:bg-amber-700/70 text-white cursor-pointer"
            >
              Coba Lagi
            </button>
          </div>
        ) : (
          <DataTable
            columns={inactiveColumns}
            data={filteredInactivePpp}
            rowKey={(s) => s.id}
            defaultPageSize={10}
            emptyMessage={
              pppLoading
                ? 'Memeriksa status aktif pelanggan PPPoE dari MikroTik...'
                : 'Semua pelanggan PPPoE saat ini sedang aktif terkoneksi.'
            }
          />
        )}
      </div>
    </div>
  );
};
