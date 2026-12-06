import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Edit3, Plus, Printer, Trash2 } from 'lucide-react';
import { api, formatCurrency, HotspotProfile, QuickPrintPreset, RouterItem, VoucherTemplate } from '../lib/api';
import { VoucherCard, VoucherRenderData } from '../components/VoucherRenderer';
import { Modal } from '../components/Modal';

const emptyPreset = {
  package_name: '',
  server_name: 'all',
  user_mode: 'vc',
  user_length: 6,
  prefix: '',
  char_set: 'mix',
  profile_name: '',
  time_limit: '',
  data_val: '',
  data_unit: 1048576,
  comment: '',
};

export const QuickPrintPage: React.FC = () => {
  const { routerId } = useParams();
  const rid = Number(routerId);

  const [router, setRouter] = useState<RouterItem | null>(null);
  const [presets, setPresets] = useState<QuickPrintPreset[]>([]);
  const [profiles, setProfiles] = useState<HotspotProfile[]>([]);
  const [servers, setServers] = useState<string[]>([]);
  const [templates, setTemplates] = useState<VoucherTemplate[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState(emptyPreset);
  const [printedVoucher, setPrintedVoucher] = useState<VoucherRenderData | null>(null);

  const load = async () => {
    const [r, qp, profData, tpls] = await Promise.all([
      api<RouterItem>(`/api/routers/${rid}`),
      api<QuickPrintPreset[]>(`/api/routers/${rid}/quick-prints`),
      api<{ profiles: HotspotProfile[]; servers: string[] }>(`/api/routers/${rid}/hotspot/profiles`),
      api<VoucherTemplate[]>('/api/templates'),
    ]);
    setRouter(r);
    setPresets(qp);
    setProfiles(profData.profiles);
    setServers(profData.servers);
    setTemplates(tpls);
    if (profData.profiles.length > 0) {
      setForm((f) => ({ ...f, profile_name: f.profile_name || profData.profiles[0].name }));
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, [rid]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const data_limit_bytes = form.data_val ? Number(form.data_val) * form.data_unit : 0;
    const payload = { ...form, data_limit_bytes };
    if (editingId) {
      await api(`/api/routers/${rid}/quick-prints/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
    } else {
      await api(`/api/routers/${rid}/quick-prints`, { method: 'POST', body: JSON.stringify(payload) });
    }
    setShowForm(false);
    setEditingId(null);
    setForm(emptyPreset);
    await load();
  };

  const handleQuickExecute = async (p: QuickPrintPreset) => {
    const res = await api<{
      username: string;
      password: string;
      profile: string;
      validity: string;
      time_limit: string;
      data_limit_bytes: number;
      price: number;
      selling_price: number;
      comment: string;
    }>(`/api/routers/${rid}/quick-prints/${p.id}/generate`, { method: 'POST' });

    const priceNum = res.selling_price > 0 ? res.selling_price : res.price;
    setPrintedVoucher({
      num: 1,
      username: res.username,
      password: res.password,
      profile: res.profile,
      validity: res.validity,
      time_limit: res.time_limit,
      data_limit: res.data_limit_bytes > 0 ? `${Math.round(res.data_limit_bytes / 1048576)} MiB` : '',
      price: priceNum > 0 ? formatCurrency(priceNum, router?.currency) : '',
      comment: res.comment,
      hotspot_name: router?.hotspot_name || 'Hotspot',
      dns_name: router?.dns_name || 'hotspot.local',
      logo_url: router?.logo_filename ? `/api/uploads/${router.logo_filename}` : null,
      show_qr: true,
    });
  };

  const thermalTpl = templates.find((t) => t.slug === 'thermal') || templates[0];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between no-print">
        <div>
          <h1 className="text-2xl font-bold">Quick Print</h1>
          <p className="text-xs text-slate-400">Klik 1 kali pada paket untuk langsung generate 1 voucher & cetak.</p>
        </div>
        <button
          onClick={() => {
            setEditingId(null);
            setForm(emptyPreset);
            setShowForm(true);
          }}
          className="flex items-center gap-1.5 px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-sm font-semibold cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Tambah Paket Quick Print
        </button>
      </div>

      <Modal
        open={showForm}
        onClose={() => setShowForm(false)}
        title={editingId ? 'Edit Paket Quick Print' : 'Tambah Paket Quick Print'}
        subtitle="Preset cetak 1-klik untuk kasir/penjaga voucher."
        maxWidthClass="max-w-3xl"
      >
        <form onSubmit={handleSave} className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
          <div>
            <label className="text-slate-400 block mb-1">Nama Paket</label>
            <input required value={form.package_name} onChange={(e) => setForm({ ...form, package_name: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Server</label>
            <select value={form.server_name} onChange={(e) => setForm({ ...form, server_name: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700">
              <option value="all">all</option>
              {servers.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Profile</label>
            <select value={form.profile_name} onChange={(e) => setForm({ ...form, profile_name: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700">
              {profiles.map((p) => <option key={p.id} value={p.name}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label className="text-slate-400 block mb-1">User Mode</label>
            <select value={form.user_mode} onChange={(e) => setForm({ ...form, user_mode: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700">
              <option value="vc">Voucher Code</option>
              <option value="up">User & Password</option>
            </select>
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Panjang (3–8)</label>
            <input type="number" min={3} max={8} value={form.user_length} onChange={(e) => setForm({ ...form, user_length: Number(e.target.value) })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Prefix</label>
            <input maxLength={6} value={form.prefix} onChange={(e) => setForm({ ...form, prefix: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Charset</label>
            <select value={form.char_set} onChange={(e) => setForm({ ...form, char_set: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700">
              <option value="mix">mix (5ab2c)</option>
              <option value="mix1">mix1 (5AB2C)</option>
              <option value="mix2">mix2 (5aB2c)</option>
              <option value="lower">lower</option>
              <option value="upper">upper</option>
              <option value="num">num</option>
            </select>
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Time Limit</label>
            <input value={form.time_limit} onChange={(e) => setForm({ ...form, time_limit: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Comment</label>
            <input value={form.comment} onChange={(e) => setForm({ ...form, comment: e.target.value })} className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700" />
          </div>
          <div className="md:col-span-3 flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 rounded-xs bg-slate-800 hover:bg-slate-700 cursor-pointer">Batal</button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">Simpan Paket</button>
          </div>
        </form>
      </Modal>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 no-print">
        {presets.map((p) => (
          <div key={p.id} className="bg-slate-900 border border-slate-800 rounded-xs p-5 flex flex-col justify-between gap-4">
            <div onClick={() => handleQuickExecute(p)} className="cursor-pointer group">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-lg group-hover:text-sky-400 transition">{p.package_name}</h3>
                <Printer className="w-5 h-5 text-sky-400" />
              </div>
              <p className="text-xs text-slate-400 mt-1">
                Profile: {p.profile_name} | Validity: {p.validity || '—'}
              </p>
              <p className="text-sm font-semibold text-emerald-400 mt-2">
                {formatCurrency(p.selling_price > 0 ? p.selling_price : p.price, router?.currency)}
              </p>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-800 pt-3 text-xs">
              <button
                onClick={() => {
                  setEditingId(p.id);
                  setForm({
                    package_name: p.package_name,
                    server_name: p.server_name,
                    user_mode: p.user_mode,
                    user_length: p.user_length,
                    prefix: p.prefix,
                    char_set: p.char_set,
                    profile_name: p.profile_name,
                    time_limit: p.time_limit === '0' ? '' : p.time_limit,
                    data_val: p.data_limit_bytes > 0 ? String(Math.round(p.data_limit_bytes / 1048576)) : '',
                    data_unit: 1048576,
                    comment: p.comment,
                  });
                  setShowForm(true);
                }}
                className="text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" /> Edit
              </button>
              <button
                onClick={async () => {
                  if (!confirm(`Hapus paket ${p.package_name}?`)) return;
                  await api(`/api/routers/${rid}/quick-prints/${p.id}`, { method: 'DELETE' });
                  await load();
                }}
                className="text-rose-400 hover:text-rose-300 flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" /> Hapus
              </button>
            </div>
          </div>
        ))}
      </div>

      {printedVoucher && thermalTpl && (
        <div className="bg-white text-black p-6 rounded-xs border border-slate-300 inline-block">
          <VoucherCard htmlBody={thermalTpl.html_body} cssBody={thermalTpl.css_body} data={printedVoucher} />
          <div className="mt-4 flex gap-2 no-print">
            <button onClick={() => window.print()} className="px-4 py-1.5 rounded-xs bg-sky-600 text-white text-sm cursor-pointer">
              Print Sekarang
            </button>
            <button onClick={() => setPrintedVoucher(null)} className="px-4 py-1.5 rounded-xs bg-slate-200 text-slate-800 text-sm cursor-pointer">
              Tutup
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
