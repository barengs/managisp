import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, Edit3, ExternalLink, Image, Plus, Server, Trash2, Wifi } from 'lucide-react';
import { api, RouterItem } from '../lib/api';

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
};

export const SessionsPage: React.FC = () => {
  const navigate = useNavigate();
  const [routers, setRouters] = useState<RouterItem[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const load = async () => {
    const data = await api<RouterItem[]>('/api/routers');
    setRouters(data);
  };

  useEffect(() => {
    load().catch((e) => setStatusMsg(e.message));
  }, []);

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
      currency: r.currency,
      auto_reload_sec: r.auto_reload_sec,
      traffic_iface: r.traffic_iface,
      idle_timeout_min: r.idle_timeout_min,
      live_report: r.live_report,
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

  const handleConnect = async (r: RouterItem) => {
    setStatusMsg(`Menghubungkan ke ${r.hotspot_name}...`);
    const res = await api<{ connected: boolean; identity?: string; version?: string; error?: string }>(
      `/api/routers/${r.id}/connect`,
      { method: 'POST' },
    );
    if (res.connected) {
      navigate(`/r/${r.id}/dashboard`);
    } else {
      setStatusMsg(`Koneksi RouterOS gagal: ${res.error}`);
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

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Router Sessions</h1>
          <p className="text-sm text-slate-400">Kelola koneksi multi-router MikroTik (tersimpan aman di database dengan AES-256-GCM).</p>
        </div>
        <button
          onClick={() => {
            setEditingId(null);
            setForm(emptyForm);
            setShowForm(true);
          }}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-sm font-semibold cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Tambah Router
        </button>
      </div>

      {statusMsg && (
        <div className="p-3 rounded-lg bg-slate-900 border border-sky-800 text-sky-200 text-sm">
          {statusMsg}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSave} className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
          <h2 className="text-lg font-semibold">{editingId ? 'Edit Router' : 'Tambah Router Baru'}</h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
            <div>
              <label className="block text-slate-400 mb-1">Session Name (unik)</label>
              <input
                required
                value={form.session_name}
                onChange={(e) => setForm({ ...form, session_name: e.target.value })}
                placeholder="kantor-pusat"
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">IP / Host MikroTik</label>
              <input
                required
                value={form.host}
                onChange={(e) => setForm({ ...form, host: e.target.value })}
                placeholder="172.27.0.7"
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700"
              />
            </div>
            <div className="flex gap-2">
              <div className="flex-1">
                <label className="block text-slate-400 mb-1">Port API</label>
                <input
                  type="number"
                  value={form.port}
                  onChange={(e) => setForm({ ...form, port: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700"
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
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700"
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
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Hotspot Name</label>
              <input
                required
                value={form.hotspot_name}
                onChange={(e) => setForm({ ...form, hotspot_name: e.target.value })}
                placeholder="WiFi Corner"
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">DNS Name Hotspot</label>
              <input
                required
                value={form.dns_name}
                onChange={(e) => setForm({ ...form, dns_name: e.target.value })}
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Mata Uang</label>
              <input
                value={form.currency}
                onChange={(e) => setForm({ ...form, currency: e.target.value })}
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Traffic Interface Index (1-based)</label>
              <input
                type="number"
                min={1}
                value={form.traffic_iface}
                onChange={(e) => setForm({ ...form, traffic_iface: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700"
              />
            </div>
            <div>
              <label className="block text-slate-400 mb-1">Idle Timeout (menit, 0=disable)</label>
              <input
                type="number"
                min={0}
                value={form.idle_timeout_min}
                onChange={(e) => setForm({ ...form, idle_timeout_min: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded bg-slate-950 border border-slate-700"
              />
            </div>
          </div>

          <div className="flex gap-2 justify-end">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded bg-slate-800 hover:bg-slate-700 text-sm cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded bg-sky-600 hover:bg-sky-500 text-sm font-semibold cursor-pointer"
            >
              Simpan Router
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {routers.map((r) => (
          <div key={r.id} className="bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400 shrink-0">
                <Server className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold text-base truncate">{r.hotspot_name}</h3>
                <p className="text-xs text-slate-400">Session: {r.session_name}</p>
                <p className="text-xs text-slate-500 mt-0.5">{r.host}:{r.port} ({r.use_ssl ? 'TLS' : 'TCP'})</p>
              </div>
              {r.logo_filename && (
                <img
                  src={`/api/uploads/${r.logo_filename}`}
                  alt="logo"
                  className="h-8 w-8 object-contain rounded bg-white p-0.5"
                />
              )}
            </div>

            <div className="flex flex-wrap gap-2 text-xs">
              <button
                onClick={() => handleConnect(r)}
                className="flex items-center gap-1 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 font-medium cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" /> Open
              </button>
              <button
                onClick={() => handlePing(r)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer"
              >
                <Activity className="w-3.5 h-3.5" /> Ping
              </button>
              <button
                onClick={() => handleEdit(r)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" /> Edit
              </button>
              <label className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 cursor-pointer">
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
              <button
                onClick={() => handleDelete(r)}
                className="flex items-center gap-1 px-2.5 py-1.5 rounded bg-rose-950 hover:bg-rose-900 text-rose-200 cursor-pointer ml-auto"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}

        {routers.length === 0 && (
          <div className="col-span-full bg-slate-900/60 border border-dashed border-slate-800 rounded-xl p-10 text-center text-slate-400">
            <Wifi className="w-8 h-8 mx-auto mb-2 opacity-50" />
            Belum ada router terdaftar. Klik <strong>Tambah Router</strong> untuk memulai.
          </div>
        )}
      </div>
    </div>
  );
};
