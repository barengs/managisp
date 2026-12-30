import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  LogOut,
  Package,
  Receipt,
  RefreshCw,
  Router,
  User,
  Wallet,
} from 'lucide-react';
import { api, clearToken, formatCurrency } from '../lib/api';

type ClientTab = 'profile' | 'packages' | 'billing' | 'pay';

interface ClientPortalData {
  company: {
    code: string;
    name: string;
    phone: string;
    address: string;
  };
  customer: {
    id: number;
    username: string;
    full_name: string;
    phone: string;
    address: string;
    router_name: string;
    service: string;
    profile: string;
    rate_limit: string;
    status: 'active' | 'isolated' | 'disabled' | string;
    is_free: boolean;
    monthly_price: number;
    credit_balance: number;
    paid_until: string | null;
    unpaid_total: number;
  };
  packages: {
    id: number;
    name: string;
    rate_limit: string;
    monthly_price: number;
    is_current: boolean;
  }[];
  invoices: {
    id: number;
    invoice_number: string;
    period_key: string;
    due_date: string;
    gross_amount?: number;
    discount_amount?: number;
    amount: number;
    paid_amount: number;
    remaining: number;
    status: string;
    notes: string;
  }[];
  payments: {
    id: number;
    payment_number: string;
    amount: number;
    gross_amount?: number;
    discount_amount?: number;
    payment_method: string;
    paid_at: string;
    status: string;
    notes: string;
  }[];
  payment_info: {
    bank_name: string;
    bank_account_no: string;
    bank_account_name: string;
    qris_merchant_name: string;
    qris_image_url: string | null;
    instructions: string;
  };
}

function shortDate(iso: string | null): string {
  if (!iso) return 'Belum diatur';
  return iso.slice(0, 10);
}

