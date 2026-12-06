import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Edit3, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { api, formatCurrency, HotspotProfile, RouterItem, SyncReport, SyncStatusInfo } from '../lib/api';
import { Modal } from '../components/Modal';
import { RupiahInput } from '../components/RupiahInput';
import { TablePagination, usePagination } from '../components/TablePagination';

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
  const [syncInfo, setSyncInfo] = useState<SyncStatusInfo | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyProfile);
  const profilesPagination = usePagination(profiles, 25);

  const load = async (refresh = false) => {
    const [r, data] = await Promise.all([
      api<RouterItem>(`/api/routers/${rid}`),
      api<{ profiles: HotspotProfile[]; pools: string[]; queues: string[]; sync?: SyncStatusInfo }>(
        `/api/routers/${rid}/hotspot/profiles${refresh ? '?refresh=true' : ''}`,
      ),
    ]);
    setRouter(r);
    setProfiles(data.profiles);
    setPools(data.pools);
    setQueues(data.queues);
    if (data.sync) setSyncInfo(data.sync);
  };

  const handleSync = async () => {
    setSyncing(true);
    setStatusMsg(null);
    try {
      const res = await api<SyncReport>(`/api/routers/${rid}/sync`, { method: 'POST' });
      setStatusMsg(
        res.ok
          ? `Sync selesai: ${res.hotspot_profiles} profil hotspot, ${res.hotspot_vouchers} voucher.`
          : `Sync gagal: ${res.error ?? 'MikroTik tidak terjangkau (data tetap tersimpan lokal)'}`,
      );
      await load();
    } catch (err: unknown) {
      setStatusMsg(err instanceof Error ? err.message : 'Sync gagal');
    } finally {
      setSyncing(false);
    }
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">Hotspot User Profiles</h1>
          <p className="text-xs text-slate-400">
            Data tersimpan di database lokal. Titik hijau menandakan scheduler Monitor Profile aktif; badge kuning menandakan menunggu sinkronisasi ke MikroTik.
          </p>
          {syncInfo && (
            <p className="text-[11px] text-slate-400 mt-1">
              Sync terakhir: {syncInfo.last_synced_at ? new Date(syncInfo.last_synced_at).toLocaleString('id-ID') : 'Belum pernah'} • Status:{' '}
              <span className={syncInfo.last_sync_status === 'error' ? 'text-rose-400' : 'text-emerald-400'}>
                {syncInfo.last_sync_status}
              </span>
              {syncInfo.sync_interval_sec > 0 ? ` (Auto tiap ${Math.round(syncInfo.sync_interval_sec / 60)}m)` : ' (Manual)'}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleSync}
            disabled={syncing}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-sm font-medium cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} /> Sync dari MikroTik
          </button>
          <button
            onClick={() => {
              setEditingId(null);
              setForm(emptyProfile);
              setShowForm(true);
            }}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-sm font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Tambah Profile
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="p-3 rounded-xs bg-slate-900 border border-sky-800 text-sky-200 text-sm">
          {statusMsg}
        </div>
      )}

      <Modal
        open={showForm}
        onClose={() => setShowForm(false)}
        title={editingId ? 'Edit Hotspot Profile' : 'Tambah Hotspot Profile'}
        subtitle="Pengaturan limit bandwidth, masa aktif, harga voucher, dan script monitor MikroTik."
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSave} className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
          <div>
            <label className="text-slate-400 block mb-1">Nama Profile</label>
            <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value.replace(/\s+/g, '-') })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Address Pool</label>
            <input
              list="hotspot-pools-list"
              value={form.address_pool}
              onChange={(e) => setForm({ ...form, address_pool: e.target.value })}
              placeholder="none"
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
            <datalist id="hotspot-pools-list">
              <option value="none" />
              {pools.map((p) => <option key={p} value={p} />)}
            </datalist>
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Shared Users</label>
            <input required value={form.shared_users} onChange={(e) => setForm({ ...form, shared_users: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Rate Limit [up/down]</label>
            <input value={form.rate_limit} onChange={(e) => setForm({ ...form, rate_limit: e.target.value })} placeholder="512k/2M" className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Expired Mode</label>
            <select value={form.expmode} onChange={(e) => setForm({ ...form, expmode: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700">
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
              <input required value={form.validity} onChange={(e) => setForm({ ...form, validity: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
            </div>
          )}
          <div>
            <label className="text-slate-400 block mb-1">Harga Modal (Rp)</label>
            <RupiahInput
              min={0}
              placeholder="0"
              value={form.price > 0 ? form.price : ''}
              onChange={(digits) => setForm({ ...form, price: digits ? Number(digits) : 0 })}
            />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Harga Jual Voucher (Rp)</label>
            <RupiahInput
              min={0}
              placeholder="0"
              value={form.selling_price > 0 ? form.selling_price : ''}
              onChange={(digits) => setForm({ ...form, selling_price: digits ? Number(digits) : 0 })}
            />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Lock User (MAC)</label>
            <select value={form.lock_user} onChange={(e) => setForm({ ...form, lock_user: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700">
              <option value="Disable">Disable</option>
              <option value="Enable">Enable</option>
            </select>
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Parent Queue</label>
            <input
              list="hotspot-queues-list"
              value={form.parent_queue}
              onChange={(e) => setForm({ ...form, parent_queue: e.target.value })}
              placeholder="none"
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
            <datalist id="hotspot-queues-list">
              <option value="none" />
              {queues.map((q) => <option key={q} value={q} />)}
            </datalist>
          </div>
          <div className="md:col-span-3 flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">Simpan Profile</button>
          </div>
        </form>
      </Modal>

      <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-x-auto">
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
            {profilesPagination.paginatedItems.map((p) => (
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
                  <span>{p.name}</span>
                  {p.sync_status === 'pending_push' && (
                    <span className="px-1.5 py-0.5 rounded-xs text-[10px] bg-amber-950 text-amber-300 border border-amber-800/60">
                      pending sync
                    </span>
                  )}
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
      </div>
    </div>
  );
};
