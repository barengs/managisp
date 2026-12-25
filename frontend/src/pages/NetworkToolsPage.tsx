import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Activity, Clock, Lock, Power, RefreshCw, Search, Trash2, Unlock } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useRouterTelemetry } from '../hooks/useRouterTelemetry';
import { api, formatBps } from '../lib/api';
import { AlertBanner } from '../components';
import { RebootReconnectModal } from '../components/RebootReconnectModal';
import { TablePagination, usePagination } from '../components/TablePagination';

type NetTab = 'dhcp' | 'traffic' | 'logs' | 'connections' | 'scheduler' | 'power';

interface MikrotikLogRow {
  id: string;
  time: string;
  topics: string;
  message: string;
}

interface ActiveConnectionRow {
  id: string;
  protocol: string;
  src_address: string;
  dst_address: string;
  reply_src_address: string;
  reply_dst_address: string;
  tcp_state: string;
  connection_mark: string;
  timeout: string;
  orig_bytes: number;
  repl_bytes: number;
  orig_bytes_fmt: string;
  repl_bytes_fmt: string;
  comment: string;
}

const TAB_LABELS: Record<NetTab, string> = {
  dhcp: 'DHCP',
  traffic: 'Traffic',
  logs: 'Log MikroTik',
  connections: 'Active Connections',
  scheduler: 'Scheduler',
  power: 'Power',
};

const topicBadgeClass = (topics: string) => {
  const t = topics.toLowerCase();
  if (t.includes('error') || t.includes('critical')) {
    return 'bg-rose-950 text-rose-300 border-rose-800';
  }
  if (t.includes('warning')) {
    return 'bg-amber-950 text-amber-300 border-amber-800';
  }
  if (t.includes('hotspot') || t.includes('pppoe') || t.includes('ppp')) {
    return 'bg-emerald-950 text-emerald-300 border-emerald-800';
  }
  if (t.includes('firewall') || t.includes('dhcp')) {
    return 'bg-violet-950 text-violet-300 border-violet-800';
  }
  return 'bg-sky-950 text-sky-300 border-sky-800';
};

