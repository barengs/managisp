import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  History,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  UserCheck,
  UserPlus,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  api,
  CustomerRegistrationDto,
  FinanceAccount,
  formatCurrency,
  PppProfile,
  RegistrationDetailResponse,
  RegistrationFeeSettingsDto,
  RegistrationListResponse,
  SuggestedPppoeUsernameDto,
  TechnicianOptionDto,
} from '../lib/api';
import { AlertBanner, Modal, PageHeader, RupiahInput, StatCard } from '../components';
import { useAppDispatch, useAppSelector } from '../store';
import { fetchRouters } from '../store/routersSlice';

type RegStatus = CustomerRegistrationDto['status'];

const STATUS_META: Record<RegStatus, { label: string; cls: string }> = {
  registered: { label: 'Terdaftar', cls: 'bg-slate-800 text-slate-200 border-slate-700' },
  survey: { label: 'Survei', cls: 'bg-sky-950 text-sky-300 border-sky-800/70' },
  assigned: { label: 'Ditugaskan', cls: 'bg-indigo-950 text-indigo-300 border-indigo-800/70' },
  in_progress: { label: 'Dikerjakan', cls: 'bg-amber-950 text-amber-300 border-amber-800/70' },
  completed: { label: 'Terpasang & Aktif', cls: 'bg-emerald-950 text-emerald-300 border-emerald-800/70' },
  cancelled: { label: 'Dibatalkan', cls: 'bg-rose-950 text-rose-300 border-rose-800/70' },
};

