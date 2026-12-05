import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Edit3, Plus, Trash2 } from 'lucide-react';
import { api, formatCurrency, HotspotProfile, RouterItem } from '../lib/api';

const emptyProfile = {
  name: '',
  address_pool: 'none',
  shared_users: '1',
  rate_limit: '',
  expmode: '0',
  validity: '',
  price: 0,
  selling_price: 0,
  lock_user: 'Disable',
  parent_queue: 'none',
};

export const HotspotProfilesPage: React.FC = () => {
  const { routerId } = useParams();
  const rid = Number(routerId);

  const [router, setRouter] = useState<RouterItem | null>(null);
  const [profiles, setProfiles] = useState<HotspotProfile[]>([]);
  const [pools, setPools] = useState<string[]>([]);
  const [queues, setQueues] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyProfile);

  const load = async () => {
    const [r, data] = await Promise.all([
      api<RouterItem>(`/api/routers/${rid}`),
      api<{ profiles: HotspotProfile[]; pools: string[]; queues: string[] }>(`/api/routers/${rid}/hotspot/profiles`),
    ]);
    setRouter(r);
    setProfiles(data.profiles);
    setPools(data.pools);
    setQueues(data.queues);
  };

  useEffect(() => {
    load().catch(() => {});
  }, [rid]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (editingId) {
      await api(`/api/routers/${rid}/hotspot/profiles/${encodeURIComponent(editingId)}`, {
        method: 'PUT',
        body: JSON.stringify(form),
      });
    } else {
      await api(`/api/routers/${rid}/hotspot/profiles`, {
        method: 'POST',
        body: JSON.stringify(form),
      });
    }
    setShowForm(false);
    setEditingId(null);
    setForm(emptyProfile);
    await load();
  };

  const expLabel = (m: string) => {
    switch (m) {
      case 'rem': return 'Remove';
      case 'ntf': return 'Notice';
      case 'remc': return 'Remove & Record';
      case 'ntfc': return 'Notice & Record';
      default: return 'None';
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Hotspot User Profiles</h1>
          <p className="text-xs text-slate-400">
            Titik hijau menandakan scheduler Monitor Profile aktif di MikroTik; oranye berarti tidak aktif.
          </p>
        </div>
        <button
          onClick={() => {
            setEditingId(null);
            setForm(emptyProfile);
            setShowForm(true);
          }}
          className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-sm font-semibold cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Tambah Profile
        </button>
      </div>

      {showForm && (
        <form onSubmit={handleSave} className="bg-slate-900 border border-slate-800 rounded-xl p-5 grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
          <div>
            <label className="text-slate-400 block mb-1">Nama Profile</label>
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value.replace(/\s+/g, '-') })} className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Address Pool</label>
            <select value={form.address_pool} onChange={(e) => setForm({ ...form, address_pool: e.target.value })} className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700">
              <option value="none">none</option>
              {pools.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Shared Users</label>
            <input required value={form.shared_users} onChange={(e) => setForm({ ...form, shared_users: e.target.value })} className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Rate Limit [up/down]</label>
            <input value={form.rate_limit} onChange={(e) => setForm({ ...form, rate_limit: e.target.value })} placeholder="512k/2M" className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Expired Mode</label>
            <select value={form.expmode} onChange={(e) => setForm({ ...form, expmode: e.target.value })} className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700">
              <option value="0">None</option>
              <option value="rem">Remove</option>
              <option value="ntf">Notice</option>
              <option value="remc">Remove & Record</option>
              <option value="ntfc">Notice & Record</option>
            </select>
          </div>
          {form.expmode !== '0' && (
            <div>
              <label className="text-slate-400 block mb-1">Validity (mis. 1d, 6h, 30d)</label>
              <input required value={form.validity} onChange={(e) => setForm({ ...form, validity: e.target.value })} className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700" />
            </div>
          )}
          <div>
            <label className="text-slate-400 block mb-1">Harga Modal ({router?.currency})</label>
            <input type="number" value={form.price} onChange={(e) => setForm({ ...form, price: Number(e.target.value) })} className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Harga Jual Voucher ({router?.currency})</label>
            <input type="number" value={form.selling_price} onChange={(e) => setForm({ ...form, selling_price: Number(e.target.value) })} className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Lock User (MAC)</label>
            <select value={form.lock_user} onChange={(e) => setForm({ ...form, lock_user: e.target.value })} className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700">
              <option value="Disable">Disable</option>
              <option value="Enable">Enable</option>
            </select>
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Parent Queue</label>
            <select value={form.parent_queue} onChange={(e) => setForm({ ...form, parent_queue: e.target.value })} className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700">
              <option value="none">none</option>
              {queues.map((q) => <option key={q} value={q}>{q}</option>)}
            </select>
          </div>
          <div className="md:col-span-3 flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 rounded bg-slate-800 cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded bg-sky-600 font-semibold cursor-pointer">Simpan Profile</button>
          </div>
        </form>
      )}

      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
            <tr>
              <th className="p-3">Aksi</th>
              <th className="p-3">Nama</th>
              <th className="p-3">Shared</th>
              <th className="p-3">Rate Limit</th>
              <th className="p-3">Expired Mode</th>
              <th className="p-3">Validity</th>
              <th className="p-3 text-right">Harga</th>
              <th className="p-3 text-right">Harga Jual</th>
              <th className="p-3">Lock</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {profiles.map((p) => (
              <tr key={p.id} className="hover:bg-slate-800/40">
                <td className="p-3 flex items-center gap-2">
                  <button
                    onClick={() => {
                      setEditingId(p.id);
                      setForm({
                        name: p.name,
                        address_pool: p.address_pool,
                        shared_users: p.shared_users,
                        rate_limit: p.rate_limit,
                        expmode: p.expmode,
                        validity: p.validity,
                        price: p.price,
                        selling_price: p.selling_price,
                        lock_user: p.lock_user,
                        parent_queue: p.parent_queue,
                      });
                      setShowForm(true);
                    }}
                    className="text-sky-400 cursor-pointer"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={async () => {
                      if (!confirm(`Hapus profile ${p.name}?`)) return;
                      await api(`/api/routers/${rid}/hotspot/profiles/${encodeURIComponent(p.id)}?name=${encodeURIComponent(p.name)}`, {
                        method: 'DELETE',
                      });
                      await load();
                    }}
                    className="text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
                <td className="p-3 font-medium flex items-center gap-2">
                  <span className={`w-2.5 h-2.5 rounded-full ${p.monitor_active ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                  {p.name}
                </td>
                <td className="p-3">{p.shared_users}</td>
                <td className="p-3 text-slate-300">{p.rate_limit || '—'}</td>
                <td className="p-3">{expLabel(p.expmode)}</td>
                <td className="p-3">{p.validity || '—'}</td>
                <td className="p-3 text-right">{p.price > 0 ? formatCurrency(p.price, router?.currency) : '—'}</td>
                <td className="p-3 text-right">{p.selling_price > 0 ? formatCurrency(p.selling_price, router?.currency) : '—'}</td>
                <td className="p-3">{p.lock_user}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};