export const NetworkToolsPage: React.FC = () => {
  const { routerId } = useParams();
  const rid = Number(routerId);
  const [tab, setTab] = useState<NetTab>('dhcp');
  const [leases, setLeases] = useState<Array<Record<string, string>>>([]);
  const [schedulers, setSchedulers] = useState<Array<{
    id: string; name: string; start_date: string; start_time: string;
    interval: string; next_run: string; run_count: string; comment: string; disabled: boolean;
  }>>([]);
  const [interfaces, setInterfaces] = useState<string[]>([]);

  // Log MikroTik state
  const [logs, setLogs] = useState<MikrotikLogRow[]>([]);
  const [logTopic, setLogTopic] = useState('all');
  const [logSearch, setLogSearch] = useState('');
  const [logLimit, setLogLimit] = useState(500);
  const [logAutoRefresh, setLogAutoRefresh] = useState(false);

  // Active Connections state
  const [connections, setConnections] = useState<ActiveConnectionRow[]>([]);
  const [connProto, setConnProto] = useState('all');
  const [connSearch, setConnSearch] = useState('');
  const [connLimit, setConnLimit] = useState(1000);
  const [selectedConnIds, setSelectedConnIds] = useState<string[]>([]);
  const [deletingConns, setDeletingConns] = useState(false);

  const [loading, setLoading] = useState(false);
  const [showRebootModal, setShowRebootModal] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ variant: 'info' | 'success' | 'error'; text: string } | null>(null);

  const { iface, traffic, switchInterface } = useRouterTelemetry(tab === 'traffic' ? rid : null);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return logs.filter((l) => {
      if (logTopic !== 'all') {
        const topicsLower = l.topics.toLowerCase();
        const parts = topicsLower.split(',').map((s) => s.trim());
        if (!parts.includes(logTopic) && !topicsLower.includes(logTopic)) return false;
      }
      if (!q) return true;
      return (
        l.message.toLowerCase().includes(q) ||
        l.topics.toLowerCase().includes(q) ||
        l.time.toLowerCase().includes(q)
      );
    });
  }, [logs, logTopic, logSearch]);

  const availableTopics = useMemo(() => {
    const set = new Set<string>(['system', 'info', 'warning', 'error', 'critical', 'hotspot', 'pppoe', 'ppp', 'firewall', 'dhcp']);
    for (const l of logs) {
      for (const part of l.topics.split(',')) {
        const t = part.trim().toLowerCase();
        if (t) set.add(t);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [logs]);

  const filteredConnections = useMemo(() => {
    const q = connSearch.trim().toLowerCase();
    return connections.filter((c) => {
      if (connProto !== 'all' && c.protocol.toLowerCase() !== connProto) return false;
      if (!q) return true;
      return (
        c.src_address.toLowerCase().includes(q) ||
        c.dst_address.toLowerCase().includes(q) ||
        c.reply_src_address.toLowerCase().includes(q) ||
        c.reply_dst_address.toLowerCase().includes(q) ||
        c.protocol.toLowerCase().includes(q) ||
        c.tcp_state.toLowerCase().includes(q) ||
        c.connection_mark.toLowerCase().includes(q) ||
        c.comment.toLowerCase().includes(q)
      );
    });
  }, [connections, connProto, connSearch]);

  const availableProtocols = useMemo(() => {
    const set = new Set<string>(['tcp', 'udp', 'icmp']);
    for (const c of connections) {
      if (c.protocol) set.add(c.protocol.toLowerCase());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [connections]);

  const leasesPagination = usePagination(leases, 25);
  const logsPagination = usePagination(filteredLogs, 50);
  const connectionsPagination = usePagination(filteredConnections, 50);
  const schedulersPagination = usePagination(schedulers, 25);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (tab === 'dhcp') {
        setLeases(await api(`/api/routers/${rid}/dhcp/leases`));
      } else if (tab === 'scheduler') {
        setSchedulers(await api(`/api/routers/${rid}/system/scheduler`));
      } else if (tab === 'traffic') {
        const rows = await api<Array<{ name: string }>>(`/api/routers/${rid}/interfaces`);
        setInterfaces(rows.map((r) => r.name).filter(Boolean));
      } else if (tab === 'logs') {
        const qs = new URLSearchParams({ limit: String(logLimit) });
        const rows = await api<MikrotikLogRow[]>(`/api/routers/${rid}/system/logs?${qs.toString()}`);
        setLogs(rows);
      } else if (tab === 'connections') {
        const qs = new URLSearchParams({ limit: String(connLimit) });
        const rows = await api<ActiveConnectionRow[]>(`/api/routers/${rid}/firewall/connections?${qs.toString()}`);
        setConnections(rows);
        setSelectedConnIds((prev) => {
          const valid = new Set(rows.map((r) => r.id));
          return prev.filter((id) => valid.has(id));
        });
      }
    } catch (err: unknown) {
      setStatusMsg({
        variant: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat data dari MikroTik',
      });
    } finally {
      setLoading(false);
    }
  }, [rid, tab, logLimit, connLimit]);

  useEffect(() => {
    setStatusMsg(null);
    load();
  }, [load]);

  useEffect(() => {
    if (tab !== 'logs' || !logAutoRefresh) return;
    const timer = window.setInterval(() => {
      load();
    }, 5000);
    return () => clearInterval(timer);
  }, [tab, logAutoRefresh, load]);

  const pageConnIds = useMemo(
    () => connectionsPagination.paginatedItems.map((c) => c.id),
    [connectionsPagination.paginatedItems],
  );
  const allPageSelected =
    pageConnIds.length > 0 && pageConnIds.every((id) => selectedConnIds.includes(id));

  const toggleSelectAllPage = () => {
    if (allPageSelected) {
      const pageSet = new Set(pageConnIds);
      setSelectedConnIds((prev) => prev.filter((id) => !pageSet.has(id)));
    } else {
      setSelectedConnIds((prev) => Array.from(new Set([...prev, ...pageConnIds])));
    }
  };

  const toggleSelectConn = (id: string) => {
    setSelectedConnIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleDeleteConnection = async (conn: ActiveConnectionRow) => {
    if (!confirm(`Hapus active connection ${conn.src_address} → ${conn.dst_address} (${conn.protocol})?`)) {
      return;
    }
    setDeletingConns(true);
    setStatusMsg(null);
    try {
      await api(`/api/routers/${rid}/firewall/connections/${encodeURIComponent(conn.id)}`, {
        method: 'DELETE',
      });
      setStatusMsg({
        variant: 'success',
        text: `Active connection ${conn.src_address} → ${conn.dst_address} berhasil dihapus.`,
      });
      await load();
    } catch (err: unknown) {
      setStatusMsg({
        variant: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus active connection',
      });
    } finally {
      setDeletingConns(false);
    }
  };

  const handleBulkDeleteConnections = async () => {
    if (selectedConnIds.length === 0) return;
    if (!confirm(`Hapus ${selectedConnIds.length} active connection yang dipilih?`)) {
      return;
    }
    setDeletingConns(true);
    setStatusMsg(null);
    try {
      const res = await api<{ deleted: number; failed: number }>(
        `/api/routers/${rid}/firewall/connections/bulk-delete`,
        {
          method: 'POST',
          body: JSON.stringify({ ids: selectedConnIds }),
        },
      );
      setSelectedConnIds([]);
      setStatusMsg({
        variant: res.failed > 0 ? 'info' : 'success',
        text: `Berhasil menghapus ${res.deleted} active connection${res.failed > 0 ? ` (${res.failed} gagal / sudah tertutup)` : ''}.`,
      });
      await load();
    } catch (err: unknown) {
      setStatusMsg({
        variant: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus active connection terpilih',
      });
    } finally {
      setDeletingConns(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">DHCP, Traffic, Logs &amp; System</h1>
        <div className="flex flex-wrap gap-1 bg-slate-900 p-1 rounded-xs border border-slate-800 text-sm">
          {(['dhcp', 'traffic', 'logs', 'connections', 'scheduler', 'power'] as NetTab[]).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-3 py-1.5 rounded-xs uppercase text-xs font-semibold cursor-pointer ${
                tab === t ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {TAB_LABELS[t]}
            </button>
          ))}
        </div>
      </div>

      {statusMsg && (
        <AlertBanner
          variant={statusMsg.variant}
          message={statusMsg.text}
          onDismiss={() => setStatusMsg(null)}
        />
      )}

      <RebootReconnectModal
        open={showRebootModal}
        routerId={rid}
        routerName={`Router #${rid}`}
        onClose={() => setShowRebootModal(false)}
        onReconnected={(reconnectedId, latencyMs) => {
          setStatusMsg({
            variant: 'success',
            text: `MikroTik #${reconnectedId} tersambung kembali${latencyMs != null ? ` (${latencyMs} ms)` : ''}.`,
          });
          load();
        }}
      />

      {tab === 'dhcp' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Type</th>
                <th className="p-3">Address</th>
                <th className="p-3">MAC</th>
                <th className="p-3">Server</th>
                <th className="p-3">Host Name</th>
                <th className="p-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {leasesPagination.paginatedItems.map((l) => (
                <tr key={l['.id']}>
                  <td className="p-3 font-bold">{l.dynamic === 'true' ? 'D' : 'S'}</td>
                  <td className="p-3">{l.address}</td>
                  <td className="p-3 text-xs text-slate-400">{l['mac-address']}</td>
                  <td className="p-3">{l.server}</td>
                  <td className="p-3">{l['host-name'] || '—'}</td>
                  <td className="p-3">{l.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <TablePagination
            page={leasesPagination.page}
            pageSize={leasesPagination.pageSize}
            totalItems={leasesPagination.totalItems}
            totalPages={leasesPagination.totalPages}
            startItem={leasesPagination.startItem}
            endItem={leasesPagination.endItem}
            onPageChange={leasesPagination.setPage}
            onPageSizeChange={leasesPagination.setPageSize}
          />
        </div>
      )}

      {tab === 'traffic' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold flex items-center gap-2">
              <Activity className="w-4 h-4 text-sky-400" /> Traffic Monitor WebSocket ({iface || '—'})
            </h2>
            <select
              value={iface}
              onChange={(e) => switchInterface(e.target.value)}
              className="px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-sm"
            >
              <option value="">Pilih Interface...</option>
              {interfaces.map((name) => <option key={name} value={name}>{name}</option>)}
            </select>
          </div>
          <div className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={traffic}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="time" stroke="#64748b" fontSize={11} />
                <YAxis stroke="#64748b" fontSize={11} tickFormatter={(v) => formatBps(Number(v))} />
                <Tooltip contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155' }} formatter={(v: unknown) => formatBps(Number(v))} />
                <Area type="monotone" dataKey="tx" name="Tx" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.2} />
                <Area type="monotone" dataKey="rx" name="Rx" stroke="#34d399" fill="#34d399" fillOpacity={0.2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {tab === 'logs' && (
        <div className="space-y-3">
          <div className="bg-slate-900 border border-slate-800 rounded-xs p-3 flex flex-wrap items-center justify-between gap-2 text-sm">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={logSearch}
                  onChange={(e) => {
                    setLogSearch(e.target.value);
                    logsPagination.setPage(1);
                  }}
                  placeholder="Cari pesan, topic, waktu..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-sm"
                />
              </div>
              <select
                value={logTopic}
                onChange={(e) => {
                  setLogTopic(e.target.value);
                  logsPagination.setPage(1);
                }}
                className="px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-sm"
              >
                <option value="all">Semua Topic</option>
                {availableTopics.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <select
                value={logLimit}
                onChange={(e) => setLogLimit(Number(e.target.value))}
                className="px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-sm"
              >
                <option value={100}>100 Log</option>
                <option value={250}>250 Log</option>
                <option value={500}>500 Log</option>
                <option value={1000}>1000 Log</option>
              </select>
            </div>
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={logAutoRefresh}
                  onChange={(e) => setLogAutoRefresh(e.target.checked)}
                />
                Auto-refresh (5d)
              </label>
              <button
                onClick={load}
                disabled={loading}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-medium cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-3 whitespace-nowrap">Time</th>
                  <th className="p-3 whitespace-nowrap">Topics</th>
                  <th className="p-3">Message</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {logsPagination.paginatedItems.map((l, idx) => (
                  <tr key={l.id || idx} className="hover:bg-slate-800/40">
                    <td className="p-3 text-xs text-slate-400 whitespace-nowrap font-mono">
                      {l.time || '—'}
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <span
                        className={`inline-block px-2 py-0.5 rounded-xs border text-[11px] font-medium ${topicBadgeClass(l.topics)}`}
                      >
                        {l.topics || 'system'}
                      </span>
                    </td>
                    <td className="p-3 font-mono text-xs text-slate-200 break-all">
                      {l.message}
                    </td>
                  </tr>
                ))}
                {logsPagination.paginatedItems.length === 0 && (
                  <tr>
                    <td colSpan={3} className="p-6 text-center text-slate-500 text-xs">
                      {loading ? 'Memuat log MikroTik...' : 'Tidak ada log MikroTik yang sesuai filter.'}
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
      )}

      {tab === 'connections' && (
        <div className="space-y-3">
          <div className="bg-slate-900 border border-slate-800 rounded-xs p-3 flex flex-wrap items-center justify-between gap-2 text-sm">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  value={connSearch}
                  onChange={(e) => {
                    setConnSearch(e.target.value);
                    connectionsPagination.setPage(1);
                  }}
                  placeholder="Cari IP, port, state, mark..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-sm"
                />
              </div>
              <select
                value={connProto}
                onChange={(e) => {
                  setConnProto(e.target.value);
                  connectionsPagination.setPage(1);
                }}
                className="px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-sm"
              >
                <option value="all">Semua Protocol</option>
                {availableProtocols.map((p) => (
                  <option key={p} value={p}>
                    {p.toUpperCase()}
                  </option>
                ))}
              </select>
              <select
                value={connLimit}
                onChange={(e) => setConnLimit(Number(e.target.value))}
                className="px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-sm"
              >
                <option value={250}>Maks 250</option>
                <option value={500}>Maks 500</option>
                <option value={1000}>Maks 1000</option>
                <option value={2000}>Maks 2000</option>
              </select>
              <span className="text-xs text-slate-400">
                Total: <strong className="text-slate-200">{filteredConnections.length}</strong>
              </span>
            </div>
            <div className="flex items-center gap-2">
              {selectedConnIds.length > 0 && (
                <button
                  onClick={handleBulkDeleteConnections}
                  disabled={deletingConns}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-xs font-semibold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Hapus Terpilih ({selectedConnIds.length})
                </button>
              )}
              <button
                onClick={load}
                disabled={loading}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-medium cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="p-3 w-10">
                    <input
                      type="checkbox"
                      checked={allPageSelected}
                      onChange={toggleSelectAllPage}
                      aria-label="Pilih semua di halaman ini"
                    />
                  </th>
                  <th className="p-3 w-14">Hapus</th>
                  <th className="p-3">Protocol</th>
                  <th className="p-3">Src Address</th>
                  <th className="p-3">Dst Address</th>
                  <th className="p-3">State</th>
                  <th className="p-3">Mark</th>
                  <th className="p-3">Timeout</th>
                  <th className="p-3">Orig / Reply</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {connectionsPagination.paginatedItems.map((c) => {
                  const checked = selectedConnIds.includes(c.id);
                  return (
                    <tr key={c.id} className={checked ? 'bg-sky-950/25' : 'hover:bg-slate-800/40'}>
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelectConn(c.id)}
                          aria-label={`Pilih koneksi ${c.src_address}`}
                        />
                      </td>
                      <td className="p-3">
                        <button
                          onClick={() => handleDeleteConnection(c)}
                          disabled={deletingConns}
                          title="Hapus active connection"
                          className="text-rose-400 hover:text-rose-300 disabled:opacity-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                      <td className="p-3 uppercase text-xs font-semibold text-sky-300">
                        {c.protocol || '—'}
                      </td>
                      <td className="p-3 font-mono text-xs whitespace-nowrap">{c.src_address || '—'}</td>
                      <td className="p-3 font-mono text-xs whitespace-nowrap">{c.dst_address || '—'}</td>
                      <td className="p-3 text-xs text-slate-300 whitespace-nowrap">{c.tcp_state || '—'}</td>
                      <td className="p-3 text-xs text-amber-300 whitespace-nowrap">{c.connection_mark || '—'}</td>
                      <td className="p-3 text-xs text-slate-400 whitespace-nowrap">{c.timeout || '—'}</td>
                      <td className="p-3 text-xs text-slate-300 whitespace-nowrap">
                        {c.orig_bytes_fmt} / {c.repl_bytes_fmt}
                      </td>
                    </tr>
                  );
                })}
                {connectionsPagination.paginatedItems.length === 0 && (
                  <tr>
                    <td colSpan={9} className="p-6 text-center text-slate-500 text-xs">
                      {loading ? 'Memuat active connections...' : 'Tidak ada active connection yang sesuai filter.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            <TablePagination
              page={connectionsPagination.page}
              pageSize={connectionsPagination.pageSize}
              totalItems={connectionsPagination.totalItems}
              totalPages={connectionsPagination.totalPages}
              startItem={connectionsPagination.startItem}
              endItem={connectionsPagination.endItem}
              onPageChange={connectionsPagination.setPage}
              onPageSizeChange={connectionsPagination.setPageSize}
            />
          </div>
        </div>
      )}

      {tab === 'scheduler' && (
        <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Aksi</th>
                <th className="p-3">Name</th>
                <th className="p-3">Start</th>
                <th className="p-3">Interval</th>
                <th className="p-3">Next Run</th>
                <th className="p-3">Run Count</th>
                <th className="p-3">Comment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {schedulersPagination.paginatedItems.map((s) => (
                <tr key={s.id}>
                  <td className="p-3 flex gap-2">
                    <button
                      onClick={async () => {
                        await api(`/api/routers/${rid}/system/scheduler/${encodeURIComponent(s.id)}/toggle?disabled=${!s.disabled}`, { method: 'POST' });
                        await load();
                      }}
                      className="text-sky-400 cursor-pointer"
                    >
                      {s.disabled ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                    </button>
                    <button
                      onClick={async () => {
                        if (!confirm(`Hapus scheduler ${s.name}?`)) return;
                        await api(`/api/routers/${rid}/system/scheduler/${encodeURIComponent(s.id)}`, { method: 'DELETE' });
                        await load();
                      }}
                      className="text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                  <td className="p-3 font-medium flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-slate-400" /> {s.name}
                  </td>
                  <td className="p-3 text-xs">{s.start_date} {s.start_time}</td>
                  <td className="p-3">{s.interval}</td>
                  <td className="p-3 text-xs">{s.next_run}</td>
                  <td className="p-3">{s.run_count}</td>
                  <td className="p-3 text-slate-400 text-xs">{s.comment}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <TablePagination
            page={schedulersPagination.page}
            pageSize={schedulersPagination.pageSize}
            totalItems={schedulersPagination.totalItems}
            totalPages={schedulersPagination.totalPages}
            startItem={schedulersPagination.startItem}
            endItem={schedulersPagination.endItem}
            onPageChange={schedulersPagination.setPage}
            onPageSizeChange={schedulersPagination.setPageSize}
          />
        </div>
      )}

      {tab === 'power' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xs p-6 space-y-3">
            <h3 className="font-bold text-lg flex items-center gap-2 text-amber-400">
              <RefreshCw className="w-5 h-5" /> Reboot MikroTik
            </h3>
            <p className="text-sm text-slate-400">Mengirim perintah <code>/system/reboot</code> ke router.</p>
            <button
              onClick={async () => {
                if (!confirm('Yakin reboot router sekarang?')) return;
                try {
                  await api(`/api/routers/${rid}/system/reboot`, { method: 'POST' });
                  setStatusMsg({
                    variant: 'info',
                    text: 'Perintah reboot terkirim. Menunggu router kembali online...',
                  });
                  setShowRebootModal(true);
                } catch (err: unknown) {
                  setStatusMsg({
                    variant: 'error',
                    text: err instanceof Error ? err.message : 'Gagal mengirim perintah reboot.',
                  });
                }
              }}
              className="px-4 py-2 rounded-xs bg-amber-600 hover:bg-amber-500 text-sm font-semibold cursor-pointer"
            >
              Reboot Router
            </button>
          </div>
          <div className="bg-slate-900 border border-slate-800 rounded-xs p-6 space-y-3">
            <h3 className="font-bold text-lg flex items-center gap-2 text-rose-400">
              <Power className="w-5 h-5" /> Shutdown MikroTik
            </h3>
            <p className="text-sm text-slate-400">Mengirim perintah <code>/system/shutdown</code> ke router.</p>
            <button
              onClick={async () => {
                if (!confirm('Yakin shutdown router sekarang?')) return;
                await api(`/api/routers/${rid}/system/shutdown`, { method: 'POST' });
                alert('Perintah shutdown terkirim.');
              }}
              className="px-4 py-2 rounded-xs bg-rose-600 hover:bg-rose-500 text-sm font-semibold cursor-pointer"
            >
              Shutdown Router
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
