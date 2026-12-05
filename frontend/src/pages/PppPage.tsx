import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Edit3, Lock, Plus, RefreshCw, Trash2, Unlock, UserX } from 'lucide-react';
import { api, PppProfile, PppSecret, RouterItem, SyncReport } from '../lib/api';

type PppTab = 'secrets' | 'profiles' | 'active';
type ActivePppRow = Record<string, string>;

export const PppPage: React.FC = () => {
  const { routerId } = useParams();
  const rid = Number(routerId);
  const [tab, setTab] = useState<PppTab>('secrets');
  const [secrets, setSecrets] = useState<PppSecret[]>([]);
  const [profiles, setProfiles] = useState<PppProfile[]>([]);
  const [activeRows, setActiveRows] = useState<ActivePppRow[]>([]);
  const [router, setRouter] = useState<RouterItem | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editingSecretId, setEditingSecretId] = useState<string | null>(null);
  const [editingProfileId, setEditingProfileId] = useState<string | null>(null);
  const [secretForm, setSecretForm] = useState({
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
  });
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
            {(['secrets', 'profiles', 'active'] as PppTab[]).map((t) => (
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
                {t}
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
          {tab !== 'active' && (
            <button
              onClick={() => {
                setEditingSecretId(null);
                setEditingProfileId(null);
                setSecretForm({
                  name: '',
                  password: '',
                  service: 'pppoe',
                  profile: profiles[0]?.name || 'default',
                  remote_address: '',
                  comment: '',
                  nama_pengguna: '',
                  alamat: '',
                  no_hp: '',
                  lat: '',
                  lang: '',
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
        <form
          onSubmit={async (e) => {
            e.preventDefault();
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
            };
            if (editingSecretId) {
              await api(`/api/routers/${rid}/ppp/secrets/${encodeURIComponent(editingSecretId)}`, { method: 'PUT', body: JSON.stringify(payload) });
            } else {
              await api(`/api/routers/${rid}/ppp/secrets`, { method: 'POST', body: JSON.stringify(payload) });
            }
            setShowAdd(false);
            setEditingSecretId(null);
            await load();
          }}
          className="bg-slate-900 border border-slate-800 rounded-xl p-4 grid grid-cols-2 md:grid-cols-3 gap-3 text-sm"
        >
          <input required placeholder="Name (username PPP)" value={secretForm.name} onChange={(e) => setSecretForm({ ...secretForm, name: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <input required placeholder="Password" value={secretForm.password} onChange={(e) => setSecretForm({ ...secretForm, password: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <select value={secretForm.service} onChange={(e) => setSecretForm({ ...secretForm, service: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700">
            <option value="pppoe">pppoe</option>
            <option value="any">any</option>
            <option value="l2tp">l2tp</option>
            <option value="pptp">pptp</option>
          </select>
          <div>
            <input
              list="ppp-profiles-list"
              placeholder="Profile"
              value={secretForm.profile}
              onChange={(e) => setSecretForm({ ...secretForm, profile: e.target.value })}
              className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700"
            />
            <datalist id="ppp-profiles-list">
              <option value="default" />
              {profiles.map((p) => <option key={p.id} value={p.name} />)}
            </datalist>
          </div>
          <input placeholder="Remote Address (opsional)" value={secretForm.remote_address} onChange={(e) => setSecretForm({ ...secretForm, remote_address: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <input placeholder="Comment" value={secretForm.comment} onChange={(e) => setSecretForm({ ...secretForm, comment: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <input placeholder="Nama Pengguna (opsional, lokal DB)" value={secretForm.nama_pengguna} onChange={(e) => setSecretForm({ ...secretForm, nama_pengguna: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <input placeholder="No. HP (opsional, lokal DB)" value={secretForm.no_hp} onChange={(e) => setSecretForm({ ...secretForm, no_hp: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <input placeholder="Alamat (opsional, lokal DB)" value={secretForm.alamat} onChange={(e) => setSecretForm({ ...secretForm, alamat: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <input type="number" step="any" placeholder="Latitude / lat (opsional)" value={secretForm.lat} onChange={(e) => setSecretForm({ ...secretForm, lat: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <input type="number" step="any" placeholder="Longitude / lang (opsional)" value={secretForm.lang} onChange={(e) => setSecretForm({ ...secretForm, lang: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <div className="col-span-full flex justify-end gap-2">
            <button type="button" onClick={() => { setShowAdd(false); setEditingSecretId(null); }} className="px-4 py-2 rounded bg-slate-800 cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded bg-sky-600 font-semibold cursor-pointer">
              {editingSecretId ? 'Update Secret' : 'Simpan Secret'}
            </button>
          </div>
        </form>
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
                <th className="p-3">Alamat & Lokasi</th>
                <th className="p-3">Service</th>
                <th className="p-3">Profile</th>
                <th className="p-3">Remote Address</th>
                <th className="p-3">Comment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {secrets.map((r) => (
                <tr key={r.id}>
                  <td className="p-3 flex gap-2">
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
                        });
                        setShowAdd(true);
                      }}
                      className="text-sky-400 cursor-pointer"
                    >
                      <Edit3 className="w-4 h-4" />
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
      </div>
    </div>
  );
};
