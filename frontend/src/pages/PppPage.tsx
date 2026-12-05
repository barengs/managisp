import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Lock, Plus, Trash2, Unlock, UserX } from 'lucide-react';
import { api } from '../lib/api';

type PppTab = 'secrets' | 'profiles' | 'active';

export const PppPage: React.FC = () => {
  const { routerId } = useParams();
  const rid = Number(routerId);
  const [tab, setTab] = useState<PppTab>('secrets');
  const [rows, setRows] = useState<Array<Record<string, string>>>([]);
  const [profiles, setProfiles] = useState<Array<Record<string, string>>>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [secretForm, setSecretForm] = useState({ name: '', password: '', service: 'pppoe', profile: 'default', remote_address: '', comment: '' });
  const [profForm, setProfForm] = useState({ name: '', local_address: '', remote_address: '', rate_limit: '' });

  const load = async () => {
    const [data, profs] = await Promise.all([
      api<Array<Record<string, string>>>(`/api/routers/${rid}/ppp/${tab}`),
      api<Array<Record<string, string>>>(`/api/routers/${rid}/ppp/profiles`),
    ]);
    setRows(data);
    setProfiles(profs);
    if (profs.length > 0 && !secretForm.profile) {
      setSecretForm((f) => ({ ...f, profile: profs[0].name }));
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, [rid, tab]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">PPP Manager</h1>
          <p className="text-xs text-slate-400">Modul PPPoE / PPTP / L2TP lengkap (melengkapi rute yang sebelumnya hilang di MIKHMON v3).</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex gap-1 bg-slate-900 p-1 rounded-lg border border-slate-800 text-sm">
            {(['secrets', 'profiles', 'active'] as PppTab[]).map((t) => (
              <button
                key={t}
                onClick={() => {
                  setTab(t);
                  setShowAdd(false);
                }}
                className={`px-3 py-1.5 rounded-md capitalize cursor-pointer ${
                  tab === t ? 'bg-sky-600 text-white' : 'text-slate-400 hover:text-white'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
          {tab !== 'active' && (
            <button
              onClick={() => setShowAdd((v) => !v)}
              className="flex items-center gap-1 px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-sm font-semibold cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Tambah
            </button>
          )}
        </div>
      </div>

      {showAdd && tab === 'secrets' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api(`/api/routers/${rid}/ppp/secrets`, { method: 'POST', body: JSON.stringify(secretForm) });
            setShowAdd(false);
            await load();
          }}
          className="bg-slate-900 border border-slate-800 rounded-xl p-4 grid grid-cols-2 md:grid-cols-3 gap-3 text-sm"
        >
          <input required placeholder="Name" value={secretForm.name} onChange={(e) => setSecretForm({ ...secretForm, name: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <input required placeholder="Password" value={secretForm.password} onChange={(e) => setSecretForm({ ...secretForm, password: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <select value={secretForm.service} onChange={(e) => setSecretForm({ ...secretForm, service: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700">
            <option value="pppoe">pppoe</option>
            <option value="any">any</option>
            <option value="l2tp">l2tp</option>
            <option value="pptp">pptp</option>
          </select>
          <select value={secretForm.profile} onChange={(e) => setSecretForm({ ...secretForm, profile: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700">
            {profiles.map((p) => <option key={p['.id']} value={p.name}>{p.name}</option>)}
          </select>
          <input placeholder="Remote Address (opsional)" value={secretForm.remote_address} onChange={(e) => setSecretForm({ ...secretForm, remote_address: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <input placeholder="Comment" value={secretForm.comment} onChange={(e) => setSecretForm({ ...secretForm, comment: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <div className="col-span-full flex justify-end">
            <button type="submit" className="px-4 py-2 rounded bg-sky-600 font-semibold cursor-pointer">Simpan Secret</button>
          </div>
        </form>
      )}

      {showAdd && tab === 'profiles' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await api(`/api/routers/${rid}/ppp/profiles`, { method: 'POST', body: JSON.stringify(profForm) });
            setShowAdd(false);
            await load();
          }}
          className="bg-slate-900 border border-slate-800 rounded-xl p-4 grid grid-cols-2 md:grid-cols-4 gap-3 text-sm"
        >
          <input required placeholder="Nama Profile" value={profForm.name} onChange={(e) => setProfForm({ ...profForm, name: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <input placeholder="Local Address" value={profForm.local_address} onChange={(e) => setProfForm({ ...profForm, local_address: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <input placeholder="Remote Address / Pool" value={profForm.remote_address} onChange={(e) => setProfForm({ ...profForm, remote_address: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <input placeholder="Rate Limit (mis. 5M/10M)" value={profForm.rate_limit} onChange={(e) => setProfForm({ ...profForm, rate_limit: e.target.value })} className="px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          <div className="col-span-full flex justify-end">
            <button type="submit" className="px-4 py-2 rounded bg-sky-600 font-semibold cursor-pointer">Simpan Profile</button>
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
                <th className="p-3">Service</th>
                <th className="p-3">Profile</th>
                <th className="p-3">Remote Address</th>
                <th className="p-3">Comment</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {rows.map((r) => {
                const disabled = r.disabled === 'true';
                return (
                  <tr key={r['.id']}>
                    <td className="p-3 flex gap-2">
                      <button
                        onClick={async () => {
                          await api(`/api/routers/${rid}/ppp/secrets/${encodeURIComponent(r['.id'])}/toggle?disabled=${!disabled}`, { method: 'POST' });
                          await load();
                        }}
                        className="text-sky-400 cursor-pointer"
                      >
                        {disabled ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                      </button>
                      <button
                        onClick={async () => {
                          await api(`/api/routers/${rid}/ppp/secrets/${encodeURIComponent(r['.id'])}`, { method: 'DELETE' });
                          await load();
                        }}
                        className="text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                    <td className="p-3 font-medium">{r.name}</td>
                    <td className="p-3">{r.service}</td>
                    <td className="p-3">{r.profile}</td>
                    <td className="p-3">{r['remote-address'] || '—'}</td>
                    <td className="p-3 text-slate-400">{r.comment}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}

        {tab === 'profiles' && (
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="p-3">Hapus</th>
                <th className="p-3">Name</th>
                <th className="p-3">Local Address</th>
                <th className="p-3">Remote Address</th>
                <th className="p-3">Rate Limit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {rows.map((r) => (
                <tr key={r['.id']}>
                  <td className="p-3">
                    <button
                      onClick={async () => {
                        await api(`/api/routers/${rid}/ppp/profiles/${encodeURIComponent(r['.id'])}`, { method: 'DELETE' });
                        await load();
                      }}
                      className="text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                  <td className="p-3 font-medium">{r.name}</td>
                  <td className="p-3">{r['local-address'] || '—'}</td>
                  <td className="p-3">{r['remote-address'] || '—'}</td>
                  <td className="p-3">{r['rate-limit'] || '—'}</td>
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
              {rows.map((r) => (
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
