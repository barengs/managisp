import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { BarChart3, Download, Printer, RefreshCw, Trash2 } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { api, formatCurrency, RouterItem, SalesRecord } from '../lib/api';
import { TablePagination, usePagination } from '../components/TablePagination';

export const ReportsPage: React.FC = () => {
  const { routerId } = useParams();
  const rid = Number(routerId);

  const [router, setRouter] = useState<RouterItem | null>(null);
  const [records, setRecords] = useState<SalesRecord[]>([]);
  const [totalAmount, setTotalAmount] = useState(0);
  const [monthFilter, setMonthFilter] = useState('');
  const [dayFilter, setDayFilter] = useState('');
  const [prefixFilter, setPrefixFilter] = useState('');
  const [resumeDaily, setResumeDaily] = useState<Array<{ date: string; count: number; amount: number }>>([]);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const recordsPagination = usePagination(records, 25);

  const loadSales = async () => {
    const qs = new URLSearchParams();
    if (dayFilter) qs.set('day', dayFilter);
    else if (monthFilter) qs.set('month', monthFilter);
    if (prefixFilter) qs.set('prefix', prefixFilter);

    const [r, sales, resume] = await Promise.all([
      api<RouterItem>(`/api/routers/${rid}`),
      api<{ count: number; total_amount: number; records: SalesRecord[] }>(`/api/routers/${rid}/reports/sales?${qs.toString()}`),
      api<{ daily: Array<{ date: string; count: number; amount: number }> }>(
        `/api/routers/${rid}/reports/resume${monthFilter ? `?month=${encodeURIComponent(monthFilter)}` : ''}`,
      ),
    ]);
    setRouter(r);
    setRecords(sales.records);
    setTotalAmount(sales.total_amount);
    setResumeDaily(resume.daily);
  };

  useEffect(() => {
    loadSales().catch(() => {});
  }, [rid, monthFilter, dayFilter, prefixFilter]);

  const handleSync = async () => {
    setSyncMsg('Menyinkronkan /system/script dari MikroTik...');
    try {
      const res = await api<{ synced: number }>(`/api/routers/${rid}/reports/sync`, { method: 'POST' });
      setSyncMsg(`Sinkronisasi selesai: ${res.synced} transaksi baru disimpan ke database lokal.`);
      await loadSales();
    } catch (err: unknown) {
      setSyncMsg(err instanceof Error ? err.message : 'Sync gagal');
    }
  };

  const handleExportCsv = () => {
    const lines = [
      ['Date', 'Time', 'Username', 'Profile', 'Comment', 'Price'].join(','),
      ...records.map((r) => [r.sale_date, r.sale_time, r.username, r.profile_name, r.comment, r.price].join(',')),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `sales-report-${router?.session_name || rid}.csv`;
    a.click();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <h1 className="text-2xl font-bold">Selling Report & Analytics</h1>
          <p className="text-xs text-slate-400">Data penjualan disinkronkan secara idempoten dari MikroTik ke database SQLite/PostgreSQL.</p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <button onClick={handleSync} className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
            <RefreshCw className="w-4 h-4" /> Sync dari Router
          </button>
          <button onClick={handleExportCsv} className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer">
            <Download className="w-4 h-4" /> CSV
          </button>
          <button onClick={() => window.print()} className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer">
            <Printer className="w-4 h-4" /> Print
          </button>
        </div>
      </div>

      {syncMsg && <div className="p-3 rounded-xs bg-slate-900 border border-sky-800 text-sky-200 text-sm no-print">{syncMsg}</div>}

      {/* Filter & Summary */}
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-slate-900 border border-slate-800 rounded-xs p-4 text-sm no-print">
        <input
          placeholder="Filter Hari (mis. dec/05/2026)"
          value={dayFilter}
          onChange={(e) => setDayFilter(e.target.value.toLowerCase())}
          className="px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
        />
        <input
          placeholder="Filter Bulan (mis. dec2026)"
          value={monthFilter}
          onChange={(e) => setMonthFilter(e.target.value.toLowerCase())}
          className="px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
        />
        <input
          placeholder="Filter Prefix Username"
          value={prefixFilter}
          onChange={(e) => setPrefixFilter(e.target.value)}
          className="px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
        />
        <div className="flex items-center justify-end font-bold text-emerald-400 text-base">
          Total ({records.length}): {formatCurrency(totalAmount, router?.currency)}
        </div>
      </div>

      {/* Resume Area Chart */}
      {resumeDaily.length > 0 && (
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 no-print">
          <h2 className="font-semibold text-sm mb-3 flex items-center gap-2">
            <BarChart3 className="w-4 h-4 text-emerald-400" /> Resume Penjualan Harian
          </h2>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={resumeDaily}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="date" stroke="#64748b" fontSize={11} />
                <YAxis stroke="#64748b" fontSize={11} width={95} tickFormatter={(v) => formatCurrency(Number(v))} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', borderColor: '#334155' }}
                  formatter={(value: unknown) => [formatCurrency(Number(value)), 'Penjualan']}
                />
                <Area type="monotone" dataKey="amount" name="Penjualan" stroke="#34d399" fill="#34d399" fillOpacity={0.2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Sales Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
            <tr>
              <th className="p-3 no-print">Hapus</th>
              <th className="p-3">Tanggal</th>
              <th className="p-3">Jam</th>
              <th className="p-3">Username</th>
              <th className="p-3">Profile</th>
              <th className="p-3">Comment</th>
              <th className="p-3 text-right">Harga</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {recordsPagination.paginatedItems.map((r) => (
              <tr key={r.id}>
                <td className="p-3 no-print">
                  <button
                    onClick={async () => {
                      await api(`/api/routers/${rid}/reports/sales/${r.id}`, { method: 'DELETE' });
                      await loadSales();
                    }}
                    className="text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
                <td className="p-3">{r.sale_date}</td>
                <td className="p-3">{r.sale_time}</td>
                <td className="p-3 font-medium">{r.username}</td>
                <td className="p-3">{r.profile_name}</td>
                <td className="p-3 text-slate-400">{r.comment}</td>
                <td className="p-3 text-right font-semibold">{formatCurrency(r.price, router?.currency)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <TablePagination
          page={recordsPagination.page}
          pageSize={recordsPagination.pageSize}
          totalItems={recordsPagination.totalItems}
          totalPages={recordsPagination.totalPages}
          startItem={recordsPagination.startItem}
          endItem={recordsPagination.endItem}
          onPageChange={recordsPagination.setPage}
          onPageSizeChange={recordsPagination.setPageSize}
        />
      </div>
    </div>
  );
};
