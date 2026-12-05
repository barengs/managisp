import React, { useEffect, useState } from 'react';
import { RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { api, VoucherTemplate } from '../lib/api';
import { VoucherCard } from '../components/VoucherRenderer';

export const SettingsPage: React.FC = () => {
  const [adminForm, setAdminForm] = useState({ current_password: '', new_username: 'mikhmon', new_password: '' });
  const [templates, setTemplates] = useState<VoucherTemplate[]>([]);
  const [selectedSlug, setSelectedSlug] = useState('default');
  const [htmlBody, setHtmlBody] = useState('');
  const [cssBody, setCssBody] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    const [me, tpls] = await Promise.all([
      api<{ username: string }>('/api/auth/me'),
      api<VoucherTemplate[]>('/api/templates'),
    ]);
    setAdminForm((f) => ({ ...f, new_username: me.username }));
    setTemplates(tpls);
    const cur = tpls.find((t) => t.slug === selectedSlug) || tpls[0];
    if (cur) {
      setHtmlBody(cur.html_body);
      setCssBody(cur.css_body);
    }
  };

  useEffect(() => {
    load().catch(() => {});
  }, []);

  const handleSelectTpl = (slug: string) => {
    setSelectedSlug(slug);
    const cur = templates.find((t) => t.slug === slug);
    if (cur) {
      setHtmlBody(cur.html_body);
      setCssBody(cur.css_body);
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Admin & Safe Template Editor</h1>
      {msg && <div className="p-3 rounded-lg bg-slate-900 border border-sky-800 text-sky-200 text-sm">{msg}</div>}

      {/* Admin Credentials */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await api('/api/auth/credentials', { method: 'POST', body: JSON.stringify(adminForm) });
            setMsg('Kredensial admin diperbarui (Argon2id).');
            setAdminForm((f) => ({ ...f, current_password: '', new_password: '' }));
          } catch (err: unknown) {
            setMsg(err instanceof Error ? err.message : 'Gagal update admin');
          }
        }}
        className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 text-sm"
      >
        <h2 className="font-semibold flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-emerald-400" /> Akun Administrator (Argon2id)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <input
            required
            placeholder="Username Baru"
            value={adminForm.new_username}
            onChange={(e) => setAdminForm({ ...adminForm, new_username: e.target.value })}
            className="px-3 py-2 rounded bg-slate-950 border border-slate-700"
          />
          <input
            required
            type="password"
            placeholder="Password Saat Ini"
            value={adminForm.current_password}
            onChange={(e) => setAdminForm({ ...adminForm, current_password: e.target.value })}
            className="px-3 py-2 rounded bg-slate-950 border border-slate-700"
          />
          <input
            type="password"
            placeholder="Password Baru (opsional)"
            value={adminForm.new_password}
            onChange={(e) => setAdminForm({ ...adminForm, new_password: e.target.value })}
            className="px-3 py-2 rounded bg-slate-950 border border-slate-700"
          />
        </div>
        <button type="submit" className="px-4 py-2 rounded bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
          Simpan Kredensial
        </button>
      </form>

      {/* Safe Declarative Voucher Template Editor */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold">Voucher Template Editor (Deklaratif & Bebas RCE)</h2>
            <p className="text-xs text-slate-400">
              Placeholder: <code>{'{{username}}'}</code>, <code>{'{{password}}'}</code>, <code>{'{{validity}}'}</code>,{' '}
              <code>{'{{price}}'}</code>, <code>{'{{hotspot_name}}'}</code>, <code>{'{{dns_name}}'}</code>, <code>{'{{qrcode}}'}</code>
            </p>
          </div>
          <div className="flex gap-2 text-sm">
            <select
              value={selectedSlug}
              onChange={(e) => handleSelectTpl(e.target.value)}
              className="px-3 py-1.5 rounded bg-slate-950 border border-slate-700"
            >
              {templates.map((t) => <option key={t.slug} value={t.slug}>{t.name}</option>)}
            </select>
            <button
              onClick={async () => {
                const updated = await api<VoucherTemplate>(`/api/templates/${selectedSlug}`, {
                  method: 'PUT',
                  body: JSON.stringify({ html_body: htmlBody, css_body: cssBody }),
                });
                setTemplates((prev) => prev.map((t) => (t.slug === updated.slug ? updated : t)));
                setMsg(`Template "${updated.name}" tersimpan.`);
              }}
              className="flex items-center gap-1 px-3 py-1.5 rounded bg-sky-600 font-semibold cursor-pointer"
            >
              <Save className="w-4 h-4" /> Simpan
            </button>
            <button
              onClick={async () => {
                const reset = await api<VoucherTemplate>(`/api/templates/${selectedSlug}/reset`, { method: 'POST' });
                setHtmlBody(reset.html_body);
                setCssBody(reset.css_body);
                setTemplates((prev) => prev.map((t) => (t.slug === reset.slug ? reset : t)));
                setMsg(`Template "${reset.name}" dikembalikan ke default.`);
              }}
              className="flex items-center gap-1 px-3 py-1.5 rounded bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" /> Reset Default
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="space-y-3">
            <div>
              <label className="text-xs text-slate-400 block mb-1">HTML Template</label>
              <textarea
                rows={12}
                value={htmlBody}
                onChange={(e) => setHtmlBody(e.target.value)}
                className="w-full p-3 rounded bg-slate-950 border border-slate-700 font-mono text-xs"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">CSS Styles</label>
              <textarea
                rows={7}
                value={cssBody}
                onChange={(e) => setCssBody(e.target.value)}
                className="w-full p-3 rounded bg-slate-950 border border-slate-700 font-mono text-xs"
              />
            </div>
          </div>

          <div className="bg-white rounded-xl p-6 flex flex-col items-center justify-center">
            <div className="text-xs text-slate-500 mb-3">Live Preview (Sample Voucher)</div>
            <VoucherCard
              htmlBody={htmlBody}
              cssBody={cssBody}
              data={{
                num: 1,
                username: 'VCR782K',
                password: 'VCR782K',
                profile: '6Jam',
                validity: '1d',
                time_limit: '6h',
                data_limit: '1 GiB',
                price: 'Rp 5.000',
                comment: 'vc-101-sample',
                hotspot_name: 'WiFi Corner',
                dns_name: 'hotspot.local',
                logo_url: null,
                show_qr: true,
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