export const RegistrationsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const routers = useAppSelector((s) => s.routers.items);
  const currency = 'Rp';

  const [data, setData] = useState<RegistrationListResponse | null>(null);
  const [technicians, setTechnicians] = useState<TechnicianOptionDto[]>([]);
  const [cashAccounts, setCashAccounts] = useState<FinanceAccount[]>([]);
  const [regSettings, setRegSettings] = useState<RegistrationFeeSettingsDto | null>(null);
  const [profiles, setProfiles] = useState<PppProfile[]>([]);

  const [statusFilter, setStatusFilter] = useState<'all' | RegStatus>('all');
  const [techFilter, setTechFilter] = useState<string>('');
  const [mineOnly, setMineOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Create Modal
  const [showCreate, setShowCreate] = useState(false);
  const [usernameManual, setUsernameManual] = useState(false);
  const [suggestLoading, setSuggestLoading] = useState(false);
  const [suggestedPattern, setSuggestedPattern] = useState('{SEQ}{YYYY}{MM}{DD}_{NAMA}');
  const [createForm, setCreateForm] = useState({
    customer_name: '',
    phone: '',
    email: '',
    address: '',
    odp_info: '',
    router_id: '',
    ppp_profile: '',
    desired_username: '',
    desired_password: '',
    registration_fee: '',
    discount_amount: '',
    discount_reason: '',
    payment_mode: 'paid_now' as 'paid_now' | 'invoice_unpaid' | 'free',
    scheduled_at: '',
    field_notes: '',
  });

  // Assign Modal
  const [assignTarget, setAssignTarget] = useState<CustomerRegistrationDto | null>(null);
  const [assignForm, setAssignForm] = useState({
    assigned_employee_id: '',
    scheduled_at: '',
    field_notes: '',
  });

  // Cancel Modal
  const [cancelTarget, setCancelTarget] = useState<CustomerRegistrationDto | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  // Detail & Activation Modal
  const [detail, setDetail] = useState<RegistrationDetailResponse | null>(null);
  const [activateForm, setActivateForm] = useState({
    router_id: '',
    ppp_profile: '',
    username: '',
    password: '',
    ont_serial_number: '',
    cable_length_m: '',
    odp_port: '',
    field_notes: '',
    payment_mode: 'paid_now' as 'paid_now' | 'invoice_unpaid' | 'free',
    payment_account_id: '',
    sync_to_router: true,
  });

  useEffect(() => {
    if (routers.length === 0) dispatch(fetchRouters()).catch(() => {});
  }, [dispatch, routers.length]);

  const fetchSuggestedUsername = async (rawName: string, applyTo: 'create' | 'activate') => {
    setSuggestLoading(true);
    try {
      const qs = new URLSearchParams();
      if (rawName.trim()) qs.set('customer_name', rawName.trim());
      const res = await api<SuggestedPppoeUsernameDto>(
        `/api/registrations/suggest-username?${qs.toString()}`,
      );
      setSuggestedPattern(res.pattern || '{SEQ}{YYYY}{MM}{DD}_{NAMA}');
      if (applyTo === 'create') {
        if (res.auto_enabled || rawName.trim()) {
          setCreateForm((prev) => ({ ...prev, desired_username: res.suggested_username }));
        }
      } else {
        setActivateForm((prev) => ({ ...prev, username: res.suggested_username }));
      }
    } catch {
      // ignore preview errors silently
    } finally {
      setSuggestLoading(false);
    }
  };

  useEffect(() => {
    if (!showCreate || usernameManual) return;
    if (regSettings && !regSettings.pppoe_auto_username_enabled) return;
    const trimmed = createForm.customer_name.trim();
    if (!trimmed) {
      setCreateForm((prev) => (prev.desired_username ? { ...prev, desired_username: '' } : prev));
      return;
    }
    const timer = window.setTimeout(() => {
      fetchSuggestedUsername(trimmed, 'create');
    }, 250);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showCreate, usernameManual, createForm.customer_name, regSettings]);

  const loadAll = async () => {
    setLoading(true);
    setErrMsg(null);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== 'all') qs.set('status', statusFilter);
      if (techFilter) qs.set('assigned_employee_id', techFilter);
      if (mineOnly) qs.set('mine', 'true');
      if (search.trim()) qs.set('search', search.trim());
      const [list, techs, st, accs] = await Promise.all([
        api<RegistrationListResponse>(`/api/registrations?${qs.toString()}`),
        api<TechnicianOptionDto[]>('/api/registrations/technicians').catch(() => [] as TechnicianOptionDto[]),
        api<RegistrationFeeSettingsDto>('/api/finance/registration-fee-settings').catch(() => null),
        api<FinanceAccount[]>('/api/finance/accounts').catch(() => [] as FinanceAccount[]),
      ]);
      setData(list);
      setTechnicians(techs);
      setRegSettings(st);
      setCashAccounts(accs.filter((a) => a.active && !a.is_header && a.is_cash_bank));
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal memuat data pendaftaran');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, techFilter, mineOnly]);

  useEffect(() => {
    const rid = Number(showCreate ? createForm.router_id : detail ? activateForm.router_id : 0);
    if (!rid) {
      setProfiles([]);
      return;
    }
    api<PppProfile[]>(`/api/routers/${rid}/ppp/profiles`)
      .then(setProfiles)
      .catch(() => setProfiles([]));
  }, [showCreate, createForm.router_id, detail, activateForm.router_id]);

  const openCreateModal = () => {
    const today = new Date().toISOString().slice(0, 10);
    let fee = 0;
    let disc = 0;
    let reason = '';
    if (regSettings?.is_enabled && regSettings.default_fee > 0) {
      fee = regSettings.default_fee;
      const promoOk =
        (!regSettings.promo_start_date || today >= regSettings.promo_start_date) &&
        (!regSettings.promo_end_date || today <= regSettings.promo_end_date);
      if (promoOk) {
        if (regSettings.discount_type === 'fixed') {
          disc = Math.min(fee, regSettings.discount_value);
        } else if (regSettings.discount_type === 'percent') {
          disc = Math.floor((fee * regSettings.discount_value) / 100);
          if (regSettings.max_discount_amount) disc = Math.min(disc, regSettings.max_discount_amount);
          disc = Math.min(fee, disc);
        }
        if (disc > 0) reason = regSettings.promo_name || '';
      }
    }
    setCreateForm({
      customer_name: '',
      phone: '',
      email: '',
      address: '',
      odp_info: '',
      router_id: routers[0] ? String(routers[0].id) : '',
      ppp_profile: '',
      desired_username: '',
      desired_password: '',
      registration_fee: fee > 0 ? String(fee) : '',
      discount_amount: disc > 0 ? String(disc) : '',
      discount_reason: reason,
      payment_mode: fee - disc <= 0 ? 'free' : 'paid_now',
      scheduled_at: '',
      field_notes: '',
    });
    setUsernameManual(false);
    setShowCreate(true);
  };

  const openAssignModal = (r: CustomerRegistrationDto) => {
    setAssignTarget(r);
    setAssignForm({
      assigned_employee_id: r.assigned_employee_id
        ? String(r.assigned_employee_id)
        : technicians[0]
        ? String(technicians[0].employee_id)
        : '',
      scheduled_at: r.scheduled_at || '',
      field_notes: r.field_notes || '',
    });
  };

  const openDetailModal = async (id: number) => {
    setErrMsg(null);
    try {
      const d = await api<RegistrationDetailResponse>(`/api/registrations/${id}`);
      setDetail(d);
      setActivateForm({
        router_id: d.router_id ? String(d.router_id) : routers[0] ? String(routers[0].id) : '',
        ppp_profile: d.ppp_profile || '',
        username: d.desired_username || '',
        password: d.desired_password || '',
        ont_serial_number: d.ont_serial_number || '',
        cable_length_m: d.cable_length_m != null ? String(d.cable_length_m) : '',
        odp_port: d.odp_port || '',
        field_notes: d.field_notes || '',
        payment_mode: d.payment_mode,
        payment_account_id: regSettings?.default_payment_account_id
          ? String(regSettings.default_payment_account_id)
          : cashAccounts[0]
          ? String(cashAccounts[0].id)
          : '',
        sync_to_router: true,
      });
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal memuat detail pendaftaran');
    }
  };

  const quickStatus = async (id: number, status: RegStatus, note?: string) => {
    setErrMsg(null);
    try {
      await api(`/api/registrations/${id}/status`, {
        method: 'POST',
        body: JSON.stringify({ status, note: note || '' }),
      });
      setMsg(`Status pendaftaran diperbarui ke ${STATUS_META[status].label}.`);
      await loadAll();
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Gagal memperbarui status');
    }
  };

  const createFeePreview = useMemo(() => {
    const gross = Math.max(0, Number(createForm.registration_fee) || 0);
    const disc = Math.min(gross, Math.max(0, Number(createForm.discount_amount) || 0));
    return { gross, disc, net: gross - disc };
  }, [createForm.registration_fee, createForm.discount_amount]);

  const s = data?.summary;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Pendaftaran Pelanggan Baru (PSB)"
        subtitle="Alur pasang baru PPPoE dari pendaftaran, survei, delegasi teknisi, hingga aktivasi otomatis & jurnal biaya pendaftaran."
        icon={<UserPlus className="w-6 h-6 text-sky-400" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => loadAll()}
              disabled={loading}
              className="flex items-center gap-1 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-xs cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <button
              onClick={openCreateModal}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Pendaftaran Baru
            </button>
          </div>
        }
      />

      {errMsg && <AlertBanner variant="error" message={errMsg} onDismiss={() => setErrMsg(null)} />}
      {msg && <AlertBanner variant="info" message={msg} onDismiss={() => setMsg(null)} />}

      {/* 6 Status KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        <StatCard label="Terdaftar" value={`${s?.registered || 0}`} tone="sky" />
        <StatCard label="Survei" value={`${s?.survey || 0}`} tone="sky" />
        <StatCard label="Ditugaskan" value={`${s?.assigned || 0}`} tone="amber" />
        <StatCard label="Dikerjakan" value={`${s?.in_progress || 0}`} tone="amber" />
        <StatCard label="Terpasang & Aktif" value={`${s?.completed || 0}`} tone="emerald" />
        <StatCard label="Dibatalkan" value={`${s?.cancelled || 0}`} tone="rose" />
      </div>

      {/* Filter Bar */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
            <input
              type="text"
              placeholder="Cari kode PSB, nama, HP, alamat..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') loadAll();
              }}
              className="pl-8 pr-3 py-1.5 w-60 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
            className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
          >
            <option value="all">Semua Status</option>
            {Object.entries(STATUS_META).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
              </option>
            ))}
          </select>
          <select
            value={techFilter}
            onChange={(e) => setTechFilter(e.target.value)}
            className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
          >
            <option value="">Semua Teknisi</option>
            {technicians.map((t) => (
              <option key={t.employee_id} value={t.employee_id}>
                {t.full_name} ({t.employee_code})
              </option>
            ))}
          </select>
          <button
            onClick={() => setMineOnly((v) => !v)}
            className={`px-3 py-1.5 rounded-xs border font-medium cursor-pointer ${
              mineOnly
                ? 'bg-sky-600 border-sky-500 text-white'
                : 'bg-slate-950 border-slate-700 text-slate-300 hover:text-white'
            }`}
          >
            Tugas Saya
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Kode &amp; Calon Pelanggan</th>
                <th className="p-3">Paket &amp; Router</th>
                <th className="p-3">Teknisi &amp; Jadwal</th>
                <th className="p-3 text-right">Biaya Pendaftaran</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {(data?.items || []).map((r) => {
                const st = STATUS_META[r.status] || STATUS_META.registered;
                return (
                  <tr key={r.id} className={r.status === 'cancelled' ? 'opacity-60' : ''}>
                    <td className="p-3">
                      <div className="font-mono text-[11px] text-sky-400 font-semibold">
                        {r.registration_code}
                      </div>
                      <div className="font-semibold text-white">{r.customer_name}</div>
                      <div className="text-[11px] text-slate-400">
                        {r.phone || '—'}{r.address ? ` • ${r.address}` : ''}
                      </div>
                    </td>
                    <td className="p-3">
                      <div className="font-mono text-sky-300">{r.ppp_profile || '—'}</div>
                      <div className="text-[11px] text-slate-400">{r.router_name || 'Router belum dipilih'}</div>
                      {r.odp_info && <div className="text-[10px] text-slate-500">ODP: {r.odp_info}</div>}
                    </td>
                    <td className="p-3">
                      {(() => {
                        const canAssign = r.status !== 'completed' && r.status !== 'cancelled';
                        const hasTech = Boolean(r.assigned_employee_name || r.assigned_user_username);
                        if (!hasTech) {
                          return canAssign ? (
                            <button
                              type="button"
                              onClick={() => openAssignModal(r)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-indigo-950/70 hover:bg-indigo-800/80 border border-indigo-700/60 text-indigo-300 font-semibold cursor-pointer"
                            >
                              + Tugaskan
                            </button>
                          ) : (
                            <span className="text-slate-500">Belum ditugaskan</span>
                          );
                        }
                        return (
                          <div
                            onClick={canAssign ? () => openAssignModal(r) : undefined}
                            className={canAssign ? 'group cursor-pointer' : undefined}
                            title={canAssign ? 'Klik untuk ganti teknisi / jadwal' : undefined}
                          >
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {r.assigned_employee_name ? (
                                <span className="text-slate-100 font-medium group-hover:text-indigo-200 transition-colors">
                                  {r.assigned_employee_name}
                                </span>
                              ) : (
                                <span className="font-mono text-slate-200 group-hover:text-indigo-200 transition-colors">
                                  @{r.assigned_user_username}
                                </span>
                              )}
                              {canAssign && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openAssignModal(r);
                                  }}
                                  className="px-1.5 py-0.5 rounded-xs bg-indigo-950/80 hover:bg-indigo-800 border border-indigo-800/70 text-[10px] text-indigo-300 font-medium cursor-pointer"
                                >
                                  Ganti
                                </button>
                              )}
                            </div>
                            {r.assigned_employee_name && (
                              <div className="text-[10px] text-slate-400 font-mono">
                                {r.assigned_employee_code}
                                {r.assigned_user_username ? ` · @${r.assigned_user_username}` : ''}
                              </div>
                            )}
                            {r.scheduled_at && (
                              <div className="text-[10px] text-amber-300 mt-0.5">{r.scheduled_at}</div>
                            )}
                          </div>
                        );
                      })()}
                    </td>
                    <td className="p-3 text-right font-mono">
                      <div className="font-bold text-white">
                        {formatCurrency(r.net_registration_fee, currency)}
                      </div>
                      {r.discount_amount > 0 && (
                        <div className="text-[10px] text-amber-300">
                          {formatCurrency(r.registration_fee, currency)} − {formatCurrency(r.discount_amount, currency)}
                        </div>
                      )}
                      <div className="text-[10px] text-slate-500 uppercase">{r.payment_mode}</div>
                    </td>
                    <td className="p-3">
                      <span className={`inline-block px-2 py-0.5 rounded-xs border text-[10px] font-semibold ${st.cls}`}>
                        {st.label}
                      </span>
                      {r.cancel_reason && (
                        <div className="text-[10px] text-rose-300 mt-0.5 max-w-[140px] truncate" title={r.cancel_reason}>
                          {r.cancel_reason}
                        </div>
                      )}
                    </td>
                    <td className="p-3 text-right whitespace-nowrap">
                      <div className="inline-flex flex-wrap justify-end gap-1.5">
                        {r.status === 'registered' && (
                          <button
                            onClick={() => quickStatus(r.id, 'survey', 'Masuk tahap survei')}
                            className="px-2 py-1 rounded-xs bg-sky-900/70 hover:bg-sky-800 text-sky-200 cursor-pointer"
                          >
                            Survei
                          </button>
                        )}
                        {r.status !== 'completed' && r.status !== 'cancelled' && (
                          <button
                            onClick={() => openAssignModal(r)}
                            className="px-2 py-1 rounded-xs bg-indigo-900/70 hover:bg-indigo-800 text-indigo-200 cursor-pointer inline-flex items-center gap-1"
                          >
                            <UserCheck className="w-3 h-3" /> Delegasikan
                          </button>
                        )}
                        {r.status === 'assigned' && (
                          <button
                            onClick={() => quickStatus(r.id, 'in_progress', 'Instalasi dimulai')}
                            className="px-2 py-1 rounded-xs bg-amber-900/70 hover:bg-amber-800 text-amber-200 cursor-pointer inline-flex items-center gap-1"
                          >
                            <Play className="w-3 h-3" /> Mulai
                          </button>
                        )}
                        {(r.status === 'assigned' || r.status === 'in_progress' || r.status === 'survey') && (
                          <button
                            onClick={() => openDetailModal(r.id)}
                            className="px-2 py-1 rounded-xs bg-emerald-700 hover:bg-emerald-600 text-white font-semibold cursor-pointer inline-flex items-center gap-1"
                          >
                            <Zap className="w-3 h-3" /> Aktifkan
                          </button>
                        )}
                        <button
                          onClick={() => openDetailModal(r.id)}
                          className="px-2 py-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer inline-flex items-center gap-1"
                        >
                          <History className="w-3 h-3" /> Detail
                        </button>
                        {r.status !== 'completed' && r.status !== 'cancelled' && (
                          <button
                            onClick={() => {
                              setCancelTarget(r);
                              setCancelReason('');
                            }}
                            className="px-2 py-1 rounded-xs bg-rose-950 hover:bg-rose-900 text-rose-300 cursor-pointer inline-flex items-center gap-1"
                          >
                            <XCircle className="w-3 h-3" /> Batal
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {(data?.items.length || 0) === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-500">
                    Belum ada pendaftaran pelanggan baru sesuai filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MODAL PENDAFTARAN BARU */}
      <Modal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        title="Pendaftaran Pelanggan Baru (PSB)"
        subtitle="Biaya pendaftaran & promo aktif otomatis terisi dari pengaturan Biaya Pendaftaran."
        maxWidthClass="max-w-2xl"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setErrMsg(null);
            try {
              const created = await api<CustomerRegistrationDto>('/api/registrations', {
                method: 'POST',
                body: JSON.stringify({
                  customer_name: createForm.customer_name,
                  phone: createForm.phone,
                  email: createForm.email || null,
                  address: createForm.address,
                  odp_info: createForm.odp_info || null,
                  router_id: createForm.router_id ? Number(createForm.router_id) : null,
                  ppp_profile: createForm.ppp_profile,
                  desired_username: createForm.desired_username || null,
                  desired_password: createForm.desired_password || null,
                  registration_fee: Number(createForm.registration_fee) || 0,
                  discount_amount: Number(createForm.discount_amount) || 0,
                  discount_reason: createForm.discount_reason || null,
                  payment_mode: createForm.payment_mode,
                  scheduled_at: createForm.scheduled_at || null,
                  field_notes: createForm.field_notes || null,
                }),
              });
              setMsg(`Pendaftaran ${created.registration_code} untuk ${created.customer_name} berhasil dibuat.`);
              setShowCreate(false);
              await loadAll();
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal membuat pendaftaran');
            }
          }}
          className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-sm"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1">Nama Calon Pelanggan *</label>
            <input required value={createForm.customer_name} onChange={(e) => setCreateForm({ ...createForm, customer_name: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">No. HP / WhatsApp *</label>
            <input required value={createForm.phone} onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div className="md:col-span-2">
            <label className="block text-xs text-slate-400 mb-1">Alamat Pemasangan *</label>
            <input required value={createForm.address} onChange={(e) => setCreateForm({ ...createForm, address: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Router / POP</label>
            <select value={createForm.router_id} onChange={(e) => setCreateForm({ ...createForm, router_id: e.target.value, ppp_profile: '' })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700">
              <option value="">-- Pilih Router --</option>
              {routers.map((r) => (
                <option key={r.id} value={r.id}>{r.hotspot_name} ({r.session_name})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Paket PPPoE</label>
            <input list="psb-profiles" value={createForm.ppp_profile} onChange={(e) => setCreateForm({ ...createForm, ppp_profile: e.target.value })} placeholder="mis. 20Mb" className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
            <datalist id="psb-profiles">
              {profiles.map((p) => (
                <option key={p.id} value={p.name}>{p.rate_limit}</option>
              ))}
            </datalist>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Info ODP (opsional)</label>
            <input value={createForm.odp_info} onChange={(e) => setCreateForm({ ...createForm, odp_info: e.target.value })} placeholder="ODP-A1" className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs text-slate-400">Username PPPoE Diinginkan</label>
              <button
                type="button"
                disabled={suggestLoading}
                onClick={() => {
                  setUsernameManual(false);
                  fetchSuggestedUsername(createForm.customer_name || 'NAMA', 'create');
                }}
                className="inline-flex items-center gap-1 text-[10px] text-sky-400 hover:text-sky-300 cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="w-3 h-3" /> {suggestLoading ? 'Memuat...' : 'Auto-Generate'}
              </button>
            </div>
            <input
              value={createForm.desired_username}
              onChange={(e) => {
                setUsernameManual(Boolean(e.target.value.trim()));
                setCreateForm({ ...createForm, desired_username: e.target.value });
              }}
              placeholder={suggestedPattern}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
            />
            <div className="text-[10px] text-slate-500 mt-0.5 font-mono">
              Format otomatis: {suggestedPattern}
              {usernameManual ? ' (mode manual)' : ''}
            </div>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Biaya Pendaftaran ({currency})</label>
            <RupiahInput value={createForm.registration_fee} onChange={(d) => setCreateForm({ ...createForm, registration_fee: d })} />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Diskon / Potongan ({currency})</label>
            <RupiahInput value={createForm.discount_amount} onChange={(d) => setCreateForm({ ...createForm, discount_amount: d })} />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Alasan Diskon</label>
            <input value={createForm.discount_reason} onChange={(e) => setCreateForm({ ...createForm, discount_reason: e.target.value })} placeholder="Promo Pasang Baru" className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Metode Pembayaran</label>
            <select value={createForm.payment_mode} onChange={(e) => setCreateForm({ ...createForm, payment_mode: e.target.value as typeof createForm.payment_mode })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700">
              <option value="paid_now">Bayar Langsung (Kas/Bank)</option>
              <option value="invoice_unpaid">Tagihan (Piutang)</option>
              <option value="free">Gratis / Bebas Biaya</option>
            </select>
          </div>
          <div className="md:col-span-2 rounded-xs bg-slate-950 border border-slate-800 p-2.5 flex items-center justify-between text-xs">
            <span className="text-slate-400">
              Biaya {formatCurrency(createFeePreview.gross, currency)} − Diskon {formatCurrency(createFeePreview.disc, currency)}
            </span>
            <span className="font-mono font-bold text-emerald-400">
              Net: {formatCurrency(createFeePreview.net, currency)}
            </span>
          </div>
          <div className="md:col-span-2 flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setShowCreate(false)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-white font-semibold cursor-pointer">Simpan Pendaftaran</button>
          </div>
        </form>
      </Modal>

      {/* MODAL BATAL */}
      <Modal
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        title={cancelTarget ? `Batalkan ${cancelTarget.registration_code}?` : ''}
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!cancelTarget) return;
            try {
              await api(`/api/registrations/${cancelTarget.id}/status`, {
                method: 'POST',
                body: JSON.stringify({ status: 'cancelled', cancel_reason: cancelReason }),
              });
              setMsg(`Pendaftaran ${cancelTarget.registration_code} dibatalkan.`);
              setCancelTarget(null);
              await loadAll();
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal membatalkan');
            }
          }}
          className="space-y-4 text-sm"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1">Alasan Pembatalan *</label>
            <input required value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="mis. Di luar jangkauan ODP / batal pasang" className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setCancelTarget(null)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer">Konfirmasi Batal</button>
          </div>
        </form>
      </Modal>

      {/* MODAL DETAIL, TIMELINE & AKTIVASI PPPoE */}
      <Modal
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail ? `Detail & Aktivasi — ${detail.registration_code}` : ''}
        subtitle={detail ? `${detail.customer_name} • ${STATUS_META[detail.status]?.label}` : ''}
        maxWidthClass="max-w-3xl"
      >
        {detail && (
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-slate-950 border border-slate-800 rounded-xs p-3">
              <div><div className="text-slate-400">HP</div><div className="text-white">{detail.phone || '—'}</div></div>
              <div><div className="text-slate-400">Paket</div><div className="font-mono text-sky-300">{detail.ppp_profile || '—'}</div></div>
              <div>
                <div className="text-slate-400">Teknisi</div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-white">{detail.assigned_employee_name || (detail.assigned_user_username ? `@${detail.assigned_user_username}` : 'Belum ditugaskan')}</span>
                  {detail.status !== 'completed' && detail.status !== 'cancelled' && (
                    <button
                      type="button"
                      onClick={() => openAssignModal(detail)}
                      className="px-1.5 py-0.5 rounded-xs bg-indigo-900/80 hover:bg-indigo-800 text-[10px] text-indigo-200 font-semibold cursor-pointer"
                    >
                      {detail.assigned_employee_name || detail.assigned_user_username ? 'Ganti Teknisi' : 'Tugaskan'}
                    </button>
                  )}
                </div>
                {detail.scheduled_at && (
                  <div className="text-[10px] text-amber-300 mt-0.5">{detail.scheduled_at}</div>
                )}
              </div>
              <div><div className="text-slate-400">Biaya Net</div><div className="font-mono font-bold text-emerald-300">{formatCurrency(detail.net_registration_fee, currency)}</div></div>
              <div className="col-span-2 sm:col-span-4"><div className="text-slate-400">Alamat</div><div className="text-white">{detail.address || '—'}</div></div>
            </div>

            {detail.status !== 'completed' && detail.status !== 'cancelled' && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setErrMsg(null);
                  try {
                    const res = await api<{
                      ppp_username: string;
                      warning?: string | null;
                      journal_entry_number?: string | null;
                    }>(`/api/registrations/${detail.id}/activate`, {
                      method: 'POST',
                      body: JSON.stringify({
                        router_id: Number(activateForm.router_id),
                        ppp_profile: activateForm.ppp_profile,
                        username: activateForm.username || null,
                        password: activateForm.password || null,
                        ont_serial_number: activateForm.ont_serial_number || null,
                        cable_length_m: activateForm.cable_length_m ? Number(activateForm.cable_length_m) : null,
                        odp_port: activateForm.odp_port || null,
                        field_notes: activateForm.field_notes || null,
                        payment_mode: activateForm.payment_mode,
                        payment_account_id: activateForm.payment_account_id ? Number(activateForm.payment_account_id) : null,
                        sync_to_router: activateForm.sync_to_router,
                      }),
                    });
                    const extra = [
                      res.journal_entry_number ? `Jurnal: ${res.journal_entry_number}` : '',
                      res.warning || '',
                    ]
                      .filter(Boolean)
                      .join(' • ');
                    setMsg(`Aktivasi selesai! PPPoE '${res.ppp_username}' aktif.${extra ? ` (${extra})` : ''}`);
                    setDetail(null);
                    await loadAll();
                  } catch (err: unknown) {
                    setErrMsg(err instanceof Error ? err.message : 'Gagal aktivasi PPPoE');
                  }
                }}
                className="rounded-xs border border-emerald-800/60 bg-emerald-950/15 p-4 space-y-3"
              >
                <div className="font-semibold text-sm text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4" /> Data Lapangan &amp; Aktivasi PPPoE
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Router / POP *</label>
                    <select required value={activateForm.router_id} onChange={(e) => setActivateForm({ ...activateForm, router_id: e.target.value })} className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700">
                      <option value="">-- Pilih Router --</option>
                      {routers.map((r) => (
                        <option key={r.id} value={r.id}>{r.hotspot_name} ({r.session_name})</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Profil PPPoE *</label>
                    <input required value={activateForm.ppp_profile} onChange={(e) => setActivateForm({ ...activateForm, ppp_profile: e.target.value })} className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700" />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[11px] text-slate-400">Username PPPoE</label>
                      <button
                        type="button"
                        disabled={suggestLoading}
                        onClick={() => fetchSuggestedUsername(detail.customer_name || 'NAMA', 'activate')}
                        className="inline-flex items-center gap-1 text-[10px] text-sky-400 hover:text-sky-300 cursor-pointer disabled:opacity-50"
                      >
                        <Sparkles className="w-3 h-3" /> Auto-Generate
                      </button>
                    </div>
                    <input value={activateForm.username} onChange={(e) => setActivateForm({ ...activateForm, username: e.target.value })} placeholder={suggestedPattern} className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700 font-mono" />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Password PPPoE</label>
                    <input value={activateForm.password} onChange={(e) => setActivateForm({ ...activateForm, password: e.target.value })} placeholder="acak aman jika kosong" className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700 font-mono" />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">Serial Number ONT</label>
                    <input value={activateForm.ont_serial_number} onChange={(e) => setActivateForm({ ...activateForm, ont_serial_number: e.target.value })} placeholder="ZTEGC..." className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700 font-mono" />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Kabel (m)</label>
                      <input type="number" min={0} value={activateForm.cable_length_m} onChange={(e) => setActivateForm({ ...activateForm, cable_length_m: e.target.value })} className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700" />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Port ODP</label>
                      <input value={activateForm.odp_port} onChange={(e) => setActivateForm({ ...activateForm, odp_port: e.target.value })} placeholder="Port 3" className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700" />
                    </div>
                  </div>
                  {detail.registration_fee > 0 && activateForm.payment_mode === 'paid_now' && (
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">Akun Kas / Bank Penerima</label>
                      <select value={activateForm.payment_account_id} onChange={(e) => setActivateForm({ ...activateForm, payment_account_id: e.target.value })} className="w-full px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700">
                        <option value="">Default / 1101</option>
                        {cashAccounts.map((a) => (
                          <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="flex items-end pb-1">
                    <label className="flex items-center gap-2 cursor-pointer text-slate-300">
                      <input type="checkbox" checked={activateForm.sync_to_router} onChange={(e) => setActivateForm({ ...activateForm, sync_to_router: e.target.checked })} />
                      Push langsung ke MikroTik
                    </label>
                  </div>
                </div>
                <div className="flex justify-end pt-2">
                  <button type="submit" className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xs bg-emerald-600 hover:bg-emerald-500 text-white font-semibold cursor-pointer">
                    <Zap className="w-4 h-4" /> Aktifkan PPPoE &amp; Selesaikan
                  </button>
                </div>
              </form>
            )}

            {/* Timeline Logs */}
            <div className="space-y-2">
              <div className="font-semibold text-slate-200 flex items-center gap-1.5">
                <ClipboardList className="w-4 h-4 text-sky-400" /> Riwayat Status ({detail.logs.length})
              </div>
              <div className="border border-slate-800 rounded-xs divide-y divide-slate-800 max-h-52 overflow-y-auto">
                {detail.logs.map((lg) => (
                  <div key={lg.id} className="p-2.5 flex items-start justify-between gap-3">
                    <div>
                      <div className="font-medium text-white">
                        {lg.from_status ? `${STATUS_META[lg.from_status as RegStatus]?.label || lg.from_status} → ` : ''}
                        <span className="text-sky-300">{STATUS_META[lg.to_status as RegStatus]?.label || lg.to_status}</span>
                      </div>
                      {lg.note && <div className="text-slate-400 mt-0.5">{lg.note}</div>}
                    </div>
                    <div className="text-right text-[10px] text-slate-500 whitespace-nowrap">
                      <div>{lg.actor_name}</div>
                      <div className="font-mono">{new Date(lg.created_at).toLocaleString('id-ID')}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* MODAL DELEGASI TEKNISI (ditempatkan setelah Modal Detail agar selalu tampil di atasnya) */}
      <Modal
        open={Boolean(assignTarget)}
        onClose={() => setAssignTarget(null)}
        title={assignTarget ? `Delegasi Teknisi — ${assignTarget.registration_code}` : ''}
        subtitle={assignTarget ? `${assignTarget.customer_name} • ${assignTarget.address}` : ''}
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!assignTarget) return;
            const assignedId = assignTarget.id;
            const assignedCode = assignTarget.registration_code;
            try {
              await api(`/api/registrations/${assignedId}/assign`, {
                method: 'POST',
                body: JSON.stringify({
                  assigned_employee_id: Number(assignForm.assigned_employee_id),
                  scheduled_at: assignForm.scheduled_at || null,
                  field_notes: assignForm.field_notes || null,
                }),
              });
              setMsg(`Teknisi berhasil ditugaskan untuk ${assignedCode}.`);
              setAssignTarget(null);
              await loadAll();
              if (detail?.id === assignedId) {
                try {
                  const refreshed = await api<RegistrationDetailResponse>(`/api/registrations/${assignedId}`);
                  setDetail(refreshed);
                } catch {
                  // ignore refresh error silently
                }
              }
            } catch (err: unknown) {
              setErrMsg(err instanceof Error ? err.message : 'Gagal mendelegasikan teknisi');
            }
          }}
          className="space-y-4 text-sm"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1">Pilih Teknisi / Karyawan *</label>
            <select required value={assignForm.assigned_employee_id} onChange={(e) => setAssignForm({ ...assignForm, assigned_employee_id: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700">
              <option value="">-- Pilih Teknisi --</option>
              {technicians.map((t) => (
                <option key={t.employee_id} value={t.employee_id}>
                  {t.full_name} ({t.employee_code} · {t.position}){t.username ? ` · @${t.username}` : ''}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Jadwal Pemasangan</label>
            <input placeholder="mis. 2027-01-05 09:00" value={assignForm.scheduled_at} onChange={(e) => setAssignForm({ ...assignForm, scheduled_at: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Catatan Lapangan</label>
            <input value={assignForm.field_notes} onChange={(e) => setAssignForm({ ...assignForm, field_notes: e.target.value })} placeholder="mis. Bawa kabel 100m + ONT dual-band" className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setAssignTarget(null)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-indigo-600 hover:bg-indigo-500 text-white font-semibold cursor-pointer">Tugaskan</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
