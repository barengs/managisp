import React, { useEffect, useState } from 'react';
import { Percent, Plus, Power, Trash2, Pencil } from 'lucide-react';
import {
  api,
  CustomerDiscountDto,
  CustomerDiscountListResponse,
  formatCurrency,
} from '../lib/api';
import { Modal, RupiahInput } from './index';

export interface DiscountCustomerOption {
  id: number;
  label: string;
  sub?: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** When set, locks the modal to a specific customer and shows its history */
  customer?: { id: number; name: string; sub?: string } | null;
  /** When creating globally without a locked customer */
  customerOptions?: DiscountCustomerOption[];
  /** Optional initial rule to edit */
  editingRule?: CustomerDiscountDto | null;
  currency?: string;
  onSaved: (message?: string) => Promise<void> | void;
  onError?: (msg: string) => void;
}

function currentPeriodKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function formatDiscountBadgeText(d: {
  discount_type: 'fixed' | 'percent';
  discount_value: number;
  end_period?: string | null;
}): string {
  const val =
    d.discount_type === 'percent'
      ? `${d.discount_value}%`
      : d.discount_value >= 1000 && d.discount_value % 1000 === 0
      ? `Rp ${d.discount_value / 1000}rb`
      : formatCurrency(d.discount_value, 'Rp');
  return d.end_period ? `Diskon ${val} · s/d ${d.end_period}` : `Diskon ${val}`;
}

