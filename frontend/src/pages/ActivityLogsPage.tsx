import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { AlertBanner, Badge, DataColumn, DataTable, PageHeader, StatCard } from '../components';
import { usePermission } from '../hooks/usePermission';

interface UserActivityLogItem {
  id: number;
  tenant_id: number;
  user_id: number | null;
  username: string;
  role: string;
  method: string;
  module: string;
  action: string;
  path: string;
  status_code: number;
  description: string;
  ip_address: string | null;
  created_at: string;
}

const MODULE_OPTIONS = [
  'all',
  'auth',
  'routers',
  'ppp',
  'hotspot',
  'network',
  'finance',
  'olt',
  'vlan',
  'rbac',
  'notifications',
  'settings',
  'saas',
  'activity_logs',
];

const methodTone = (method: string): 'info' | 'success' | 'warning' | 'danger' | 'neutral' => {
  switch (method.toUpperCase()) {
    case 'AUTH':
      return 'success';
    case 'POST':
      return 'info';
    case 'PUT':
    case 'PATCH':
      return 'warning';
    case 'DELETE':
      return 'danger';
    default:
      return 'neutral';
  }
};

export const ActivityLogsPage: React.FC = () => {
  const { isAdmin, isPlatformAdmin } = usePermission('activity_logs');
  const [logs, setLogs] = useState<UserActivityLogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState('all');
  const [methodFilter, setMethodFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'ok' | 'error'>('all');
  const [limit, setLimit] = useState(200);
  const [allTenants, setAllTenants] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ variant: 'info' | 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        limit: String(limit),
        module: moduleFilter,
        method: methodFilter,
        status: statusFilter,
      });
      if (search.trim()) qs.set('search', search.trim());
      if (isPlatformAdmin && allTenants) qs.set('all_tenants', 'true');
      const data = await api<UserActivityLogItem[]>(`/api/activity-logs?${qs.toString()}`);
      setLogs(data);
    } catch (err: unknown) {
      setStatusMsg({
        variant: 'error',
        text: err instanceof Error ? err.message : 'Gagal memuat log aktivitas pengguna',
      });
    } finally {
      setLoading(false);
    }
  }, [limit, moduleFilter, methodFilter, statusFilter, search, isPlatformAdmin, allTenants]);

  useEffect(() => {
    load();
  }, [load]);

  const stats = useMemo(() => {
    const okCount = logs.filter((l) => l.status_code >= 200 && l.status_code < 300).length;
    const errCount = logs.length - okCount;
    const uniqueUsers = new Set(logs.map((l) => l.username)).size;
    return { total: logs.length, okCount, errCount, uniqueUsers };
  }, [logs]);

  const handleCleanup = async () => {
    if (!confirm('Hapus log aktivitas yang lebih lama dari 90 hari?')) return;
    setStatusMsg(null);
    try {
      const res = await api<{ deleted: number }>('/api/activity-logs/cleanup?days=90', {
        method: 'DELETE',
      });
      setStatusMsg({
        variant: 'success',
        text: `Berhasil membersihkan ${res.deleted} log aktivitas lama (>90 hari).`,
      });
      await load();
    } catch (err: unknown) {
      setStatusMsg({
        variant: 'error',
        text: err instanceof Error ? err.message : 'Gagal membersihkan log aktivitas',
      });
    }
  };

  const columns: DataColumn<UserActivityLogItem>[] = [
    {
      key: 'created_at',
      header: 'Waktu',
      render: (l) => (
        <span className="font-mono text-xs text-slate-300 whitespace-nowrap">
          {new Date(l.created_at).toLocaleString('id-ID', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
          })}
        </span>
      ),
    },
    {
      key: 'user',
      header: 'Pengguna',
      render: (l) => (
        <div className="whitespace-nowrap">
          <div className="font-semibold text-white text-xs">{l.username}</div>
          <div className="text-[10px] uppercase text-slate-400">{l.role}</div>
        </div>
      ),
    },
    {
      key: 'module',
      header: 'Modul',
      render: (l) => (
        <span className="px-2 py-0.5 rounded-xs bg-slate-800 border border-slate-700 text-sky-300 font-mono text-[11px] uppercase whitespace-nowrap">
          {l.module}
        </span>
      ),
    },
    {
      key: 'description',
      header: 'Aktivitas & Endpoint',
      render: (l) => (
        <div className="min-w-[220px]">
          <div className="text-xs text-slate-100 font-medium">{l.description}</div>
          <div className="font-mono text-[10px] text-slate-500 truncate max-w-md" title={l.path}>
            {l.path}
          </div>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Method / Status',
      render: (l) => {
        const isOk = l.status_code >= 200 && l.status_code < 300;
        return (
          <div className="flex items-center gap-1.5 whitespace-nowrap">
            <Badge tone={methodTone(l.method)}>{l.method}</Badge>
            <Badge tone={isOk ? 'success' : 'danger'}>{l.status_code}</Badge>
          </div>
        );
      },
    },
    {
      key: 'ip',
      header: 'IP Address',
      render: (l) => (
        <span className="font-mono text-xs text-slate-400 whitespace-nowrap">
          {l.ip_address || '—'}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Log Aktivitas Pengguna"
        subtitle="Audit trail setiap aksi penting pengguna (login, perubahan data, router, PPPoE, keuangan, dan RBAC)."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <button
                onClick={handleCleanup}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xs bg-rose-950/70 hover:bg-rose-900 border border-rose-800/60 text-rose-200 text-xs font-semibold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Bersihkan &gt;90 Hari
              </button>
            )}
            <button
              onClick={load}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
        }
      />

      {statusMsg && (
        <AlertBanner
          variant={statusMsg.variant}
          message={statusMsg.text}
          onDismiss={() => setStatusMsg(null)}
        />
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Total Aktivitas" value={stats.total} />
        <StatCard label="Berhasil (2xx)" value={stats.okCount} tone="emerald" />
        <StatCard label="Gagal (4xx/5xx)" value={stats.errCount} tone="rose" />
        <StatCard label="User Aktif" value={stats.uniqueUsers} tone="sky" />
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xs p-3 flex flex-wrap items-center gap-2 text-xs">
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari username, aktivitas, path, IP..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-xs"
          />
        </div>
        <select
          value={moduleFilter}
          onChange={(e) => setModuleFilter(e.target.value)}
          className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
        >
          {MODULE_OPTIONS.map((m) => (
            <option key={m} value={m}>
              {m === 'all' ? 'Semua Modul' : m.toUpperCase()}
            </option>
          ))}
        </select>
        <select
          value={methodFilter}
          onChange={(e) => setMethodFilter(e.target.value)}
          className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
        >
          <option value="all">Semua Method</option>
          <option value="AUTH">AUTH (Login)</option>
          <option value="POST">POST</option>
          <option value="PUT">PUT</option>
          <option value="DELETE">DELETE</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | 'ok' | 'error')}
          className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
        >
          <option value="all">Semua Status</option>
          <option value="ok">Berhasil (2xx)</option>
          <option value="error">Gagal (4xx/5xx)</option>
        </select>
        <select
          value={limit}
          onChange={(e) => setLimit(Number(e.target.value))}
          className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
        >
          <option value={100}>100 Log</option>
          <option value={200}>200 Log</option>
          <option value={500}>500 Log</option>
          <option value={1000}>1000 Log</option>
        </select>
        {isPlatformAdmin && (
          <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer ml-auto">
            <input
              type="checkbox"
              checked={allTenants}
              onChange={(e) => setAllTenants(e.target.checked)}
            />
            Semua Tenant
          </label>
        )}
      </div>

      <DataTable
        columns={columns}
        data={logs}
        rowKey={(l) => l.id}
        defaultPageSize={25}
        emptyMessage={
          loading ? 'Memuat log aktivitas pengguna...' : 'Belum ada log aktivitas yang cocok dengan filter.'
        }
      />
    </div>
  );
};
