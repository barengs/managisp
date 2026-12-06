import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  Activity,
  Calendar,
  Cpu,
  DollarSign,
  Plus,
  Server,
  Shield,
  Ticket,
  Users,
  Wifi,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useRouterTelemetry } from '../hooks/useRouterTelemetry';
import { api, formatBps, formatCurrency, RouterItem } from '../lib/api';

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

  useEffect(() => {
    if (!rid) return;
    api<RouterItem>(`/api/routers/${rid}`).then(setRouter).catch(() => {});
    api<Array<{ name: string }>>(`/api/routers/${rid}/interfaces`)
      .then((rows) => setInterfaces(rows.map((r) => r.name).filter(Boolean)))
      .catch(() => {});
    api<typeof income>(`/api/routers/${rid}/reports/live`)
      .then(setIncome)
      .catch(() => {});
  }, [rid]);

  const cur = router?.currency || 'Rp';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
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
          <div className="text-sm">
            <div className="text-slate-400 text-xs">Resources</div>
            <div className="font-semibold">CPU Load: {resource ? `${resource.cpu_load}%` : '—'}</div>
            <div className="text-xs text-slate-400">
              RAM: {resource?.free_memory || '—'} | HDD: {resource?.free_hdd || '—'}
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Hotspot Action Cards & Live Income */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-4">
            <Link
              to={`/r/${rid}/active`}
              className="bg-sky-600/20 border border-sky-500/30 hover:border-sky-400 rounded-xs p-4 transition"
            >
              <div className="text-2xl font-bold">{stats.active_count}</div>
              <div className="text-xs text-sky-300 flex items-center gap-1 mt-1">
                <Wifi className="w-3.5 h-3.5" /> Hotspot Active
              </div>
            </Link>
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
              to={`/r/${rid}/users`}
              className="bg-emerald-600/20 border border-emerald-500/30 hover:border-emerald-400 rounded-xs p-4 transition"
            >
              <div className="text-2xl font-bold">{stats.total_users}</div>
              <div className="text-xs text-emerald-300 flex items-center gap-1 mt-1">
                <Users className="w-3.5 h-3.5" /> Hotspot Users
              </div>
            </Link>
            <Link
              to={`/r/${rid}/users?action=add`}
              className="bg-amber-600/20 border border-amber-500/30 hover:border-amber-400 rounded-xs p-4 transition"
            >
              <div className="text-2xl font-bold">+</div>
              <div className="text-xs text-amber-300 flex items-center gap-1 mt-1">
                <Plus className="w-3.5 h-3.5" /> Add User
              </div>
            </Link>
            <Link
              to={`/r/${rid}/users?action=generate`}
              className="bg-rose-600/20 border border-rose-500/30 hover:border-rose-400 rounded-xs p-4 transition"
            >
              <div className="text-2xl font-bold">500x</div>
              <div className="text-xs text-rose-300 flex items-center gap-1 mt-1">
                <Ticket className="w-3.5 h-3.5" /> Generate Voucher
              </div>
            </Link>
          </div>

          {/* Live Traffic Chart via WebSocket */}
          <div className="bg-slate-900 border border-slate-800 rounded-xs p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="font-semibold flex items-center gap-2">
                <Activity className="w-4 h-4 text-sky-400" />
                Live Traffic ({iface || 'Loading...'})
              </h2>
              {interfaces.length > 0 && (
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
            </div>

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
          </div>
        </div>

        {/* Right Column: Live Income + Hotspot Logs */}
        <div className="space-y-6">
          {router?.live_report !== false && (
            <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 flex items-center gap-3">
              <div className="p-3 rounded-xs bg-emerald-500/10 text-emerald-400">
                <DollarSign className="w-5 h-5" />
              </div>
              <div className="text-sm">
                <div className="text-slate-400 text-xs">Income (Local Synced DB)</div>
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
    </div>
  );
};
