import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Edit3, Lock, Plus, RefreshCw, Search, ShieldAlert, Sparkles, Tag, Trash2, Unlock, UserPlus, UserX, X } from 'lucide-react';
import {
  api,
  CustomerDiscountDto,
  CustomerDiscountListResponse,
  FinanceAccount,
  formatCurrency,
  PppProfile,
  PppSecret,
  RegistrationFeeSettingsDto,
  RouterItem,
  SuggestedPppoeUsernameDto,
  SyncReport,
} from '../lib/api';
import { CustomerDiscountModal, formatDiscountBadgeText } from '../components/CustomerDiscountModal';
import { MapPicker } from '../components/MapPicker';
import { Modal } from '../components/Modal';
import { RupiahInput } from '../components/RupiahInput';
import { TablePagination, usePagination } from '../components/TablePagination';
import { usePermission } from '../hooks/usePermission';

type PppTab = 'secrets' | 'profiles' | 'active';
type ActivePppRow = Record<string, string>;

const emptySecretForm = {
  name: '',
  password: '',
  service: 'pppoe',
  profile: 'default',
  remote_address: '',
  comment: '',
  nama_pengguna: '',
  alamat: '',
  no_hp: '',
  telegram_chat_id: '',
  lat: '',
  lang: '',
  is_free: false,
};

