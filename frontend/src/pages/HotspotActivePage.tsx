import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Lock, Trash2, Unlock, UserX } from 'lucide-react';
import { api } from '../lib/api';
import { TablePagination, usePagination } from '../components/TablePagination';

type Tab = 'active' | 'hosts' | 'bindings' | 'cookies' | 'logs';

export const HotspotActivePage: React.FC = () => {
  const { routerId } = useParams();
  const rid = Number(routerId);
  const [tab, setTab] = useState<Tab>('active');
  const [rows, setRows] = useState<Array<Record<string, string>>>([]);
  const rowsPagination = usePagination(rows, 25);

  const load = async () => {
    const endpointMap: Record<Tab, string> = {
      active: `/api/routers/${rid}/hotspot/active`,
      hosts: `/api/routers/${rid}/hotspot/hosts`,
      bindings: `/api/routers/${rid}/hotspot/ip-bindings`,
      cookies: `/api/routers/${rid}/hotspot/cookies`,
      logs: `/api/routers/${rid}/hotspot/logs`,
    };
    const data = await api<Array<Record<string, string>>>(endpointMap[tab]);
    setRows(data);
  };

  useEffect(() => {
    load().catch(() => {});
  }, [rid, tab]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Hotspot Monitoring</h1>
        <div className="flex gap-1 bg-slate-900 p-1 rounded-xs border border-slate-800 text-sm">
          {(['active', 'hosts', 'bindings', 'cookies', 'logs'] as Tab[]).map((t) => (
            <button
              key={t}
              onClick={() => {
                setTab(t);
                rowsPagination.setPage(1);
              }}
              className={`px-3 py-1.5 rounded-xs capitalize cursor-pointer ${
                tab === t ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-x-auto">
        {tab === 'active' && (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Kick</th>
                <th className="p-3">Server</th>
                <th className="p-3">User</th>
                <th className="p-3">Address</th>
                <th className="p-3">MAC</th>
                <th className="p-3">Uptime</th>
                <th className="p-3">Time Left</th>
                <th className="p-3">In / Out</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {rowsPagination.paginatedItems.map((r) => (
                <tr key={r.id}>
                  <td className="p-3">
                    <button
                      onClick={async () => {
                        await api(`/api/routers/${rid}/hotspot/active/${encodeURIComponent(r.id)}`, { method: 'DELETE' });
                        await load();
                      }}
                      className="text-rose-400 cursor-pointer"
                    >
                      <UserX className="w-4 h-4" />
                    </button>
                  </td>
                  <td className="p-3">{r.server}</td>
                  <td className="p-3 font-medium">{r.user}</td>
                  <td className="p-3">{r.address}</td>
                  <td className="p-3 text-xs text-slate-400">{r.mac_address}</td>
                  <td className="p-3">{r.uptime}</td>
                  <td className="p-3">{r.time_left}</td>
                  <td className="p-3 text-xs">{r.bytes_in} / {r.bytes_out}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'hosts' && (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Hapus</th>
                <th className="p-3">MAC</th>
                <th className="p-3">Address</th>
                <th className="p-3">To Address</th>
                <th className="p-3">Server</th>
                <th className="p-3">Comment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {rowsPagination.paginatedItems.map((r) => (
                <tr key={r['.id']}>
                  <td className="p-3">
                    <button
                      onClick={async () => {
                        await api(`/api/routers/${rid}/hotspot/hosts/${encodeURIComponent(r['.id'])}`, { method: 'DELETE' });
                        await load();
                      }}
                      className="text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                  <td className="p-3">{r['mac-address']}</td>
                  <td className="p-3">{r.address}</td>
                  <td className="p-3">{r['to-address']}</td>
                  <td className="p-3">{r.server}</td>
                  <td className="p-3 text-slate-400">{r.comment}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'bindings' && (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Aksi</th>
                <th className="p-3">Comment</th>
                <th className="p-3">MAC</th>
                <th className="p-3">Address</th>
                <th className="p-3">To Address</th>
                <th className="p-3">Server</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {rows.map((r) => {
                const isDisabled = r.disabled === 'true';
                return (
                  <tr key={r['.id']}>
                    <td className="p-3 flex gap-2">
                      <button
                        onClick={async () => {
                          await api(`/api/routers/${rid}/hotspot/ip-bindings/${encodeURIComponent(r['.id'])}/toggle?disabled=${!isDisabled}`, {
                            method: 'POST',
                          });
                          await load();
                        }}
                        className="text-sky-400 cursor-pointer"
                      >
                        {isDisabled ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                      </button>
                      <button
                        onClick={async () => {
                          const qs = new URLSearchParams({
                            mac: r['mac-address'] || '',
                            addr: r.address || '',
                          });
                          await api(`/api/routers/${rid}/hotspot/ip-bindings/${encodeURIComponent(r['.id'])}?${qs.toString()}`, {
                            method: 'DELETE',
                          });
                          await load();
                        }}
                        className="text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                    <td className="p-3">{r.comment}</td>
                    <td className="p-3">{r['mac-address']}</td>
                    <td className="p-3">{r.address}</td>
                    <td className="p-3">{r['to-address']}</td>
                    <td className="p-3">{r.server}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {tab === 'cookies' && (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Hapus</th>
                <th className="p-3">User</th>
                <th className="p-3">MAC</th>
                <th className="p-3">Domain</th>
                <th className="p-3">Expires In</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {rowsPagination.paginatedItems.map((r) => (
                <tr key={r['.id']}>
                  <td className="p-3">
                    <button
                      onClick={async () => {
                        await api(`/api/routers/${rid}/hotspot/cookies/${encodeURIComponent(r['.id'])}`, { method: 'DELETE' });
                        await load();
                      }}
                      className="text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                  <td className="p-3">{r.user}</td>
                  <td className="p-3">{r['mac-address']}</td>
                  <td className="p-3">{r.domain}</td>
                  <td className="p-3">{r['expires-in']}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'logs' && (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Time</th>
                <th className="p-3">Topics</th>
                <th className="p-3">Message</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {rowsPagination.paginatedItems.map((r, i) => (
                <tr key={i}>
                  <td className="p-3 text-slate-400 whitespace-nowrap">{r.time}</td>
                  <td className="p-3 text-xs text-sky-300">{r.topics}</td>
                  <td className="p-3">{r.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <TablePagination
          page={rowsPagination.page}
          pageSize={rowsPagination.pageSize}
          totalItems={rowsPagination.totalItems}
          totalPages={rowsPagination.totalPages}
          startItem={rowsPagination.startItem}
          endItem={rowsPagination.endItem}
          onPageChange={rowsPagination.setPage}
          onPageSizeChange={rowsPagination.setPageSize}
        />
      </div>
    </div>
  );
};
