import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  CalendarCheck,
  Edit3,
  Lock,
  Play,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  UserX,
  X,
} from 'lucide-react';
import {
  api,
  formatCurrency,
  IsolirRunReport,
  PppBillingStatus,
  PppIsolirLog,
  PppIsolirSettings,
  PppProfile,
  PppSecret,
  RouterItem,
  SyncReport,
} from '../lib/api';
import { MapPicker } from '../components/MapPicker';

type PppTab = 'secrets' | 'profiles' | 'active' | 'isolir';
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
  lat: '',
  lang: '',
  monthly_price: '',
  billing_cycle_day: '',
  paid_until: '',
  auto_isolir_exempt: false,
};

function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  return iso.slice(0, 10);
}

function billingStatusBadge(status: PppBillingStatus, isIsolated: boolean) {
  if (isIsolated || status === 'isolated') {
    return <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-950 text-rose-300 border border-rose-800/70">TERISOLIR</span>;
  }
  switch (status) {
    case 'active':
      return <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-emerald-950 text-emerald-300 border border-emerald-800/60">Aktif</span>;
    case 'grace_period':
      return <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-950 text-amber-300 border border-amber-800/60">Masa Tenggang</span>;
    case 'overdue_isolate':
      return <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-950 text-rose-300 border border-rose-800/60">Siap Isolir</span>;
    case 'exempt':
      return <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-sky-950 text-sky-300 border border-sky-800/60">Bebas Isolir</span>;
    default:
      return <span className="px-1.5 py-0.5 rounded text-[10px] bg-slate-800 text-slate-400">Belum Diatur</span>;
  }
}