export const PppPage: React.FC = () => {
  const { routerId } = useParams();
  const rid = Number(routerId);
  const { canCreate, canDelete } = usePermission('r_ppp');
  const [tab, setTab] = useState<PppTab>('secrets');
  const [secrets, setSecrets] = useState<PppSecret[]>([]);
  const [profiles, setProfiles] = useState<PppProfile[]>([]);
  const [activeRows, setActiveRows] = useState<ActivePppRow[]>([]);
  const [router, setRouter] = useState<RouterItem | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editingSecretId, setEditingSecretId] = useState<string | null>(null);
  const [editingSecretMeta, setEditingSecretMeta] = useState<Pick<
    PppSecret,
    'monthly_price' | 'billing_cycle_day' | 'paid_until' | 'auto_isolir_exempt'
  > | null>(null);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [searchText, setSearchText] = useState('');
  const [selectedActiveIds, setSelectedActiveIds] = useState<string[]>([]);
  const [deletingActive, setDeletingActive] = useState(false);
  const [secretStatusFilter, setSecretStatusFilter] = useState<'all' | 'active' | 'isolated' | 'disabled' | 'free'>('all');
  const [secretProfileFilter, setSecretProfileFilter] = useState<string>('all');
  const [activeDiscounts, setActiveDiscounts] = useState<Record<number, CustomerDiscountDto>>({});
  const [discountModalTarget, setDiscountModalTarget] = useState<{ id: number; name: string; sub?: string } | null>(null);
  const [regSettings, setRegSettings] = useState<RegistrationFeeSettingsDto | null>(null);
  const [cashAccounts, setCashAccounts] = useState<FinanceAccount[]>([]);
  const [regForm, setRegForm] = useState({
    apply: false,
    fee_amount: '',
    discount_type: 'none' as 'none' | 'fixed' | 'percent',
    discount_value: '',
    discount_reason: '',
    payment_mode: 'paid_now' as 'paid_now' | 'invoice_unpaid',
    payment_account_id: '',
  });
  const [secretForm, setSecretForm] = useState(emptySecretForm);
  const [usernameManual, setUsernameManual] = useState(false);
  const [suggestingUsername, setSuggestingUsername] = useState(false);
  const [profForm, setProfForm] = useState({
    name: '',
    local_address: '',
    remote_address: '',
    rate_limit: '',
    monthly_price: '',
  });

  const load = async () => {
    const [r, profs] = await Promise.all([
      api<RouterItem>(`/api/routers/${rid}`),
      api<PppProfile[]>(`/api/routers/${rid}/ppp/profiles`),
    ]);
    setRouter(r);
    setProfiles(profs);
    if (profs.length > 0 && !secretForm.profile) {
      setSecretForm((f) => ({ ...f, profile: profs[0].name }));
    }
    if (tab === 'secrets') {
      const data = await api<PppSecret[]>(`/api/routers/${rid}/ppp/secrets`);
      setSecrets(data);
      const now = new Date();
      const pk = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      api<CustomerDiscountListResponse>(
        `/api/finance/customer-discounts?router_id=${rid}&period_key=${pk}&status=active`,
      )
        .then((res) => {
          const map: Record<number, CustomerDiscountDto> = {};
          for (const d of res.items || []) {
            if (!map[d.ppp_secret_id]) map[d.ppp_secret_id] = d;
          }
          setActiveDiscounts(map);
        })
        .catch(() => setActiveDiscounts({}));
    } else if (tab === 'active') {
      const data = await api<ActivePppRow[]>(`/api/routers/${rid}/ppp/active`);
      setActiveRows(data);
      setSelectedActiveIds((prev) => {
        const valid = new Set(data.map((r) => r['.id']));
        return prev.filter((id) => valid.has(id));
      });
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    setStatusMsg(null);
    try {
      const res = await api<SyncReport>(`/api/routers/${rid}/sync`, { method: 'POST' });
      setStatusMsg(
        res.ok
          ? `Sync selesai: ${res.ppp_secrets} secret PPP, ${res.ppp_profiles} profil PPP.`
          : `Sync gagal: ${res.error ?? 'MikroTik tidak terjangkau (perubahan lokal tetap tersimpan)'}`,
      );
      await load();
    } catch (err: unknown) {
      setStatusMsg(err instanceof Error ? err.message : 'Sync gagal');
    } finally {
      setSyncing(false);
    }
  };

  useEffect(() => {
    load().catch((e) => setStatusMsg(e instanceof Error ? e.message : 'Gagal memuat data PPP'));
  }, [rid, tab]);

  useEffect(() => {
    if (!showAdd || editingSecretId) return;
    api<RegistrationFeeSettingsDto>('/api/finance/registration-fee-settings')
      .then((st) => {
        setRegSettings(st);
        const today = new Date().toISOString().slice(0, 10);
        const promoOk =
          (!st.promo_start_date || today >= st.promo_start_date) &&
          (!st.promo_end_date || today <= st.promo_end_date);
        setRegForm({
          apply: Boolean(st.is_enabled && st.default_fee > 0),
          fee_amount: st.default_fee > 0 ? String(st.default_fee) : '',
          discount_type: promoOk ? st.discount_type : 'none',
          discount_value: promoOk && st.discount_value > 0 ? String(st.discount_value) : '',
          discount_reason: promoOk ? st.promo_name || '' : '',
          payment_mode: 'paid_now',
          payment_account_id: st.default_payment_account_id ? String(st.default_payment_account_id) : '',
        });
      })
      .catch(() => setRegSettings(null));
    api<FinanceAccount[]>('/api/finance/accounts')
      .then((accs) => setCashAccounts(accs.filter((a) => a.active && !a.is_header && a.is_cash_bank)))
      .catch(() => setCashAccounts([]));
  }, [showAdd, editingSecretId]);

  const closeModal = () => {
    setShowAdd(false);
    setEditingSecretId(null);
    setEditingSecretMeta(null);
    setUsernameManual(false);
  };

  const applySuggestedUsername = async (rawName?: string) => {
    setSuggestingUsername(true);
    try {
      const targetName = (rawName ?? (secretForm.nama_pengguna || secretForm.comment)).trim();
      const qs = targetName ? `?customer_name=${encodeURIComponent(targetName)}` : '';
      const res = await api<SuggestedPppoeUsernameDto>(`/api/registrations/suggest-username${qs}`);
      setSecretForm((prev) => ({ ...prev, name: res.suggested_username }));
    } catch {
      // ignore suggestion error silently
    } finally {
      setSuggestingUsername(false);
    }
  };

  useEffect(() => {
    if (!showAdd || editingSecretId || usernameManual) return;
    if (regSettings && !regSettings.pppoe_auto_username_enabled) return;
    const targetName = secretForm.nama_pengguna.trim();
    if (!targetName) return;
    const timer = window.setTimeout(() => {
      applySuggestedUsername(targetName);
    }, 280);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showAdd, editingSecretId, usernameManual, secretForm.nama_pengguna, regSettings]);

  const secretProfileOptions = useMemo(() => {
    const names = new Set<string>();
    for (const p of profiles) if (p.name) names.add(p.name);
    for (const s of secrets) if (s.profile) names.add(s.profile);
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [profiles, secrets]);

  const filteredSecrets = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return secrets.filter((r) => {
      if (secretProfileFilter !== 'all' && r.profile !== secretProfileFilter) return false;
      if (secretStatusFilter === 'isolated' && !r.is_isolated) return false;
      if (secretStatusFilter === 'disabled' && !r.disabled) return false;
      if (secretStatusFilter === 'free' && !r.is_free) return false;
      if (secretStatusFilter === 'active' && (r.disabled || r.is_isolated)) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        (r.nama_pengguna || '').toLowerCase().includes(q) ||
        (r.no_hp || '').toLowerCase().includes(q) ||
        (r.alamat || '').toLowerCase().includes(q) ||
        (r.profile || '').toLowerCase().includes(q) ||
        (r.service || '').toLowerCase().includes(q) ||
        (r.remote_address || '').toLowerCase().includes(q) ||
        (r.comment || '').toLowerCase().includes(q)
      );
    });
  }, [secrets, searchText, secretStatusFilter, secretProfileFilter]);

  const filteredProfiles = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        (r.local_address || '').toLowerCase().includes(q) ||
        (r.remote_address || '').toLowerCase().includes(q) ||
        (r.rate_limit || '').toLowerCase().includes(q),
    );
  }, [profiles, searchText]);

  const filteredActiveRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return activeRows;
    return activeRows.filter(
      (r) =>
        (r.name || '').toLowerCase().includes(q) ||
        (r.service || '').toLowerCase().includes(q) ||
        (r['caller-id'] || '').toLowerCase().includes(q) ||
        (r.address || '').toLowerCase().includes(q) ||
        (r.uptime || '').toLowerCase().includes(q),
    );
  }, [activeRows, searchText]);

  const secretsPagination = usePagination(filteredSecrets, 25);
  const profilesPagination = usePagination(filteredProfiles, 25);
  const activePagination = usePagination(filteredActiveRows, 25);

  const pageActiveIds = useMemo(
    () => activePagination.paginatedItems.map((r) => r['.id']).filter(Boolean),
    [activePagination.paginatedItems],
  );
  const allActivePageSelected =
    pageActiveIds.length > 0 && pageActiveIds.every((id) => selectedActiveIds.includes(id));

  const toggleSelectAllActivePage = () => {
    if (allActivePageSelected) {
      const pageSet = new Set(pageActiveIds);
      setSelectedActiveIds((prev) => prev.filter((id) => !pageSet.has(id)));
    } else {
      setSelectedActiveIds((prev) => Array.from(new Set([...prev, ...pageActiveIds])));
    }
  };

  const toggleSelectActive = (id: string) => {
    setSelectedActiveIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const handleDeleteActive = async (row: ActivePppRow) => {
    const label = row.name || row['caller-id'] || row.address || row['.id'];
    if (!confirm(`Hapus / putus active connection PPPoE "${label}"?`)) return;
    setDeletingActive(true);
    setStatusMsg(null);
    try {
      await api(`/api/routers/${rid}/ppp/active/${encodeURIComponent(row['.id'])}`, {
        method: 'DELETE',
      });
      setSelectedActiveIds((prev) => prev.filter((id) => id !== row['.id']));
      setStatusMsg(`Active connection "${label}" berhasil dihapus.`);
      await load();
    } catch (err: unknown) {
      setStatusMsg(err instanceof Error ? err.message : `Gagal menghapus active connection "${label}"`);
    } finally {
      setDeletingActive(false);
    }
  };

  const handleBulkDeleteActive = async () => {
    if (selectedActiveIds.length === 0) return;
    if (!confirm(`Hapus / putus ${selectedActiveIds.length} active connection PPPoE yang dipilih?`)) {
      return;
    }
    setDeletingActive(true);
    setStatusMsg(null);
    try {
      const res = await api<{ deleted: number; failed: number }>(
        `/api/routers/${rid}/ppp/active/bulk-delete`,
        {
          method: 'POST',
          body: JSON.stringify({ ids: selectedActiveIds }),
        },
      );
      setSelectedActiveIds([]);
      setStatusMsg(
        `Berhasil menghapus ${res.deleted} active connection PPPoE${res.failed > 0 ? ` (${res.failed} gagal / sudah terputus)` : ''}.`,
      );
      await load();
    } catch (err: unknown) {
      setStatusMsg(err instanceof Error ? err.message : 'Gagal menghapus active connection terpilih');
    } finally {
      setDeletingActive(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">PPP Manager</h1>
          <p className="text-xs text-slate-400">
            Secret &amp; Profile PPP tersimpan di database lokal (PPPoE / PPTP / L2TP); tab Active membaca sesi live dari MikroTik.
          </p>
          {router && (
            <p className="text-[11px] text-slate-400 mt-0.5">
              Sync terakhir: {router.last_synced_at ? new Date(router.last_synced_at).toLocaleString('id-ID') : 'Belum pernah'} • Status:{' '}
              <span className={router.last_sync_status === 'error' ? 'text-rose-400' : 'text-emerald-400'}>
                {router.last_sync_status}
              </span>
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-1 bg-slate-900 p-1 rounded-xs border border-slate-800 text-sm">
            {(['secrets', 'profiles', 'active'] as PppTab[]).map((t) => (
              <button
                key={t}
                onClick={() => {
                  setTab(t);
                  closeModal();
                  setEditingProfileId(null);
                }}
                className={`px-3 py-1.5 rounded-xs capitalize cursor-pointer ${
                  tab === t ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          <Link
            to="/registrations"
            className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-sky-300 text-sm font-medium"
          >
            <UserPlus className="w-4 h-4" /> Pendaftaran Baru (PSB)
          </Link>
          <Link
            to={`/r/${rid}/auto-isolir`}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-amber-300 text-sm font-medium"
          >
            <ShieldAlert className="w-4 h-4" /> Auto Isolir
          </Link>
          <button
            onClick={handleSync}
            disabled={syncing}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-sm font-medium cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} /> Sync
          </button>
          {tab !== 'active' && canCreate && (
            <button
              onClick={() => {
                setEditingSecretId(null);
                setEditingSecretMeta(null);
                setEditingProfileId(null);
                setSecretForm({
                  ...emptySecretForm,
                  profile: profiles[0]?.name || 'default',
                });
                setProfForm({
                  name: '',
                  local_address: '',
                  remote_address: '',
                  rate_limit: '',
                  monthly_price: '',
                });
                setShowAdd((v) => !v);
              }}
              className="flex items-center gap-1 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-sm font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Tambah
            </button>
          )}
        </div>
      </div>

      {statusMsg && (
        <div className="p-3 rounded-xs bg-slate-900 border border-sky-800 text-sky-200 text-sm">
          {statusMsg}
        </div>
      )}

      {showAdd && tab === 'secrets' && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto"
          onClick={closeModal}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              setStatusMsg(null);
              try {
                const payload = {
                  name: secretForm.name,
                  password: secretForm.password,
                  service: secretForm.service,
                  profile: secretForm.profile,
                  remote_address: secretForm.remote_address,
                  comment: secretForm.comment,
                  nama_pengguna: secretForm.nama_pengguna.trim() || null,
                  alamat: secretForm.alamat.trim() || null,
                  no_hp: secretForm.no_hp.trim() || null,
                  telegram_chat_id: secretForm.telegram_chat_id.trim() || null,
                  lat: secretForm.lat.trim() === '' ? null : Number(secretForm.lat),
                  lang: secretForm.lang.trim() === '' ? null : Number(secretForm.lang),
                  is_free: secretForm.is_free,
                  ...(editingSecretMeta
                    ? {
                        monthly_price: editingSecretMeta.monthly_price,
                        billing_cycle_day: editingSecretMeta.billing_cycle_day,
                        paid_until: editingSecretMeta.paid_until,
                        auto_isolir_exempt: secretForm.is_free ? true : editingSecretMeta.auto_isolir_exempt,
                      }
                    : {}),
                  ...(!editingSecretId && regForm.apply
                    ? {
                        registration_fee: {
                          apply_registration_fee: true,
                          fee_amount: Number(regForm.fee_amount) || 0,
                          discount_type: regForm.discount_type,
                          discount_value: regForm.discount_type === 'none' ? 0 : Number(regForm.discount_value) || 0,
                          max_discount_amount: regSettings?.max_discount_amount || null,
                          discount_reason: regForm.discount_reason || null,
                          payment_mode: regForm.payment_mode,
                          payment_account_id: regForm.payment_account_id ? Number(regForm.payment_account_id) : null,
                        },
                      }
                    : {}),
                };
                if (editingSecretId) {
                  await api(`/api/routers/${rid}/ppp/secrets/${encodeURIComponent(editingSecretId)}`, {
                    method: 'PUT',
                    body: JSON.stringify(payload),
                  });
                } else {
                  await api(`/api/routers/${rid}/ppp/secrets`, {
                    method: 'POST',
                    body: JSON.stringify(payload),
                  });
                }
                closeModal();
                await load();
              } catch (err: unknown) {
                setStatusMsg(err instanceof Error ? err.message : 'Gagal menyimpan secret PPP');
              }
            }}
            className="bg-slate-900 border border-slate-700 rounded-xs w-full max-w-4xl shadow-2xl overflow-hidden text-sm"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-800">
              <div>
                <h2 className="text-lg font-bold">
                  {editingSecretId ? 'Edit Pengguna PPP' : 'Tambah Pengguna PPP Baru'}
                </h2>
                <p className="text-xs text-slate-400">
                  Data PPP dikirim ke MikroTik; data pelanggan &amp; titik peta hanya disimpan di database lokal.
                </p>
              </div>
              <button
                type="button"
                onClick={closeModal}
                className="p-1.5 rounded-xs text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs text-slate-400">Username PPP *</label>
                    <button
                      type="button"
                      disabled={suggestingUsername}
                      onClick={() => {
                        setUsernameManual(false);
                        applySuggestedUsername();
                      }}
                      className="inline-flex items-center gap-1 text-[10px] text-sky-400 hover:text-sky-300 cursor-pointer disabled:opacity-50"
                      title="Generate format {SEQ}{YYYY}{MM}{DD}_{NAMA}"
                    >
                      <Sparkles className="w-3 h-3" /> {suggestingUsername ? 'Memuat...' : 'Auto Nama'}
                    </button>
                  </div>
                  <input
                    required
                    placeholder="mis. 11220270101_NAMA"
                    value={secretForm.name}
                    onChange={(e) => {
                      setUsernameManual(Boolean(e.target.value.trim()));
                      setSecretForm({ ...secretForm, name: e.target.value });
                    }}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Password *</label>
                  <input
                    required
                    placeholder="Password"
                    value={secretForm.password}
                    onChange={(e) => setSecretForm({ ...secretForm, password: e.target.value })}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Service</label>
                  <select
                    value={secretForm.service}
                    onChange={(e) => setSecretForm({ ...secretForm, service: e.target.value })}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                  >
                    <option value="pppoe">pppoe</option>
                    <option value="any">any</option>
                    <option value="l2tp">l2tp</option>
                    <option value="pptp">pptp</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Profile / Paket PPPoE *</label>
                  <select
                    required
                    value={secretForm.profile}
                    onChange={(e) => setSecretForm({ ...secretForm, profile: e.target.value })}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                  >
                    {profiles.length === 0 && <option value="default">default</option>}
                    {secretForm.profile &&
                      !profiles.some((p) => p.name === secretForm.profile) &&
                      (profiles.length > 0 || secretForm.profile !== 'default') && (
                        <option value={secretForm.profile}>{secretForm.profile}</option>
                      )}
                    {profiles.map((p) => (
                      <option key={p.id} value={p.name}>
                        {p.name}
                        {p.rate_limit ? ` (${p.rate_limit})` : ''}
                        {p.monthly_price ? ` — ${formatCurrency(p.monthly_price)}/bln` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Remote Address</label>
                  <input
                    placeholder="Opsional"
                    value={secretForm.remote_address}
                    onChange={(e) => setSecretForm({ ...secretForm, remote_address: e.target.value })}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Comment</label>
                  <input
                    placeholder="Opsional"
                    value={secretForm.comment}
                    onChange={(e) => setSecretForm({ ...secretForm, comment: e.target.value })}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                  />
                </div>

                <div className="sm:col-span-2 border-t border-slate-800 pt-3 mt-1">
                  <span className="text-xs font-semibold text-slate-300">Data Pelanggan (Database Lokal)</span>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Nama Pengguna</label>
                  <input
                    placeholder="Nama lengkap pelanggan"
                    value={secretForm.nama_pengguna}
                    onChange={(e) => setSecretForm({ ...secretForm, nama_pengguna: e.target.value })}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">No. HP / WhatsApp</label>
                  <input
                    placeholder="08xxxxxxxxxx"
                    value={secretForm.no_hp}
                    onChange={(e) => setSecretForm({ ...secretForm, no_hp: e.target.value })}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Telegram Chat ID (Opsional)</label>
                  <input
                    placeholder="contoh: 5123456789"
                    value={secretForm.telegram_chat_id}
                    onChange={(e) => setSecretForm({ ...secretForm, telegram_chat_id: e.target.value })}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Alamat</label>
                  <input
                    placeholder="Alamat pemasangan"
                    value={secretForm.alamat}
                    onChange={(e) => setSecretForm({ ...secretForm, alamat: e.target.value })}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Latitude (lat)</label>
                  <input
                    type="number"
                    step="any"
                    placeholder="Pilih di peta / ketik"
                    value={secretForm.lat}
                    onChange={(e) => setSecretForm({ ...secretForm, lat: e.target.value })}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Longitude (lang)</label>
                  <input
                    type="number"
                    step="any"
                    placeholder="Pilih di peta / ketik"
                    value={secretForm.lang}
                    onChange={(e) => setSecretForm({ ...secretForm, lang: e.target.value })}
                    className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
                  />
                </div>
                <div className="sm:col-span-2 pt-1">
                  <label className="flex items-center gap-2.5 p-2.5 rounded-xs bg-slate-950/70 border border-slate-800 cursor-pointer hover:border-purple-700/70">
                    <input
                      type="checkbox"
                      checked={secretForm.is_free}
                      onChange={(e) => setSecretForm({ ...secretForm, is_free: e.target.checked })}
                      className="rounded-xs accent-purple-500"
                    />
                    <div className="text-xs">
                      <span className="font-semibold text-purple-300">Pelanggan Bebas Biaya (Gratis)</span>
                      <span className="block text-[11px] text-slate-400">
                        Tidak dibuatkan tagihan bulanan dan otomatis dikecualikan dari Auto-Isolir.
                      </span>
                    </div>
                  </label>
                </div>

                {!editingSecretId && (regSettings?.is_enabled || regForm.apply) && (() => {
                  const gross = Math.max(0, Number(regForm.fee_amount) || 0);
                  let rawDisc = 0;
                  if (regForm.discount_type === 'fixed') rawDisc = Math.max(0, Number(regForm.discount_value) || 0);
                  else if (regForm.discount_type === 'percent') {
                    rawDisc = Math.floor((gross * Math.min(100, Math.max(0, Number(regForm.discount_value) || 0))) / 100);
                    if (regSettings?.max_discount_amount && regSettings.max_discount_amount > 0) {
                      rawDisc = Math.min(rawDisc, regSettings.max_discount_amount);
                    }
                  }
                  const disc = Math.min(gross, rawDisc);
                  const net = gross - disc;
                  return (
                    <div className="sm:col-span-2 rounded-xs bg-slate-950/80 border border-sky-800/50 p-3 space-y-2.5 text-xs">
                      <div className="flex items-center justify-between">
                        <label className="flex items-center gap-2 font-semibold text-sky-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={regForm.apply}
                            onChange={(e) => setRegForm({ ...regForm, apply: e.target.checked })}
                          />
                          Terapkan Biaya Pendaftaran / Pasang Baru
                        </label>
                        {regForm.apply && (
                          <span className="font-mono text-emerald-300 font-bold">
                            Total: {formatCurrency(net, 'Rp')}
                          </span>
                        )}
                      </div>
                      {regForm.apply && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                          <div>
                            <label className="block text-[11px] text-slate-400 mb-1">Biaya Pendaftaran (Rp)</label>
                            <RupiahInput
                              value={regForm.fee_amount}
                              onChange={(d) => setRegForm({ ...regForm, fee_amount: d })}
                              placeholder="250.000"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-400 mb-1">Diskon / Promo</label>
                            <div className="flex gap-1.5">
                              <select
                                value={regForm.discount_type}
                                onChange={(e) => setRegForm({ ...regForm, discount_type: e.target.value as typeof regForm.discount_type, discount_value: '' })}
                                className="px-2 py-1.5 rounded-xs bg-slate-900 border border-slate-700"
                              >
                                <option value="none">Tanpa</option>
                                <option value="fixed">Rp</option>
                                <option value="percent">%</option>
                              </select>
                              {regForm.discount_type !== 'none' && (
                                <input
                                  type="number"
                                  min={0}
                                  max={regForm.discount_type === 'percent' ? 100 : undefined}
                                  value={regForm.discount_value}
                                  onChange={(e) => setRegForm({ ...regForm, discount_value: e.target.value })}
                                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xs bg-slate-900 border border-slate-700"
                                />
                              )}
                            </div>
                          </div>
                          <div>
                            <label className="block text-[11px] text-slate-400 mb-1">Metode Pencatatan</label>
                            <select
                              value={regForm.payment_mode}
                              onChange={(e) => setRegForm({ ...regForm, payment_mode: e.target.value as typeof regForm.payment_mode })}
                              className="w-full px-2.5 py-1.5 rounded-xs bg-slate-900 border border-slate-700"
                            >
                              <option value="paid_now">Bayar Langsung (Kas/Bank)</option>
                              <option value="invoice_unpaid">Buat Tagihan (Piutang Usaha)</option>
                            </select>
                          </div>
                          {regForm.payment_mode === 'paid_now' && net > 0 && (
                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">Akun Kas / Bank</label>
                              <select
                                value={regForm.payment_account_id}
                                onChange={(e) => setRegForm({ ...regForm, payment_account_id: e.target.value })}
                                className="w-full px-2.5 py-1.5 rounded-xs bg-slate-900 border border-slate-700"
                              >
                                <option value="">Otomatis (Default / 1101)</option>
                                {cashAccounts.map((a) => (
                                  <option key={a.id} value={a.id}>{a.code} — {a.name}</option>
                                ))}
                              </select>
                            </div>
                          )}
                          <div className="sm:col-span-2 flex items-center justify-between text-[11px] text-slate-400 border-t border-slate-800 pt-1.5">
                            <span>Biaya {formatCurrency(gross, 'Rp')} − Diskon {formatCurrency(disc, 'Rp')}</span>
                            <span className="text-emerald-300 font-semibold">
                              {net === 0 ? 'GRATIS PASANG (Dr 4104 / Cr 4103)' : `Total Bayar: ${formatCurrency(net, 'Rp')}`}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>

              <div className="lg:col-span-5 bg-slate-950/60 border border-slate-800 rounded-xs p-3 flex flex-col">
                <MapPicker
                  lat={secretForm.lat}
                  lang={secretForm.lang}
                  onChange={(newLat, newLang) => setSecretForm((f) => ({ ...f, lat: newLat, lang: newLang }))}
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-800 flex justify-end gap-2 bg-slate-950/40">
              <button
                type="button"
                onClick={closeModal}
                className="px-4 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
                {editingSecretId ? 'Update Secret' : 'Simpan Secret'}
              </button>
            </div>
          </form>
        </div>
      )}

      <Modal
        open={showAdd && tab === 'profiles'}
        onClose={() => {
          setShowAdd(false);
          setEditingProfileId(null);
        }}
        title={editingProfileId ? 'Edit Profile PPP' : 'Tambah Profile PPP Baru'}
        subtitle="Konfigurasi local/remote IP address dan rate limit profile PPP."
        maxWidthClass="max-w-xl"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const payload = {
              name: profForm.name,
              local_address: profForm.local_address,
              remote_address: profForm.remote_address,
              rate_limit: profForm.rate_limit,
              monthly_price: profForm.monthly_price ? Number(profForm.monthly_price) : null,
            };
            if (editingProfileId) {
              await api(`/api/routers/${rid}/ppp/profiles/${encodeURIComponent(editingProfileId)}`, {
                method: 'PUT',
                body: JSON.stringify(payload),
              });
            } else {
              await api(`/api/routers/${rid}/ppp/profiles`, {
                method: 'POST',
                body: JSON.stringify(payload),
              });
            }
            setShowAdd(false);
            setEditingProfileId(null);
            await load();
          }}
          className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1">Nama Profile *</label>
            <input
              required
              placeholder="Nama Profile"
              value={profForm.name}
              onChange={(e) => setProfForm({ ...profForm, name: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Local Address</label>
            <input
              placeholder="Local Address"
              value={profForm.local_address}
              onChange={(e) => setProfForm({ ...profForm, local_address: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Remote Address / Pool</label>
            <input
              placeholder="Remote Address / Pool"
              value={profForm.remote_address}
              onChange={(e) => setProfForm({ ...profForm, remote_address: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Rate Limit</label>
            <input
              placeholder="mis. 5M/10M"
              value={profForm.rate_limit}
              onChange={(e) => setProfForm({ ...profForm, rate_limit: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs text-slate-400 mb-1">
              Harga Paket Bulanan (Rp) — otomatis dipakai saat generate tagihan &amp; pembayaran
            </label>
            <RupiahInput
              min={0}
              placeholder="mis. 100.000"
              value={profForm.monthly_price}
              onChange={(digits) => setProfForm({ ...profForm, monthly_price: digits })}
            />
          </div>
          <div className="col-span-full flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={() => {
                setShowAdd(false);
                setEditingProfileId(null);
              }}
              className="px-4 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
            >
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
              {editingProfileId ? 'Update Profile' : 'Simpan Profile'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Search & Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900 border border-slate-800 rounded-xs p-3 text-xs">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-2.5 top-2" />
            <input
              type="text"
              placeholder={
                tab === 'secrets'
                  ? 'Cari username PPP, nama pengguna, no. HP, alamat, profil, atau comment...'
                  : tab === 'profiles'
                  ? 'Cari nama profile, IP lokal/remote, atau rate limit...'
                  : 'Cari username aktif, service, caller ID, atau IP address...'
              }
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              className="w-full pl-8 pr-8 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-xs focus:outline-none focus:border-sky-500"
            />
            {searchText && (
              <button
                type="button"
                title="Bersihkan pencarian"
                onClick={() => setSearchText('')}
                className="absolute right-2 top-1.5 p-0.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {tab === 'secrets' && (
            <>
              <select
                value={secretProfileFilter}
                onChange={(e) => setSecretProfileFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value="all">Semua Profile ({secrets.length})</option>
                {secretProfileOptions.map((p) => (
                  <option key={p} value={p}>
                    Profile: {p}
                  </option>
                ))}
              </select>
              <select
                value={secretStatusFilter}
                onChange={(e) => setSecretStatusFilter(e.target.value as typeof secretStatusFilter)}
                className="px-2.5 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value="all">Semua Status</option>
                <option value="active">Normal / Aktif</option>
                <option value="isolated">Terisolir</option>
                <option value="disabled">Disabled</option>
                <option value="free">Bebas Biaya</option>
              </select>
            </>
          )}
        </div>
        <div className="text-slate-400">
          {tab === 'secrets' && (
            <span>
              Menampilkan <strong className="text-slate-200">{filteredSecrets.length}</strong> dari {secrets.length} secret
            </span>
          )}
          {tab === 'profiles' && (
            <span>
              Menampilkan <strong className="text-slate-200">{filteredProfiles.length}</strong> dari {profiles.length} profile
            </span>
          )}
          {tab === 'active' && (
            <div className="flex flex-wrap items-center gap-3">
              <span>
                Menampilkan <strong className="text-slate-200">{filteredActiveRows.length}</strong> dari {activeRows.length} sesi aktif
              </span>
              {canDelete && selectedActiveIds.length > 0 && (
                <button
                  onClick={handleBulkDeleteActive}
                  disabled={deletingActive}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-rose-600 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Hapus Terpilih ({selectedActiveIds.length})
                </button>
              )}
              <button
                onClick={() => load().catch(() => {})}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xs bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-x-auto">
        {tab === 'secrets' && (
          <>
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Aksi</th>
                <th className="p-3">Name</th>
                <th className="p-3">Pengguna / Kontak</th>
                <th className="p-3">Alamat &amp; Lokasi</th>
                <th className="p-3">Service</th>
                <th className="p-3">Profile</th>
                <th className="p-3">Remote Address</th>
                <th className="p-3">Comment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {secretsPagination.paginatedItems.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 flex gap-2 items-center">
                    <button
                      title="Edit Secret"
                      onClick={() => {
                        setEditingSecretId(r.id);
                        setEditingSecretMeta({
                          monthly_price: r.monthly_price,
                          billing_cycle_day: r.billing_cycle_day,
                          paid_until: r.paid_until,
                          auto_isolir_exempt: r.auto_isolir_exempt,
                        });
                        setSecretForm({
                          name: r.name,
                          password: r.password,
                          service: r.service || 'pppoe',
                          profile: r.profile || 'default',
                          remote_address: r.remote_address || '',
                          comment: r.comment || '',
                          nama_pengguna: r.nama_pengguna || '',
                          alamat: r.alamat || '',
                          no_hp: r.no_hp || '',
                          telegram_chat_id: r.telegram_chat_id || '',
                          lat: r.lat != null ? String(r.lat) : '',
                          lang: r.lang != null ? String(r.lang) : '',
                          is_free: Boolean(r.is_free),
                        });
                        setShowAdd(true);
                      }}
                      className="text-sky-400 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      title="Atur Diskon Berjangka"
                      onClick={() =>
                        setDiscountModalTarget({
                          id: Number(r.id),
                          name: r.nama_pengguna || r.name,
                          sub: `PPP: ${r.name} • Paket: ${r.original_profile || r.profile}`,
                        })
                      }
                      className={`cursor-pointer ${
                        activeDiscounts[Number(r.id)] ? 'text-purple-400' : 'text-slate-400 hover:text-purple-300'
                      }`}
                    >
                      <Tag className="w-4 h-4" />
                    </button>
                    <button
                      title={r.disabled ? 'Enable' : 'Disable'}
                      onClick={async () => {
                        await api(`/api/routers/${rid}/ppp/secrets/${encodeURIComponent(r.id)}/toggle?disabled=${!r.disabled}`, {
                          method: 'POST',
                        });
                        await load();
                      }}
                      className={`${r.disabled ? 'text-amber-400' : 'text-emerald-400'} cursor-pointer`}
                    >
                      {r.disabled ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                    </button>
                    <button
                      title="Hapus Secret"
                      onClick={async () => {
                        if (!confirm(`Hapus secret ${r.name}?`)) return;
                        await api(`/api/routers/${rid}/ppp/secrets/${encodeURIComponent(r.id)}`, {
                          method: 'DELETE',
                        });
                        await load();
                      }}
                      className="text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                  <td className="p-3 font-medium">
                    <div className="flex items-center gap-1.5">
                      <span>{r.name}</span>
                      {r.is_free && (
                        <span className="px-1.5 py-0.5 rounded-xs text-[10px] font-semibold bg-purple-950 text-purple-300 border border-purple-800/70">
                          BEBAS BIAYA
                        </span>
                      )}
                      {activeDiscounts[Number(r.id)] && (
                        <button
                          type="button"
                          onClick={() =>
                            setDiscountModalTarget({
                              id: Number(r.id),
                              name: r.nama_pengguna || r.name,
                              sub: `PPP: ${r.name} • Paket: ${r.original_profile || r.profile}`,
                            })
                          }
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs text-[10px] font-semibold bg-purple-950/90 text-purple-200 border border-purple-700/70 hover:bg-purple-900 cursor-pointer"
                          title={`Diskon aktif: ${activeDiscounts[Number(r.id)].name}`}
                        >
                          <Tag className="w-2.5 h-2.5" />
                          {formatDiscountBadgeText(activeDiscounts[Number(r.id)])}
                        </button>
                      )}
                      {r.is_isolated && (
                        <span className="px-1.5 py-0.5 rounded-xs text-[10px] font-semibold bg-rose-950 text-rose-300 border border-rose-800/70">
                          TERISOLIR
                        </span>
                      )}
                      {r.sync_status === 'pending_push' && (
                        <span className="px-1.5 py-0.5 rounded-xs text-[10px] bg-amber-950 text-amber-300 border border-amber-800/60">
                          pending
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-3 text-xs">
                    <div className="text-slate-200">{r.nama_pengguna || '—'}</div>
                    {r.no_hp && <div className="text-slate-400">{r.no_hp}</div>}
                    {r.telegram_chat_id && <div className="text-sky-400 font-mono text-[11px]">TG: {r.telegram_chat_id}</div>}
                  </td>
                  <td className="p-3 text-xs">
                    <div className="text-slate-300">{r.alamat || '—'}</div>
                    {r.lat != null && r.lang != null && (
                      <a
                        href={`https://maps.google.com/?q=${r.lat},${r.lang}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sky-400 hover:underline"
                      >
                        {r.lat}, {r.lang}
                      </a>
                    )}
                  </td>
                  <td className="p-3">{r.service}</td>
                  <td className="p-3">{r.profile}</td>
                  <td className="p-3">{r.remote_address || '—'}</td>
                  <td className="p-3 text-slate-400">{r.comment}</td>
                </tr>
              ))}
              {secretsPagination.paginatedItems.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-slate-500 text-xs">
                    {secrets.length === 0
                      ? 'Belum ada PPP Secret. Klik Sync untuk menarik data dari MikroTik.'
                      : 'Tidak ada PPP Secret yang cocok dengan filter pencarian.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <TablePagination
            page={secretsPagination.page}
            pageSize={secretsPagination.pageSize}
            totalItems={secretsPagination.totalItems}
            totalPages={secretsPagination.totalPages}
            startItem={secretsPagination.startItem}
            endItem={secretsPagination.endItem}
            onPageChange={secretsPagination.setPage}
            onPageSizeChange={secretsPagination.setPageSize}
          />
        </>
        )}

        {tab === 'profiles' && (
          <>
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Aksi</th>
                <th className="p-3">Name</th>
                <th className="p-3">Local Address</th>
                <th className="p-3">Remote Address</th>
                <th className="p-3">Rate Limit</th>
                <th className="p-3 text-right">Harga Paket / Bulan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {profilesPagination.paginatedItems.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 flex gap-2">
                    <button
                      title="Edit Profile"
                      onClick={() => {
                        setEditingProfileId(r.id);
                        setProfForm({
                          name: r.name,
                          local_address: r.local_address || '',
                          remote_address: r.remote_address || '',
                          rate_limit: r.rate_limit || '',
                          monthly_price: r.monthly_price ? String(r.monthly_price) : '',
                        });
                        setShowAdd(true);
                      }}
                      className="text-sky-400 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      title="Hapus Profile"
                      onClick={async () => {
                        if (!confirm(`Hapus profile PPP ${r.name}?`)) return;
                        await api(`/api/routers/${rid}/ppp/profiles/${encodeURIComponent(r.id)}`, {
                          method: 'DELETE',
                        });
                        await load();
                      }}
                      className="text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                  <td className="p-3 font-medium">
                    <div className="flex items-center gap-1.5">
                      <span>{r.name}</span>
                      {r.sync_status === 'pending_push' && (
                        <span className="px-1.5 py-0.5 rounded-xs text-[10px] bg-amber-950 text-amber-300 border border-amber-800/60">
                          pending
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-3">{r.local_address || '—'}</td>
                  <td className="p-3">{r.remote_address || '—'}</td>
                  <td className="p-3">{r.rate_limit || '—'}</td>
                  <td className="p-3 text-right font-mono text-emerald-300">
                    {r.monthly_price ? formatCurrency(r.monthly_price) : <span className="text-slate-500">Belum diatur</span>}
                  </td>
                </tr>
              ))}
              {profilesPagination.paginatedItems.length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-slate-500 text-xs">
                    {profiles.length === 0
                      ? 'Belum ada PPP Profile.'
                      : 'Tidak ada PPP Profile yang cocok dengan pencarian.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <TablePagination
            page={profilesPagination.page}
            pageSize={profilesPagination.pageSize}
            totalItems={profilesPagination.totalItems}
            totalPages={profilesPagination.totalPages}
            startItem={profilesPagination.startItem}
            endItem={profilesPagination.endItem}
            onPageChange={profilesPagination.setPage}
            onPageSizeChange={profilesPagination.setPageSize}
          />
        </>
        )}

        {tab === 'active' && (
          <>
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3 w-10">
                  <input
                    type="checkbox"
                    checked={allActivePageSelected}
                    onChange={toggleSelectAllActivePage}
                    aria-label="Pilih semua sesi aktif di halaman ini"
                  />
                </th>
                <th className="p-3">Aksi</th>
                <th className="p-3">Name</th>
                <th className="p-3">Service</th>
                <th className="p-3">Caller ID</th>
                <th className="p-3">Address</th>
                <th className="p-3">Uptime</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {activePagination.paginatedItems.map((r) => {
                const checked = selectedActiveIds.includes(r['.id']);
                return (
                <tr key={r['.id']} className={checked ? 'bg-sky-950/25' : 'hover:bg-slate-800/40'}>
                  <td className="p-3">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSelectActive(r['.id'])}
                      aria-label={`Pilih sesi ${r.name}`}
                    />
                  </td>
                  <td className="p-3">
                    {canDelete && (
                    <button
                      onClick={() => handleDeleteActive(r)}
                      disabled={deletingActive}
                      title="Hapus / Disconnect Active Connection"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-xs bg-rose-950/70 hover:bg-rose-900 border border-rose-800/60 text-rose-300 text-xs font-medium disabled:opacity-50 cursor-pointer whitespace-nowrap"
                    >
                      <UserX className="w-3.5 h-3.5" /> Hapus
                    </button>
                    )}
                  </td>
                  <td className="p-3 font-medium">{r.name}</td>
                  <td className="p-3">{r.service}</td>
                  <td className="p-3 text-xs text-slate-400">{r['caller-id']}</td>
                  <td className="p-3">{r.address}</td>
                  <td className="p-3">{r.uptime}</td>
                </tr>
                );
              })}
              {activePagination.paginatedItems.length === 0 && (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-slate-500 text-xs">
                    {activeRows.length === 0
                      ? 'Tidak ada sesi PPP aktif saat ini.'
                      : 'Tidak ada sesi aktif yang cocok dengan pencarian.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <TablePagination
            page={activePagination.page}
            pageSize={activePagination.pageSize}
            totalItems={activePagination.totalItems}
            totalPages={activePagination.totalPages}
            startItem={activePagination.startItem}
            endItem={activePagination.endItem}
            onPageChange={activePagination.setPage}
            onPageSizeChange={activePagination.setPageSize}
          />
        </>
        )}
      </div>

      <CustomerDiscountModal
        open={Boolean(discountModalTarget)}
        onClose={() => setDiscountModalTarget(null)}
        customer={discountModalTarget}
        onSaved={async (msg) => {
          if (msg) setStatusMsg(msg);
          await load();
        }}
        onError={(err) => setStatusMsg(err)}
      />
    </div>
  );
};
