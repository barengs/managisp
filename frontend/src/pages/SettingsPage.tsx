import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { KeyRound, Printer, RotateCcw, Save, ShieldCheck } from 'lucide-react';
import { api, VoucherTemplate } from '../lib/api';
import { VoucherCard } from '../components/VoucherRenderer';
import { Modal } from '../components/Modal';
import { PrinterConfigPanel } from '../components/PrinterConfigModal';
import { useAppSelector } from '../store';
import {
  PasswordInput,
  PasswordWithConfirm,
  validatePasswordWithConfirmError,
} from '../components';

export const SettingsPage: React.FC = () => {
  const authProfile = useAppSelector((s) => s.auth.profile);
  const companyName = authProfile?.tenant?.company_name || 'SabaLink';
  const [adminForm, setAdminForm] = useState({
    current_password: '',
    new_username: 'mikhmon',
    new_password: '',
    confirm_password: '',
  });
  const [adminErr, setAdminErr] = useState<string | null>(null);
  const [templates, setTemplates] = useState<VoucherTemplate[]>([]);
  const [selectedSlug, setSelectedSlug] = useState('default');
  const [htmlBody, setHtmlBody] = useState('');
  const [cssBody, setCssBody] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [showAdminModal, setShowAdminModal] = useState(false);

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
      {msg && <div className="p-3 rounded-xs bg-slate-900 border border-sky-800 text-sky-200 text-sm">{msg}</div>}

      {/* Admin Credentials */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 flex flex-wrap items-center justify-between gap-3 text-sm">
        <div>
          <h2 className="font-semibold flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" /> Akun Administrator (Argon2id)
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Username aktif: <strong className="text-slate-200">{adminForm.new_username}</strong>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdminModal(true)}
          className="flex items-center gap-1.5 px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer"
        >
          <KeyRound className="w-4 h-4" /> Ubah Kredensial Admin
        </button>
      </div>

      <Modal
        open={showAdminModal}
        onClose={() => setShowAdminModal(false)}
        title="Ubah Kredensial Administrator"
        subtitle="Password disimpan dengan hash Argon2id yang aman."
        maxWidthClass="max-w-md"
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setAdminErr(null);
            const pwErr = validatePasswordWithConfirmError(
              adminForm.new_password,
              adminForm.confirm_password,
              false,
            );
            if (pwErr) {
              setAdminErr(pwErr);
              return;
            }
            try {
              await api('/api/auth/credentials', {
                method: 'POST',
                body: JSON.stringify({
                  current_password: adminForm.current_password,
                  new_username: adminForm.new_username,
                  new_password: adminForm.new_password || null,
                  confirm_password: adminForm.new_password ? adminForm.confirm_password : null,
                }),
              });
              setMsg('Kredensial admin diperbarui (Argon2id).');
              setAdminForm((f) => ({
                ...f,
                current_password: '',
                new_password: '',
                confirm_password: '',
              }));
              setShowAdminModal(false);
            } catch (err: unknown) {
              const errText = err instanceof Error ? err.message : 'Gagal update admin';
              setAdminErr(errText);
              setMsg(errText);
            }
          }}
          className="space-y-3 text-sm"
        >
          <div>
            <label className="block text-xs text-slate-400 mb-1">Username Baru *</label>
            <input
              required
              placeholder="Username Baru"
              value={adminForm.new_username}
              onChange={(e) => setAdminForm({ ...adminForm, new_username: e.target.value })}
              className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
            />
          </div>
          <div>
            <label className="block text-xs text-slate-400 mb-1">Password Saat Ini *</label>
            <PasswordInput
              required
              placeholder="Password Saat Ini"
              value={adminForm.current_password}
              onChange={(val) => setAdminForm({ ...adminForm, current_password: val })}
              autoComplete="current-password"
            />
          </div>
          <PasswordWithConfirm
            password={adminForm.new_password}
            onPasswordChange={(val) => setAdminForm({ ...adminForm, new_password: val })}
            confirmPassword={adminForm.confirm_password}
            onConfirmPasswordChange={(val) => setAdminForm({ ...adminForm, confirm_password: val })}
            passwordLabel="Password Baru (opsional)"
            confirmLabel="Konfirmasi Password Baru"
            passwordPlaceholder="Kosongkan jika tidak mengubah password"
            confirmPlaceholder="Ulangi password baru"
            required={false}
          />
          {adminErr && (
            <div className="p-2.5 rounded-xs bg-rose-950/60 border border-rose-800 text-rose-200 text-xs">
              {adminErr}
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
            <button type="button" onClick={() => setShowAdminModal(false)} className="px-4 py-2 rounded-xs bg-slate-800 cursor-pointer">
              Batal
            </button>
            <button type="submit" className="px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 font-semibold cursor-pointer">
              Simpan Kredensial
            </button>
          </div>
        </form>
      </Modal>

      {/* Pintasan Manajemen Printer Terpusat */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 flex flex-wrap items-center justify-between gap-3 text-sm">
        <div>
          <h2 className="font-semibold flex items-center gap-2">
            <Printer className="w-4 h-4 text-sky-400" /> Manajemen Printer Terpusat (Wireless &amp; Wired)
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            Sinkronkan banyak printer lintas kasir/perangkat — mendukung WiFi TCP (9100), Bluetooth, LAN TCP (9100), WebUSB, WebSerial &amp; Browser OS.
          </p>
        </div>
        <Link
          to="/printers"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-white font-semibold"
        >
          <Printer className="w-4 h-4" /> Kelola &amp; Sinkronkan Printer
        </Link>
      </div>

      {/* Konfigurasi Printer Browser Lokal & Struk Pembayaran */}
      <PrinterConfigPanel
        businessName={companyName}
        onMessage={(m) => setMsg(m)}
        onError={(e) => setMsg(e)}
      />

      {/* Safe Declarative Voucher Template Editor */}
      <div className="bg-slate-900 border border-slate-800 rounded-xs p-5 space-y-4">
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
              className="px-3 py-1.5 rounded-xs bg-slate-950 border border-slate-700"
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
              className="flex items-center gap-1 px-3 py-1.5 rounded-xs bg-sky-600 font-semibold cursor-pointer"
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
              className="flex items-center gap-1 px-3 py-1.5 rounded-xs bg-slate-800 cursor-pointer"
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
                className="w-full p-3 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">CSS Styles</label>
              <textarea
                rows={7}
                value={cssBody}
                onChange={(e) => setCssBody(e.target.value)}
                className="w-full p-3 rounded-xs bg-slate-950 border border-slate-700 font-mono text-xs"
              />
            </div>
          </div>

          <div className="bg-white rounded-xs p-6 flex flex-col items-center justify-center">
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
