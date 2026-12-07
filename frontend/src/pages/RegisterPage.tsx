import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Building2, CheckCircle2, Router, ShieldCheck } from 'lucide-react';
import { api, PlanModuleMeta, setToken, SubscriptionPlanDto } from '../lib/api';
import { PasswordWithConfirm, validatePasswordWithConfirmError } from '../components';

const fmtIdr = (n: number) => `Rp ${n.toLocaleString('id-ID')}`;

export const RegisterPage: React.FC = () => {
  const navigate = useNavigate();
  const [plans, setPlans] = useState<SubscriptionPlanDto[]>([]);
  const [allModules, setAllModules] = useState<PlanModuleMeta[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<number>(1);
  const [companyName, setCompanyName] = useState('');
  const [companyCode, setCompanyCode] = useState('');
  const [subdomain, setSubdomain] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api<{ plans: SubscriptionPlanDto[]; all_modules: PlanModuleMeta[] }>('/api/saas/plans')
      .then((res) => {
        setPlans(res.plans);
        setAllModules(res.all_modules);
        if (res.plans.length > 0) setSelectedPlanId(res.plans[0].id);
      })
      .catch(() => {});
  }, []);

  const autoSlug = (val: string) =>
    val
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const pwErr = validatePasswordWithConfirmError(password, confirmPassword, true);
    if (pwErr) {
      setError(pwErr);
      return;
    }
    setLoading(true);
    try {
      const res = await api<{ token: string }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          company_code: companyCode,
          company_name: companyName,
          subdomain: subdomain.trim() || companyCode,
          owner_name: ownerName,
          email,
          phone,
          username,
          password,
          confirm_password: confirmPassword,
          plan_id: selectedPlanId,
        }),
      });
      setToken(res.token);
      navigate('/sessions');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Registrasi gagal');
    } finally {
      setLoading(false);
    }
  };

  const moduleLabelMap = new Map(allModules.map((m) => [m.code, m.label]));

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 py-8 px-4">
      <div className="max-w-5xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xs bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400">
              <Router className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white">Daftar Akun ISP Multi-Tenant</h1>
              <p className="text-xs text-slate-400">
                Aktivasi instan dengan masa Free Trial &amp; isolasi penuh database perusahaan.
              </p>
            </div>
          </div>
          <Link
            to="/login"
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xs bg-slate-900 border border-slate-700 text-xs text-slate-300 hover:text-white"
          >
            <ArrowLeft className="w-4 h-4" /> Kembali ke Login
          </Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Plan Selection */}
          <div className="lg:col-span-5 space-y-3">
            <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400" /> 1. Pilih Modul Paket Langganan
            </h2>
            {plans.map((p) => {
              const selected = p.id === selectedPlanId;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPlanId(p.id)}
                  className={`w-full text-left p-4 rounded-xs border transition-colors cursor-pointer ${
                    selected
                      ? 'bg-sky-950/50 border-sky-500 ring-1 ring-sky-500/40'
                      : 'bg-slate-900 border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white">{p.name}</span>
                    <span className="text-xs font-semibold text-emerald-300">
                      {fmtIdr(p.price_monthly)}/bln
                    </span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1">{p.description}</p>
                  <div className="text-[11px] text-slate-300 mt-2 font-mono">
                    Router: {p.max_routers < 0 ? '∞' : p.max_routers} • PPPoE:{' '}
                    {p.max_ppp_secrets < 0 ? '∞' : p.max_ppp_secrets} • OLT:{' '}
                    {p.max_olts < 0 ? '∞' : p.max_olts} • Staf:{' '}
                    {p.max_staff_users < 0 ? '∞' : p.max_staff_users}
                  </div>
                  <div className="flex flex-wrap gap-1 mt-2">
                    {p.enabled_modules.map((mc) => (
                      <span
                        key={mc}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-xs bg-slate-950 border border-slate-700 text-[10px] text-sky-300"
                      >
                        <CheckCircle2 className="w-2.5 h-2.5" /> {moduleLabelMap.get(mc) || mc}
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Form */}
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-xs p-6 space-y-4 text-sm"
          >
            <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-1.5 border-b border-slate-800 pb-3">
              <Building2 className="w-4 h-4 text-sky-400" /> 2. Identitas Perusahaan &amp; Akun Admin
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Nama Perusahaan ISP *</label>
                <input
                  required
                  placeholder="mis. Sabalink Net"
                  value={companyName}
                  onChange={(e) => {
                    const val = e.target.value;
                    setCompanyName(val);
                    if (!companyCode || companyCode === autoSlug(companyName)) {
                      const slug = autoSlug(val);
                      setCompanyCode(slug);
                      setSubdomain(slug);
                    }
                  }}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Kode Perusahaan Unik * (untuk login &amp; subdomain)
                </label>
                <input
                  required
                  placeholder="sabalink"
                  value={companyCode}
                  onChange={(e) => setCompanyCode(autoSlug(e.target.value))}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Subdomain Pilihan</label>
                <input
                  placeholder="sabalink"
                  value={subdomain}
                  onChange={(e) => setSubdomain(autoSlug(e.target.value))}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Nama Pemilik / PIC *</label>
                <input
                  required
                  placeholder="Nama Lengkap"
                  value={ownerName}
                  onChange={(e) => setOwnerName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Email *</label>
                <input
                  type="email"
                  required
                  placeholder="owner@ispanda.net"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">No. HP / WhatsApp *</label>
                <input
                  required
                  placeholder="0812xxxxxxxx"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
            </div>

            <div className="border-t border-slate-800 pt-3 space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Username Admin *</label>
                <input
                  required
                  minLength={3}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="w-full px-3 py-2 rounded-xs bg-slate-950 border border-slate-700"
                />
              </div>
              <PasswordWithConfirm
                password={password}
                onPasswordChange={setPassword}
                confirmPassword={confirmPassword}
                onConfirmPasswordChange={setConfirmPassword}
                passwordLabel="Password Admin *"
                confirmLabel="Konfirmasi Password Admin *"
                required
                layout="grid"
              />
            </div>

            {error && (
              <div className="p-3 rounded-xs bg-rose-950/60 border border-rose-800 text-rose-200 text-xs">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-60 font-semibold cursor-pointer"
            >
              {loading ? 'Membuat Workspace Tenant...' : 'Mulai Free Trial Sekarang'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