export const ClientPortalPage: React.FC = () => {
  const navigate = useNavigate();
  const [tab, setTab] = useState<ClientTab>('profile');
  const [data, setData] = useState<ClientPortalData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  // Payment confirmation form
  const [payMethod, setPayMethod] = useState<'transfer' | 'qris'>('transfer');
  const [payInvoice, setPayInvoice] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payNotes, setPayNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [payFeedback, setPayFeedback] = useState<{ ok: boolean; message: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api<ClientPortalData>('/api/customer/me');
      setData(res);
      if (!payAmount) {
        const defaultAmt =
          res.customer.unpaid_total > 0 ? res.customer.unpaid_total : res.customer.monthly_price;
        if (defaultAmt > 0) setPayAmount(String(defaultAmt));
      }
      if (!payInvoice) {
        const openInv = res.invoices.find((i) => i.status !== 'paid' && i.status !== 'void');
        if (openInv) setPayInvoice(openInv.invoice_number);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data pelanggan');
    } finally {
      setLoading(false);
    }
  }, [payAmount, payInvoice]);

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLogout = () => {
    clearToken();
    navigate('/', { replace: true });
  };

  const handleCopyAccount = (text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = Number(payAmount.replace(/[^\d]/g, '')) || 0;
    if (numeric <= 0) {
      setPayFeedback({ ok: false, message: 'Nominal pembayaran harus lebih dari 0.' });
      return;
    }
    setSubmitting(true);
    setPayFeedback(null);
    try {
      const res = await api<{ ok: boolean; message: string }>('/api/customer/pay', {
        method: 'POST',
        body: JSON.stringify({
          invoice_number: payInvoice || null,
          amount: numeric,
          method: payMethod,
          notes: payNotes || null,
        }),
      });
      setPayFeedback({ ok: res.ok, message: res.message });
      setPayNotes('');
    } catch (err: unknown) {
      setPayFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal mengirim konfirmasi pembayaran',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const statusBadge = (status: string) => {
    if (status === 'active') {
      return (
        <span className="px-2.5 py-1 rounded-xs bg-emerald-950 border border-emerald-700 text-emerald-300 text-xs font-semibold uppercase">
          Aktif
        </span>
      );
    }
    if (status === 'isolated') {
      return (
        <span className="px-2.5 py-1 rounded-xs bg-rose-950 border border-rose-700 text-rose-300 text-xs font-semibold uppercase">
          Terisolir
        </span>
      );
    }
    return (
      <span className="px-2.5 py-1 rounded-xs bg-amber-950 border border-amber-700 text-amber-300 text-xs font-semibold uppercase">
        Nonaktif
      </span>
    );
  };

  const openInvoices = (data?.invoices || []).filter((i) => i.status !== 'paid' && i.status !== 'void');

  const navItems: { key: ClientTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: 'profile', label: 'Profil', icon: User },
    { key: 'packages', label: 'Paket', icon: Package },
    { key: 'billing', label: 'Tagihan', icon: Receipt },
    { key: 'pay', label: 'Pembayaran', icon: CreditCard },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-900/95 backdrop-blur">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xs bg-sky-500/15 border border-sky-500/40 flex items-center justify-center text-sky-400 shrink-0">
              <Router className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-white truncate">
                {data?.company.name || 'Portal Pelanggan'}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {data ? `PPPoE: ${data.customer.username}` : 'Memuat akun...'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={load}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Muat Ulang</span>
            </button>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-rose-950/60 hover:bg-rose-900/70 border border-rose-800 text-rose-200 text-xs font-medium cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Keluar</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="max-w-5xl mx-auto px-4 sm:px-6 flex gap-1 overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs sm:text-sm font-semibold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'border-sky-400 text-sky-300'
                    : 'border-transparent text-slate-400 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
                {item.key === 'billing' && openInvoices.length > 0 && (
                  <span className="ml-1 px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] leading-none">
                    {openInvoices.length}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main */}
      <main className="max-w-5xl w-full mx-auto px-4 sm:px-6 py-6 space-y-5 flex-1">
        {error && (
          <div className="p-3 rounded-xs bg-rose-950/60 border border-rose-800 text-rose-200 text-sm">
            {error}
          </div>
        )}

        {loading && !data ? (
          <div className="p-10 text-center text-slate-400 text-sm">Memuat informasi pelanggan...</div>
        ) : data ? (
          <>
            {/* PROFILE TAB */}
            {tab === 'profile' && (
              <div className="space-y-5">
                <div className="rounded-xs bg-slate-900 border border-slate-800 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="text-xs text-slate-400">Selamat datang kembali,</div>
                    <h1 className="text-2xl font-bold text-white">{data.customer.full_name}</h1>
                    <div className="text-xs text-slate-400 font-mono">
                      Username PPPoE: <span className="text-sky-300">{data.customer.username}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">{statusBadge(data.customer.status)}</div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="rounded-xs bg-slate-900 border border-slate-800 p-5">
                    <div className="text-xs text-slate-400 mb-1">Tagihan Belum Lunas</div>
                    <div
                      className={`text-2xl font-bold ${
                        data.customer.unpaid_total > 0 ? 'text-rose-300' : 'text-emerald-300'
                      }`}
                    >
                      {formatCurrency(data.customer.unpaid_total)}
                    </div>
                    {data.customer.unpaid_total > 0 && (
                      <button
                        type="button"
                        onClick={() => setTab('pay')}
                        className="mt-3 px-3 py-1.5 rounded-xs bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
                      >
                        Bayar Sekarang
                      </button>
                    )}
                  </div>

                  <div className="rounded-xs bg-slate-900 border border-slate-800 p-5">
                    <div className="text-xs text-slate-400 mb-1">Paket Aktif</div>
                    <div className="text-xl font-bold text-sky-300 font-mono">
                      {data.customer.profile}
                    </div>
                    <div className="text-xs text-slate-400 mt-1">
                      {data.customer.is_free
                        ? 'Bebas Biaya'
                        : data.customer.monthly_price > 0
                        ? `${formatCurrency(data.customer.monthly_price)} / bulan`
                        : 'Tarif sesuai admin'}
                    </div>
                  </div>

                  <div className="rounded-xs bg-slate-900 border border-slate-800 p-5">
                    <div className="text-xs text-slate-400 mb-1 flex items-center gap-1">
                      <Wallet className="w-3.5 h-3.5 text-emerald-400" /> Saldo Deposit
                    </div>
                    <div className="text-2xl font-bold text-emerald-300">
                      {formatCurrency(data.customer.credit_balance)}
                    </div>
                    <div className="text-xs text-slate-400 mt-1">
                      Masa aktif s/d:{' '}
                      <span className="font-mono text-white">
                        {shortDate(data.customer.paid_until)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="rounded-xs bg-slate-900 border border-slate-800 p-6">
                  <h2 className="text-sm font-bold text-sky-300 uppercase tracking-wide mb-4">
                    Informasi Akun &amp; Layanan
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                    <div className="flex justify-between border-b border-slate-800 pb-2 gap-3">
                      <span className="text-slate-400">Nama Lengkap</span>
                      <span className="font-medium text-right">{data.customer.full_name}</span>
                    </div>
                    <div className="flex justify-between border-b border-slate-800 pb-2 gap-3">
                      <span className="text-slate-400">Username PPPoE</span>
                      <span className="font-mono text-sky-300 text-right">
                        {data.customer.username}
                      </span>
                    </div>
                    <div className="flex justify-between border-b border-slate-800 pb-2 gap-3">
                      <span className="text-slate-400">No. HP</span>
                      <span className="font-medium text-right">{data.customer.phone || '—'}</span>
                    </div>
                    <div className="flex justify-between border-b border-slate-800 pb-2 gap-3">
                      <span className="text-slate-400">Router / Area</span>
                      <span className="font-medium text-right">{data.customer.router_name}</span>
                    </div>
                    <div className="flex justify-between border-b border-slate-800 pb-2 gap-3">
                      <span className="text-slate-400">ISP / Penyedia</span>
                      <span className="font-medium text-right">{data.company.name}</span>
                    </div>
                    <div className="flex justify-between border-b border-slate-800 pb-2 gap-3">
                      <span className="text-slate-400">Alamat</span>
                      <span className="font-medium text-right">{data.customer.address || '—'}</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* PACKAGES TAB */}
            {tab === 'packages' && (
              <div className="space-y-5">
                <div className="rounded-xs bg-slate-900 border border-sky-700/60 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div>
                    <div className="text-xs text-sky-300 uppercase font-semibold tracking-wide">
                      Paket Anda Saat Ini
                    </div>
                    <div className="text-2xl font-bold text-white font-mono mt-1">
                      {data.customer.profile}
                    </div>
                    {data.customer.rate_limit && (
                      <div className="text-xs text-slate-400 mt-1">
                        Rate Limit: <span className="font-mono text-slate-200">{data.customer.rate_limit}</span>
                      </div>
                    )}
                  </div>
                  <div className="text-left sm:text-right">
                    <div className="text-2xl font-extrabold text-emerald-300">
                      {data.customer.is_free
                        ? 'Bebas Biaya'
                        : formatCurrency(data.customer.monthly_price)}
                    </div>
                    <div className="text-xs text-slate-400">per bulan</div>
                  </div>
                </div>

                <div>
                  <h2 className="text-sm font-bold text-slate-300 uppercase tracking-wide mb-3">
                    Daftar Paket Tersedia
                  </h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {data.packages.map((pkg) => (
                      <div
                        key={pkg.id}
                        className={`rounded-xs p-5 border flex flex-col justify-between gap-4 ${
                          pkg.is_current
                            ? 'bg-sky-950/30 border-sky-500/70'
                            : 'bg-slate-900 border-slate-800'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono font-bold text-white">{pkg.name}</span>
                            {pkg.is_current && (
                              <span className="px-2 py-0.5 rounded-xs bg-sky-600 text-white text-[10px] font-semibold uppercase">
                                Aktif
                              </span>
                            )}
                          </div>
                          <div className="text-2xl font-extrabold text-emerald-300 mt-2">
                            {pkg.monthly_price > 0 ? formatCurrency(pkg.monthly_price) : 'Hubungi Admin'}
                            {pkg.monthly_price > 0 && (
                              <span className="text-xs font-normal text-slate-400"> / bln</span>
                            )}
                          </div>
                          <div className="mt-3 flex items-center gap-1.5 text-xs text-slate-300">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                            <span>
                              Kecepatan:{' '}
                              <span className="font-mono">{pkg.rate_limit || pkg.name}</span>
                            </span>
                          </div>
                        </div>
                        {!pkg.is_current && data.company.phone && (
                          <div className="text-[11px] text-slate-400">
                            Ingin ganti paket? Hubungi admin ({data.company.phone}).
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* BILLING TAB */}
            {tab === 'billing' && (
              <div className="space-y-5">
                <div className="rounded-xs bg-slate-900 border border-slate-800 overflow-hidden">
                  <div className="p-4 border-b border-slate-800 flex items-center justify-between">
                    <h2 className="text-sm font-bold text-sky-300 uppercase tracking-wide">
                      Daftar Tagihan
                    </h2>
                    <span className="text-xs text-slate-400">{data.invoices.length} invoice</span>
                  </div>
                  {data.invoices.length === 0 ? (
                    <div className="p-8 text-center text-slate-400 text-sm">
                      Belum ada tagihan untuk akun ini.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                          <tr>
                            <th className="p-3">No. Invoice</th>
                            <th className="p-3">Periode</th>
                            <th className="p-3">Jatuh Tempo</th>
                            <th className="p-3 text-right">Tagihan</th>
                            <th className="p-3 text-right">Sisa</th>
                            <th className="p-3">Status</th>
                            <th className="p-3 text-right">Aksi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {data.invoices.map((inv) => {
                            const canPay = inv.status !== 'paid' && inv.status !== 'void' && inv.remaining > 0;
                            return (
                              <tr key={inv.id}>
                                <td className="p-3 font-mono font-semibold text-white">
                                  <div>{inv.invoice_number}</div>
                                  {inv.notes && (
                                    <div className="text-[10px] font-sans font-normal text-slate-400">
                                      {inv.notes}
                                    </div>
                                  )}
                                </td>
                                <td className="p-3">{inv.period_key}</td>
                                <td className="p-3 font-mono">{inv.due_date}</td>
                                <td className="p-3 text-right">
                                  <div className="font-semibold text-white">
                                    {formatCurrency(inv.amount)}
                                  </div>
                                  {(inv.discount_amount || 0) > 0 && (
                                    <div className="text-[10px] text-amber-300">
                                      Kotor{' '}
                                      {formatCurrency(
                                        inv.gross_amount || inv.amount + (inv.discount_amount || 0),
                                      )}{' '}
                                      • Diskon {formatCurrency(inv.discount_amount || 0)}
                                    </div>
                                  )}
                                </td>
                                <td
                                  className={`p-3 text-right font-semibold ${
                                    inv.remaining > 0 ? 'text-rose-300' : 'text-emerald-300'
                                  }`}
                                >
                                  {formatCurrency(inv.remaining)}
                                </td>
                                <td className="p-3">
                                  <span
                                    className={`px-2 py-0.5 rounded-xs font-semibold uppercase text-[10px] ${
                                      inv.status === 'paid'
                                        ? 'bg-emerald-950 text-emerald-300'
                                        : inv.status === 'overdue'
                                        ? 'bg-rose-950 text-rose-300'
                                        : inv.status === 'partial'
                                        ? 'bg-amber-950 text-amber-300'
                                        : inv.status === 'void'
                                        ? 'bg-slate-800 text-slate-400 line-through'
                                        : 'bg-sky-950 text-sky-300'
                                    }`}
                                  >
                                    {inv.status}
                                  </span>
                                </td>
                                <td className="p-3 text-right">
                                  {canPay && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setPayInvoice(inv.invoice_number);
                                        setPayAmount(String(inv.remaining));
                                        setTab('pay');
                                      }}
                                      className="px-2.5 py-1 rounded-xs bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer"
                                    >
                                      Bayar
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="rounded-xs bg-slate-900 border border-slate-800 overflow-hidden">
                  <div className="p-4 border-b border-slate-800">
                    <h2 className="text-sm font-bold text-sky-300 uppercase tracking-wide">
                      Riwayat Pembayaran
                    </h2>
                  </div>
                  {data.payments.length === 0 ? (
                    <div className="p-8 text-center text-slate-400 text-sm">
                      Belum ada riwayat pembayaran.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                          <tr>
                            <th className="p-3">No. Pembayaran</th>
                            <th className="p-3">Tanggal</th>
                            <th className="p-3">Metode</th>
                            <th className="p-3 text-right">Nominal</th>
                            <th className="p-3">Catatan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800">
                          {data.payments.map((p) => (
                            <tr key={p.id}>
                              <td className="p-3 font-mono text-white">{p.payment_number}</td>
                              <td className="p-3 font-mono">{shortDate(p.paid_at)}</td>
                              <td className="p-3 uppercase">{p.payment_method}</td>
                              <td className="p-3 text-right font-semibold text-emerald-300">
                                <div>{formatCurrency(p.amount)}</div>
                                {(p.discount_amount || 0) > 0 && (
                                  <div className="text-[10px] text-amber-300">
                                    Diskon {formatCurrency(p.discount_amount || 0)}
                                  </div>
                                )}
                              </td>
                              <td className="p-3 text-slate-400">{p.notes || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* PAY TAB */}
            {tab === 'pay' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <div className="space-y-4">
                  {(data.payment_info.bank_account_no || data.payment_info.bank_name) && (
                    <div className="rounded-xs bg-slate-900 border border-slate-800 p-5 space-y-2">
                      <h2 className="text-sm font-bold text-sky-300 uppercase tracking-wide">
                        Transfer Bank
                      </h2>
                      <div className="text-xs text-slate-400">{data.payment_info.bank_name}</div>
                      <div className="flex items-center justify-between gap-2 bg-slate-950 border border-slate-800 rounded-xs px-3 py-2.5">
                        <span className="font-mono text-lg font-bold text-sky-300">
                          {data.payment_info.bank_account_no}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyAccount(data.payment_info.bank_account_no)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-xs cursor-pointer"
                        >
                          {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                          {copied ? 'Disalin' : 'Salin'}
                        </button>
                      </div>
                      {data.payment_info.bank_account_name && (
                        <div className="text-xs text-slate-300">
                          a.n. <strong>{data.payment_info.bank_account_name}</strong>
                        </div>
                      )}
                    </div>
                  )}

                  {data.payment_info.qris_image_url && (
                    <div className="rounded-xs bg-slate-900 border border-slate-800 p-5 text-center space-y-2">
                      <h2 className="text-sm font-bold text-sky-300 uppercase tracking-wide">
                        QRIS
                      </h2>
                      {data.payment_info.qris_merchant_name && (
                        <div className="text-xs text-slate-300">
                          {data.payment_info.qris_merchant_name}
                        </div>
                      )}
                      <img
                        src={data.payment_info.qris_image_url}
                        alt="QRIS"
                        className="w-56 max-w-full mx-auto rounded-xs bg-white p-2"
                      />
                    </div>
                  )}

                  {data.payment_info.instructions && (
                    <div className="rounded-xs bg-slate-900 border border-slate-800 p-5 space-y-2">
                      <h2 className="text-sm font-bold text-sky-300 uppercase tracking-wide">
                        Instruksi Pembayaran
                      </h2>
                      <p className="text-xs text-slate-300 whitespace-pre-line leading-relaxed">
                        {data.payment_info.instructions}
                      </p>
                    </div>
                  )}
                </div>

                <div className="rounded-xs bg-slate-900 border border-slate-800 p-5 h-fit">
                  <h2 className="text-sm font-bold text-sky-300 uppercase tracking-wide mb-4">
                    Konfirmasi Pembayaran
                  </h2>

                  {payFeedback && (
                    <div
                      className={`mb-4 p-3 rounded-xs border text-xs ${
                        payFeedback.ok
                          ? 'bg-emerald-950/60 border-emerald-700 text-emerald-200'
                          : 'bg-rose-950/60 border-rose-700 text-rose-200'
                      }`}
                    >
                      {payFeedback.message}
                    </div>
                  )}

                  <form onSubmit={handleConfirmPayment} className="space-y-4 text-sm">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Metode Pembayaran</label>
                      <select
                        value={payMethod}
                        onChange={(e) => setPayMethod(e.target.value as 'transfer' | 'qris')}
                        className="w-full px-3 py-2.5 rounded-xs bg-slate-950 border border-slate-700"
                      >
                        <option value="transfer">Transfer Bank</option>
                        <option value="qris">QRIS</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Pilih Invoice</label>
                      <select
                        value={payInvoice}
                        onChange={(e) => {
                          setPayInvoice(e.target.value);
                          const found = data.invoices.find((i) => i.invoice_number === e.target.value);
                          if (found && found.remaining > 0) setPayAmount(String(found.remaining));
                        }}
                        className="w-full px-3 py-2.5 rounded-xs bg-slate-950 border border-slate-700"
                      >
                        <option value="">Tagihan Berjalan</option>
                        {openInvoices.map((inv) => (
                          <option key={inv.id} value={inv.invoice_number}>
                            {inv.invoice_number} — {inv.period_key} ({formatCurrency(inv.remaining)})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Nominal Dibayar (Rp)</label>
                      <input
                        type="number"
                        min={1}
                        required
                        value={payAmount}
                        onChange={(e) => setPayAmount(e.target.value)}
                        placeholder="Contoh: 150000"
                        className="w-full px-3 py-2.5 rounded-xs bg-slate-950 border border-slate-700 font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-xs text-slate-400 mb-1">
                        Catatan / Nama Pengirim (opsional)
                      </label>
                      <textarea
                        rows={2}
                        value={payNotes}
                        onChange={(e) => setPayNotes(e.target.value)}
                        placeholder="Contoh: Transfer a.n. Budi dari BCA"
                        className="w-full px-3 py-2.5 rounded-xs bg-slate-950 border border-slate-700"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-2.5 rounded-xs bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 font-semibold text-white cursor-pointer"
                    >
                      {submitting ? 'Mengirim Konfirmasi...' : 'Kirim Konfirmasi Pembayaran'}
                    </button>
                  </form>
                </div>
              </div>
            )}
          </>
        ) : null}
      </main>

      <footer className="mt-auto border-t border-slate-800 bg-slate-950">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 text-center text-[11px] text-slate-500">
          &copy; {new Date().getFullYear()} PT. Unggul Mediatama Indonesia. All rights reserved.
        </div>
      </footer>
    </div>
  );
};
