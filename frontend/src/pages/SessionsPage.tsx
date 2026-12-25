import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, Edit3, ExternalLink, Image, Plus, Power, RefreshCw, Server, Trash2, Wifi } from 'lucide-react';
import { api, RouterItem, SyncReport } from '../lib/api';
import { AlertBanner, Modal, PageHeader } from '../components';
import { useAppDispatch, useAppSelector } from '../store';
import { fetchRouters } from '../store/routersSlice';
import { usePermission } from '../hooks/usePermission';

const emptyForm = {
  session_name: '',
  host: '',
  port: 8728,
  use_ssl: false,
  api_user: 'admin',
  api_password: '',
  hotspot_name: '',
  dns_name: 'hotspot.local',
  currency: 'Rp',
  auto_reload_sec: 10,
  traffic_iface: 1,
  idle_timeout_min: 10,
  live_report: true,
  sync_interval_sec: 300,
};

export const SessionsPage: React.FC = () => {
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { canCreate, canEdit, canDelete } = usePermission('sessions');
  const routers = useAppSelector((s) => s.routers.items);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const load = async () => {
    await dispatch(fetchRouters()).unwrap();
  };

  useEffect(() => {
    load().catch((e) => setStatusMsg(typeof e === 'string' ? e : 'Gagal memuat'));
  }, [dispatch]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg(null);
    try {
      if (editingId) {
        await api(`/api/routers/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
      } else {
        await api('/api/routers', {
          method: 'POST',
          body: JSON.stringify(form),
        });
      }
      setShowForm(false);
      setEditingId(null);
      setForm(emptyForm);
      await load();
    } catch (err: unknown) {
      setStatusMsg(err instanceof Error ? err.message : 'Gagal menyimpan');
    }
  };

  const handleEdit = (r: RouterItem) => {
    setEditingId(r.id);
    setForm({
      session_name: r.session_name,
      host: r.host,
      port: r.port,
      use_ssl: r.use_ssl,
      api_user: r.api_user,
      api_password: '',
      hotspot_name: r.hotspot_name,
      dns_name: r.dns_name,
      currency: 'Rp',
      auto_reload_sec: r.auto_reload_sec,
      traffic_iface: r.traffic_iface,
      idle_timeout_min: r.idle_timeout_min,
      live_report: r.live_report,
      sync_interval_sec: r.sync_interval_sec ?? 300,
    });
    setShowForm(true);
  };

  const handlePing = async (r: RouterItem) => {
    setStatusMsg(`Pinging ${r.host}:${r.port}...`);
    const res = await api<{ ok: boolean; latency_ms?: number; error?: string }>(
      `/api/routers/${r.id}/ping`,
      { method: 'POST' },
    );
    setStatusMsg(
      res.ok
        ? `Ping OK ke ${r.host}:${r.port} (${res.latency_ms} ms)`
        : `Ping Timeout/Gagal: ${res.error}`,
    );
  };

  const handleOpen = (r: RouterItem) => {
    navigate(`/r/${r.id}/dashboard`);
  };

  const handleSync = async (r: RouterItem) => {
    setStatusMsg(`Menyinkronkan data ${r.hotspot_name} dengan MikroTik...`);
    try {
      const res = await api<SyncReport>(`/api/routers/${r.id}/sync`, { method: 'POST' });
      if (res.ok) {
        setStatusMsg(
          `Sync OK (${r.hotspot_name}): ${res.hotspot_profiles} profil hotspot, ${res.hotspot_vouchers} voucher, ${res.ppp_profiles} profil PPP, ${res.ppp_secrets} secret PPP (${res.pushed_pending} push, ${res.deleted_pending} hapus).`,
        );
      } else {
        setStatusMsg(`Sync gagal (${r.hotspot_name}): ${res.error ?? 'Unknown error'}`);
      }
      await load();
    } catch (err: unknown) {
      setStatusMsg(err instanceof Error ? err.message : 'Sync gagal');
    }
  };

  const handleUploadLogo = async (r: RouterItem, file: File) => {
    const fd = new FormData();
    fd.append('logo', file);
    try {
      await api(`/api/routers/${r.id}/logo`, { method: 'POST', body: fd });
      setStatusMsg(`Logo untuk ${r.session_name} berhasil diupload.`);
      await load();
    } catch (err: unknown) {
      setStatusMsg(err instanceof Error ? err.message : 'Upload gagal');
    }
  };

  const handleDelete = async (r: RouterItem) => {
    if (!confirm(`Hapus router ${r.session_name}?`)) return;
    await api(`/api/routers/${r.id}`, { method: 'DELETE' });
    await load();
  };

  const handleReboot = async (r: RouterItem) => {
    if (!confirm(`Yakin ingin reboot MikroTik "${r.hotspot_name}" (${r.session_name}) sekarang?`)) return;
    setStatusMsg(`Mengirim perintah reboot ke ${r.hotspot_name}...`);
    try {
      await api(`/api/routers/${r.id}/system/reboot`, { method: 'POST' });
      setStatusMsg(`Perintah reboot terkirim ke ${r.hotspot_name} (${r.host}).`);
    } catch (err: unknown) {
      setStatusMsg(err instanceof Error ? err.message : 'Gagal mengirim perintah reboot');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Router Sessions"
        subtitle="Kelola koneksi multi-router MikroTik (tersimpan aman di database dengan AES-256-GCM)."
        actions={
          canCreate ? (
          <button
            onClick={() => {
              setEditingId(null);
              setForm(emptyForm);
              setShowForm(true);
            }}
            className="flex items-center gap-2 px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-sm font-semibold cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Tambah Router
          </button>
          ) : undefined
        }
      />

      {statusMsg && (
        <AlertBanner variant="info" message={statusMsg} onDismiss={() => setStatusMsg(null)} />
      )}

      <Modal
        open={showForm}
        onClose={() => setShowForm(false)}
        title={editingId ? 'Edit Router' : 'Tambah Router Baru'}
        subtitle="Konfigurasi koneksi API MikroTik dan jadwal auto-sync database."
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div>
              <label className="block text-slate-400 mb-1">Session Name (unik)</label>
              <input
                required
                value={form.session_name}
                onChange={(e) => setForm({ ...form, session_name: e.target.value })}
                placeholder="kantor-pusat"
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">IP / Host MikroTik</label>
              <input
                required
                value={form.host}
                onChange={(e) => setForm({ ...form, host: e.target.value })}
                placeholder="172.27.0.7"
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div className="flex gap-2">
              <div className="flex-1">
                <label className="block text-slate-400 mb-1">Port API</label>
                <input
                  type="number"
                  value={form.port}
                  onChange={(e) => setForm({ ...form, port: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
              <label className="flex items-center gap-2 pt-6 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.use_ssl}
                  onChange={(e) => setForm({ ...form, use_ssl: e.target.checked, port: e.target.checked ? 8729 : 8728 })}
                />
                <span>API-SSL</span>
              </label>
            </div>

            <div>
              <label className="block text-slate-400 mb-1">API Username</label>
              <input
                required
                value={form.api_user}
                onChange={(e) => setForm({ ...form, api_user: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">
                API Password {editingId && <span className="text-xs text-slate-500">(kosongkan jika tidak ubah)</span>}
              </label>
              <input
                type="password"
                required={!editingId}
                value={form.api_password}
                onChange={(e) => setForm({ ...form, api_password: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Hotspot Name</label>
              <input
                required
                value={form.hotspot_name}
                onChange={(e) => setForm({ ...form, hotspot_name: e.target.value })}
                placeholder="WiFi Corner"
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">DNS Name Hotspot</label>
              <input
                required
                value={form.dns_name}
                onChange={(e) => setForm({ ...form, dns_name: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Mata Uang</label>
              <select
                value={form.currency || 'Rp'}
                onChange={(e) => setForm({ ...form, currency: e.target.value })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value="Rp">Rp (Rupiah / IDR)</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Traffic Interface Index (1-based)</label>
              <input
                type="number"
                min={1}
                value={form.traffic_iface}
                onChange={(e) => setForm({ ...form, traffic_iface: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Idle Timeout (menit, 0=disable)</label>
              <input
                type="number"
                min={0}
                value={form.idle_timeout_min}
                onChange={(e) => setForm({ ...form, idle_timeout_min: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Auto Sync MikroTik</label>
              <select
                value={form.sync_interval_sec}
                onChange={(e) => setForm({ ...form, sync_interval_sec: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
              >
                <option value={0}>Manual (Nonaktif)</option>
                <option value={60}>Setiap 1 menit</option>
                <option value={300}>Setiap 5 menit</option>
                <option value={900}>Setiap 15 menit</option>
                <option value={1800}>Setiap 30 menit</option>
                <option value={3600}>Setiap 1 jam</option>
              </select>
            </div>
          </div>

          <div className="flex gap-2 justify-end pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 text-sm cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-sm font-semibold cursor-pointer"
            >
              Simpan Router
            </button>
          </div>
        </form>
      </Modal>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {routers.map((r) => (
          <div key={r.id} className="bg-slate-900 border border-slate-800 rounded-xs p-5 flex flex-col justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xs bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
                <Server className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold text-base truncate">{r.hotspot_name}</h3>
                <p className="text-xs text-slate-400">Session: {r.session_name}</p>
                <p className="text-xs text-slate-500 mt-0.5">{r.host}:{r.port} ({r.use_ssl ? 'TLS' : 'TCP'})</p>
                <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[11px]">
                  <span
                    className={`px-1.5 py-0.5 rounded-xs font-medium ${
                      r.last_sync_status === 'ok'
                        ? 'bg-emerald-950 text-emerald-300 border border-emerald-800/60'
                        : r.last_sync_status === 'error'
                        ? 'bg-rose-950 text-rose-300 border border-rose-800/60'
                        : 'bg-slate-800 text-slate-300'
                    }`}
                    title={r.last_sync_error ?? undefined}
                  >
                    Sync: {r.last_sync_status || 'never'}
                  </span>
                  <span className="text-slate-500">
                    {r.sync_interval_sec > 0 ? `Auto ${Math.round(r.sync_interval_sec / 60)}m` : 'Manual'}
                  </span>
                  {r.last_synced_at && (
                    <span className="text-slate-500">
                      • {new Date(r.last_synced_at).toLocaleString('id-ID', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' })}
                    </span>
                  )}
                </div>
                {r.last_sync_status === 'error' && r.last_sync_error && (
                  <p className="text-[11px] text-rose-400 mt-1 truncate" title={r.last_sync_error}>
                    {r.last_sync_error}
                  </p>
                )}
              </div>
              {r.logo_filename && (
                <img
                  src={`/api/uploads/${r.logo_filename}`}
                  alt="logo"
                  className="h-8 w-8 object-contain rounded-xs bg-white p-0.5"
                />
              )}
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              <button
                onClick={() => handleOpen(r)}
                className="flex items-center gap-1 px-3 py-1.5 rounded-xs bg-emerald-600 hover:bg-emerald-500 font-medium cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Open
              </button>
              <button
                onClick={() => handleSync(r)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xs bg-sky-700 hover:bg-sky-600 font-medium cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Sync
              </button>
              <button
                onClick={() => handlePing(r)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5" /> Ping
              </button>
              {canEdit && (
                <>
                  <button
                    onClick={() => handleReboot(r)}
                    title="Reboot MikroTik"
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-xs bg-amber-950/70 hover:bg-amber-900 border border-amber-800/60 text-amber-300 cursor-pointer"
                  >
                    <Power className="w-3.5 h-3.5" /> Reboot
                  </button>
                  <button
                    onClick={() => handleEdit(r)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" /> Edit
                  </button>
                  <label className="flex items-center gap-1 px-2.5 py-1.5 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer">
                    <Image className="w-3.5 h-3.5" /> Logo
                    <input
                      type="file"
                      accept="image/png,image/jpeg"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) handleUploadLogo(r, f);
                      }}
                    />
                  </label>
                </>
              )}
              {canDelete && (
                <button
                  onClick={() => handleDelete(r)}
                  className="flex items-center gap-1 px-2.5 py-1.5 rounded-xs bg-rose-950 hover:bg-rose-900 text-rose-200 cursor-pointer ml-auto"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        ))}

        {routers.length === 0 && (
          <div className="col-span-full bg-slate-900/60 border border-dashed border-slate-800 rounded-xs p-10 text-center text-slate-400">
            <Wifi className="w-8 h-8 mx-auto mb-2 opacity-50" />
            Belum ada router terdaftar. Klik <strong>Tambah Router</strong> untuk memulai.
          </div>
        )}
      </div>
    </div>
  );
};
