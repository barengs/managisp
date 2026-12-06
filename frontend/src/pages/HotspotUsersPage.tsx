import React, { useEffect, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { Download, Lock, Plus, Printer, RefreshCw, RotateCcw, Search, Ticket, Trash2, Unlock } from 'lucide-react';
import { api, formatCurrency, HotspotProfile, HotspotUser, RouterItem, SyncReport, SyncStatusInfo, VoucherTemplate } from '../lib/api';
import { VoucherCard } from '../components/VoucherRenderer';
import { TablePagination, usePagination } from '../components/TablePagination';

export const HotspotUsersPage: React.FC = () => {
  const { routerId } = useParams();
  const [searchParams] = useSearchParams();
  const rid = Number(routerId);

  const [router, setRouter] = useState<RouterItem | null>(null);
  const [users, setUsers] = useState<HotspotUser[]>([]);
  const [profiles, setProfiles] = useState<HotspotProfile[]>([]);
  const [servers, setServers] = useState<string[]>([]);
  const [templates, setTemplates] = useState<VoucherTemplate[]>([]);
  const [syncInfo, setSyncInfo] = useState<SyncStatusInfo | null>(null);
  const [syncing, setSyncing] = useState(false);

  const [filterProfile, setFilterProfile] = useState(searchParams.get('profile') || 'all');
  const [filterComment, setFilterComment] = useState('');
  const [filterExpired, setFilterExpired] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const [modalMode, setModalMode] = useState<'none' | 'add' | 'generate' | 'print'>('none');
  const [printTargets, setPrintTargets] = useState<HotspotUser[]>([]);
  const [selectedTplSlug, setSelectedTplSlug] = useState('default');
  const [showQr, setShowQr] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  const [addForm, setAddForm] = useState({
    server: 'all',
    name: '',
    password: '',
    profile: '',
    time_limit: '',
    data_val: '',
    data_unit: 1048576,
    comment: '',
  });

  const [genForm, setGenForm] = useState({
    qty: 10,
    server: 'all',
    user_mode: 'vc',
    user_length: 6,
    prefix: '',
    charset: 'mix',
    profile: '',
    time_limit: '',
    data_val: '',
    data_unit: 1048576,
    comment: '',
  });

  const loadMeta = async () => {
    const [r, profData, tpls] = await Promise.all([
      api<RouterItem>(`/api/routers/${rid}`),
      api<{ profiles: HotspotProfile[]; servers: string[]; sync?: SyncStatusInfo }>(`/api/routers/${rid}/hotspot/profiles`),
      api<VoucherTemplate[]>('/api/templates'),
    ]);
    setRouter(r);
    setProfiles(profData.profiles);
    setServers(profData.servers);
    setTemplates(tpls);
    if (profData.sync) setSyncInfo(profData.sync);
    if (profData.profiles.length > 0) {
      setAddForm((f) => ({ ...f, profile: f.profile || profData.profiles[0].name }));
      setGenForm((f) => ({ ...f, profile: f.profile || profData.profiles[0].name }));
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    setMsg(null);
    try {
      const res = await api<SyncReport>(`/api/routers/${rid}/sync`, { method: 'POST' });
      setMsg(
        res.ok
          ? `Sync selesai: ${res.hotspot_vouchers} voucher hotspot, ${res.hotspot_profiles} profil.`
          : `Sync gagal: ${res.error ?? 'MikroTik tidak terjangkau (perubahan lokal tetap tersimpan)'}`,
      );
      await Promise.all([loadMeta(), loadUsers()]);
    } catch (err: unknown) {
      setMsg(err instanceof Error ? err.message : 'Sync gagal');
    } finally {
      setSyncing(false);
    }
  };

  const loadUsers = async () => {
    const qs = new URLSearchParams();
    if (filterExpired) qs.set('expired', 'true');
    else if (filterComment) qs.set('comment', filterComment);
    else if (filterProfile && filterProfile !== 'all') qs.set('profile', filterProfile);
    const data = await api<HotspotUser[]>(`/api/routers/${rid}/hotspot/users?${qs.toString()}`);
    setUsers(data);
    setSelectedIds([]);
  };

  useEffect(() => {
    loadMeta().catch((e) => setMsg(e.message));
    const action = searchParams.get('action');
    if (action === 'add') setModalMode('add');
    if (action === 'generate') setModalMode('generate');
  }, [rid]);

  useEffect(() => {
    loadUsers().catch((e) => setMsg(e.message));
  }, [rid, filterProfile, filterComment, filterExpired]);

  const batchComments = useMemo(() => {
    const counts = new Map<string, number>();
    for (const u of users) {
      if (u.comment.startsWith('vc-') || u.comment.startsWith('up-')) {
        counts.set(u.comment, (counts.get(u.comment) || 0) + 1);
      }
    }
    return Array.from(counts.entries());
  }, [users]);

  const filteredUsers = useMemo(() => {
    const q = searchText.toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.profile.toLowerCase().includes(q) ||
        u.comment.toLowerCase().includes(q) ||
        u.mac_address.toLowerCase().includes(q),
    );
  }, [users, searchText]);

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    const data_limit_bytes = addForm.data_val ? Number(addForm.data_val) * addForm.data_unit : 0;
    await api(`/api/routers/${rid}/hotspot/users`, {
      method: 'POST',
      body: JSON.stringify({ ...addForm, data_limit_bytes }),
    });
    setModalMode('none');
    await loadUsers();
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    const data_limit_bytes = genForm.data_val ? Number(genForm.data_val) * genForm.data_unit : 0;
    const res = await api<{ batch: { batch_code: string; qty: number } }>(
      `/api/routers/${rid}/hotspot/users/generate`,
      {
        method: 'POST',
        body: JSON.stringify({ ...genForm, data_limit_bytes }),
      },
    );
    setMsg(`Berhasil generate ${res.batch.qty} voucher (batch: ${res.batch.batch_code})`);
    setFilterComment(res.batch.batch_code);
    setModalMode('none');
  };

  const handleExportCsv = () => {
    const header = ['Username', 'Password', 'Profile', 'TimeLimit', 'DataLimitBytes', 'Comment'];
    const lines = [
      header.join(','),
      ...filteredUsers.map((u) =>
        [u.name, u.password, u.profile, u.limit_uptime, u.limit_bytes_total, u.comment].join(','),
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `hotspot-users-${router?.session_name || rid}.csv`;
    a.click();
  };

  const handleExportScript = () => {
    const lines = [
      '/ip hotspot user',
      ...filteredUsers.map(
        (u) =>
          `add name="${u.name}" password="${u.password}" profile="${u.profile}" comment="${u.comment}" ${u.limit_uptime ? `limit-uptime="${u.limit_uptime}"` : ''} ${u.limit_bytes_total ? `limit-bytes-total="${u.limit_bytes_total}"` : ''}`,
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `hotspot-users-${router?.session_name || rid}.rsc`;
    a.click();
  };

  const openPrint = (targets: HotspotUser[]) => {
    setPrintTargets(targets);
    setModalMode('print');
  };

  const activeTpl = templates.find((t) => t.slug === selectedTplSlug) || templates[0];
  const profileMap = useMemo(() => new Map(profiles.map((p) => [p.name, p])), [profiles]);
  const usersPagination = usePagination(filteredUsers, 25);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <h1 className="text-2xl font-bold">Hotspot Users ({filteredUsers.length})</h1>
          {syncInfo && (
            <p className="text-[11px] text-slate-400 mt-0.5">
              Sumber: Database Lokal • Sync terakhir: {syncInfo.last_synced_at ? new Date(syncInfo.last_synced_at).toLocaleString('id-ID') : 'Belum pernah'} • Status:{' '}
              <span className={syncInfo.last_sync_status === 'error' ? 'text-rose-400' : 'text-emerald-400'}>
                {syncInfo.last_sync_status}
              </span>
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <button
            onClick={handleSync}
            disabled={syncing}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 disabled:opacity-50 font-medium cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} /> Sync
          </button>
          <button
            onClick={() => setModalMode('add')}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-medium cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Add User
          </button>
          <button
            onClick={() => setModalMode('generate')}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-rose-600 hover:bg-rose-500 font-medium cursor-pointer"
          >
            <Ticket className="w-4 h-4" /> Generate Voucher
          </button>
          <button
            onClick={handleExportCsv}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
          >
            <Download className="w-4 h-4" /> CSV
          </button>
          <button
            onClick={handleExportScript}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
          >
            <Download className="w-4 h-4" /> Script .rsc
          </button>
        </div>
      </div>

      {msg && (
        <div className="p-3 rounded-xs bg-slate-900 border border-sky-800 text-sky-200 text-sm no-print">
          {msg}
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap gap-3 items-center bg-slate-900 border border-slate-800 rounded-xs p-3 text-sm no-print">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-2.5" />
          <input
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Cari username, profile, MAC, comment..."
            className="w-full pl-9 pr-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
          />
        </div>

        <select
          value={filterProfile}
          onChange={(e) => {
            setFilterExpired(false);
            setFilterComment('');
            setFilterProfile(e.target.value);
          }}
          className="px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
        >
          <option value="all">Semua Profile</option>
          {profiles.map((p) => (
            <option key={p.id} value={p.name}>
              {p.name}
            </option>
          ))}
        </select>

        <select
          value={filterComment}
          onChange={(e) => {
            setFilterExpired(false);
            setFilterComment(e.target.value);
          }}
          className="px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
        >
          <option value="">Filter Batch Comment</option>
          {batchComments.map(([c, count]) => (
            <option key={c} value={c}>
              {c} [{count}]
            </option>
          ))}
        </select>

        <button
          onClick={() => setFilterExpired((v) => !v)}
          className={`px-3 py-1.5 rounded-xs border cursor-pointer ${
            filterExpired
              ? 'bg-amber-600 border-amber-500 text-white'
              : 'bg-slate-950 border-slate-700 text-slate-300'
          }`}
        >
          Expired Only
        </button>

        {filterComment && (
          <>
            <button
              onClick={() => openPrint(filteredUsers.filter((u) => u.uptime === '00:00:00' || u.uptime === ''))}
              className="flex items-center gap-1 px-3 py-1.5 rounded-xs bg-emerald-600 hover:bg-emerald-500 cursor-pointer"
            >
              <Printer className="w-4 h-4" /> Print Batch
            </button>
            <button
              onClick={async () => {
                if (!confirm(`Hapus user belum terpakai di batch ${filterComment}?`)) return;
                await api(`/api/routers/${rid}/hotspot/users/remove-by-comment?comment=${encodeURIComponent(filterComment)}`, {
                  method: 'POST',
                });
                setFilterComment('');
              }}
              className="flex items-center gap-1 px-3 py-1.5 rounded-xs bg-rose-700 hover:bg-rose-600 cursor-pointer"
            >
              <Trash2 className="w-4 h-4" /> Hapus Batch
            </button>
          </>
        )}

        {filterExpired && (
          <button
            onClick={async () => {
              if (!confirm('Hapus seluruh user yang sudah expired (limit-uptime=1s)?')) return;
              await api(`/api/routers/${rid}/hotspot/users/remove-expired`, { method: 'POST' });
              await loadUsers();
            }}
            className="flex items-center gap-1 px-3 py-1.5 rounded-xs bg-rose-700 hover:bg-rose-600 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" /> Hapus Semua Expired
          </button>
        )}

        {selectedIds.length > 0 && (
          <button
            onClick={async () => {
              if (!confirm(`Hapus ${selectedIds.length} user terpilih?`)) return;
              await api(`/api/routers/${rid}/hotspot/users/bulk-remove`, {
                method: 'POST',
                body: JSON.stringify({ ids: selectedIds }),
              });
              await loadUsers();
            }}
            className="px-3 py-1.5 rounded-xs bg-rose-600 hover:bg-rose-500 cursor-pointer"
          >
            Hapus Terpilih ({selectedIds.length})
          </button>
        )}
      </div>

      {/* Table */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs overflow-x-auto no-print">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
            <tr>
              <th className="p-3 w-8">
                <input
                  type="checkbox"
                  checked={selectedIds.length > 0 && selectedIds.length === filteredUsers.length}
                  onChange={(e) =>
                    setSelectedIds(e.target.checked ? filteredUsers.map((u) => u.id) : [])
                  }
                />
              </th>
              <th className="p-3">Aksi</th>
              <th className="p-3">Server</th>
              <th className="p-3">Name</th>
              <th className="p-3">Profile</th>
              <th className="p-3">MAC</th>
              <th className="p-3 text-right">Uptime</th>
              <th className="p-3 text-right">In / Out</th>
              <th className="p-3">Comment</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800">
            {usersPagination.paginatedItems.map((u) => (
              <tr key={u.id} className="hover:bg-slate-800/40">
                <td className="p-3">
                  <input
                    type="checkbox"
                    checked={selectedIds.includes(u.id)}
                    onChange={(e) =>
                      setSelectedIds((prev) =>
                        e.target.checked ? [...prev, u.id] : prev.filter((id) => id !== u.id),
                      )
                    }
                  />
                </td>
                <td className="p-3 flex items-center gap-2">
                  <button
                    title="Print Voucher"
                    onClick={() => openPrint([u])}
                    className="text-sky-400 hover:text-sky-300 cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                  </button>
                  <button
                    title={u.disabled ? 'Enable' : 'Disable'}
                    onClick={async () => {
                      await api(`/api/routers/${rid}/hotspot/users/${encodeURIComponent(u.id)}/toggle?disabled=${!u.disabled}`, {
                        method: 'POST',
                      });
                      await loadUsers();
                    }}
                    className={`${u.disabled ? 'text-amber-400' : 'text-emerald-400'} cursor-pointer`}
                  >
                    {u.disabled ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
                  </button>
                  {u.limit_uptime === '1s' && (
                    <button
                      title="Reset Counter & Expired"
                      onClick={async () => {
                        await api(`/api/routers/${rid}/hotspot/users/${encodeURIComponent(u.id)}/reset`, {
                          method: 'POST',
                        });
                        await loadUsers();
                      }}
                      className="text-cyan-400 cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    title="Hapus User"
                    onClick={async () => {
                      if (!confirm(`Hapus user ${u.name}?`)) return;
                      await api(`/api/routers/${rid}/hotspot/users/${encodeURIComponent(u.id)}`, {
                        method: 'DELETE',
                      });
                      await loadUsers();
                    }}
                    className="text-rose-400 hover:text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </td>
                <td className="p-3 text-slate-400">{u.server}</td>
                <td className="p-3 font-medium text-white">
                  <div className="flex items-center gap-1.5">
                    <span>{u.name}</span>
                    {u.sync_status === 'pending_push' && (
                      <span className="px-1.5 py-0.5 rounded-xs text-[10px] bg-amber-950 text-amber-300 border border-amber-800/60">
                        pending
                      </span>
                    )}
                  </div>
                </td>
                <td className="p-3">{u.profile}</td>
                <td className="p-3 text-xs text-slate-400">{u.mac_address}</td>
                <td className="p-3 text-right">{u.uptime}</td>
                <td className="p-3 text-right text-xs text-slate-300">
                  {u.bytes_in} / {u.bytes_out}
                </td>
                <td className="p-3 text-xs">
                  {u.limit_uptime === '1s' && (
                    <span className="px-1.5 py-0.5 rounded-xs bg-rose-950 text-rose-300 mr-1">expired</span>
                  )}
                  <span className="text-slate-300">{u.comment}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <TablePagination
          page={usersPagination.page}
          pageSize={usersPagination.pageSize}
          totalItems={usersPagination.totalItems}
          totalPages={usersPagination.totalPages}
          startItem={usersPagination.startItem}
          endItem={usersPagination.endItem}
          onPageChange={usersPagination.setPage}
          onPageSizeChange={usersPagination.setPageSize}
        />
      </div>

      {/* Add User Modal */}
      {modalMode === 'add' && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50 no-print">
          <form onSubmit={handleAddUser} className="bg-slate-900 border border-slate-700 rounded-xs p-6 w-full max-w-lg space-y-4 text-sm">
            <h3 className="text-lg font-bold">Tambah Hotspot User</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-slate-400 block mb-1">Server</label>
                <input
                  list="hotspot-servers-list"
                  value={addForm.server}
                  onChange={(e) => setAddForm({ ...addForm, server: e.target.value })}
                  placeholder="all"
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
                <datalist id="hotspot-servers-list">
                  <option value="all" />
                  {servers.map((s) => <option key={s} value={s} />)}
                </datalist>
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Profile</label>
                <select value={addForm.profile} onChange={(e) => setAddForm({ ...addForm, profile: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700">
                  {profiles.map((p) => <option key={p.id} value={p.name}>{p.name}</option>)}
                </select>
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Username</label>
                <input required value={addForm.name} onChange={(e) => setAddForm({ ...addForm, name: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Password</label>
                <input required value={addForm.password} onChange={(e) => setAddForm({ ...addForm, password: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Time Limit (mis. 3h)</label>
                <input value={addForm.time_limit} onChange={(e) => setAddForm({ ...addForm, time_limit: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
              </div>
              <div className="flex gap-2">
                <div className="flex-1">
                  <label className="text-slate-400 block mb-1">Data Limit</label>
                  <input type="number" value={addForm.data_val} onChange={(e) => setAddForm({ ...addForm, data_val: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
                </div>
                <select value={addForm.data_unit} onChange={(e) => setAddForm({ ...addForm, data_unit: Number(e.target.value) })} className="mt-6 px-2 rounded-xs bg-slate-950 border border-slate-700">
                  <option value={1048576}>MB</option>
                  <option value={1073741824}>GB</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="text-slate-400 block mb-1">Comment</label>
                <input value={addForm.comment} onChange={(e) => setAddForm({ ...addForm, comment: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModalMode('none')} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">Batal</button>
              <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 font-semibold cursor-pointer">Simpan</button>
            </div>
          </form>
        </div>
      )}

      {/* Generate Voucher Modal */}
      {modalMode === 'generate' && (
        <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-4 z-50 no-print">
          <form onSubmit={handleGenerate} className="bg-slate-900 border border-slate-700 rounded-xs p-6 w-full max-w-xl space-y-4 text-sm">
            <h3 className="text-lg font-bold">Generate Voucher Massal (1–500)</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-slate-400 block mb-1">Qty</label>
                <input type="number" min={1} max={500} required value={genForm.qty} onChange={(e) => setGenForm({ ...genForm, qty: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Server</label>
                <input
                  list="hotspot-gen-servers-list"
                  value={genForm.server}
                  onChange={(e) => setGenForm({ ...genForm, server: e.target.value })}
                  placeholder="all"
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
                <datalist id="hotspot-gen-servers-list">
                  <option value="all" />
                  {servers.map((s) => <option key={s} value={s} />)}
                </datalist>
              </div>
              <div>
                <label className="text-slate-400 block mb-1">User Mode</label>
                <select value={genForm.user_mode} onChange={(e) => setGenForm({ ...genForm, user_mode: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700">
                  <option value="vc">Voucher Code (User = Pass)</option>
                  <option value="up">Username & Password</option>
                </select>
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Panjang Karakter (3–8)</label>
                <input type="number" min={3} max={8} value={genForm.user_length} onChange={(e) => setGenForm({ ...genForm, user_length: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Prefix (maks 6)</label>
                <input maxLength={6} value={genForm.prefix} onChange={(e) => setGenForm({ ...genForm, prefix: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Kombinasi Karakter</label>
                <select value={genForm.charset} onChange={(e) => setGenForm({ ...genForm, charset: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700">
                  <option value="mix">Angka + Huruf Kecil (5ab2c)</option>
                  <option value="mix1">Angka + Huruf Kapital (5AB2C)</option>
                  <option value="mix2">Angka + Campur (5aB2c)</option>
                  <option value="lower">Huruf Kecil</option>
                  <option value="upper">Huruf Kapital</option>
                  <option value="upplow">Huruf Campur</option>
                  <option value="num">Angka Saja</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="text-slate-400 block mb-1">Profile</label>
                <select value={genForm.profile} onChange={(e) => setGenForm({ ...genForm, profile: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700">
                  {profiles.map((p) => (
                    <option key={p.id} value={p.name}>
                      {p.name} ({p.validity || 'No exp'} | {formatCurrency(p.selling_price || p.price, router?.currency)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Time Limit</label>
                <input value={genForm.time_limit} onChange={(e) => setGenForm({ ...genForm, time_limit: e.target.value })} placeholder="mis. 1h" className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
              </div>
              <div>
                <label className="text-slate-400 block mb-1">Comment</label>
                <input value={genForm.comment} onChange={(e) => setGenForm({ ...genForm, comment: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setModalMode('none')} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">Batal</button>
              <button type="submit" className="px-4 py-2 rounded-xs bg-rose-600 font-semibold cursor-pointer">Generate Sekarang</button>
            </div>
          </form>
        </div>
      )}

      {/* Print Preview Modal */}
      {modalMode === 'print' && activeTpl && (
        <div className="fixed inset-0 bg-slate-950 z-50 overflow-y-auto p-6">
          <div className="max-w-5xl mx-auto space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 p-4 rounded-xs border border-slate-800 no-print">
              <div className="flex items-center gap-3">
                <select
                  value={selectedTplSlug}
                  onChange={(e) => setSelectedTplSlug(e.target.value)}
                  className="px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700 text-sm"
                >
                  {templates.map((t) => (
                    <option key={t.slug} value={t.slug}>{t.name}</option>
                  ))}
                </select>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={showQr} onChange={(e) => setShowQr(e.target.checked)} />
                  Tampilkan QR Code
                </label>
              </div>
              <div className="flex gap-2">
                <button onClick={() => window.print()} className="px-4 py-1.5 rounded-xs bg-sky-600 text-sm font-semibold cursor-pointer">
                  Cetak / Save PDF
                </button>
                <button onClick={() => setModalMode('none')} className="px-4 py-1.5 rounded-xs bg-slate-800 text-sm cursor-pointer">
                  Tutup
                </button>
              </div>
            </div>

            <div className="bg-white p-4 rounded-xs text-black">
              {printTargets.map((u, idx) => {
                const prof = profileMap.get(u.profile);
                const priceNum = prof ? (prof.selling_price > 0 ? prof.selling_price : prof.price) : 0;
                return (
                  <VoucherCard
                    key={u.id}
                    htmlBody={activeTpl.html_body}
                    cssBody={activeTpl.css_body}
                    data={{
                      num: idx + 1,
                      username: u.name,
                      password: u.password,
                      profile: u.profile,
                      validity: prof?.validity || '',
                      time_limit: u.limit_uptime,
                      data_limit: u.limit_bytes_fmt,
                      price: priceNum > 0 ? formatCurrency(priceNum, router?.currency) : '',
                      comment: u.comment,
                      hotspot_name: router?.hotspot_name || 'Hotspot',
                      dns_name: router?.dns_name || 'hotspot.local',
                      logo_url: router?.logo_filename ? `/api/uploads/${router.logo_filename}` : null,
                      show_qr: showQr,
                    }}
                  />
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
