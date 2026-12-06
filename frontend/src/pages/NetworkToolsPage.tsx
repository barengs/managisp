import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Activity, Clock, Lock, Power, RefreshCw, Trash2, Unlock } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useRouterTelemetry } from '../hooks/useRouterTelemetry';
import { api, formatBps } from '../lib/api';
import { TablePagination, usePagination } from '../components/TablePagination';

type NetTab = 'dhcp' | 'traffic' | 'scheduler' | 'power';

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
  const { iface, traffic, switchInterface } = useRouterTelemetry(tab === 'traffic' ? rid : null);
  const leasesPagination = usePagination(leases, 25);
  const schedulersPagination = usePagination(schedulers, 25);

  const load = async () => {
    if (tab === 'dhcp') {
      setLeases(await api(`/api/routers/${rid}/dhcp/leases`));
    } else if (tab === 'scheduler') {
      setSchedulers(await api(`/api/routers/${rid}/system/scheduler`));
    } else if (tab === 'traffic') {
      const rows = await api<Array<{ name: string }>>(`/api/routers/${rid}/interfaces`);
      setInterfaces(rows.map((r) => r.name).filter(Boolean));
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, [rid, tab]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">DHCP, Traffic & System</h1>
        <div className="flex gap-1 bg-slate-900 p-1 rounded-xs border border-slate-800 text-sm">
          {(['dhcp', 'traffic', 'scheduler', 'power'] as NetTab[]).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`px-3 py-1.5 rounded-xs uppercase text-xs font-semibold cursor-pointer ${
                tab === t ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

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
                await api(`/api/routers/${rid}/system/reboot`, { method: 'POST' });
                alert('Perintah reboot terkirim.');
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