export const CustomerDiscountModal: React.FC<Props> = ({
  open,
  onClose,
  customer,
  customerOptions = [],
  editingRule = null,
  currency = 'Rp',
  onSaved,
  onError,
}) => {
  const [history, setHistory] = useState<CustomerDiscountDto[]>([]);
  const [loadingHist, setLoadingHist] = useState(false);
  const [editing, setEditing] = useState<CustomerDiscountDto | null>(editingRule);
  const [submitting, setSubmitting] = useState(false);
  const [localErr, setLocalErr] = useState<string | null>(null);

  const [form, setForm] = useState({
    ppp_secret_id: customer ? String(customer.id) : customerOptions[0] ? String(customerOptions[0].id) : '',
    name: '',
    discount_type: 'fixed' as 'fixed' | 'percent',
    discount_value: '',
    max_discount_amount: '',
    start_period: currentPeriodKey(),
    end_period: '',
    max_cycles: '',
    is_active: true,
    notes: '',
  });

  const resetFormForCreate = (targetSecretId?: number) => {
    setEditing(null);
    setLocalErr(null);
    setForm({
      ppp_secret_id: String(targetSecretId ?? customer?.id ?? customerOptions[0]?.id ?? ''),
      name: '',
      discount_type: 'fixed',
      discount_value: '',
      max_discount_amount: '',
      start_period: currentPeriodKey(),
      end_period: '',
      max_cycles: '',
      is_active: true,
      notes: '',
    });
  };

  const populateFormForEdit = (rule: CustomerDiscountDto) => {
    setEditing(rule);
    setLocalErr(null);
    setForm({
      ppp_secret_id: String(rule.ppp_secret_id),
      name: rule.name,
      discount_type: rule.discount_type,
      discount_value: String(rule.discount_value),
      max_discount_amount: rule.max_discount_amount ? String(rule.max_discount_amount) : '',
      start_period: rule.start_period,
      end_period: rule.end_period || '',
      max_cycles: rule.max_cycles ? String(rule.max_cycles) : '',
      is_active: rule.is_active,
      notes: rule.notes || '',
    });
  };

  const loadHistory = async (secretId: number) => {
    setLoadingHist(true);
    try {
      const res = await api<CustomerDiscountListResponse>(
        `/api/finance/customer-discounts?ppp_secret_id=${secretId}&period_key=${currentPeriodKey()}`,
      );
      setHistory(res.items || []);
    } catch {
      setHistory([]);
    } finally {
      setLoadingHist(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    if (editingRule) {
      populateFormForEdit(editingRule);
    } else {
      resetFormForCreate(customer?.id);
    }
    if (customer?.id) {
      loadHistory(customer.id);
    } else {
      setHistory([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, customer?.id, editingRule?.id]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalErr(null);
    setSubmitting(true);
    try {
      const payload = {
        ppp_secret_id: Number(form.ppp_secret_id),
        name: form.name.trim(),
        discount_type: form.discount_type,
        discount_value: Number(form.discount_value) || 0,
        max_discount_amount:
          form.discount_type === 'percent' && form.max_discount_amount
            ? Number(form.max_discount_amount)
            : null,
        start_period: form.start_period,
        end_period: form.end_period.trim() ? form.end_period.trim() : null,
        max_cycles: form.max_cycles.trim() ? Number(form.max_cycles) : null,
        is_active: form.is_active,
        notes: form.notes.trim(),
      };
      if (editing) {
        await api(`/api/finance/customer-discounts/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        await onSaved(`Diskon "${payload.name}" berhasil diperbarui.`);
      } else {
        await api('/api/finance/customer-discounts', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        await onSaved(`Diskon berjangka "${payload.name}" berhasil ditambahkan.`);
      }
      if (customer?.id) {
        await loadHistory(customer.id);
        resetFormForCreate(customer.id);
      } else {
        onClose();
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan diskon pelanggan';
      setLocalErr(msg);
      onError?.(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const statusBadge = (status: CustomerDiscountDto['status_label']) => {
    switch (status) {
      case 'aktif':
        return <span className="px-1.5 py-0.5 rounded-xs text-[10px] font-semibold bg-emerald-950 text-emerald-300 border border-emerald-800/70">Aktif</span>;
      case 'terjadwal':
        return <span className="px-1.5 py-0.5 rounded-xs text-[10px] bg-sky-950 text-sky-300 border border-sky-800/70">Terjadwal</span>;
      case 'kuota_habis':
        return <span className="px-1.5 py-0.5 rounded-xs text-[10px] bg-amber-950 text-amber-300 border border-amber-800/70">Kuota Habis</span>;
      case 'kedaluwarsa':
        return <span className="px-1.5 py-0.5 rounded-xs text-[10px] bg-slate-800 text-slate-400 border border-slate-700">Kedaluwarsa</span>;
      default:
        return <span className="px-1.5 py-0.5 rounded-xs text-[10px] bg-rose-950/70 text-rose-300 border border-rose-800/60">Nonaktif</span>;
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        customer
          ? `Diskon Berjangka — ${customer.name}`
          : editing
          ? `Edit Diskon: ${editing.name}`
          : 'Tambah Diskon Pelanggan Berjangka'
      }
      subtitle={
        customer?.sub ||
        'Diskon aktif akan otomatis diterapkan saat pembuatan invoice & dijurnal ke COA 4104.'
      }
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-5">
        {localErr && (
          <div className="p-3 rounded-xs bg-rose-950/70 border border-rose-800 text-rose-200 text-xs">
            {localErr}
          </div>
        )}

        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-sm">
          {!customer && !editing && (
            <div className="md:col-span-2">
              <label className="block text-xs text-slate-400 mb-1.5">Pelanggan PPPoE *</label>
              <select
                required
                value={form.ppp_secret_id}
                onChange={(e) => setForm({ ...form, ppp_secret_id: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value="">-- Pilih Pelanggan --</option>
                {customerOptions.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label} {c.sub ? `(${c.sub})` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="md:col-span-2">
            <label className="block text-xs text-slate-400 mb-1.5">
              Nama / Alasan Diskon *
            </label>
            <input
              required
              placeholder="mis. Promo Pasang Baru 3 Bulan / Kompensasi Gangguan"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Tipe Diskon *</label>
            <select
              value={form.discount_type}
              onChange={(e) =>
                setForm({
                  ...form,
                  discount_type: e.target.value as 'fixed' | 'percent',
                  discount_value: '',
                  max_discount_amount: '',
                })
              }
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              <option value="fixed">Nominal Tetap ({currency})</option>
              <option value="percent">Persentase (%)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">
              {form.discount_type === 'percent' ? 'Persentase Diskon (1–100%) *' : `Nominal Diskon (${currency}) *`}
            </label>
            {form.discount_type === 'percent' ? (
              <div className="relative">
                <input
                  type="number"
                  min={1}
                  max={100}
                  required
                  placeholder="mis. 20"
                  value={form.discount_value}
                  onChange={(e) => setForm({ ...form, discount_value: e.target.value })}
                  className="w-full px-3 pr-8 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
                <Percent className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-3" />
              </div>
            ) : (
              <RupiahInput
                required
                min={1}
                placeholder="50.000"
                value={form.discount_value}
                onChange={(digits) => setForm({ ...form, discount_value: digits })}
              />
            )}
          </div>

          {form.discount_type === 'percent' && (
            <div className="md:col-span-2">
              <label className="block text-xs text-slate-400 mb-1.5">
                Batas Maksimum Potongan ({currency}, opsional)
              </label>
              <RupiahInput
                placeholder="Kosongkan jika tanpa batas atas"
                value={form.max_discount_amount}
                onChange={(digits) => setForm({ ...form, max_discount_amount: digits })}
              />
            </div>
          )}

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Periode Mulai *</label>
            <input
              type="month"
              required
              value={form.start_period}
              onChange={(e) => setForm({ ...form, start_period: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">
              Periode Selesai (opsional)
            </label>
            <input
              type="month"
              value={form.end_period}
              onChange={(e) => setForm({ ...form, end_period: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">
              Batas Jumlah Siklus Tagihan (opsional)
            </label>
            <input
              type="number"
              min={1}
              placeholder="mis. 3 (kosongkan = tanpa batas)"
              value={form.max_cycles}
              onChange={(e) => setForm({ ...form, max_cycles: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>

          <div className="flex items-end pb-2">
            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={form.is_active}
                onChange={(e) => setForm({ ...form, is_active: e.target.checked })}
              />
              Aktifkan aturan diskon ini
            </label>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs text-slate-400 mb-1.5">Catatan (opsional)</label>
            <input
              placeholder="mis. Disetujui pimpinan tanggal ..."
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>

          <div className="md:col-span-2 flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
            {editing && customer && (
              <button
                type="button"
                onClick={() => resetFormForCreate(customer.id)}
                className="px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-xs cursor-pointer mr-auto"
              >
                <Plus className="w-3.5 h-3.5 inline mr-1" /> Buat Baru
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-xs cursor-pointer"
            >
              Tutup
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-xs bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-semibold text-xs cursor-pointer"
            >
              {editing ? 'Simpan Perubahan' : 'Simpan Diskon'}
            </button>
          </div>
        </form>

        {/* Customer Discount History */}
        {customer && (
          <div className="border-t border-slate-800 pt-4 space-y-2">
            <div className="text-xs font-semibold text-slate-200">
              Riwayat &amp; Daftar Diskon Pelanggan ({history.length})
            </div>
            {loadingHist ? (
              <div className="text-xs text-slate-500 py-3">Memuat riwayat diskon...</div>
            ) : history.length === 0 ? (
              <div className="text-xs text-slate-500 py-3 bg-slate-950/60 border border-slate-800 rounded-xs text-center">
                Belum ada riwayat diskon untuk pelanggan ini.
              </div>
            ) : (
              <div className="divide-y divide-slate-800 border border-slate-800 rounded-xs text-xs max-h-56 overflow-y-auto">
                {history.map((h) => (
                  <div key={h.id} className="p-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-white">{h.name}</span>
                        {statusBadge(h.status_label)}
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                        {h.discount_type === 'percent'
                          ? `${h.discount_value}%${h.max_discount_amount ? ` (maks ${formatCurrency(h.max_discount_amount, currency)})` : ''}`
                          : formatCurrency(h.discount_value, currency)}{' '}
                        • {h.start_period} s/d {h.end_period || 'tanpa batas'} • Siklus {h.used_cycles}
                        {h.max_cycles ? `/${h.max_cycles}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => populateFormForEdit(h)}
                        className="text-sky-400 hover:underline cursor-pointer"
                        title="Edit"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await api(`/api/finance/customer-discounts/${h.id}/toggle`, {
                              method: 'POST',
                            });
                            await loadHistory(customer.id);
                            await onSaved(`Status diskon "${h.name}" diperbarui.`);
                          } catch (err: unknown) {
                            setLocalErr(err instanceof Error ? err.message : 'Gagal mengubah status');
                          }
                        }}
                        className="text-amber-300 hover:underline cursor-pointer"
                        title="Aktif/Nonaktifkan"
                      >
                        <Power className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await api(`/api/finance/customer-discounts/${h.id}`, {
                              method: 'DELETE',
                            });
                            await loadHistory(customer.id);
                            await onSaved(`Diskon "${h.name}" dihapus.`);
                          } catch (err: unknown) {
                            setLocalErr(err instanceof Error ? err.message : 'Gagal menghapus diskon');
                          }
                        }}
                        className="text-rose-400 hover:underline cursor-pointer"
                        title="Hapus"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
