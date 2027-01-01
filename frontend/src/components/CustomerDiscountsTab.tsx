import React, { useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Power, RefreshCw, Search, Tag, Trash2 } from 'lucide-react';
import {
  api,
  CustomerDiscountDto,
  CustomerDiscountListResponse,
  CustomerFinanceRow,
  formatCurrency,
} from '../lib/api';
import { CustomerDiscountModal } from './CustomerDiscountModal';
import { Modal } from './Modal';

interface Props {
  routerId: number;
  customers: CustomerFinanceRow[];
  currency?: string;
  onChanged: () => Promise<void> | void;
  onMessage: (msg: string) => void;
  onError: (msg: string) => void;
}

function currentPeriodKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export const CustomerDiscountsTab: React.FC<Props> = ({
  routerId,
  customers,
  currency = 'Rp',
  onChanged,
  onMessage,
  onError,
}) => {
  const [periodKey, setPeriodKey] = useState(currentPeriodKey());
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'scheduled' | 'expired' | 'inactive'>('all');
  const [search, setSearch] = useState('');
  const [data, setData] = useState<CustomerDiscountListResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<CustomerDiscountDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CustomerDiscountDto | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const rq = routerId ? `&router_id=${routerId}` : '';
      const sq = search.trim() ? `&search=${encodeURIComponent(search.trim())}` : '';
      const res = await api<CustomerDiscountListResponse>(
        `/api/finance/customer-discounts?period_key=${encodeURIComponent(periodKey)}&status=${statusFilter}${rq}${sq}`,
      );
      setData(res);
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Gagal memuat daftar diskon pelanggan');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routerId, periodKey, statusFilter]);

  const customerOptions = useMemo(
    () =>
      customers
        .filter((c) => !c.is_free)
        .map((c) => ({
          id: c.secret_id,
          label: `${c.nama_pengguna || c.secret_name} (${c.secret_name})`,
          sub: `${c.profile}${c.monthly_price ? ` · ${formatCurrency(c.monthly_price, currency)}` : ''}`,
        })),
    [customers, currency],
  );

  const statusBadge = (status: CustomerDiscountDto['status_label']) => {
    switch (status) {
      case 'aktif':
        return <span className="px-2 py-0.5 rounded-xs text-[11px] font-semibold bg-emerald-950 text-emerald-300 border border-emerald-800/70">Aktif</span>;
      case 'terjadwal':
        return <span className="px-2 py-0.5 rounded-xs text-[11px] bg-sky-950 text-sky-300 border border-sky-800/70">Terjadwal</span>;
      case 'kuota_habis':
        return <span className="px-2 py-0.5 rounded-xs text-[11px] bg-amber-950 text-amber-300 border border-amber-800/70">Kuota Habis</span>;
      case 'kedaluwarsa':
        return <span className="px-2 py-0.5 rounded-xs text-[11px] bg-slate-800 text-slate-400 border border-slate-700">Kedaluwarsa</span>;
      default:
        return <span className="px-2 py-0.5 rounded-xs text-[11px] bg-rose-950/70 text-rose-300 border border-rose-800/60">Nonaktif</span>;
    }
  };

  const summary = data?.summary;

  return (
    <div className="space-y-5">
      {/* KPI Ringkas */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-3.5">
          <div className="text-slate-400">Total Aturan Diskon</div>
          <div className="text-lg font-bold text-white mt-1">{summary?.total_rules || 0} aturan</div>
        </div>
        <div className="bg-slate-900 border border-emerald-900/60 rounded-xs p-3.5">
          <div className="text-slate-400">Diskon Aktif ({periodKey})</div>
          <div className="text-lg font-bold text-emerald-400 mt-1">
            {summary?.active_customers || 0} pelanggan
          </div>
          <div className="text-[11px] text-slate-500">{summary?.active_rules || 0} aturan aktif</div>
        </div>
        <div className="bg-slate-900 border border-purple-900/60 rounded-xs p-3.5">
          <div className="text-slate-400">Estimasi Potongan Bulan Ini</div>
          <div className="text-lg font-bold font-mono text-purple-300 mt-1">
            {formatCurrency(summary?.estimated_monthly_discount || 0, currency)}
          </div>
          <div className="text-[11px] text-slate-500">Otomatis ke COA 4104</div>
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xs p-3.5">
          <div className="text-slate-400">Kedaluwarsa / Kuota Habis</div>
          <div className="text-lg font-bold text-slate-300 mt-1">{summary?.expired_rules || 0} aturan</div>
        </div>
      </div>

      {/* Toolbar */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
            <input
              type="text"
              placeholder="Cari pelanggan atau alasan diskon..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') load();
              }}
              className="pl-8 pr-3 py-1.5 w-60 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <input
            type="month"
            value={periodKey}
            onChange={(e) => setPeriodKey(e.target.value)}
            className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
          >
            <option value="all">Semua Status</option>
            <option value="active">Aktif Bulan Ini</option>
            <option value="scheduled">Terjadwal</option>
            <option value="expired">Kedaluwarsa / Kuota Habis</option>
            <option value="inactive">Nonaktif</option>
          </select>
          <button
            onClick={() => load()}
            disabled={loading}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>

        <button
          onClick={() => {
            setEditingRule(null);
            setModalOpen(true);
          }}
          className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-purple-600 hover:bg-purple-500 text-white font-semibold cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Tambah Diskon
        </button>
      </div>

      {/* Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden">
        <div className="p-3.5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Tag className="w-4 h-4 text-purple-400" />
            Daftar Diskon Pelanggan Berjangka ({data?.items.length || 0})
          </div>
          <span className="text-[11px] text-slate-400">
            Cegah tumpang-tindih otomatis per pelanggan
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Pelanggan &amp; Paket</th>
                <th className="p-3">Nama / Alasan Diskon</th>
                <th className="p-3">Nilai &amp; Batas</th>
                <th className="p-3">Periode &amp; Siklus</th>
                <th className="p-3 text-right">Est. Potongan ({periodKey})</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {(data?.items || []).map((d) => (
                <tr key={d.id} className={!d.is_active ? 'opacity-60' : ''}>
                  <td className="p-3">
                    <div className="font-semibold text-white">
                      {d.customer_name || d.secret_name}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono">
                      {d.secret_name} • {d.profile}
                    </div>
                  </td>
                  <td className="p-3">
                    <div className="font-medium text-slate-100">{d.name}</div>
                    {d.notes && <div className="text-[11px] text-slate-500">{d.notes}</div>}
                  </td>
                  <td className="p-3 font-mono">
                    <div className="text-purple-300 font-semibold">
                      {d.discount_type === 'percent'
                        ? `${d.discount_value}%`
                        : formatCurrency(d.discount_value, currency)}
                    </div>
                    {d.discount_type === 'percent' && d.max_discount_amount && (
                      <div className="text-[10px] text-slate-400">
                        Maks {formatCurrency(d.max_discount_amount, currency)}
                      </div>
                    )}
                  </td>
                  <td className="p-3 font-mono text-[11px]">
                    <div className="text-slate-200">
                      {d.start_period} s/d {d.end_period || '∞'}
                    </div>
                    <div className="text-slate-400">
                      Terpakai: {d.used_cycles}
                      {d.max_cycles ? ` / ${d.max_cycles} bln` : ' bln (∞)'}
                    </div>
                  </td>
                  <td className="p-3 text-right font-mono">
                    {d.estimated_amount > 0 ? (
                      <span className="text-emerald-300 font-semibold">
                        -{formatCurrency(d.estimated_amount, currency)}
                      </span>
                    ) : (
                      <span className="text-slate-500">—</span>
                    )}
                  </td>
                  <td className="p-3">{statusBadge(d.status_label)}</td>
                  <td className="p-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-2">
                      <button
                        onClick={() => {
                          setEditingRule(d);
                          setModalOpen(true);
                        }}
                        className="text-sky-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" /> Edit
                      </button>
                      <button
                        onClick={async () => {
                          try {
                            await api(`/api/finance/customer-discounts/${d.id}/toggle`, {
                              method: 'POST',
                            });
                            onMessage(`Status diskon "${d.name}" diperbarui.`);
                            await load();
                            await onChanged();
                          } catch (err: unknown) {
                            onError(err instanceof Error ? err.message : 'Gagal mengubah status');
                          }
                        }}
                        className="text-amber-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Power className="w-3 h-3" /> {d.is_active ? 'Nonaktif' : 'Aktifkan'}
                      </button>
                      <button
                        onClick={() => setDeleteTarget(d)}
                        className="text-rose-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" /> Hapus
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {(data?.items.length || 0) === 0 && (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-slate-500">
                    Belum ada aturan diskon pelanggan sesuai filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <CustomerDiscountModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingRule(null);
        }}
        editingRule={editingRule}
        customerOptions={customerOptions}
        currency={currency}
        onSaved={async (msg) => {
          if (msg) onMessage(msg);
          await load();
          await onChanged();
        }}
        onError={onError}
      />

      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={deleteTarget ? `Hapus Diskon "${deleteTarget.name}"?` : ''}
        subtitle="Invoice yang sudah pernah terbit tetap menyimpan nominal & jejak jurnal akuntansi sebelumnya."
        maxWidthClass="max-w-md"
      >
        <div className="flex justify-end gap-2 pt-3 border-t border-slate-800 text-sm">
          <button
            onClick={() => setDeleteTarget(null)}
            className="px-4 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
          >
            Batal
          </button>
          <button
            onClick={async () => {
              if (!deleteTarget) return;
              try {
                await api(`/api/finance/customer-discounts/${deleteTarget.id}`, {
                  method: 'DELETE',
                });
                onMessage(`Diskon "${deleteTarget.name}" berhasil dihapus.`);
                setDeleteTarget(null);
                await load();
                await onChanged();
              } catch (err: unknown) {
                onError(err instanceof Error ? err.message : 'Gagal menghapus diskon');
              }
            }}
            className="px-4 py-2 rounded-xs bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer"
          >
            Hapus Diskon
          </button>
        </div>
      </Modal>
    </div>
  );
};
