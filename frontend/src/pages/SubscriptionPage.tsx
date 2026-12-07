import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import {
  Building2,
  CheckCircle2,
  CreditCard,
  Edit3,
  Globe,
  Lock,
  Plus,
  QrCode,
  Receipt,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AlertBanner,
  Badge,
  DataColumn,
  DataTable,
  Modal,
  PageHeader,
  PlanFormModal,
  StatCard,
} from '../components';
import {
  api,
  MySubscriptionResponse,
  SubscriptionInvoiceDto,
  SubscriptionPlanDto,
} from '../lib/api';
import { useAppDispatch, useAppSelector } from '../store';
import { fetchMyAuth } from '../store/authSlice';

type SubTab = 'plans' | 'invoices' | 'profile';

const fmtIdr = (n: number) => `Rp ${n.toLocaleString('id-ID')}`;
const fmtQuota = (val: number | undefined) => (val === undefined ? '—' : val < 0 ? 'Unlimited' : String(val));

export const SubscriptionPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const authProfile = useAppSelector((s) => s.auth.profile);
  const isSuperAdmin = Boolean(authProfile?.is_platform_admin);

  const [tab, setTab] = useState<SubTab>('plans');
  const [data, setData] = useState<MySubscriptionResponse | null>(null);
  const [publicPlans, setPublicPlans] = useState<SubscriptionPlanDto[]>([]);
  const [platformPlans, setPlatformPlans] = useState<SubscriptionPlanDto[] | null>(null);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('monthly');
  const [paymentMethod, setPaymentMethod] = useState<'mix' | 'qris' | 'transfer'>('mix');
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ variant: 'error' | 'success' | 'info' | 'warning'; text: string } | null>(null);

  // Superadmin Plan CRUD modal
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlanDto | null>(null);

  // Payment modal
  const [payingInvoice, setPayingInvoice] = useState<SubscriptionInvoiceDto | null>(null);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [payerNotes, setPayerNotes] = useState('');
  const [paymentRef, setPaymentRef] = useState('');
  const [uploadingProof, setUploadingProof] = useState(false);

  // Tenant profile / domain form
  const [companyName, setCompanyName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [subdomain, setSubdomain] = useState('');
  const [customDomain, setCustomDomain] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [mine, catalog] = await Promise.all([
        api<MySubscriptionResponse>('/api/saas/my-subscription'),
        api<{ plans: SubscriptionPlanDto[] }>('/api/saas/plans'),
      ]);
      setData(mine);
      setPublicPlans(catalog.plans);

      if (isSuperAdmin) {
        try {
          const platCatalog = await api<{ plans: SubscriptionPlanDto[] }>('/api/platform/plans');
          setPlatformPlans(platCatalog.plans);
        } catch {
          setPlatformPlans(null);
        }
      } else {
        setPlatformPlans(null);
      }

      setCompanyName(mine.tenant.company_name || '');
      setOwnerName(mine.tenant.owner_name || '');
      setEmail(mine.tenant.email || '');
      setPhone(mine.tenant.phone || '');
      setAddress(mine.tenant.address || '');
      setSubdomain(mine.tenant.subdomain || '');
      setCustomDomain(mine.tenant.custom_domain || '');
    } catch (e: unknown) {
      setBanner({
        variant: 'error',
        text: e instanceof Error ? e.message : 'Gagal memuat informasi langganan',
      });
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleDeletePlan = async (plan: SubscriptionPlanDto) => {
    if (!confirm(`Hapus paket "${plan.name}" (${plan.code})?`)) return;
    setBanner(null);
    try {
      await api(`/api/platform/plans/${plan.id}`, { method: 'DELETE' });
      setBanner({ variant: 'success', text: `Paket "${plan.name}" berhasil dihapus.` });
      await loadAll();
      dispatch(fetchMyAuth());
    } catch (err: unknown) {
      setBanner({
        variant: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus paket',
      });
    }
  };

  const displayedPlans = isSuperAdmin && platformPlans ? platformPlans : publicPlans;

  const handleCheckout = async (plan: SubscriptionPlanDto) => {
    setBanner(null);
    try {
      const inv = await api<SubscriptionInvoiceDto>('/api/saas/checkout', {
        method: 'POST',
        body: JSON.stringify({
          plan_id: plan.id,
          billing_cycle: billingCycle,
          payment_method: paymentMethod,
          payer_notes: `Langganan paket ${plan.name} (${billingCycle})`,
        }),
      });
      await loadAll();
      setTab('invoices');
      setPayingInvoice(inv);
      setBanner({
        variant: 'success',
        text: `Tagihan ${inv.invoice_number} dibuat. Silakan selesaikan pembayaran via QRIS atau Transfer Bank.`,
      });
    } catch (err: unknown) {
      setBanner({
        variant: 'error',
        text: err instanceof Error ? err.message : 'Gagal membuat tagihan langganan',
      });
    }
  };

  const handleSwitchMethod = async (inv: SubscriptionInvoiceDto, nextMethod: 'mix' | 'qris' | 'transfer') => {
    try {
      const updated = await api<SubscriptionInvoiceDto>(`/api/saas/invoices/${inv.id}/switch-method`, {
        method: 'POST',
        body: JSON.stringify({ payment_method: nextMethod }),
      });
      setPayingInvoice(updated);
      await loadAll();
    } catch (err: unknown) {
      setBanner({
        variant: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengganti metode bayar',
      });
    }
  };

  const handleUploadProof = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingInvoice) return;
    setUploadingProof(true);
    try {
      const fd = new FormData();
      if (proofFile) fd.append('proof', proofFile);
      fd.append('payer_notes', payerNotes);
      fd.append('payment_method', payingInvoice.payment_method);
      fd.append('payment_reference', paymentRef);

      await api(`/api/saas/invoices/${payingInvoice.id}/proof`, {
        method: 'POST',
        body: fd,
      });
      setPayingInvoice(null);
      setProofFile(null);
      setPayerNotes('');
      setPaymentRef('');
      setBanner({
        variant: 'success',
        text: 'Konfirmasi pembayaran dikirim! Menunggu verifikasi Admin Platform (atau konfirmasi QRIS otomatis).',
      });
      await loadAll();
    } catch (err: unknown) {
      setBanner({
        variant: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim bukti pembayaran',
      });
    } finally {
      setUploadingProof(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setBanner(null);
    try {
      await api('/api/saas/my-tenant', {
        method: 'PUT',
        body: JSON.stringify({
          company_name: companyName,
          owner_name: ownerName,
          email,
          phone,
          address,
          subdomain: subdomain.trim() || null,
          custom_domain: customDomain.trim() || null,
        }),
      });
      setBanner({
        variant: 'success',
        text: 'Profil perusahaan & konfigurasi domain berhasil diperbarui.',
      });
      await loadAll();
    } catch (err: unknown) {
      setBanner({
        variant: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan profil tenant',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const moduleMap = useMemo(
    () => new Map((data?.all_modules || []).map((m) => [m.code, m])),
    [data?.all_modules],
  );

  const invoiceCols: DataColumn<SubscriptionInvoiceDto>[] = [
    {
      key: 'invoice_number',
      header: 'No. Invoice',
      render: (r) => <span className="font-mono font-semibold text-sky-300">{r.invoice_number}</span>,
    },
    {
      key: 'plan',
      header: 'Paket & Siklus',
      render: (r) => (
        <div>
          <div className="font-medium text-slate-200">{r.plan_name}</div>
          <div className="text-[11px] text-slate-400 uppercase">{r.billing_cycle}</div>
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Nominal',
      align: 'right',
      render: (r) => <span className="font-semibold text-white">{fmtIdr(r.amount)}</span>,
    },
    {
      key: 'method',
      header: 'Metode',
      render: (r) => <Badge tone="info">{r.payment_method.toUpperCase()}</Badge>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => {
        const tone =
          r.status === 'paid'
            ? 'success'
            : r.status === 'pending_verification'
              ? 'warning'
              : r.status === 'void'
                ? 'neutral'
                : 'danger';
        return (
          <div>
            <Badge tone={tone}>{r.status}</Badge>
            {r.admin_notes && <div className="text-[11px] text-slate-400 mt-0.5">{r.admin_notes}</div>}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: 'Aksi',
      render: (r) => (
        <div className="flex items-center gap-2">
          {r.status !== 'paid' && r.status !== 'void' && (
            <button
              type="button"
              onClick={() => setPayingInvoice(r)}
              className="px-2.5 py-1 rounded-xs bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-medium cursor-pointer"
            >
              Bayar / Bukti
            </button>
          )}
          {r.proof_filename && (
            <a
              href={`/api/uploads/${r.proof_filename}`}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-sky-400 hover:underline"
            >
              Lihat Bukti
            </a>
          )}
        </div>
      ),
    },
  ];

  const tStatus = data?.tenant.status || 'trial';
  const periodEndStr = data?.subscription?.current_period_end
    ? new Date(data.subscription.current_period_end).toLocaleDateString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '—';

  return (
    <div className="space-y-4">
      <PageHeader
        title="Langganan & Paket Tenant"
        subtitle={
          data
            ? `Perusahaan: ${data.tenant.company_name} (Kode: ${data.tenant.company_code})`
            : 'Kelola modul paket aktif, pembayaran Transfer/QRIS, dan domain portal perusahaan.'
        }
        icon={<CreditCard className="w-6 h-6 text-sky-400" />}
        actions={
          <button
            type="button"
            onClick={() => loadAll()}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-sm cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        }
      />

      {data && (tStatus === 'suspended' || tStatus === 'grace') && (
        <AlertBanner
          variant={tStatus === 'suspended' ? 'error' : 'warning'}
          message={
            tStatus === 'suspended'
              ? 'Langganan perusahaan sedang ditangguhkan (SUSPENDED). Segera lakukan pembayaran & unggah bukti di tab Tagihan untuk mengaktifkan akses penuh.'
              : `Langganan memasuki Masa Tenggang (Grace Period). Segera perpanjang sebelum ${periodEndStr} agar layanan tidak ditangguhkan.`
          }
        />
      )}

      {banner && (
        <AlertBanner variant={banner.variant} message={banner.text} onDismiss={() => setBanner(null)} />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Paket & Status"
          value={data?.plan?.name || 'Belum Ada Paket'}
          subtext={`Status: ${tStatus.toUpperCase()} • Berlaku s/d ${periodEndStr}`}
          tone={tStatus === 'active' ? 'emerald' : tStatus === 'suspended' ? 'rose' : 'amber'}
        />
        <StatCard
          label="Kuota Router MikroTik"
          value={`${data?.usage.routers_count ?? 0} / ${fmtQuota(data?.plan?.max_routers)}`}
          subtext="Router aktif terdaftar"
          tone="sky"
        />
        <StatCard
          label="Kuota Pelanggan PPPoE"
          value={`${data?.usage.ppp_secrets_count ?? 0} / ${fmtQuota(data?.plan?.max_ppp_secrets)}`}
          subtext="Secret aktif di seluruh router"
          tone="default"
        />
        <StatCard
          label="Kuota OLT & Staf"
          value={`OLT ${data?.usage.olts_count ?? 0}/${fmtQuota(data?.plan?.max_olts)} • Staf ${data?.usage.staff_users_count ?? 0}/${fmtQuota(data?.plan?.max_staff_users)}`}
          subtext={`${data?.enabled_modules.length ?? 0} modul aktif`}
          tone="default"
        />
      </div>

      <div className="flex flex-wrap gap-1 bg-slate-900 p-1 rounded-xs border border-slate-800 w-fit text-sm">
        <button
          type="button"
          onClick={() => setTab('plans')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xs cursor-pointer ${
            tab === 'plans' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <CreditCard className="w-4 h-4" /> Paket &amp; Modul Fitur
        </button>
        <button
          type="button"
          onClick={() => setTab('invoices')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xs cursor-pointer ${
            tab === 'invoices' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Receipt className="w-4 h-4" /> Tagihan &amp; Bayar ({data?.invoices.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setTab('profile')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xs cursor-pointer ${
            tab === 'profile' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Globe className="w-4 h-4" /> Kode &amp; Domain Perusahaan
        </button>
      </div>

      {tab === 'plans' && (
        <div className="space-y-4">
          {/* Active Modules matrix */}
          <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 space-y-3">
            <h2 className="text-sm font-semibold text-slate-200">Modul Paket Aktif Saat Ini</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
              {(data?.all_modules || []).map((m) => {
                const enabled = data?.enabled_modules.includes(m.code) ?? false;
                return (
                  <div
                    key={m.code}
                    className={`p-2.5 rounded-xs border flex items-start gap-2 ${
                      enabled
                        ? 'bg-emerald-950/30 border-emerald-800/70 text-emerald-200'
                        : 'bg-slate-950 border-slate-800 text-slate-500'
                    }`}
                  >
                    {enabled ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <Lock className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="font-semibold">{m.label}</div>
                      <div className="text-[11px] opacity-80">{m.description}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Upgrade / Renew Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 border border-slate-800 rounded-xs p-4 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-slate-400">Siklus Tagihan:</span>
              <button
                type="button"
                onClick={() => setBillingCycle('monthly')}
                className={`px-3 py-1 rounded-xs cursor-pointer ${
                  billingCycle === 'monthly' ? 'bg-sky-600 text-white' : 'bg-slate-800 text-slate-300'
                }`}
              >
                Bulanan
              </button>
              <button
                type="button"
                onClick={() => setBillingCycle('yearly')}
                className={`px-3 py-1 rounded-xs cursor-pointer ${
                  billingCycle === 'yearly' ? 'bg-sky-600 text-white' : 'bg-slate-800 text-slate-300'
                }`}
              >
                Tahunan (Lebih Hemat)
              </button>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-slate-400">Metode Bayar:</span>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as 'mix' | 'qris' | 'transfer')}
                className="px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-slate-200"
              >
                <option value="mix">Mix (QRIS &amp; Transfer Bank)</option>
                <option value="qris">QRIS Saja</option>
                <option value="transfer">Transfer Bank Saja</option>
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-200">Daftar Paket Langganan</h2>
              {isSuperAdmin && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-sky-950/60 border border-sky-700/60 text-[11px] text-sky-300">
                  <ShieldCheck className="w-3.5 h-3.5" /> Mode Tata Kelola Super Admin
                </span>
              )}
            </div>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => {
                  setEditingPlan(null);
                  setShowPlanModal(true);
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white cursor-pointer"
              >
                <Plus className="w-4 h-4" /> Tambah Paket
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {displayedPlans.map((p) => {
              const price = billingCycle === 'yearly' ? p.price_yearly : p.price_monthly;
              const isCurrent = data?.plan?.id === p.id;
              return (
                <div
                  key={p.id}
                  className={`bg-slate-900 border rounded-xs p-5 flex flex-col justify-between space-y-4 ${
                    isCurrent ? 'border-sky-500 ring-1 ring-sky-500/30' : 'border-slate-800'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-base font-bold text-white">{p.name}</h3>
                        {isSuperAdmin && (
                          <div className="flex flex-wrap items-center gap-1 mt-1">
                            <span className="text-[11px] font-mono text-sky-400">{p.code}</span>
                            {p.is_active === false && <Badge tone="danger">Nonaktif</Badge>}
                            {p.is_public === false && <Badge tone="warning">Privat</Badge>}
                          </div>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isCurrent && <Badge tone="info">Paket Anda</Badge>}
                        {isSuperAdmin && (
                          <>
                            <button
                              type="button"
                              title="Edit Paket"
                              onClick={() => {
                                setEditingPlan(p);
                                setShowPlanModal(true);
                              }}
                              className="p-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-sky-300 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Hapus Paket"
                              onClick={() => handleDeletePlan(p)}
                              className="p-1.5 rounded-xs bg-slate-800 hover:bg-rose-900/70 text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="text-2xl font-bold text-emerald-300">
                      {fmtIdr(price)}
                      <span className="text-xs font-normal text-slate-400">
                        /{billingCycle === 'yearly' ? 'tahun' : 'bulan'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">{p.description}</p>
                    <div className="border-t border-slate-800 pt-2 text-xs space-y-1 text-slate-300 font-mono">
                      <div>Router MikroTik: {fmtQuota(p.max_routers)}</div>
                      <div>Pelanggan PPPoE: {fmtQuota(p.max_ppp_secrets)}</div>
                      <div>Perangkat OLT: {fmtQuota(p.max_olts)}</div>
                      <div>User Staf / Operator: {fmtQuota(p.max_staff_users)}</div>
                    </div>
                    <div className="flex flex-wrap gap-1 pt-1">
                      {p.enabled_modules.map((mc) => (
                        <Badge key={mc} tone="neutral">
                          {moduleMap.get(mc)?.label || mc}
                        </Badge>
                      ))}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCheckout(p)}
                    className="w-full py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-sm font-semibold cursor-pointer"
                  >
                    {isCurrent ? 'Perpanjang Paket Ini' : 'Pilih & Upgrade ke Paket Ini'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'invoices' && (
        <DataTable
          columns={invoiceCols}
          data={data?.invoices || []}
          rowKey={(r) => r.id}
          defaultPageSize={10}
          emptyMessage="Belum ada tagihan langganan SaaS."
        />
      )}

      {tab === 'profile' && (
        <form
          onSubmit={handleSaveProfile}
          className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4 text-sm max-w-3xl"
        >
          <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
            <Building2 className="w-5 h-5 text-sky-400" />
            <div>
              <h2 className="font-semibold text-base">Identitas Perusahaan, Subdomain &amp; Custom Domain</h2>
              <p className="text-xs text-slate-400">
                Setiap perusahaan memiliki kode unik dan dapat diakses melalui subdomain maupun domain kustom.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Kode Perusahaan (Tetap)</label>
              <input
                disabled
                value={data?.tenant.company_code || ''}
                className="w-full px-3 py-2 rounded-xs bg-slate-950/60 border border-slate-800 font-mono text-slate-400"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Nama Perusahaan *</label>
              <input
                required
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Nama Pemilik</label>
              <input
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Email</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">No. HP / WhatsApp</label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Alamat</label>
              <input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Subdomain {data?.payment_info.base_domain ? `(*.${data.payment_info.base_domain})` : ''}
              </label>
              <input
                placeholder="sabalink"
                value={subdomain}
                onChange={(e) => setSubdomain(e.target.value)}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Custom Domain (Arahkan A/CNAME ke server)</label>
              <input
                placeholder="bill.ispanda.net"
                value={customDomain}
                onChange={(e) => setCustomDomain(e.target.value)}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-800">
            <button
              type="submit"
              disabled={savingProfile}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-medium cursor-pointer"
            >
              <Save className="w-4 h-4" /> {savingProfile ? 'Menyimpan...' : 'Simpan Profil & Domain'}
            </button>
          </div>
        </form>
      )}

      {/* Payment Modal (Mix Transfer + QRIS) */}
      <Modal
        open={Boolean(payingInvoice)}
        onClose={() => setPayingInvoice(null)}
        title={`Pembayaran ${payingInvoice?.invoice_number || ''}`}
        maxWidthClass="max-w-2xl"
      >
        {payingInvoice && data && (
          <form onSubmit={handleUploadProof} className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xs bg-slate-950 border border-slate-800">
              <div>
                <div className="text-xs text-slate-400">Total Tagihan</div>
                <div className="text-xl font-bold text-emerald-300">{fmtIdr(payingInvoice.amount)}</div>
              </div>
              <div className="flex items-center gap-1.5 text-xs">
                {(['mix', 'qris', 'transfer'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => handleSwitchMethod(payingInvoice, m)}
                    className={`px-2.5 py-1 rounded-xs uppercase font-medium cursor-pointer ${
                      payingInvoice.payment_method === m
                        ? 'bg-sky-600 text-white'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(payingInvoice.payment_method === 'qris' || payingInvoice.payment_method === 'mix') && (
                <div className="bg-slate-950 border border-slate-800 rounded-xs p-4 flex flex-col items-center text-center space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-300">
                    <QrCode className="w-4 h-4" /> Scan QRIS ({data.payment_info.qris_merchant_name})
                  </div>
                  {payingInvoice.qris_payload ? (
                    <div className="p-2 bg-white rounded-xs">
                      <QRCodeSVG value={payingInvoice.qris_payload} size={170} />
                    </div>
                  ) : data.payment_info.qris_image_filename ? (
                    <img
                      src={`/api/uploads/${data.payment_info.qris_image_filename}`}
                      alt="QRIS"
                      className="w-44 h-44 object-contain bg-white p-1 rounded-xs"
                    />
                  ) : (
                    <div className="text-xs text-slate-500 py-8">
                      QRIS belum dikonfigurasi oleh Super Admin; gunakan Transfer Bank.
                    </div>
                  )}
                  <p className="text-[11px] text-slate-400">
                    {payingInvoice.qris_payload
                      ? 'QRIS Dinamis — nominal sudah terisi otomatis.'
                      : 'Masukkan nominal persis saat scan QRIS.'}
                  </p>
                </div>
              )}

              {(payingInvoice.payment_method === 'transfer' || payingInvoice.payment_method === 'mix') && (
                <div className="bg-slate-950 border border-slate-800 rounded-xs p-4 space-y-2 text-xs">
                  <div className="font-semibold text-emerald-300">Transfer Bank Manual</div>
                  <div className="space-y-1 text-slate-300">
                    <div>
                      Bank: <strong>{data.payment_info.bank_name || '—'}</strong>
                    </div>
                    <div>
                      No. Rekening:{' '}
                      <strong className="font-mono text-sm text-white">
                        {data.payment_info.bank_account_no || 'Belum diisi Admin'}
                      </strong>
                    </div>
                    <div>
                      Atas Nama: <strong>{data.payment_info.bank_account_name || '—'}</strong>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-400 pt-2 border-t border-slate-800">
                    {data.payment_info.payment_instructions}
                  </p>
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block text-slate-400 mb-1">Unggah Bukti Transfer / QRIS (PNG/JPG/PDF)</label>
                <input
                  type="file"
                  accept="image/png,image/jpeg,application/pdf"
                  onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">No. Referensi / RRN (Opsional)</label>
                <input
                  placeholder="Ref transaksi bank / QRIS"
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-slate-400 mb-1">Catatan Pembayaran</label>
                <input
                  placeholder="mis. Sudah bayar via QRIS BCA a/n Budi"
                  value={payerNotes}
                  onChange={(e) => setPayerNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setPayingInvoice(null)}
                className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={uploadingProof}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xs bg-emerald-600 hover:bg-emerald-500 font-semibold cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                {uploadingProof ? 'Mengirim...' : 'Konfirmasi & Kirim Bukti'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {isSuperAdmin && (
        <PlanFormModal
          open={showPlanModal}
          onClose={() => setShowPlanModal(false)}
          editingPlan={editingPlan}
          allModules={data?.all_modules || []}
          onSaved={async (message) => {
            setBanner({ variant: 'success', text: message });
            await loadAll();
            dispatch(fetchMyAuth());
          }}
        />
      )}
    </div>
  );
};