export const PppPage: React.FC = () => {
  const { routerId } = useParams();
  const rid = Number(routerId);
  const [tab, setTab] = useState<PppTab>('secrets');
  const [secrets, setSecrets] = useState<PppSecret[]>([]);
  const [profiles, setProfiles] = useState<PppProfile[]>([]);
  const [activeRows, setActiveRows] = useState<ActivePppRow[]>([]);
  const [isolirSettings, setIsolirSettings] = useState<PppIsolirSettings | null>(null);
  const [isolirLogs, setIsolirLogs] = useState<PppIsolirLog[]>([]);
  const [bulkMonths, setBulkMonths] = useState(1);
  const [bulkOnlyUnconfigured, setBulkOnlyUnconfigured] = useState(true);
  const [router, setRouter] = useState<RouterItem | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [runningIsolir, setRunningIsolir] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editingSecretId, setEditingSecretId] = useState<string | null>(null);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [secretForm, setSecretForm] = useState(emptySecretForm);
  const [profForm, setProfForm] = useState({ name: '', local_address: '', remote_address: '', rate_limit: '' });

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
    } else if (tab === 'active') {
      const data = await api<ActivePppRow[]>(`/api/routers/${rid}/ppp/active`);
      setActiveRows(data);
    } else if (tab === 'isolir') {
      const [st, logs] = await Promise.all([
        api<PppIsolirSettings>(`/api/routers/${rid}/ppp/isolir/settings`),
        api<PppIsolirLog[]>(`/api/routers/${rid}/ppp/isolir/logs`),
      ]);
      setIsolirSettings(st);
      setIsolirLogs(logs);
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

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">PPP Manager</h1>
          <p className="text-xs text-slate-400">
            Secret & Profile PPP tersimpan di database lokal (PPPoE / PPTP / L2TP); tab Active membaca sesi live dari MikroTik.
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
          <div className="flex gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800 text-sm">
            {(['secrets', 'profiles', 'active', 'isolir'] as PppTab[]).map((t) => (
              <button
                key={t}
                onClick={() => {
                  setTab(t);
                  setShowAdd(false);
                  setEditingSecretId(null);
                  setEditingProfileId(null);
                }}
                className={`px-3 py-1.5 rounded-md capitalize cursor-pointer ${
                  tab === t ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {t === 'isolir' ? 'Auto Isolir' : t}
              </button>
            ))}
          </div>
          <button
            onClick={handleSync}
            disabled={syncing}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-sm font-medium cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} /> Sync
          </button>
          {(tab === 'secrets' || tab === 'profiles') && (
            <button
              onClick={() => {
                setEditingSecretId(null);
                setEditingProfileId(null);
                setSecretForm({
                  ...emptySecretForm,
                  profile: profiles[0]?.name || 'default',
                });
                setProfForm({ name: '', local_address: '', remote_address: '', rate_limit: '' });
                setShowAdd((v) => !v);
              }}
              className="flex items-center gap-1 px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-sm font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Tambah
            </button>
          )}
        </div>
      </div>

      {statusMsg && (
        <div className="p-3 rounded-lg bg-slate-900 border border-sky-800 text-sky-200 text-sm">
          {statusMsg}
        </div>
      )}

      {showAdd && tab === 'secrets' && (
        <div
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => {
            setShowAdd(false);
            setEditingSecretId(null);
          }}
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
                  lat: secretForm.lat.trim() === '' ? null : Number(secretForm.lat),
                  lang: secretForm.lang.trim() === '' ? null : Number(secretForm.lang),
                  monthly_price: secretForm.monthly_price.trim() === '' ? null : Number(secretForm.monthly_price),
                  billing_cycle_day: secretForm.billing_cycle_day.trim() === '' ? null : Number(secretForm.billing_cycle_day),
                  paid_until: secretForm.paid_until.trim() || null,
                  auto_isolir_exempt: secretForm.auto_isolir_exempt,
                };
                if (editingSecretId) {
                  await api(`/api/routers/${rid}/ppp/secrets/${encodeURIComponent(editingSecretId)}`, { method: 'PUT', body: JSON.stringify(payload) });
                } else {
                  await api(`/api/routers/${rid}/ppp/secrets`, { method: 'POST', body: JSON.stringify(payload) });
                }
                setShowAdd(false);
                setEditingSecretId(null);
                await load();
              } catch (err: unknown) {
                setStatusMsg(err instanceof Error ? err.message : 'Gagal menyimpan secret PPP');
              }
            }}
            className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-4xl shadow-2xl overflow-hidden text-sm"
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
                onClick={() => {
                  setShowAdd(false);
                  setEditingSecretId(null);
                }}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Username PPP *</label>
                  <input required placeholder="Name (username PPP)" value={secretForm.name} onChange={(e) => setSecretForm({ ...secretForm, name: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700" />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Password *</label>
                  <input required placeholder="Password" value={secretForm.password} onChange={(e) => setSecretForm({ ...secretForm, password: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700" />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Service</label>
                  <select value={secretForm.service} onChange={(e) => setSecretForm({ ...secretForm, service: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700">
                    <option value="pppoe">pppoe</option>
                    <option value="any">any</option>
                    <option value="l2tp">l2tp</option>
                    <option value="pptp">pptp</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Profile</label>
                  <input
                    list="ppp-profiles-list"
                    placeholder="Profile"
                    value={secretForm.profile}
                    onChange={(e) => setSecretForm({ ...secretForm, profile: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                  />
                  <datalist id="ppp-profiles-list">
                    <option value="default" />
                    {profiles.map((p) => <option key={p.id} value={p.name} />)}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Remote Address</label>
                  <input placeholder="Opsional" value={secretForm.remote_address} onChange={(e) => setSecretForm({ ...secretForm, remote_address: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700" />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Comment</label>
                  <input placeholder="Opsional" value={secretForm.comment} onChange={(e) => setSecretForm({ ...secretForm, comment: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700" />
                </div>

                <div className="sm:col-span-2 border-t border-slate-800 pt-3 mt-1">
                  <span className="text-xs font-semibold text-slate-300">Data Pelanggan (Database Lokal)</span>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Nama Pengguna</label>
                  <input placeholder="Nama lengkap pelanggan" value={secretForm.nama_pengguna} onChange={(e) => setSecretForm({ ...secretForm, nama_pengguna: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700" />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">No. HP</label>
                  <input placeholder="08xxxxxxxxxx" value={secretForm.no_hp} onChange={(e) => setSecretForm({ ...secretForm, no_hp: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700" />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-slate-400 mb-1">Alamat</label>
                  <input placeholder="Alamat pemasangan" value={secretForm.alamat} onChange={(e) => setSecretForm({ ...secretForm, alamat: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700" />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Latitude (lat)</label>
                  <input type="number" step="any" placeholder="Pilih di peta / ketik" value={secretForm.lat} onChange={(e) => setSecretForm({ ...secretForm, lat: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 font-mono text-xs" />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Longitude (lang)</label>
                  <input type="number" step="any" placeholder="Pilih di peta / ketik" value={secretForm.lang} onChange={(e) => setSecretForm({ ...secretForm, lang: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 font-mono text-xs" />
                </div>

                <div className="sm:col-span-2 border-t border-slate-800 pt-3 mt-1">
                  <span className="text-xs font-semibold text-slate-300">Periode Pembayaran &amp; Isolir</span>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Tagihan Bulanan ({router?.currency || 'Rp'})</label>
                  <input type="number" min={0} placeholder="mis. 150000" value={secretForm.monthly_price} onChange={(e) => setSecretForm({ ...secretForm, monthly_price: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700" />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Tgl Jatuh Tempo (1-31)</label>
                  <input type="number" min={1} max={31} placeholder="Ikut default router" value={secretForm.billing_cycle_day} onChange={(e) => setSecretForm({ ...secretForm, billing_cycle_day: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700" />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Berlaku Sampai (Paid Until)</label>
                  <input type="date" value={secretForm.paid_until} onChange={(e) => setSecretForm({ ...secretForm, paid_until: e.target.value })} className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700" />
                </div>
                <label className="flex items-center gap-2 pt-5 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={secretForm.auto_isolir_exempt}
                    onChange={(e) => setSecretForm({ ...secretForm, auto_isolir_exempt: e.target.checked })}
                  />
                  <span>Bebaskan dari Auto Isolir (VIP)</span>
                </label>
              </div>

              <div className="lg:col-span-5 bg-slate-950/60 border border-slate-800 rounded-xl p-3 flex flex-col">
                <MapPicker
                  lat={secretForm.lat}
                  lang={secretForm.lang}
                  onChange={(newLat, newLang) => setSecretForm((f) => ({ ...f, lat: newLat, lang: newLang }))}
                />
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-800 flex justify-end gap-2 bg-slate-950/40">
              <button type="button" onClick={() => { setShowAdd(false); setEditingSecretId(null); }} className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 cursor-pointer">Batal</button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
                {editingSecretId ? 'Update Secret' : 'Simpan Secret'}
              </button>
            </div>
          </form>
        </div>
      )}

      {showAdd && tab === 'profiles' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (editingProfileId) {
              await api(`/api/routers/${rid}/ppp/profiles/${encodeURIComponent(editingProfileId)}`, { method: 'PUT', body: JSON.stringify(profForm) });
            } else {
              await api(`/api/routers/${rid}/ppp/profiles`, { method: 'POST', body: JSON.stringify(profForm) });
            }
            setShowAdd(false);
            setEditingProfileId(null);
            await load();
          }}
          className="bg-slate-900 border border-slate-800 rounded-xl p-4 grid grid-cols-2 md:grid-cols-4 gap-3 text-sm"
        >
          <input required placeholder="Nama Profile" value={profForm.name} onChange={(e) => setProfForm({ ...profForm, name: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <input placeholder="Local Address" value={profForm.local_address} onChange={(e) => setProfForm({ ...profForm, local_address: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <input placeholder="Remote Address / Pool" value={profForm.remote_address} onChange={(e) => setProfForm({ ...profForm, remote_address: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <input placeholder="Rate Limit (mis. 5M/10M)" value={profForm.rate_limit} onChange={(e) => setProfForm({ ...profForm, rate_limit: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <div className="col-span-full flex justify-end gap-2">
            <button type="button" onClick={() => { setShowAdd(false); setEditingProfileId(null); }} className="px-4 py-2 rounded bg-slate-800 cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded bg-sky-600 font-semibold cursor-pointer">
              {editingProfileId ? 'Update Profile' : 'Simpan Profile'}
            </button>
          </div>
        </form>
      )}

      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
        {tab === 'secrets' && (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Aksi</th>
                <th className="p-3">Name</th>
                <th className="p-3">Pengguna / Kontak</th>
                <th className="p-3">Periode &amp; Status</th>
                <th className="p-3">Alamat &amp; Lokasi</th>
                <th className="p-3">Service</th>
                <th className="p-3">Profile</th>
                <th className="p-3">Remote Address</th>
                <th className="p-3">Comment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {secrets.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 flex gap-2 items-center">
                    <button
                      title="Edit Secret"
                      onClick={() => {
                        setEditingSecretId(r.id);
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
                          lat: r.lat != null ? String(r.lat) : '',
                          lang: r.lang != null ? String(r.lang) : '',
                          monthly_price: r.monthly_price != null ? String(r.monthly_price) : '',
                          billing_cycle_day: r.billing_cycle_day != null ? String(r.billing_cycle_day) : '',
                          paid_until: toDateInputValue(r.paid_until),
                          auto_isolir_exempt: r.auto_isolir_exempt,
                        });
                        setShowAdd(true);
                      }}
                      className="text-sky-400 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      title="Catat Bayar / Perpanjang 1 Periode"
                      onClick={async () => {
                        const res = await api<{ unisolated: boolean; paid_until: string }>(
                          `/api/routers/${rid}/ppp/secrets/${encodeURIComponent(r.id)}/pay`,
                          { method: 'POST', body: JSON.stringify({ months: 1 }) },
                        );
                        setStatusMsg(
                          res.unisolated
                            ? `${r.name} diperpanjang hingga ${toDateInputValue(res.paid_until)} & isolir otomatis dibuka.`
                            : `${r.name} diperpanjang hingga ${toDateInputValue(res.paid_until)}.`,
                        );
                        await load();
                      }}
                      className="text-emerald-400 hover:text-emerald-300 cursor-pointer"
                    >
                      <CalendarCheck className="w-4 h-4" />
                    </button>
                    <button
                      title={r.is_isolated ? 'Buka Isolir Manual' : 'Isolir Manual'}
                      onClick={async () => {
                        const act = r.is_isolated ? 'unisolir' : 'isolir';
                        await api(`/api/routers/${rid}/ppp/secrets/${encodeURIComponent(r.id)}/isolir?action=${act}`, {
                          method: 'POST',
                        });
                        setStatusMsg(
                          r.is_isolated
                            ? `Isolir untuk ${r.name} berhasil dibuka.`
                            : `${r.name} telah diisolir.`,
                        );
                        await load();
                      }}
                      className={`${r.is_isolated ? 'text-cyan-400' : 'text-orange-400'} cursor-pointer`}
                    >
                      {r.is_isolated ? <ShieldCheck className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
                    </button>
                    <button
                      title={r.disabled ? 'Enable' : 'Disable'}
                      onClick={async () => {
                        await api(`/api/routers/${rid}/ppp/secrets/${encodeURIComponent(r.id)}/toggle?disabled=${!r.disabled}`, { method: 'POST' });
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
                        await api(`/api/routers/${rid}/ppp/secrets/${encodeURIComponent(r.id)}`, { method: 'DELETE' });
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
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-950 text-amber-300 border border-amber-800/60">
                          pending
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-3 text-xs">
                    <div className="text-slate-200">{r.nama_pengguna || '—'}</div>
                    {r.no_hp && <div className="text-slate-400">{r.no_hp}</div>}
                  </td>
                  <td className="p-3 text-xs space-y-1">
                    <div>{billingStatusBadge(r.billing_status, r.is_isolated)}</div>
                    <div className="text-slate-400">
                      {r.paid_until ? `s/d ${toDateInputValue(r.paid_until)}` : 'Periode belum diset'}
                    </div>
                    {r.monthly_price != null && (
                      <div className="text-slate-500">{formatCurrency(r.monthly_price, router?.currency)}</div>
                    )}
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
            </tbody>
          </table>
        )}

        {tab === 'profiles' && (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Aksi</th>
                <th className="p-3">Name</th>
                <th className="p-3">Local Address</th>
                <th className="p-3">Remote Address</th>
                <th className="p-3">Rate Limit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {profiles.map((r) => (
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
                        await api(`/api/routers/${rid}/ppp/profiles/${encodeURIComponent(r.id)}`, { method: 'DELETE' });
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
                        <span className="px-1.5 py-0.5 rounded text-[10px] bg-amber-950 text-amber-300 border border-amber-800/60">
                          pending
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="p-3">{r.local_address || '—'}</td>
                  <td className="p-3">{r.remote_address || '—'}</td>
                  <td className="p-3">{r.rate_limit || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'active' && (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Disconnect</th>
                <th className="p-3">Name</th>
                <th className="p-3">Service</th>
                <th className="p-3">Caller ID</th>
                <th className="p-3">Address</th>
                <th className="p-3">Uptime</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {activeRows.map((r) => (
                <tr key={r['.id']}>
                  <td className="p-3">
                    <button
                      onClick={async () => {
                        await api(`/api/routers/${rid}/ppp/active/${encodeURIComponent(r['.id'])}`, { method: 'DELETE' });
                        await load();
                      }}
                      className="text-rose-400 cursor-pointer"
                    >
                      <UserX className="w-4 h-4" />
                    </button>
                  </td>
                  <td className="p-3 font-medium">{r.name}</td>
                  <td className="p-3">{r.service}</td>
                  <td className="p-3 text-xs text-slate-400">{r['caller-id']}</td>
                  <td className="p-3">{r.address}</td>
                  <td className="p-3">{r.uptime}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {tab === 'isolir' && isolirSettings && (
          <div className="p-5 space-y-6">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setStatusMsg(null);
                try {
                  const saved = await api<PppIsolirSettings>(`/api/routers/${rid}/ppp/isolir/settings`, {
                    method: 'PUT',
                    body: JSON.stringify(isolirSettings),
                  });
                  setIsolirSettings(saved);
                  setStatusMsg('Pengaturan Auto Isolir PPPoE berhasil disimpan.');
                } catch (err: unknown) {
                  setStatusMsg(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan isolir');
                }
              }}
              className="space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-3">
                <div>
                  <h2 className="text-lg font-semibold">Pengaturan Auto Isolir &amp; Periode Pembayaran</h2>
                  <p className="text-xs text-slate-400">
                    Menentukan aturan jatuh tempo, masa tenggang, dan tindakan otomatis pada MikroTik saat tagihan melewati batas.
                  </p>
                </div>
                <label className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isolirSettings.enabled}
                    onChange={(e) => setIsolirSettings({ ...isolirSettings, enabled: e.target.checked })}
                  />
                  <span className={isolirSettings.enabled ? 'text-emerald-400 font-semibold' : 'text-slate-300'}>
                    {isolirSettings.enabled ? 'Auto Isolir Aktif' : 'Auto Isolir Nonaktif'}
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Tipe Periode Pembayaran</label>
                  <select
                    value={isolirSettings.billing_cycle_type}
                    onChange={(e) =>
                      setIsolirSettings({
                        ...isolirSettings,
                        billing_cycle_type: e.target.value as 'fixed_day' | 'per_user',
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                  >
                    <option value="fixed_day">Tanggal Tetap Bulanan (Fixed Day)</option>
                    <option value="per_user">Per Pelanggan (Interval Hari)</option>
                  </select>
                </div>

                {isolirSettings.billing_cycle_type === 'fixed_day' ? (
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Tanggal Jatuh Tempo Default (1–31)</label>
                    <input
                      type="number"
                      min={1}
                      max={31}
                      value={isolirSettings.default_due_day}
                      onChange={(e) =>
                        setIsolirSettings({ ...isolirSettings, default_due_day: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Durasi Periode Standar (Hari)</label>
                    <input
                      type="number"
                      min={1}
                      max={365}
                      value={isolirSettings.billing_period_days}
                      onChange={(e) =>
                        setIsolirSettings({ ...isolirSettings, billing_period_days: Number(e.target.value) })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Masa Tenggang / Grace Period (Hari)</label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={isolirSettings.grace_days}
                    onChange={(e) => setIsolirSettings({ ...isolirSettings, grace_days: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Aksi Saat Isolir</label>
                  <select
                    value={isolirSettings.isolir_action}
                    onChange={(e) =>
                      setIsolirSettings({
                        ...isolirSettings,
                        isolir_action: e.target.value as 'change_profile' | 'disable_secret',
                      })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                  >
                    <option value="change_profile">Ubah ke Profile Isolir (Redirect / Limit)</option>
                    <option value="disable_secret">Nonaktifkan Secret PPP (Disable)</option>
                  </select>
                </div>

                {isolirSettings.isolir_action === 'change_profile' && (
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Nama Profile Isolir</label>
                    <input
                      list="ppp-isolir-profiles-list"
                      value={isolirSettings.isolir_profile}
                      onChange={(e) => setIsolirSettings({ ...isolirSettings, isolir_profile: e.target.value })}
                      placeholder="ISOLIR"
                      className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                    />
                    <datalist id="ppp-isolir-profiles-list">
                      <option value="ISOLIR" />
                      {profiles.map((p) => (
                        <option key={p.id} value={p.name} />
                      ))}
                    </datalist>
                  </div>
                )}

                <div>
                  <label className="block text-xs text-slate-400 mb-1">Interval Pengecekan Otomatis</label>
                  <select
                    value={isolirSettings.check_interval_min}
                    onChange={(e) =>
                      setIsolirSettings({ ...isolirSettings, check_interval_min: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-lg bg-slate-950 border border-slate-700"
                  >
                    <option value={5}>Setiap 5 menit</option>
                    <option value={15}>Setiap 15 menit</option>
                    <option value={30}>Setiap 30 menit</option>
                    <option value={60}>Setiap 1 jam</option>
                    <option value={360}>Setiap 6 jam</option>
                    <option value={1440}>Setiap 24 jam</option>
                  </select>
                </div>

                <label className="flex items-center gap-2 pt-5 text-sm cursor-pointer md:col-span-2">
                  <input
                    type="checkbox"
                    checked={isolirSettings.auto_kick_active}
                    onChange={(e) =>
                      setIsolirSettings({ ...isolirSettings, auto_kick_active: e.target.checked })
                    }
                  />
                  <span>Putus sesi aktif otomatis (kick `/ppp/active`) agar pelanggan langsung berpindah ke profile isolir</span>
                </label>
              </div>

              {isolirSettings.last_run_at && (
                <div className="text-xs text-slate-400 bg-slate-950/60 border border-slate-800 rounded-lg px-3 py-2">
                  Pengecekan terakhir: {new Date(isolirSettings.last_run_at).toLocaleString('id-ID')} —{' '}
                  <span className="text-slate-200">{isolirSettings.last_run_summary}</span>
                </div>
              )}

              <div className="flex flex-wrap justify-between items-center gap-3 pt-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={runningIsolir}
                    onClick={async () => {
                      setRunningIsolir(true);
                      try {
                        const res = await api<IsolirRunReport>(`/api/routers/${rid}/ppp/isolir/run?dry_run=true`, {
                          method: 'POST',
                        });
                        setStatusMsg(
                          res.affected_names.length > 0
                            ? `${res.message}. Kandidat: ${res.affected_names.join(', ')}`
                            : res.message,
                        );
                      } finally {
                        setRunningIsolir(false);
                      }
                    }}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium cursor-pointer"
                  >
                    Simulasi Cek (Dry Run)
                  </button>
                  <button
                    type="button"
                    disabled={runningIsolir}
                    onClick={async () => {
                      if (!confirm('Jalankan pengecekan dan eksekusi auto-isolir sekarang?')) return;
                      setRunningIsolir(true);
                      try {
                        const res = await api<IsolirRunReport>(`/api/routers/${rid}/ppp/isolir/run`, {
                          method: 'POST',
                        });
                        setStatusMsg(res.message);
                        await load();
                      } finally {
                        setRunningIsolir(false);
                      }
                    }}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-semibold cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" /> Jalankan Sekarang
                  </button>
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-sm font-semibold cursor-pointer"
                >
                  Simpan Pengaturan
                </button>
              </div>
            </form>

            {/* Inisialisasi Periode Pembayaran Massal */}
            <div className="border-t border-slate-800 pt-5 space-y-3">
              <div>
                <h3 className="text-sm font-semibold">Set Periode Pembayaran Massal</h3>
                <p className="text-xs text-slate-400">
                  Isi masa aktif awal untuk pelanggan PPPoE hasil sinkronisasi MikroTik agar siap dipantau oleh auto-isolir.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <select
                  value={bulkMonths}
                  onChange={(e) => setBulkMonths(Number(e.target.value))}
                  className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-700"
                >
                  <option value={1}>1 Periode Berikutnya</option>
                  <option value={2}>2 Periode</option>
                  <option value={3}>3 Periode</option>
                </select>
                <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bulkOnlyUnconfigured}
                    onChange={(e) => setBulkOnlyUnconfigured(e.target.checked)}
                  />
                  <span>Hanya pelanggan yang belum memiliki tanggal berlaku</span>
                </label>
                <button
                  type="button"
                  onClick={async () => {
                    const res = await api<{ updated_count: number }>(`/api/routers/${rid}/ppp/secrets/bulk-period`, {
                      method: 'POST',
                      body: JSON.stringify({ months: bulkMonths, only_unconfigured: bulkOnlyUnconfigured }),
                    });
                    setStatusMsg(`${res.updated_count} pelanggan PPPoE diperbarui periode pembayarannya.`);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold cursor-pointer"
                >
                  Terapkan ke Pelanggan
                </button>
              </div>
            </div>

            {/* Log Aktivitas Isolir & Pembayaran */}
            <div className="border-t border-slate-800 pt-5 space-y-3">
              <h3 className="text-sm font-semibold">Riwayat Isolir &amp; Pembayaran ({isolirLogs.length})</h3>
              <div className="border border-slate-800 rounded-lg overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="p-2.5">Waktu</th>
                      <th className="p-2.5">Secret</th>
                      <th className="p-2.5">Aksi</th>
                      <th className="p-2.5">Profile</th>
                      <th className="p-2.5">Keterangan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {isolirLogs.map((l) => (
                      <tr key={l.id}>
                        <td className="p-2.5 text-slate-400 whitespace-nowrap">
                          {new Date(l.created_at).toLocaleString('id-ID')}
                        </td>
                        <td className="p-2.5 font-medium">{l.secret_name}</td>
                        <td className="p-2.5">
                          <span
                            className={`px-1.5 py-0.5 rounded font-medium ${
                              l.action === 'isolir'
                                ? 'bg-rose-950 text-rose-300'
                                : l.action === 'unisolir'
                                ? 'bg-emerald-950 text-emerald-300'
                                : 'bg-sky-950 text-sky-300'
                            }`}
                          >
                            {l.action}
                          </span>
                        </td>
                        <td className="p-2.5 text-slate-300">
                          {l.previous_profile || '—'} → {l.new_profile || '—'}
                        </td>
                        <td className="p-2.5 text-slate-400">{l.reason}</td>
                      </tr>
                    ))}
                    {isolirLogs.length === 0 && (
                      <tr>
                        <td colSpan={5} className="p-4 text-center text-slate-500">
                          Belum ada aktivitas isolir atau perpanjangan periode.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
