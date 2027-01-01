import React, { useEffect, useMemo, useState } from 'react';
import { Hash, Percent, Save, Tag, UserPlus } from 'lucide-react';
import {
  api,
  FinanceAccount,
  formatCurrency,
  RegistrationFeeSettingsDto,
} from '../lib/api';
import { RupiahInput } from './index';

interface Props {
  accounts: FinanceAccount[];
  currency?: string;
  onMessage: (msg: string) => void;
  onError: (msg: string) => void;
}

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const RegistrationFeeSettingsTab: React.FC<Props> = ({
  accounts,
  currency = 'Rp',
  onMessage,
  onError,
}) => {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    is_enabled: false,
    default_fee: '',
    discount_type: 'none' as 'none' | 'fixed' | 'percent',
    discount_value: '',
    max_discount_amount: '',
    promo_name: '',
    promo_start_date: '',
    promo_end_date: '',
    revenue_account_code: '4103',
    default_payment_account_id: '',
    pppoe_auto_username_enabled: true,
    pppoe_username_seq_digits: '3',
    pppoe_username_next_seq: '1',
    pppoe_username_name_space_mode: 'underscore' as 'underscore' | 'compact',
    notes: '',
  });
  const [sampleName, setSampleName] = useState('NAMA');

  const postingAccounts = useMemo(() => accounts.filter((a) => a.active && !a.is_header), [accounts]);
  const revenueAccounts = useMemo(
    () => postingAccounts.filter((a) => a.account_type === 'revenue'),
    [postingAccounts],
  );
  const cashAccounts = useMemo(
    () => postingAccounts.filter((a) => a.is_cash_bank),
    [postingAccounts],
  );

  useEffect(() => {
    setLoading(true);
    api<RegistrationFeeSettingsDto>('/api/finance/registration-fee-settings')
      .then((res) => {
        setForm({
          is_enabled: Boolean(res.is_enabled),
          default_fee: res.default_fee > 0 ? String(res.default_fee) : '',
          discount_type: res.discount_type || 'none',
          discount_value: res.discount_value > 0 ? String(res.discount_value) : '',
          max_discount_amount: res.max_discount_amount ? String(res.max_discount_amount) : '',
          promo_name: res.promo_name || '',
          promo_start_date: res.promo_start_date || '',
          promo_end_date: res.promo_end_date || '',
          revenue_account_code: res.revenue_account_code || '4103',
          default_payment_account_id: res.default_payment_account_id
            ? String(res.default_payment_account_id)
            : '',
          pppoe_auto_username_enabled:
            res.pppoe_auto_username_enabled !== undefined ? Boolean(res.pppoe_auto_username_enabled) : true,
          pppoe_username_seq_digits: String(res.pppoe_username_seq_digits || 3),
          pppoe_username_next_seq: String(res.pppoe_username_next_seq || 1),
          pppoe_username_name_space_mode:
            res.pppoe_username_name_space_mode === 'compact' ? 'compact' : 'underscore',
          notes: res.notes || '',
        });
      })
      .catch((err: unknown) => {
        onError(err instanceof Error ? err.message : 'Gagal memuat pengaturan biaya pendaftaran');
      })
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const preview = useMemo(() => {
    const gross = Math.max(0, Number(form.default_fee) || 0);
    const today = todayStr();
    const startOk = !form.promo_start_date || today >= form.promo_start_date;
    const endOk = !form.promo_end_date || today <= form.promo_end_date;
    const promoActiveToday = startOk && endOk;
    let rawDisc = 0;
    if (promoActiveToday && gross > 0) {
      if (form.discount_type === 'fixed') {
        rawDisc = Math.max(0, Number(form.discount_value) || 0);
      } else if (form.discount_type === 'percent') {
        const pct = Math.min(100, Math.max(0, Number(form.discount_value) || 0));
        rawDisc = Math.floor((gross * pct) / 100);
        const cap = Number(form.max_discount_amount) || 0;
        if (cap > 0) rawDisc = Math.min(rawDisc, cap);
      }
    }
    const discount = Math.min(gross, rawDisc);
    return {
      gross,
      discount,
      net: gross - discount,
      promoActiveToday,
    };
  }, [form]);

  const usernamePreview = useMemo(() => {
    const seq = Math.max(1, Number(form.pppoe_username_next_seq) || 1);
    const digits = Math.min(6, Math.max(1, Number(form.pppoe_username_seq_digits) || 3));
    const seqStr = String(seq).padStart(digits, '0');
    const datePart = todayStr().replace(/-/g, '');
    const upper = (sampleName || '').trim().toUpperCase();
    const compact = form.pppoe_username_name_space_mode === 'compact';
    let safe = compact
      ? upper.replace(/[^A-Z0-9]/g, '')
      : upper.replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    if (!safe) safe = 'PELANGGAN';
    const prefix = `${seqStr}${datePart}_`;
    const maxName = Math.max(4, 48 - prefix.length);
    if (safe.length > maxName) safe = safe.slice(0, maxName).replace(/_+$/g, '') || 'PELANGGAN';
    return `${prefix}${safe}`;
  }, [form.pppoe_username_next_seq, form.pppoe_username_seq_digits, form.pppoe_username_name_space_mode, sampleName]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api('/api/finance/registration-fee-settings', {
        method: 'PUT',
        body: JSON.stringify({
          is_enabled: form.is_enabled,
          default_fee: Number(form.default_fee) || 0,
          discount_type: form.discount_type,
          discount_value: form.discount_type === 'none' ? 0 : Number(form.discount_value) || 0,
          max_discount_amount:
            form.discount_type === 'percent' && form.max_discount_amount
              ? Number(form.max_discount_amount)
              : null,
          promo_name: form.promo_name.trim() || null,
          promo_start_date: form.promo_start_date || null,
          promo_end_date: form.promo_end_date || null,
          revenue_account_code: form.revenue_account_code || '4103',
          default_payment_account_id: form.default_payment_account_id
            ? Number(form.default_payment_account_id)
            : null,
          pppoe_auto_username_enabled: form.pppoe_auto_username_enabled,
          pppoe_username_seq_digits: Math.min(6, Math.max(1, Number(form.pppoe_username_seq_digits) || 3)),
          pppoe_username_next_seq: Math.max(1, Number(form.pppoe_username_next_seq) || 1),
          pppoe_username_name_space_mode: form.pppoe_username_name_space_mode,
          notes: form.notes,
        }),
      });
      onMessage('Pengaturan biaya pendaftaran, promo & penamaan PPPoE berhasil disimpan.');
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan biaya pendaftaran');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xs p-6 text-center text-xs text-slate-400">
        Memuat pengaturan biaya pendaftaran...
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <form
        onSubmit={handleSave}
        className="lg:col-span-8 bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4 text-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-sky-400" /> Pengaturan Biaya Pendaftaran &amp; Promo
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Otomatis muncul di form Tambah Pelanggan Baru (PPPoE) dan membukukan jurnal double-entry ke COA Pendapatan &amp; 4104 Diskon.
            </p>
          </div>
          <label className="flex items-center gap-2 px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={form.is_enabled}
              onChange={(e) => setForm({ ...form, is_enabled: e.target.checked })}
            />
            <span className={form.is_enabled ? 'text-emerald-300 font-semibold' : 'text-slate-400'}>
              {form.is_enabled ? 'Aktif' : 'Nonaktif'}
            </span>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs text-slate-400 mb-1.5">
              Nominal Biaya Pendaftaran Default ({currency})
            </label>
            <RupiahInput
              value={form.default_fee}
              onChange={(digits) => setForm({ ...form, default_fee: digits })}
              placeholder="250.000"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">
              Akun COA Pendapatan Instalasi / Daftar
            </label>
            <select
              value={form.revenue_account_code}
              onChange={(e) => setForm({ ...form, revenue_account_code: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              {revenueAccounts.map((a) => (
                <option key={a.id} value={a.code}>
                  {a.code} — {a.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">
              Akun Kas / Bank Default (Paid Now)
            </label>
            <select
              value={form.default_payment_account_id}
              onChange={(e) => setForm({ ...form, default_payment_account_id: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              <option value="">Otomatis (1101 — Kas Tunai Kantor)</option>
              {cashAccounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Nama Promo (Opsional)</label>
            <input
              placeholder="mis. Promo Pasang Baru Awal Tahun"
              value={form.promo_name}
              onChange={(e) => setForm({ ...form, promo_name: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Tipe Diskon Promo</label>
            <select
              value={form.discount_type}
              onChange={(e) =>
                setForm({
                  ...form,
                  discount_type: e.target.value as typeof form.discount_type,
                  discount_value: '',
                  max_discount_amount: '',
                })
              }
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            >
              <option value="none">Tanpa Diskon</option>
              <option value="fixed">Nominal Tetap ({currency})</option>
              <option value="percent">Persentase (%)</option>
            </select>
          </div>

          {form.discount_type !== 'none' && (
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">
                {form.discount_type === 'percent'
                  ? 'Persentase Diskon (0–100%)'
                  : `Nominal Diskon (${currency})`}
              </label>
              {form.discount_type === 'percent' ? (
                <div className="relative">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={form.discount_value}
                    onChange={(e) => setForm({ ...form, discount_value: e.target.value })}
                    className="w-full px-3 pr-8 py-2 rounded-xs bg-slate-950 border border-slate-700"
                  />
                  <Percent className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-3" />
                </div>
              ) : (
                <RupiahInput
                  value={form.discount_value}
                  onChange={(digits) => setForm({ ...form, discount_value: digits })}
                  placeholder="50.000"
                />
              )}
            </div>
          )}

          {form.discount_type === 'percent' && (
            <div className="md:col-span-2">
              <label className="block text-xs text-slate-400 mb-1.5">
                Batas Maksimum Potongan ({currency}, opsional)
              </label>
              <RupiahInput
                value={form.max_discount_amount}
                onChange={(digits) => setForm({ ...form, max_discount_amount: digits })}
                placeholder="Kosongkan jika tanpa batas atas"
              />
            </div>
          )}

          {form.discount_type !== 'none' && (
            <>
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  Tanggal Mulai Promo (opsional)
                </label>
                <input
                  type="date"
                  value={form.promo_start_date}
                  onChange={(e) => setForm({ ...form, promo_start_date: e.target.value })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  Tanggal Akhir Promo (opsional)
                </label>
                <input
                  type="date"
                  value={form.promo_end_date}
                  onChange={(e) => setForm({ ...form, promo_end_date: e.target.value })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
            </>
          )}

          <div className="md:col-span-2">
            <label className="block text-xs text-slate-400 mb-1.5">Catatan Default</label>
            <input
              placeholder="mis. Termasuk kabel dropcore maksimal 100m & setting ONT"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>

          <div className="md:col-span-2 border-t border-slate-800 pt-4 mt-1 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-white flex items-center gap-1.5">
                  <Hash className="w-4 h-4 text-sky-400" /> Aturan Penamaan Username PPPoE Otomatis
                </h4>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Format: <span className="font-mono text-sky-300">{'{NOMOR_URUT}{YYYY}{MM}{DD}_{NAMA}'}</span> — otomatis mendeteksi nomor urut tertinggi dari pelanggan &amp; pendaftaran aktif.
                </p>
              </div>
              <label className="flex items-center gap-2 px-3 py-1 rounded-xs bg-slate-950 border border-slate-700 text-xs cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.pppoe_auto_username_enabled}
                  onChange={(e) => setForm({ ...form, pppoe_auto_username_enabled: e.target.checked })}
                />
                <span className={form.pppoe_auto_username_enabled ? 'text-emerald-300 font-semibold' : 'text-slate-400'}>
                  {form.pppoe_auto_username_enabled ? 'Aktif' : 'Nonaktif'}
                </span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Panjang Digit Urut (1–6)</label>
                <input
                  type="number"
                  min={1}
                  max={6}
                  value={form.pppoe_username_seq_digits}
                  onChange={(e) => setForm({ ...form, pppoe_username_seq_digits: e.target.value })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Nomor Urut Berikutnya</label>
                <input
                  type="number"
                  min={1}
                  value={form.pppoe_username_next_seq}
                  onChange={(e) => setForm({ ...form, pppoe_username_next_seq: e.target.value })}
                  placeholder="112"
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
                />
                <p className="text-[10px] text-slate-500 mt-0.5">mis. isi 112 untuk melanjutkan dari pelanggan sebelumnya.</p>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Mode Spasi pada Nama</label>
                <select
                  value={form.pppoe_username_name_space_mode}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      pppoe_username_name_space_mode: e.target.value as 'underscore' | 'compact',
                    })
                  }
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                >
                  <option value="underscore">Ganti spasi dengan _ (BUDI_SANTOSO)</option>
                  <option value="compact">Gabung tanpa spasi (BUDISANTOSO)</option>
                </select>
              </div>
            </div>

            <div className="rounded-xs bg-slate-950 border border-slate-800 p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-slate-400">Tes Nama:</span>
                <input
                  value={sampleName}
                  onChange={(e) => setSampleName(e.target.value)}
                  placeholder="Budi Santoso"
                  className="px-2 py-1 rounded-xs bg-slate-900 border border-slate-700 text-xs w-40"
                />
              </div>
              <div className="text-right">
                <div className="text-[10px] uppercase tracking-wider text-slate-500">Live Preview Username</div>
                <div className="font-mono font-bold text-sky-300 text-sm">{usernamePreview}</div>
              </div>
            </div>
          </div>
        </div>

        <div className="pt-3 border-t border-slate-800 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-50 text-white font-semibold cursor-pointer"
          >
            <Save className="w-4 h-4" /> {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
          </button>
        </div>
      </form>

      {/* Live Preview */}
      <div className="lg:col-span-4 bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4 h-fit text-xs">
        <div className="border-b border-slate-800 pb-2.5 flex items-center justify-between">
          <h4 className="font-semibold text-sm text-white flex items-center gap-1.5">
            <Tag className="w-4 h-4 text-purple-400" /> Simulasi Hari Ini
          </h4>
          <span
            className={`px-2 py-0.5 rounded-xs text-[10px] font-semibold ${
              form.is_enabled
                ? 'bg-emerald-950 text-emerald-300 border border-emerald-800/70'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            {form.is_enabled ? 'AKTIF' : 'NONAKTIF'}
          </span>
        </div>

        <div className="space-y-2.5">
          <div className="flex justify-between">
            <span className="text-slate-400">Biaya Pendaftaran (Gross)</span>
            <span className="font-mono text-white">{formatCurrency(preview.gross, currency)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">
              Potongan Promo {form.promo_name ? `(${form.promo_name})` : ''}
            </span>
            <span className="font-mono text-amber-300">
              -{formatCurrency(preview.discount, currency)}
            </span>
          </div>
          {form.discount_type !== 'none' && !preview.promoActiveToday && (
            <div className="p-2 rounded-xs bg-amber-950/40 border border-amber-800/60 text-amber-200 text-[11px]">
              Promo tidak berlaku pada tanggal hari ini ({todayStr()}).
            </div>
          )}
          <div className="flex justify-between pt-2.5 border-t border-slate-800 text-sm font-bold">
            <span className="text-white">Total Tagihan / Bayar</span>
            <span className="font-mono text-emerald-400">
              {formatCurrency(preview.net, currency)}
            </span>
          </div>
        </div>

        <div className="rounded-xs bg-slate-950 border border-slate-800 p-3 space-y-1 font-mono text-[11px] text-slate-300">
          <div className="font-sans text-[10px] uppercase tracking-wider text-slate-500 mb-1">
            Preview Jurnal Otomatis
          </div>
          {preview.net > 0 && (
            <div className="flex justify-between">
              <span className="text-emerald-400">D Kas/Bank atau Piutang</span>
              <span>{formatCurrency(preview.net, currency)}</span>
            </div>
          )}
          {preview.discount > 0 && (
            <div className="flex justify-between">
              <span className="text-amber-300">D 4104 Diskon</span>
              <span>{formatCurrency(preview.discount, currency)}</span>
            </div>
          )}
          {preview.gross > 0 && (
            <div className="flex justify-between">
              <span className="text-sky-400">K {form.revenue_account_code} Pendapatan</span>
              <span>{formatCurrency(preview.gross, currency)}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
