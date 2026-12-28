import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Building2, Globe, Lock, Router, User, UserPlus } from 'lucide-react';
import { api, setAccountType, setToken } from '../lib/api';
import { PasswordInput } from '../components';

interface ResolveResp {
  resolved: boolean;
  tenant: {
    id: number;
    company_code: string;
    company_name: string;
    subdomain: string | null;
    custom_domain: string | null;
    status: string;
  } | null;
  allow_self_register: boolean;
  base_domain: string;
}

export const LoginPage: React.FC = () => {
  const navigate = useNavigate();
  const [companyCode, setCompanyCode] = useState('default');
  const [resolvedTenant, setResolvedTenant] = useState<ResolveResp['tenant']>(null);
  const [allowRegister, setAllowRegister] = useState(true);
  const [username, setUsername] = useState('mikhmon');
  const [password, setPassword] = useState('1234');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api<ResolveResp>('/api/saas/resolve')
      .then((res) => {
        setAllowRegister(res.allow_self_register);
        if (res.resolved && res.tenant) {
          setResolvedTenant(res.tenant);
          setCompanyCode(res.tenant.company_code);
        }
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api<{
        token: string;
        role?: string;
        account_type?: 'admin' | 'client';
        is_platform_admin?: boolean;
      }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          company_code: companyCode.trim() || null,
          username,
          password,
        }),
      });
      const isClient = res.account_type === 'client' || res.role === 'client';
      setToken(res.token);
      setAccountType(isClient ? 'client' : 'admin');
      navigate(isClient ? '/client' : '/noc');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Login gagal');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 px-4 py-8">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-xs shadow-2xl p-8">
        <div className="flex flex-col items-center mb-6">
          <div className="w-14 h-14 rounded-xs bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400 mb-3">
            <Router className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-bold text-white">
            {resolvedTenant ? resolvedTenant.company_name : 'SabaLink'}
          </h1>
          <p className="text-xs text-slate-400 mt-1 text-center">
            Login terpadu untuk <strong className="text-slate-200">Administrator</strong> maupun{' '}
            <strong className="text-sky-300">Pelanggan PPPoE</strong>
          </p>
          {resolvedTenant && (
            <div className="mt-2.5 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-emerald-950/60 border border-emerald-800 text-emerald-300 text-xs">
              <Globe className="w-3.5 h-3.5" />
              Portal Domain: <strong className="font-mono">{resolvedTenant.company_code}</strong>
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {!resolvedTenant && (
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5">
                Kode Perusahaan (Tenant Code)
              </label>
              <div className="relative">
                <Building2 className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                <input
                  type="text"
                  placeholder="mis. default atau sabalink"
                  value={companyCode}
                  onChange={(e) => setCompanyCode(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 bg-slate-950 border border-slate-700 rounded-xs text-sm text-white font-mono focus:outline-none focus:border-sky-500"
                />
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Akses via subdomain/domain terdaftar akan mengisi kode perusahaan otomatis.
              </p>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">Username</label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                className="w-full pl-9 pr-3 py-2.5 bg-slate-950 border border-slate-700 rounded-xs text-sm text-white focus:outline-none focus:border-sky-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">Password</label>
            <PasswordInput
              value={password}
              onChange={setPassword}
              required
              autoComplete="current-password"
              leftIcon={<Lock className="w-4 h-4 text-slate-500" />}
              inputClassName="w-full pl-9 pr-9 py-2.5 bg-slate-950 border border-slate-700 rounded-xs text-sm text-white focus:outline-none focus:border-sky-500"
            />
          </div>

          {error && (
            <div className="p-3 rounded-xs bg-rose-950/60 border border-rose-800 text-rose-200 text-sm">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xs bg-sky-600 hover:bg-sky-500 disabled:opacity-60 font-semibold text-sm text-white transition-colors cursor-pointer"
          >
            {loading ? 'Signing in...' : 'Login'}
          </button>
        </form>

        {allowRegister && !resolvedTenant && (
          <div className="mt-5 pt-4 border-t border-slate-800 text-center">
            <p className="text-xs text-slate-400 mb-2">Belum punya akun ISP / RT-RW Net?</p>
            <Link
              to="/register"
              className="inline-flex items-center justify-center gap-1.5 w-full py-2 rounded-xs bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-medium text-sky-300"
            >
              <UserPlus className="w-4 h-4" /> Daftar Perusahaan Baru (Free Trial)
            </Link>
          </div>
        )}

        <div className="mt-4 text-center">
          <Link
            to="/"
            className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-sky-300 transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Kembali ke Halaman Utama
          </Link>
        </div>

        <footer className="mt-5 pt-4 border-t border-slate-800/70 text-center text-[11px] text-slate-500">
          &copy; {new Date().getFullYear()} PT. Unggul Mediatama Indonesia. All rights reserved.
        </footer>
      </div>
    </div>
  );
};
