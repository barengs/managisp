import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Cable,
  CheckCircle2,
  ExternalLink,
  LineChart as LineChartIcon,
  MapPin,
  Network,
  RefreshCw,
  Server,
  ShieldAlert,
  Thermometer,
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
import {
  api,
  formatBps,
  NetworkIncidentItem,
  NocCriticalOpticalOnu,
  NocOverviewResponse,
  NocRouterRow,
  OltOpticalHistoryResponse,
  RouterHistoryResponse,
} from '../lib/api';
import { AlertBanner, Badge, Modal, PageHeader, StatCard } from '../components';

type HistoryRange = '1h' | '6h' | '24h' | '7d' | '30d';

function healthBadge(status: string) {
  switch (status) {
    case 'online':
    case 'up':
      return <Badge tone="success">Online</Badge>;
    case 'degraded':
      return <Badge tone="warning">Degraded</Badge>;
    case 'down':
    case 'error':
      return <Badge tone="danger">DOWN</Badge>;
    default:
      return <Badge tone="neutral">Belum Dicek</Badge>;
  }
}

function fmtShortTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function fmtChartTick(iso: string, range: HistoryRange): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  if (range === '1h' || range === '6h' || range === '24h') {
    return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  return d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
}

export const NocOverviewPage: React.FC = () => {
  const [data, setData] = useState<NocOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [polling, setPolling] = useState(false);
  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [incidentFilter, setIncidentFilter] = useState<'open' | 'all'>('open');

  // Historical router metrics modal
  const [historyTarget, setHistoryTarget] = useState<NocRouterRow | null>(null);
  const [historyRange, setHistoryRange] = useState<HistoryRange>('24h');
  const [historyData, setHistoryData] = useState<RouterHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);

  // Optical trend modal
  const [opticalTarget, setOpticalTarget] = useState<NocCriticalOpticalOnu | null>(null);
  const [opticalRange, setOpticalRange] = useState<'24h' | '7d' | '30d'>('7d');
  const [opticalData, setOpticalData] = useState<OltOpticalHistoryResponse | null>(null);
  const [opticalLoading, setOpticalLoading] = useState(false);

  const loadOverview = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await api<NocOverviewResponse>('/api/noc/overview');
      setData(res);
      setErrMsg(null);
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal memuat ringkasan NOC');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadOverview(false);
    const timer = window.setInterval(() => loadOverview(true), 30000);
    return () => window.clearInterval(timer);
  }, [loadOverview]);

  const loadRouterHistory = useCallback(async (rid: number, range: HistoryRange) => {
    setHistoryLoading(true);
    try {
      const res = await api<RouterHistoryResponse>(`/api/noc/routers/${rid}/history?range=${range}`);
      setHistoryData(res);
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal memuat histori router');
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (historyTarget) {
      loadRouterHistory(historyTarget.id, historyRange);
    }
  }, [historyTarget, historyRange, loadRouterHistory]);

  const loadOpticalHistory = useCallback(
    async (oltId: number, onuId: number, range: '24h' | '7d' | '30d') => {
      setOpticalLoading(true);
      try {
        const res = await api<OltOpticalHistoryResponse>(
          `/api/noc/olts/${oltId}/optical-history?onu_id=${onuId}&range=${range}`,
        );
        setOpticalData(res);
      } catch (err: unknown) {
        setErrMsg(err instanceof Error ? err.message : 'Gagal memuat histori redaman optik');
      } finally {
        setOpticalLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    if (opticalTarget) {
      loadOpticalHistory(opticalTarget.olt_id, opticalTarget.onu_id, opticalRange);
    }
  }, [opticalTarget, opticalRange, loadOpticalHistory]);

  const handlePollAll = async (routerId?: number) => {
    setPolling(true);
    setMsg(null);
    setErrMsg(null);
    try {
      const q = routerId ? `?router_id=${routerId}` : '';
      const res = await api<{ polled: number }>(`/api/noc/poll${q}`, { method: 'POST' });
      setMsg(
        routerId
          ? `Health check selesai untuk router #${routerId}.`
          : `Health check selesai untuk ${res.polled} router MikroTik.`,
      );
      await loadOverview(true);
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal melakukan health check');
    } finally {
      setPolling(false);
    }
  };

  const handleIncidentAction = async (inc: NetworkIncidentItem, action: 'ack' | 'resolve') => {
    setErrMsg(null);
    try {
      await api(`/api/noc/incidents/${inc.id}/${action}`, { method: 'POST' });
      setMsg(
        action === 'ack'
          ? `Insiden "${inc.title}" ditandai Acknowledged.`
          : `Insiden "${inc.title}" diselesaikan (Resolved).`,
      );
      await loadOverview(true);
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal memperbarui insiden');
    }
  };

  const visibleIncidents = useMemo(() => {
    const list = data?.incidents || [];
    return incidentFilter === 'open' ? list.filter((i) => i.status !== 'resolved') : list;
  }, [data, incidentFilter]);

  const historyChartRows = useMemo(
    () =>
      (historyData?.samples || []).map((s) => ({
        time: fmtChartTick(s.recorded_at, historyRange),
        cpu: s.cpu_load ?? 0,
        mem: s.memory_used_pct ?? 0,
        latency: s.latency_ms ?? 0,
        temp: s.temperature_c ?? null,
        tx: s.tx_bps ?? 0,
        rx: s.rx_bps ?? 0,
      })),
    [historyData, historyRange],
  );

  const opticalChartRows = useMemo(
    () =>
      (opticalData?.samples || []).map((s) => ({
        time: fmtChartTick(s.recorded_at, opticalRange),
        rx: s.rx_power_dbm,
        tx: s.tx_power_dbm,
      })),
    [opticalData, opticalRange],
  );

  const s = data?.summary;

  return (
    <div className="space-y-6">
      <PageHeader
        title="NOC Overview & Network Health"
        subtitle="Pusat pemantauan proaktif seluruh MikroTik, Router via VLAN, OLT/ONU, redaman optik, dan insiden jaringan."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/topology"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xs bg-indigo-600/20 border border-indigo-500/40 text-indigo-300 hover:border-indigo-400 text-xs font-semibold"
            >
              <MapPin className="w-4 h-4" /> Peta &amp; Topologi
            </Link>
            <button
              type="button"
              onClick={() => handlePollAll()}
              disabled={polling}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${polling ? 'animate-spin' : ''}`} />
              {polling ? 'Polling MikroTik...' : 'Poll Semua Sekarang'}
            </button>
          </div>
        }
      />

      {errMsg && <AlertBanner variant="error" message={errMsg} onDismiss={() => setErrMsg(null)} />}
      {msg && <AlertBanner variant="info" message={msg} onDismiss={() => setMsg(null)} />}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <StatCard
          label="MikroTik Online"
          value={s ? `${s.routers_online} / ${s.routers_total}` : '—'}
          subtext={s ? `${s.routers_degraded} degraded • ${s.routers_down} down` : ''}
          tone={s && s.routers_down > 0 ? 'rose' : s && s.routers_degraded > 0 ? 'amber' : 'emerald'}
        />
        <StatCard
          label="Router via VLAN"
          value={s ? `${s.vlans_up} / ${s.vlans_total}` : '—'}
          subtext={s ? `${s.vlans_down} down` : ''}
          tone={s && s.vlans_down > 0 ? 'rose' : 'sky'}
        />
        <StatCard
          label="OLT Online"
          value={s ? `${s.olts_online} / ${s.olts_total}` : '—'}
          subtext={s ? `${s.olts_error} error` : ''}
          tone={s && s.olts_error > 0 ? 'amber' : 'emerald'}
        />
        <StatCard
          label="ONU Online"
          value={s ? `${s.onus_online} / ${s.onus_total}` : '—'}
          subtext={s ? `${s.onus_los} LOS • ${s.onus_dying_gasp} Dying Gasp` : ''}
          tone={s && s.onus_los > 0 ? 'rose' : 'emerald'}
        />
        <StatCard
          label="Redaman Kritis"
          value={s ? `${s.onus_optical_critical}` : '—'}
          subtext={s ? `≤ -27 dBm (${s.onus_optical_warning} warning)` : ''}
          tone={s && s.onus_optical_critical > 0 ? 'rose' : s && s.onus_optical_warning > 0 ? 'amber' : 'sky'}
        />
        <StatCard
          label="Insiden Terbuka"
          value={s ? `${s.incidents_open}` : '—'}
          subtext={s ? `${s.incidents_critical} critical` : ''}
          tone={s && s.incidents_critical > 0 ? 'rose' : s && s.incidents_open > 0 ? 'amber' : 'emerald'}
        />
      </div>

      {/* Active Incidents Panel */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden">
        <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-rose-400" />
            <h2 className="font-semibold text-sm">
              Insiden &amp; Alert Jaringan ({visibleIncidents.length})
            </h2>
          </div>
          <div className="flex items-center gap-1 text-xs">
            <button
              type="button"
              onClick={() => setIncidentFilter('open')}
              className={`px-2.5 py-1 rounded-xs cursor-pointer ${
                incidentFilter === 'open' ? 'bg-rose-600 text-white font-semibold' : 'bg-slate-800 text-slate-300'
              }`}
            >
              Terbuka ({s?.incidents_open ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setIncidentFilter('all')}
              className={`px-2.5 py-1 rounded-xs cursor-pointer ${
                incidentFilter === 'all' ? 'bg-sky-600 text-white font-semibold' : 'bg-slate-800 text-slate-300'
              }`}
            >
              Semua Riwayat
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-800 max-h-72 overflow-y-auto">
          {visibleIncidents.length === 0 ? (
            <div className="p-5 text-center text-xs text-emerald-400 flex items-center justify-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              Tidak ada insiden aktif. Seluruh router &amp; perangkat terpantau normal.
            </div>
          ) : (
            visibleIncidents.map((inc) => (
              <div
                key={inc.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs hover:bg-slate-800/30"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      tone={
                        inc.severity === 'critical'
                          ? 'danger'
                          : inc.severity === 'warning'
                            ? 'warning'
                            : 'info'
                      }
                    >
                      {inc.severity.toUpperCase()}
                    </Badge>
                    <Badge
                      tone={
                        inc.status === 'resolved'
                          ? 'success'
                          : inc.status === 'acknowledged'
                            ? 'info'
                            : 'danger'
                      }
                    >
                      {inc.status.toUpperCase()}
                    </Badge>
                    <span className="font-semibold text-white">{inc.title}</span>
                    <span className="text-sky-300 font-mono">{inc.target_name}</span>
                  </div>
                  <p className="text-slate-300">{inc.message}</p>
                  <div className="text-[11px] text-slate-500">
                    Dibuka: {fmtShortTime(inc.opened_at)}
                    {inc.acknowledged_by ? ` • Ack oleh ${inc.acknowledged_by}` : ''}
                    {inc.resolved_at ? ` • Selesai: ${fmtShortTime(inc.resolved_at)}` : ''}
                  </div>
                </div>

                {inc.status !== 'resolved' && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {inc.status === 'open' && (
                      <button
                        type="button"
                        onClick={() => handleIncidentAction(inc, 'ack')}
                        className="px-2.5 py-1 rounded-xs bg-amber-600/20 border border-amber-500/40 text-amber-300 hover:border-amber-400 cursor-pointer"
                      >
                        Acknowledge
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleIncidentAction(inc, 'resolve')}
                      className="px-2.5 py-1 rounded-xs bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 hover:border-emerald-400 cursor-pointer"
                    >
                      Tandai Selesai
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* MikroTik Fleet Health Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden">
        <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Server className="w-4 h-4 text-sky-400" />
            <h2 className="font-semibold text-sm">
              Kesehatan Armada MikroTik ({data?.routers.length ?? 0})
            </h2>
          </div>
          <Link to="/sessions" className="text-xs text-sky-400 hover:underline">
            Kelola Router / POP →
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-950/60 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Router / POP</th>
                <th className="p-3">Status</th>
                <th className="p-3">CPU &amp; RAM</th>
                <th className="p-3">Suhu &amp; Volt</th>
                <th className="p-3">Latency &amp; Traffic</th>
                <th className="p-3">Sesi Aktif</th>
                <th className="p-3">Uptime / OS</th>
                <th className="p-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {(data?.routers || []).map((r) => (
                <tr key={r.id} className="hover:bg-slate-800/30">
                  <td className="p-3">
                    <div className="font-semibold text-white flex items-center gap-1.5">
                      <span>{r.name}</span>
                      <span className="px-1.5 py-0.5 rounded-xs text-[10px] uppercase bg-slate-800 text-sky-300">
                        {r.device_role || 'pop'}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-400">
                      {r.host}:{r.port}
                      {r.location_name ? ` • ${r.location_name}` : ''}
                    </div>
                    {r.parent_router_name && (
                      <div className="text-[10px] text-slate-500">Uplink: {r.parent_router_name}</div>
                    )}
                    {r.last_health_error && (
                      <div className="text-[10px] text-rose-400 truncate max-w-xs" title={r.last_health_error}>
                        {r.last_health_error}
                      </div>
                    )}
                  </td>
                  <td className="p-3">
                    <div className="space-y-1">
                      {healthBadge(r.health_status)}
                      <div className="text-[10px] text-slate-500">
                        {fmtShortTime(r.last_health_checked_at)}
                      </div>
                    </div>
                  </td>
                  <td className="p-3">
                    <div className="space-y-1 min-w-[96px]">
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-400">CPU</span>
                        <span
                          className={
                            (r.last_cpu_load ?? 0) >= 85
                              ? 'text-rose-400 font-semibold'
                              : 'text-slate-200'
                          }
                        >
                          {r.last_cpu_load != null ? `${r.last_cpu_load}%` : '—'}
                        </span>
                      </div>
                      <div className="flex justify-between text-[11px]">
                        <span className="text-slate-400">RAM</span>
                        <span className="text-slate-200">
                          {r.last_memory_used_pct != null ? `${r.last_memory_used_pct}%` : '—'}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="p-3">
                    <div className="space-y-1 text-[11px]">
                      <div className="flex items-center gap-1">
                        <Thermometer className="w-3 h-3 text-amber-400" />
                        <span
                          className={
                            (r.last_temperature_c ?? 0) >= 65
                              ? 'text-rose-400 font-semibold'
                              : 'text-slate-200'
                          }
                        >
                          {r.last_temperature_c != null ? `${r.last_temperature_c.toFixed(1)}°C` : '—'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <Zap className="w-3 h-3 text-sky-400" />
                        <span className="text-slate-200">
                          {r.last_voltage_v != null ? `${r.last_voltage_v.toFixed(1)}V` : '—'}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="p-3">
                    <div className="text-[11px] space-y-0.5">
                      <div className="text-emerald-300 font-mono">
                        {r.last_latency_ms != null ? `${r.last_latency_ms} ms` : '—'}
                      </div>
                      {r.tx_bps != null || r.rx_bps != null ? (
                        <div className="text-[10px] text-slate-400">
                          ↑ {formatBps(r.tx_bps || 0)} / ↓ {formatBps(r.rx_bps || 0)}
                        </div>
                      ) : null}
                    </div>
                  </td>
                  <td className="p-3 text-[11px]">
                    <div className="text-indigo-300">PPPoE: {r.ppp_active_count ?? '—'}</div>
                    {r.hotspot_enabled && (
                      <div className="text-slate-400">Hotspot: {r.hotspot_active_count ?? '—'}</div>
                    )}
                  </td>
                  <td className="p-3 text-[11px]">
                    <div className="text-slate-200">{r.last_uptime || '—'}</div>
                    <div className="text-[10px] text-slate-500">
                      {r.last_board_name ? `${r.last_board_name} • ` : ''}
                      {r.last_ros_version || ''}
                    </div>
                  </td>
                  <td className="p-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handlePollAll(r.id)}
                        disabled={polling}
                        title="Cek Kesehatan Sekarang"
                        className="p-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setHistoryRange('24h');
                          setHistoryTarget(r);
                        }}
                        title="Lihat Grafik Historis"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-xs bg-indigo-600/20 border border-indigo-500/40 text-indigo-300 hover:border-indigo-400 cursor-pointer"
                      >
                        <LineChartIcon className="w-3.5 h-3.5" /> Historis
                      </button>
                      <Link
                        to={`/r/${r.id}/dashboard`}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-xs bg-sky-600 hover:bg-sky-500 text-white font-medium"
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> Buka
                      </Link>
                    </div>
                  </td>
                </tr>
              ))}
              {!loading && (data?.routers.length ?? 0) === 0 && (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-slate-500">
                    Belum ada router MikroTik terdaftar. Tambahkan router di halaman{' '}
                    <Link to="/sessions" className="text-sky-400 underline">
                      Router / POP
                    </Link>
                    .
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom Grid: OLT/PON + Critical Optical & VLAN Summary */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* OLT PON Health & Critical Optical */}
        <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden">
          <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Cable className="w-4 h-4 text-emerald-400" />
              <h2 className="font-semibold text-sm">OLT, PON Port &amp; Redaman Kritis</h2>
            </div>
            <Link to="/olts" className="text-xs text-sky-400 hover:underline">
              Buka OLT →
            </Link>
          </div>
          <div className="p-4 space-y-4">
            {(data?.pon_summaries || []).length > 0 && (
              <div className="space-y-2">
                <div className="text-[11px] uppercase font-semibold text-slate-400">
                  Ringkasan Per PON Port
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(data?.pon_summaries || []).slice(0, 6).map((p, idx) => (
                    <div
                      key={`${p.olt_id}-${p.pon_port}-${idx}`}
                      className={`p-2.5 rounded-xs border text-xs ${
                        p.mass_los
                          ? 'bg-rose-950/40 border-rose-700'
                          : 'bg-slate-950 border-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white truncate">
                          {p.olt_name} • {p.pon_port}
                        </span>
                        {p.mass_los && <Badge tone="danger">MASS LOS</Badge>}
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-slate-400">
                        <span>
                          Online <strong className="text-emerald-300">{p.online}/{p.total}</strong> • LOS{' '}
                          <strong className={p.los > 0 ? 'text-rose-400' : 'text-slate-300'}>{p.los}</strong>
                        </span>
                        <span className="font-mono">
                          Avg: {p.avg_rx_dbm != null ? `${p.avg_rx_dbm} dBm` : '—'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="text-[11px] uppercase font-semibold text-slate-400 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                ONU Redaman Kritis (≤ -27 dBm)
              </div>
              {(data?.critical_optical_onus || []).length === 0 ? (
                <p className="text-xs text-slate-500 py-3 text-center">
                  Tidak ada ONU dengan redaman kritis saat ini.
                </p>
              ) : (
                <div className="divide-y divide-slate-800 border border-slate-800 rounded-xs max-h-56 overflow-y-auto">
                  {(data?.critical_optical_onus || []).map((onu) => (
                    <div
                      key={onu.onu_id}
                      className="px-3 py-2 flex items-center justify-between gap-2 text-xs bg-slate-950/50"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-white truncate">
                          {onu.customer_name || onu.name || onu.identifier}
                          <span className="text-slate-400 font-mono text-[10px] ml-1.5">
                            {onu.olt_name} ({onu.pon_port}:{onu.onu_index})
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Badge tone="danger">{onu.rx_power_dbm.toFixed(2)} dBm</Badge>
                        <button
                          type="button"
                          onClick={() => {
                            setOpticalRange('7d');
                            setOpticalTarget(onu);
                          }}
                          className="px-2 py-0.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-sky-300 text-[11px] cursor-pointer"
                        >
                          Tren
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* VLAN / Router-via-VLAN Health Summary */}
        <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden">
          <div className="px-4 py-3 bg-slate-950 border-b border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Network className="w-4 h-4 text-sky-400" />
              <h2 className="font-semibold text-sm">
                Status Router via VLAN ({data?.vlans.length ?? 0})
              </h2>
            </div>
            <Link to="/vlans" className="text-xs text-sky-400 hover:underline">
              Kelola VLAN →
            </Link>
          </div>
          <div className="divide-y divide-slate-800 max-h-[340px] overflow-y-auto">
            {(data?.vlans || []).length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                Belum ada VLAN yang terdaftar untuk dipantau.
              </p>
            ) : (
              (data?.vlans || []).map((v) => (
                <div
                  key={v.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-800/30"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded-xs bg-slate-800 text-sky-300 font-mono text-[10px]">
                        VLAN {v.vlan_id}
                      </span>
                      <span className="font-semibold text-white truncate">{v.name}</span>
                      <span className="text-[10px] text-slate-400 uppercase">{v.role}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                      {v.router_name || 'Global'}
                      {v.parent_interface ? ` • ${v.parent_interface}` : ''}
                      {v.monitor_target_ip ? ` • Target: ${v.monitor_target_ip}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {v.last_latency_ms != null && (
                      <span className="font-mono text-[11px] text-emerald-300">
                        {v.last_latency_ms} ms
                      </span>
                    )}
                    {healthBadge(v.status)}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* MODAL: Historical Router Metrics */}
      <Modal
        open={Boolean(historyTarget)}
        onClose={() => setHistoryTarget(null)}
        title={`Grafik Historis: ${historyTarget?.name || ''}`}
        subtitle="Riwayat Traffic, CPU, RAM, Latency, dan Suhu yang direkam otomatis oleh NOC Poller."
        maxWidthClass="max-w-4xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex gap-1 bg-slate-950 p-1 rounded-xs border border-slate-800">
              {(['1h', '6h', '24h', '7d', '30d'] as HistoryRange[]).map((rng) => (
                <button
                  key={rng}
                  type="button"
                  onClick={() => setHistoryRange(rng)}
                  className={`px-2.5 py-1 rounded-xs cursor-pointer ${
                    historyRange === rng ? 'bg-sky-600 text-white font-semibold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {rng.toUpperCase()}
                </button>
              ))}
            </div>
            {historyData?.summary && (
              <div className="flex flex-wrap gap-3 text-slate-300">
                <span>
                  Uptime: <strong>{historyData.summary.uptime_pct ?? '—'}%</strong>
                </span>
                <span>
                  Avg Latency: <strong>{historyData.summary.avg_latency_ms ?? '—'} ms</strong>
                </span>
                <span>
                  Peak CPU: <strong>{historyData.summary.peak_cpu ?? '—'}%</strong>
                </span>
                {historyData.summary.peak_temp_c != null && (
                  <span>
                    Peak Temp: <strong>{historyData.summary.peak_temp_c.toFixed(1)}°C</strong>
                  </span>
                )}
              </div>
            )}
          </div>

          {historyLoading ? (
            <div className="py-12 text-center text-xs text-slate-400">Memuat data historis...</div>
          ) : historyChartRows.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              Belum ada sampel historis pada rentang ini. Klik "Poll Semua Sekarang" atau tunggu siklus poller 60 detik.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="bg-slate-950 border border-slate-800 rounded-xs p-3">
                <div className="text-xs font-semibold text-slate-300 mb-2 flex items-center gap-1.5">
                  <Activity className="w-3.5 h-3.5 text-sky-400" /> Traffic Historis (Tx / Rx)
                </div>
                <div className="h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={historyChartRows}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                      <XAxis dataKey="time" stroke="#64748b" fontSize={10} />
                      <YAxis stroke="#64748b" fontSize={10} tickFormatter={(v) => formatBps(Number(v))} />
                      <Tooltip
                        contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: 12 }}
                        formatter={(v: unknown) => formatBps(Number(v))}
                      />
                      <Area type="monotone" dataKey="tx" name="Tx" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.2} />
                      <Area type="monotone" dataKey="rx" name="Rx" stroke="#34d399" fill="#34d399" fillOpacity={0.2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-slate-950 border border-slate-800 rounded-xs p-3">
                  <div className="text-xs font-semibold text-slate-300 mb-2">CPU (%) &amp; RAM (%)</div>
                  <div className="h-44">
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

                <div className="bg-slate-950 border border-slate-800 rounded-xs p-3">
                  <div className="text-xs font-semibold text-slate-300 mb-2">Latency (ms) &amp; Suhu (°C)</div>
                  <div className="h-44">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={historyChartRows}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                        <XAxis dataKey="time" stroke="#64748b" fontSize={10} />
                        <YAxis stroke="#64748b" fontSize={10} />
                        <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: 12 }} />
                        <Line type="monotone" dataKey="latency" name="Latency (ms)" stroke="#34d399" dot={false} strokeWidth={2} />
                        <Line type="monotone" dataKey="temp" name="Suhu (°C)" stroke="#fb7185" dot={false} strokeWidth={2} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* MODAL: Optical Power Trend */}
      <Modal
        open={Boolean(opticalTarget)}
        onClose={() => setOpticalTarget(null)}
        title={`Tren Redaman Optik: ${opticalTarget?.customer_name || opticalTarget?.name || opticalTarget?.identifier || ''}`}
        subtitle={`${opticalTarget?.olt_name || ''} • PON ${opticalTarget?.pon_port || ''}:${opticalTarget?.onu_index || ''}`}
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex gap-1 bg-slate-950 p-1 rounded-xs border border-slate-800">
              {(['24h', '7d', '30d'] as const).map((rng) => (
                <button
                  key={rng}
                  type="button"
                  onClick={() => setOpticalRange(rng)}
                  className={`px-2.5 py-1 rounded-xs cursor-pointer ${
                    opticalRange === rng ? 'bg-sky-600 text-white font-semibold' : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {rng.toUpperCase()}
                </button>
              ))}
            </div>
            {opticalData?.summary && (
              <div className="flex flex-wrap items-center gap-3">
                <span>
                  Terbaru: <strong>{opticalData.summary.latest_rx_dbm ?? '—'} dBm</strong>
                </span>
                <span>
                  Delta:{' '}
                  <strong
                    className={
                      (opticalData.summary.delta_dbm ?? 0) <= -3
                        ? 'text-rose-400'
                        : 'text-emerald-300'
                    }
                  >
                    {opticalData.summary.delta_dbm != null
                      ? `${opticalData.summary.delta_dbm > 0 ? '+' : ''}${opticalData.summary.delta_dbm} dB`
                      : '—'}
                  </strong>
                </span>
                {opticalData.summary.degraded_alert && <Badge tone="danger">Degradasi Optik</Badge>}
              </div>
            )}
          </div>

          {opticalLoading ? (
            <div className="py-10 text-center text-xs text-slate-400">Memuat riwayat redaman...</div>
          ) : opticalChartRows.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              Belum ada histori redaman tersimpan. Lakukan Sync OLT secara berkala untuk merekam tren dBm.
            </div>
          ) : (
            <div className="h-60 bg-slate-950 border border-slate-800 rounded-xs p-3">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={opticalChartRows}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                  <XAxis dataKey="time" stroke="#64748b" fontSize={10} />
                  <YAxis stroke="#64748b" fontSize={10} domain={[-35, -10]} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155', fontSize: 12 }}
                    formatter={(v: unknown) => `${v} dBm`}
                  />
                  <ReferenceLine y={-25} stroke="#f59e0b" strokeDasharray="3 3" label={{ value: '-25 Warning', fill: '#f59e0b', fontSize: 10 }} />
                  <ReferenceLine y={-27} stroke="#f43f5e" strokeDasharray="3 3" label={{ value: '-27 Kritis', fill: '#f43f5e', fontSize: 10 }} />
                  <Line type="monotone" dataKey="rx" name="RX Power (dBm)" stroke="#38bdf8" strokeWidth={2} dot={{ r: 2 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </Modal>
    </div>
  );
};
