import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Edit3,
  Layers,
  Plus,
  Receipt,
  RefreshCw,
  Save,
  Settings,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  AlertBanner,
  Badge,
  DataColumn,
  DataTable,
  Modal,
  PageHeader,
  PasswordWithConfirm,
  StatCard,
  validatePasswordWithConfirmError,
} from '../components';
import {
  api,
  PlanModuleMeta,
  PlatformOverviewDto,
  PlatformPaymentSettingsDto,
  PlatformTenantRow,
  SubscriptionInvoiceDto,
  SubscriptionPlanDto,
} from '../lib/api';

type PlatformTab = 'tenants' | 'invoices' | 'plans' | 'settings';

const fmtIdr = (n: number) => `Rp ${n.toLocaleString('id-ID')}`;
const fmtLimit = (v: number) => (v < 0 ? '∞' : String(v));

export const PlatformSaasPage: React.FC = () => {
  const [tab, setTab] = useState<PlatformTab>('tenants');
  const [loading, setLoading] = useState(false);
  const [banner, setBanner] = useState<{ variant: 'error' | 'success' | 'info'; text: string } | null>(null);

  const [overview, setOverview] = useState<PlatformOverviewDto | null>(null);
  const [tenants, setTenants] = useState<PlatformTenantRow[]>([]);
  const [invoices, setInvoices] = useState<SubscriptionInvoiceDto[]>([]);
  const [plans, setPlans] = useState<SubscriptionPlanDto[]>([]);
  const [allModules, setAllModules] = useState<PlanModuleMeta[]>([]);
  const [payCfg, setPayCfg] = useState<PlatformPaymentSettingsDto | null>(null);

  // Create Tenant Modal
  const [showNewTenant, setShowNewTenant] = useState(false);
  const [newTenantErr, setNewTenantErr] = useState<string | null>(null);
  const [newTenantForm, setNewTenantForm] = useState({
    company_code: '',
    company_name: '',
    subdomain: '',
    custom_domain: '',
    owner_name: '',
    email: '',
    phone: '',
    admin_username: 'admin',
    admin_password: '',
    confirm_password: '',
    plan_id: 2,
    initial_status: 'active',
    period_days: 30,
  });

  // Edit Tenant Modal
  const [editingTenant, setEditingTenant] = useState<PlatformTenantRow | null>(null);
  const [editTenantForm, setEditTenantForm] = useState({
    company_name: '',
    subdomain: '',
    custom_domain: '',
    owner_name: '',
    email: '',
    phone: '',
    plan_id: 1,
    status: 'active',
    extend_days: 0,
    suspended_reason: '',
  });

  // Plan Modal
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [editingPlanId, setEditingPlanId] = useState<number | null>(null);
  const [planForm, setPlanForm] = useState({
    code: '',
    name: '',
    description: '',
    price_monthly: 100000,
    price_yearly: 1000000,
    trial_days: 14,
    max_routers: 2,
    max_ppp_secrets: 200,
    max_olts: 2,
    max_staff_users: 5,
    enabled_modules: ['hotspot', 'pppoe', 'auto_isolir', 'notifications', 'rbac'] as string[],
    is_active: true,
    is_public: true,
    sort_order: 20,
  });

  // Platform settings upload QRIS image
  const [qrisFile, setQrisFile] = useState<File | null>(null);
  const [savingCfg, setSavingCfg] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ov, ts, invs, plRes, cfg] = await Promise.all([
        api<PlatformOverviewDto>('/api/platform/overview'),
        api<PlatformTenantRow[]>('/api/platform/tenants'),
        api<SubscriptionInvoiceDto[]>('/api/platform/invoices'),
        api<{ plans: SubscriptionPlanDto[]; all_modules: PlanModuleMeta[] }>('/api/platform/plans'),
        api<PlatformPaymentSettingsDto>('/api/platform/payment-settings'),
      ]);
      setOverview(ov);
      setTenants(ts);
      setInvoices(invs);
      setPlans(plRes.plans);
      setAllModules(plRes.all_modules);
      setPayCfg(cfg);
    } catch (e: unknown) {
      setBanner({
        variant: 'error',
        text: e instanceof Error ? e.message : 'Gagal memuat data Platform SaaS',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    setNewTenantErr(null);
    const pwErr = validatePasswordWithConfirmError(
      newTenantForm.admin_password,
      newTenantForm.confirm_password,
      true,
    );
    if (pwErr) {
      setNewTenantErr(pwErr);
      return;
    }
    try {
      await api('/api/platform/tenants', {
        method: 'POST',
        body: JSON.stringify({
          ...newTenantForm,
          plan_id: Number(newTenantForm.plan_id),
          period_days: Number(newTenantForm.period_days) || 30,
        }),
      });
      setShowNewTenant(false);
      setNewTenantForm((f) => ({ ...f, admin_password: '', confirm_password: '' }));
      setBanner({ variant: 'success', text: 'Tenant baru berhasil dibuat dan di-seed otomatis.' });
      await loadAll();
    } catch (err: unknown) {
      const txt = err instanceof Error ? err.message : 'Gagal membuat tenant';
      setNewTenantErr(txt);
      setBanner({
        variant: 'error',
        text: txt,
      });
    }
  };

  const handleUpdateTenant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTenant) return;
    try {
      await api(`/api/platform/tenants/${editingTenant.tenant.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...editTenantForm,
          plan_id: Number(editTenantForm.plan_id),
          extend_days: Number(editTenantForm.extend_days) || 0,
        }),
      });
      setEditingTenant(null);
      setBanner({ variant: 'success', text: 'Data tenant & masa langganan diperbarui.' });
      await loadAll();
    } catch (err: unknown) {
      setBanner({
        variant: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui tenant',
      });
    }
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        ...planForm,
        price_monthly: Number(planForm.price_monthly),
        price_yearly: Number(planForm.price_yearly),
        trial_days: Number(planForm.trial_days),
        max_routers: Number(planForm.max_routers),
        max_ppp_secrets: Number(planForm.max_ppp_secrets),
        max_olts: Number(planForm.max_olts),
        max_staff_users: Number(planForm.max_staff_users),
        sort_order: Number(planForm.sort_order),
      };
      if (editingPlanId) {
        await api(`/api/platform/plans/${editingPlanId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
      } else {
        await api('/api/platform/plans', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      }
      setShowPlanModal(false);
      setEditingPlanId(null);
      setBanner({ variant: 'success', text: 'Paket langganan & modul berhasil disimpan.' });
      await loadAll();
    } catch (err: unknown) {
      setBanner({
        variant: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan paket',
      });
    }
  };

  const handleApproveInv = async (id: number) => {
    try {
      await api(`/api/platform/invoices/${id}/approve`, {
        method: 'POST',
        body: JSON.stringify({ admin_notes: 'Diverifikasi oleh Super Admin' }),
      });
      setBanner({ variant: 'success', text: 'Tagihan diverifikasi & masa aktif tenant diperpanjang.' });
      await loadAll();
    } catch (err: unknown) {
      setBanner({
        variant: 'error',
        text: err instanceof Error ? err.message : 'Gagal memverifikasi tagihan',
      });
    }
  };

  const handleRejectInv = async (id: number) => {
    const note = prompt('Alasan penolakan bukti bayar:', 'Bukti transfer / QRIS tidak sesuai atau belum masuk.');
    if (note === null) return;
    try {
      await api(`/api/platform/invoices/${id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ admin_notes: note }),
      });
      setBanner({ variant: 'info', text: 'Tagihan dikembalikan ke unpaid agar tenant unggah ulang.' });
      await loadAll();
    } catch (err: unknown) {
      setBanner({
        variant: 'error',
        text: err instanceof Error ? err.message : 'Gagal menolak tagihan',
      });
    }
  };

  const handleSavePlatformCfg = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payCfg) return;
    setSavingCfg(true);
    try {
      await api('/api/platform/payment-settings', {
        method: 'PUT',
        body: JSON.stringify(payCfg),
      });
      if (qrisFile) {
        const fd = new FormData();
        fd.append('qris', qrisFile);
        await api('/api/platform/payment-settings/qris-image', {
          method: 'POST',
          body: fd,
        });
        setQrisFile(null);
      }
      setBanner({ variant: 'success', text: 'Pengaturan pembayaran Bank/QRIS & domain platform disimpan.' });
      await loadAll();
    } catch (err: unknown) {
      setBanner({
        variant: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan platform',
      });
    } finally {
      setSavingCfg(false);
    }
  };

  const tenantCols: DataColumn<PlatformTenantRow>[] = [
    {
      key: 'code',
      header: 'Kode & Perusahaan',
      render: (r) => (
        <div>
          <div className="font-semibold text-white">{r.tenant.company_name}</div>
          <div className="text-[11px] font-mono text-sky-400">{r.tenant.company_code}</div>
          {(r.tenant.subdomain || r.tenant.custom_domain) && (
            <div className="text-[11px] text-slate-400 font-mono">
              {r.tenant.custom_domain || `${r.tenant.subdomain}${payCfg?.base_domain ? `.${payCfg.base_domain}` : ''}`}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'owner',
      header: 'Pemilik / Kontak',
      render: (r) => (
        <div className="text-xs">
          <div className="text-slate-200">{r.tenant.owner_name || '—'}</div>
          <div className="text-slate-400">{r.tenant.phone || r.tenant.email || '—'}</div>
        </div>
      ),
    },
    {
      key: 'plan',
      header: 'Paket & Berakhir',
      render: (r) => (
        <div className="text-xs">
          <div className="font-medium text-emerald-300">{r.plan_name}</div>
          <div className="text-slate-400">
            {r.subscription?.current_period_end
              ? new Date(r.subscription.current_period_end).toLocaleDateString('id-ID')
              : '—'}
          </div>
        </div>
      ),
    },
    {
      key: 'usage',
      header: 'Pemakaian',
      render: (r) => (
        <div className="text-[11px] font-mono text-slate-300">
          R:{r.usage.routers_count} • PPP:{r.usage.ppp_secrets_count} • OLT:{r.usage.olts_count} • Staf:{r.usage.staff_users_count}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <Badge
          tone={
            r.tenant.status === 'active'
              ? 'success'
              : r.tenant.status === 'suspended'
                ? 'danger'
                : 'warning'
          }
        >
          {r.tenant.status.toUpperCase()}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Aksi',
      render: (r) => (
        <button
          type="button"
          onClick={() => {
            setEditingTenant(r);
            setEditTenantForm({
              company_name: r.tenant.company_name,
              subdomain: r.tenant.subdomain || '',
              custom_domain: r.tenant.custom_domain || '',
              owner_name: r.tenant.owner_name || '',
              email: r.tenant.email || '',
              phone: r.tenant.phone || '',
              plan_id: r.plan_id || plans[0]?.id || 1,
              status: r.tenant.status,
              extend_days: 0,
              suspended_reason: r.tenant.suspended_reason || '',
            });
          }}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-sky-300 text-xs cursor-pointer"
        >
          <Edit3 className="w-3.5 h-3.5" /> Kelola
        </button>
      ),
    },
  ];

  const invoiceCols: DataColumn<SubscriptionInvoiceDto>[] = [
    {
      key: 'inv',
      header: 'Invoice & Tenant',
      render: (r) => (
        <div>
          <div className="font-mono font-semibold text-sky-300">{r.invoice_number}</div>
          <div className="text-xs text-slate-300">
            {r.company_name} ({r.company_code})
          </div>
        </div>
      ),
    },
    {
      key: 'plan',
      header: 'Paket',
      render: (r) => (
        <div className="text-xs">
          <div>{r.plan_name}</div>
          <div className="text-slate-400 uppercase">{r.billing_cycle}</div>
        </div>
      ),
    },
    {
      key: 'amt',
      header: 'Nominal',
      align: 'right',
      render: (r) => <span className="font-semibold text-white">{fmtIdr(r.amount)}</span>,
    },
    {
      key: 'method',
      header: 'Metode & Bukti',
      render: (r) => (
        <div className="space-y-0.5 text-xs">
          <Badge tone="info">{r.payment_method.toUpperCase()}</Badge>
          {r.proof_filename && (
            <div>
              <a
                href={`/api/uploads/${r.proof_filename}`}
                target="_blank"
                rel="noreferrer"
                className="text-sky-400 hover:underline"
              >
                Lihat Bukti
              </a>
            </div>
          )}
          {r.payer_notes && <div className="text-slate-400 max-w-xs truncate">{r.payer_notes}</div>}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <Badge
          tone={
            r.status === 'paid'
              ? 'success'
              : r.status === 'pending_verification'
                ? 'warning'
                : 'danger'
          }
        >
          {r.status}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Verifikasi',
      render: (r) =>
        r.status !== 'paid' && r.status !== 'void' ? (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleApproveInv(r.id)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-xs bg-emerald-700 hover:bg-emerald-600 text-white text-xs cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" /> Setujui
            </button>
            <button
              type="button"
              onClick={() => handleRejectInv(r.id)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-xs bg-rose-800 hover:bg-rose-700 text-white text-xs cursor-pointer"
            >
              <XCircle className="w-3.5 h-3.5" /> Tolak
            </button>
          </div>
        ) : (
          <span className="text-xs text-slate-500">{r.verified_by || '—'}</span>
        ),
    },
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Platform Super Admin (Multi-Tenant SaaS)"
        subtitle="Kelola penyewa ISP, modul paket berlangganan, domain/subdomain, serta verifikasi pembayaran Transfer & QRIS."
        icon={<ShieldCheck className="w-6 h-6 text-emerald-400" />}
        actions={
          <>
            <button
              type="button"
              onClick={() => loadAll()}
              disabled={loading}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-sm cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <button
              type="button"
              onClick={() => setShowNewTenant(true)}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-sm font-medium cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Tambah Tenant
            </button>
          </>
        }
      />

      {banner && (
        <AlertBanner variant={banner.variant} message={banner.text} onDismiss={() => setBanner(null)} />
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label="Total Tenant ISP"
          value={overview?.total_tenants ?? 0}
          subtext={`Aktif: ${overview?.active_tenants ?? 0} • Trial: ${overview?.trial_tenants ?? 0}`}
          tone="sky"
        />
        <StatCard
          label="Grace / Suspended"
          value={(overview?.grace_tenants ?? 0) + (overview?.suspended_tenants ?? 0)}
          subtext={`Grace: ${overview?.grace_tenants ?? 0} • Suspend: ${overview?.suspended_tenants ?? 0}`}
          tone={(overview?.suspended_tenants ?? 0) > 0 ? 'rose' : 'default'}
        />
        <StatCard
          label="Tagihan Menunggu"
          value={overview?.pending_invoices ?? 0}
          subtext="Perlu verifikasi / belum lunas"
          tone={(overview?.pending_invoices ?? 0) > 0 ? 'amber' : 'default'}
        />
        <StatCard
          label="Pendapatan SaaS"
          value={fmtIdr(overview?.total_saas_revenue ?? 0)}
          subtext={`${overview?.plans_count ?? 0} modul paket aktif`}
          tone="emerald"
        />
      </div>

      <div className="flex flex-wrap gap-1 bg-slate-900 p-1 rounded-xs border border-slate-800 w-fit text-sm">
        <button
          type="button"
          onClick={() => setTab('tenants')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xs cursor-pointer ${
            tab === 'tenants' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Building2 className="w-4 h-4" /> Tenant ({tenants.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('invoices')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xs cursor-pointer ${
            tab === 'invoices' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Receipt className="w-4 h-4" /> Verifikasi Bayar ({invoices.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('plans')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xs cursor-pointer ${
            tab === 'plans' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Layers className="w-4 h-4" /> Modul Paket ({plans.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('settings')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xs cursor-pointer ${
            tab === 'settings' ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
          }`}
        >
          <Settings className="w-4 h-4" /> Bank, QRIS &amp; Domain Platform
        </button>
      </div>

      {tab === 'tenants' && (
        <DataTable columns={tenantCols} data={tenants} rowKey={(r) => r.tenant.id} defaultPageSize={15} />
      )}

      {tab === 'invoices' && (
        <DataTable columns={invoiceCols} data={invoices} rowKey={(r) => r.id} defaultPageSize={15} />
      )}

      {tab === 'plans' && (
        <div className="space-y-3">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => {
                setEditingPlanId(null);
                setPlanForm({
                  code: '',
                  name: '',
                  description: '',
                  price_monthly: 100000,
                  price_yearly: 1000000,
                  trial_days: 14,
                  max_routers: 2,
                  max_ppp_secrets: 200,
                  max_olts: 2,
                  max_staff_users: 5,
                  enabled_modules: ['hotspot', 'pppoe', 'auto_isolir', 'notifications', 'rbac'],
                  is_active: true,
                  is_public: true,
                  sort_order: 25,
                });
                setShowPlanModal(true);
              }}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-sm font-medium cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Buat Paket Baru
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {plans.map((p) => (
              <div key={p.id} className="bg-slate-900 border border-slate-800 rounded-xs p-4 space-y-3 text-sm">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="font-bold text-white">{p.name}</div>
                    <div className="text-[11px] font-mono text-sky-400">{p.code}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingPlanId(p.id);
                      setPlanForm({
                        code: p.code,
                        name: p.name,
                        description: p.description,
                        price_monthly: p.price_monthly,
                        price_yearly: p.price_yearly,
                        trial_days: p.trial_days || 14,
                        max_routers: p.max_routers,
                        max_ppp_secrets: p.max_ppp_secrets,
                        max_olts: p.max_olts,
                        max_staff_users: p.max_staff_users,
                        enabled_modules: p.enabled_modules,
                        is_active: p.is_active ?? true,
                        is_public: p.is_public ?? true,
                        sort_order: p.sort_order ?? 10,
                      });
                      setShowPlanModal(true);
                    }}
                    className="p-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 text-sky-300 cursor-pointer"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                </div>
                <div className="text-xs text-emerald-300 font-semibold">
                  {fmtIdr(p.price_monthly)}/bln • {fmtIdr(p.price_yearly)}/thn
                </div>
                <div className="text-[11px] font-mono text-slate-300">
                  Router: {fmtLimit(p.max_routers)} • PPPoE: {fmtLimit(p.max_ppp_secrets)} • OLT:{' '}
                  {fmtLimit(p.max_olts)} • Staf: {fmtLimit(p.max_staff_users)}
                </div>
                <div className="flex flex-wrap gap-1">
                  {p.enabled_modules.map((m) => (
                    <Badge key={m} tone="info">{m}</Badge>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === 'settings' && payCfg && (
        <form
          onSubmit={handleSavePlatformCfg}
          className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4 text-sm max-w-3xl"
        >
          <h2 className="font-semibold text-base border-b border-slate-800 pb-2">
            Rekening Penerima Platform (Transfer &amp; QRIS) &amp; Domain SaaS
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Nama Bank</label>
              <input
                value={payCfg.bank_name}
                onChange={(e) => setPayCfg({ ...payCfg, bank_name: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">No. Rekening</label>
              <input
                value={payCfg.bank_account_no}
                onChange={(e) => setPayCfg({ ...payCfg, bank_account_no: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Atas Nama Rekening</label>
              <input
                value={payCfg.bank_account_name}
                onChange={(e) => setPayCfg({ ...payCfg, bank_account_name: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Nama Merchant QRIS</label>
              <input
                value={payCfg.qris_merchant_name}
                onChange={(e) => setPayCfg({ ...payCfg, qris_merchant_name: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Upload Gambar QRIS Statis (Opsional)</label>
              <input
                type="file"
                accept="image/png,image/jpeg"
                onChange={(e) => setQrisFile(e.target.files?.[0] || null)}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">
              String QRIS Statis EMVCo (Opsional — otomatis diubah jadi QRIS Dinamis sesuai nominal tagihan!)
            </label>
            <textarea
              rows={2}
              placeholder="00020101021126..."
              value={payCfg.qris_static_string}
              onChange={(e) => setPayCfg({ ...payCfg, qris_static_string: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Base Domain Wildcard (Subdomain)</label>
              <input
                placeholder="mis. app.ispanda.id"
                value={payCfg.base_domain}
                onChange={(e) => setPayCfg({ ...payCfg, base_domain: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Masa Tenggang / Grace (hari)</label>
              <input
                type="number"
                min={0}
                max={30}
                value={payCfg.grace_days}
                onChange={(e) => setPayCfg({ ...payCfg, grace_days: Number(e.target.value) || 0 })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Default Masa Trial (hari)</label>
              <input
                type="number"
                min={1}
                max={90}
                value={payCfg.trial_days}
                onChange={(e) => setPayCfg({ ...payCfg, trial_days: Number(e.target.value) || 14 })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={payCfg.allow_self_register}
              onChange={(e) => setPayCfg({ ...payCfg, allow_self_register: e.target.checked })}
              className="accent-sky-500"
            />
            Izinkan pendaftaran mandiri oleh pengguna baru di halaman Register (`/register`)
          </label>

          <div className="flex justify-end pt-2 border-t border-slate-800">
            <button
              type="submit"
              disabled={savingCfg}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-medium cursor-pointer"
            >
              <Save className="w-4 h-4" /> {savingCfg ? 'Menyimpan...' : 'Simpan Pengaturan Platform'}
            </button>
          </div>
        </form>
      )}

      {/* Modal Tambah Tenant */}
      <Modal
        open={showNewTenant}
        onClose={() => setShowNewTenant(false)}
        title="Tambah Tenant ISP Baru (Oleh Admin)"
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleCreateTenant} className="space-y-3 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Kode Perusahaan *</label>
              <input
                required
                placeholder="sabalink"
                value={newTenantForm.company_code}
                onChange={(e) => setNewTenantForm({ ...newTenantForm, company_code: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Nama Perusahaan *</label>
              <input
                required
                placeholder="Sabalink Net"
                value={newTenantForm.company_name}
                onChange={(e) => setNewTenantForm({ ...newTenantForm, company_name: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Subdomain</label>
              <input
                placeholder="sabalink"
                value={newTenantForm.subdomain}
                onChange={(e) => setNewTenantForm({ ...newTenantForm, subdomain: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Custom Domain (Opsional)</label>
              <input
                placeholder="bill.sabalink.net"
                value={newTenantForm.custom_domain}
                onChange={(e) => setNewTenantForm({ ...newTenantForm, custom_domain: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Nama Pemilik *</label>
              <input
                required
                value={newTenantForm.owner_name}
                onChange={(e) => setNewTenantForm({ ...newTenantForm, owner_name: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">No. HP / WhatsApp</label>
              <input
                value={newTenantForm.phone}
                onChange={(e) => setNewTenantForm({ ...newTenantForm, phone: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Username Admin *</label>
              <input
                required
                value={newTenantForm.admin_username}
                onChange={(e) => setNewTenantForm({ ...newTenantForm, admin_username: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div className="sm:col-span-2">
              <PasswordWithConfirm
                password={newTenantForm.admin_password}
                onPasswordChange={(val) => setNewTenantForm({ ...newTenantForm, admin_password: val })}
                confirmPassword={newTenantForm.confirm_password}
                onConfirmPasswordChange={(val) => setNewTenantForm({ ...newTenantForm, confirm_password: val })}
                passwordLabel="Password Admin *"
                confirmLabel="Konfirmasi Password Admin *"
                required
                layout="grid"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Paket Langganan</label>
              <select
                value={newTenantForm.plan_id}
                onChange={(e) => setNewTenantForm({ ...newTenantForm, plan_id: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Status Awal</label>
                <select
                  value={newTenantForm.initial_status}
                  onChange={(e) => setNewTenantForm({ ...newTenantForm, initial_status: e.target.value })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                >
                  <option value="active">Active</option>
                  <option value="trial">Trial</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Durasi (hari)</label>
                <input
                  type="number"
                  min={1}
                  value={newTenantForm.period_days}
                  onChange={(e) => setNewTenantForm({ ...newTenantForm, period_days: Number(e.target.value) || 30 })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
            </div>
          </div>
          {newTenantErr && (
            <div className="p-2.5 rounded-xs bg-rose-950/60 border border-rose-800 text-rose-200 text-xs">
              {newTenantErr}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setShowNewTenant(false)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
              Buat Tenant
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Kelola Tenant */}
      <Modal
        open={Boolean(editingTenant)}
        onClose={() => setEditingTenant(null)}
        title={`Kelola Tenant: ${editingTenant?.tenant.company_code || ''}`}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleUpdateTenant} className="space-y-3 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Nama Perusahaan</label>
              <input
                required
                value={editTenantForm.company_name}
                onChange={(e) => setEditTenantForm({ ...editTenantForm, company_name: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Paket Langganan</label>
              <select
                value={editTenantForm.plan_id}
                onChange={(e) => setEditTenantForm({ ...editTenantForm, plan_id: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              >
                {plans.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Subdomain</label>
              <input
                value={editTenantForm.subdomain}
                onChange={(e) => setEditTenantForm({ ...editTenantForm, subdomain: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Custom Domain</label>
              <input
                value={editTenantForm.custom_domain}
                onChange={(e) => setEditTenantForm({ ...editTenantForm, custom_domain: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Status Tenant</label>
              <select
                value={editTenantForm.status}
                onChange={(e) => setEditTenantForm({ ...editTenantForm, status: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value="active">Active</option>
                <option value="trial">Trial</option>
                <option value="grace">Grace</option>
                <option value="suspended">Suspended</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Tambah Masa Aktif (+hari, opsional)</label>
              <input
                type="number"
                value={editTenantForm.extend_days}
                onChange={(e) => setEditTenantForm({ ...editTenantForm, extend_days: Number(e.target.value) || 0 })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
          </div>
          {newTenantErr && (
            <div className="p-2.5 rounded-xs bg-rose-950/60 border border-rose-800 text-rose-200 text-xs">
              {newTenantErr}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setEditingTenant(null)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
              Simpan Perubahan
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Modul Paket */}
      <Modal
        open={showPlanModal}
        onClose={() => setShowPlanModal(false)}
        title={editingPlanId ? 'Edit Modul Paket Langganan' : 'Buat Paket Langganan Baru'}
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSavePlan} className="space-y-3 text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Kode Paket</label>
              <input
                disabled={Boolean(editingPlanId)}
                required
                value={planForm.code}
                onChange={(e) => setPlanForm({ ...planForm, code: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Nama Paket *</label>
              <input
                required
                value={planForm.name}
                onChange={(e) => setPlanForm({ ...planForm, name: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Harga Bulanan (Rp)</label>
              <input
                type="number"
                value={planForm.price_monthly}
                onChange={(e) => setPlanForm({ ...planForm, price_monthly: Number(e.target.value) || 0 })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Harga Tahunan (Rp)</label>
              <input
                type="number"
                value={planForm.price_yearly}
                onChange={(e) => setPlanForm({ ...planForm, price_yearly: Number(e.target.value) || 0 })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div>
              <label className="block text-slate-400 mb-1">Max Router (-1=∞)</label>
              <input
                type="number"
                value={planForm.max_routers}
                onChange={(e) => setPlanForm({ ...planForm, max_routers: Number(e.target.value) })}
                className="w-full px-2 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Max PPPoE (-1=∞)</label>
              <input
                type="number"
                value={planForm.max_ppp_secrets}
                onChange={(e) => setPlanForm({ ...planForm, max_ppp_secrets: Number(e.target.value) })}
                className="w-full px-2 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Max OLT (-1=∞)</label>
              <input
                type="number"
                value={planForm.max_olts}
                onChange={(e) => setPlanForm({ ...planForm, max_olts: Number(e.target.value) })}
                className="w-full px-2 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Max Staf (-1=∞)</label>
              <input
                type="number"
                value={planForm.max_staff_users}
                onChange={(e) => setPlanForm({ ...planForm, max_staff_users: Number(e.target.value) })}
                className="w-full px-2 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1.5">Modul Fitur yang Diizinkan pada Paket Ini:</label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              {allModules.map((m) => {
                const checked = planForm.enabled_modules.includes(m.code);
                return (
                  <label
                    key={m.code}
                    className="flex items-start gap-2 p-2 rounded-xs bg-slate-950 border border-slate-800 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => {
                        const next = e.target.checked
                          ? [...planForm.enabled_modules, m.code]
                          : planForm.enabled_modules.filter((x) => x !== m.code);
                        setPlanForm({ ...planForm, enabled_modules: next });
                      }}
                      className="accent-sky-500 mt-0.5"
                    />
                    <div>
                      <div className="font-medium text-slate-200">{m.label}</div>
                      <div className="text-[10px] text-slate-400">{m.description}</div>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>

          {newTenantErr && (
            <div className="p-2.5 rounded-xs bg-rose-950/60 border border-rose-800 text-rose-200 text-xs">
              {newTenantErr}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setShowPlanModal(false)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
              Simpan Paket
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
