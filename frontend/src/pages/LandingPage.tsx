import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Building2,
  Cable,
  CheckCircle2,
  CreditCard,
  Globe,
  LogIn,
  MapPin,
  MessageSquare,
  Network,
  Phone,
  Receipt,
  Router,
  ShieldAlert,
  ShieldCheck,
  Ticket,
  UserPlus,
  Users,
  Wallet,
  Wifi,
} from 'lucide-react';
import { api, formatCurrency, PlanModuleMeta, SubscriptionPlanDto } from '../lib/api';

interface LandingPackage {
  id: number;
  name: string;
  rate_limit: string;
  monthly_price: number;
  router_name: string;
}

interface LandingData {
  company: {
    code: string;
    name: string;
    phone: string;
    address: string;
  };
  packages: LandingPackage[];
  has_qris: boolean;
  has_bank: boolean;
}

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

interface PlansResp {
  plans: SubscriptionPlanDto[];
  all_modules: PlanModuleMeta[];
}

const fmtQuota = (val: number) => (val < 0 ? 'Unlimited' : val.toLocaleString('id-ID'));

export const LandingPage: React.FC = () => {
  const [data, setData] = useState<LandingData | null>(null);
  const [resolveInfo, setResolveInfo] = useState<ResolveResp | null>(null);
  const [plans, setPlans] = useState<SubscriptionPlanDto[]>([]);
  const [allModules, setAllModules] = useState<PlanModuleMeta[]>([]);

  useEffect(() => {
    api<LandingData>('/api/customer/landing')
      .then(setData)
      .catch(() => {});
    api<ResolveResp>('/api/saas/resolve')
      .then(setResolveInfo)
      .catch(() => {});
    api<PlansResp>('/api/saas/plans')
      .then((res) => {
        setPlans(res.plans || []);
        setAllModules(res.all_modules || []);
      })
      .catch(() => {});
  }, []);

  const resolvedTenant = resolveInfo?.resolved ? resolveInfo.tenant : null;
  const allowRegister = (resolveInfo?.allow_self_register ?? false) && !resolvedTenant;
  const brandName = resolvedTenant?.company_name || data?.company?.name || 'SabaLink';
  const packages = data?.packages || [];
  const moduleLabelMap = new Map(allModules.map((m) => [m.code, m.label]));

  const coreModules = [
    {
      icon: Activity,
      title: 'NOC, Monitoring & Topologi',
      desc: 'Pantau multi-router MikroTik secara real-time via WebSocket, histori metrik, insiden jaringan, dan peta topologi dalam satu dashboard.',
      color: 'text-sky-400 bg-sky-500/10 border-sky-500/30',
    },
    {
      icon: Cable,
      title: 'OLT Multi-Vendor & VLAN',
      desc: 'Kelola perangkat OLT (ZTE, Huawei, VSol, HSGQ, C-DATA, dan lainnya), pantau redaman ONU, serta monitoring interface VLAN.',
      color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30',
    },
    {
      icon: Wallet,
      title: 'Billing, Invoice & Akuntansi',
      desc: 'Otomatisasi tagihan bulanan, diskon pra-tagihan, saldo pelanggan, pembayaran QRIS/Transfer, hingga jurnal double-entry, COA & neraca.',
      color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
    },
    {
      icon: Ticket,
      title: 'Hotspot, Voucher & Quick Print',
      desc: 'Generator voucher massal, cetak PDF A4 multi-halaman atau thermal, QR Code, template aman, dan sinkronisasi laporan penjualan.',
      color: 'text-amber-400 bg-amber-500/10 border-amber-500/30',
    },
    {
      icon: ShieldAlert,
      title: 'Auto Isolir & Notifikasi',
      desc: 'Atur jadwal isolir dan pemulihan otomatis layanan jatuh tempo, lengkap dengan notifikasi tagihan & pembayaran via WhatsApp/Telegram.',
      color: 'text-rose-400 bg-rose-500/10 border-rose-500/30',
    },
    {
      icon: Users,
      title: 'Multi-Tenant, RBAC & Domain',
      desc: 'Pisahkan data tiap perusahaan, atur hak akses staf (NOC, Kasir, Teknisi) lewat Role Matrix dinamis, serta dukung custom domain.',
      color: 'text-violet-400 bg-violet-500/10 border-violet-500/30',
    },
  ];

  const pillars = [
    { icon: Router, label: 'Multi-Router MikroTik', value: 'API & WebSocket' },
    { icon: Network, label: 'OLT & VLAN', value: 'Multi-Vendor Ready' },
    { icon: Receipt, label: 'Keuangan', value: 'Double-Entry COA' },
    { icon: ShieldCheck, label: 'Operasional Tim', value: 'Role Matrix RBAC' },
  ];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 shrink-0 rounded-xs bg-sky-500/15 border border-sky-500/40 flex items-center justify-center text-sky-400">
              <Router className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="font-bold text-white leading-tight truncate">{brandName}</div>
              <div className="text-[11px] text-slate-400 truncate">
                Manajemen ISP &amp; Pengelola WiFi Lokal
              </div>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm text-slate-300">
            <a href="#modul" className="hover:text-sky-400 transition-colors">
              Modul &amp; Solusi
            </a>
            {!resolvedTenant && plans.length > 0 && (
              <a href="#paket-platform" className="hover:text-sky-400 transition-colors">
                Paket Platform
              </a>
            )}
            <a href="#layanan-wifi" className="hover:text-sky-400 transition-colors">
              Layanan WiFi
            </a>
            <Link
              to="/status-check"
              className="hover:text-sky-400 transition-colors flex items-center gap-1"
            >
              <Ticket className="w-3.5 h-3.5" /> Cek Voucher
            </Link>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            {allowRegister && (
              <Link
                to="/register"
                className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xs bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 text-sm font-medium transition-colors"
              >
                <UserPlus className="w-4 h-4 text-sky-400" /> Daftar ISP
              </Link>
            )}
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xs bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold transition-colors"
            >
              <LogIn className="w-4 h-4" /> Login
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-slate-800/70">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(2,132,199,0.2),transparent_62%)] pointer-events-none" />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-24 relative">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-500/10 border border-sky-500/30 text-sky-300 text-xs font-medium mb-5">
              <Building2 className="w-3.5 h-3.5" /> Platform Manajemen ISP &amp; Pengelola WiFi Lokal
            </div>
            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white leading-tight">
              Kelola Operasional ISP &amp; Jaringan WiFi Lokal Lebih Terkendali di{' '}
              <span className="text-sky-400">{brandName}</span>
            </h1>
            <p className="mt-5 text-base sm:text-lg text-slate-300 leading-relaxed max-w-2xl">
              Satu sistem operasional untuk operator ISP, mitra jaringan, dan pengelola WiFi lokal:
              monitoring NOC &amp; multi-router MikroTik, OLT/VLAN, billing &amp; akuntansi
              double-entry, voucher hotspot, hingga notifikasi otomatis. Layanan langganan WiFi
              pelanggan hadir sebagai salah satu lini bisnis yang terintegrasi penuh di dalamnya.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              {allowRegister ? (
                <Link
                  to="/register"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xs bg-sky-600 hover:bg-sky-500 text-white font-semibold text-sm transition-colors"
                >
                  Daftar ISP / Free Trial <ArrowRight className="w-4 h-4" />
                </Link>
              ) : (
                <Link
                  to="/login"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xs bg-sky-600 hover:bg-sky-500 text-white font-semibold text-sm transition-colors"
                >
                  Masuk ke Panel Manajemen <ArrowRight className="w-4 h-4" />
                </Link>
              )}
              <Link
                to="/login"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xs bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold text-sm transition-colors"
              >
                <LogIn className="w-4 h-4 text-sky-400" /> Login Panel &amp; Portal
              </Link>
              <a
                href="#modul"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xs bg-transparent hover:bg-slate-900 border border-slate-800 text-slate-300 font-medium text-sm transition-colors"
              >
                Jelajahi Modul
              </a>
            </div>
          </div>

          {/* Operational Pillars Strip */}
          <div className="mt-12 grid grid-cols-2 lg:grid-cols-4 gap-3">
            {pillars.map((item) => (
              <div
                key={item.label}
                className="rounded-xs bg-slate-900/70 border border-slate-800 px-4 py-3.5 flex items-center gap-3"
              >
                <div className="w-9 h-9 shrink-0 rounded-xs bg-sky-500/10 border border-sky-500/30 flex items-center justify-center text-sky-400">
                  <item.icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-400 truncate">{item.label}</div>
                  <div className="text-sm font-semibold text-white truncate">{item.value}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Core ISP Management Modules */}
      <section id="modul" className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20 w-full">
        <div className="max-w-2xl mb-10">
          <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-sky-400 mb-2">
            <Globe className="w-3.5 h-3.5" /> Bisnis Utama: Manajemen ISP &amp; WiFi Lokal
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold text-white">
            Semua Modul Operasional dalam Satu Platform
          </h2>
          <p className="text-slate-400 mt-2 text-sm sm:text-base">
            Dirancang untuk menyederhanakan kerja tim NOC, teknisi lapangan, kasir, dan keuangan
            pengelola jaringan lokal tanpa perlu berpindah-pindah aplikasi.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {coreModules.map((item) => (
            <div
              key={item.title}
              className="rounded-xs bg-slate-900/70 border border-slate-800 hover:border-slate-700 transition-colors p-5 flex flex-col gap-3"
            >
              <div className={`w-10 h-10 rounded-xs border flex items-center justify-center ${item.color}`}>
                <item.icon className="w-5 h-5" />
              </div>
              <h3 className="font-semibold text-white">{item.title}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Platform SaaS Plans (shown on main platform domain) */}
      {!resolvedTenant && plans.length > 0 && (
        <section id="paket-platform" className="border-t border-slate-800/70 bg-slate-900/30 w-full">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-400 mb-2">
                  <Building2 className="w-3.5 h-3.5" /> Untuk Operator ISP &amp; Pengelola WiFi
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold text-white">
                  Paket Platform Manajemen ISP
                </h2>
                <p className="text-slate-400 mt-2 text-sm sm:text-base">
                  Pilih kapasitas router, OLT, staf, dan modul sesuai skala bisnis pengelolaan jaringan
                  Anda.
                </p>
              </div>
              {allowRegister && (
                <Link
                  to="/register"
                  className="text-sm font-medium text-sky-400 hover:text-sky-300 inline-flex items-center gap-1 shrink-0"
                >
                  Daftar &amp; mulai uji coba <ArrowRight className="w-4 h-4" />
                </Link>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {plans.map((p) => (
                <div
                  key={p.id}
                  className="rounded-xs bg-slate-900 border border-slate-800 hover:border-sky-600/60 transition-colors p-6 flex flex-col justify-between gap-5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span className="font-bold text-lg text-white">{p.name}</span>
                      {p.trial_days && p.trial_days > 0 ? (
                        <span className="px-2 py-0.5 rounded-xs bg-emerald-950/70 border border-emerald-800 text-emerald-300 text-[11px] font-medium">
                          Trial {p.trial_days} hari
                        </span>
                      ) : null}
                    </div>
                    <div className="text-3xl font-extrabold text-white">
                      {formatCurrency(p.price_monthly)}
                      <span className="text-xs font-normal text-slate-400"> / bulan</span>
                    </div>
                    {p.description && (
                      <p className="text-xs text-slate-400 mt-2 leading-relaxed">{p.description}</p>
                    )}

                    <div className="mt-4 pt-4 border-t border-slate-800 grid grid-cols-2 gap-2 text-xs text-slate-300">
                      <div>
                        Router: <strong className="text-white font-mono">{fmtQuota(p.max_routers)}</strong>
                      </div>
                      <div>
                        PPPoE: <strong className="text-white font-mono">{fmtQuota(p.max_ppp_secrets)}</strong>
                      </div>
                      <div>
                        OLT: <strong className="text-white font-mono">{fmtQuota(p.max_olts)}</strong>
                      </div>
                      <div>
                        Staf: <strong className="text-white font-mono">{fmtQuota(p.max_staff_users)}</strong>
                      </div>
                    </div>

                    {p.enabled_modules.length > 0 && (
                      <div className="mt-4 flex flex-wrap gap-1.5">
                        {p.enabled_modules.map((mc) => (
                          <span
                            key={mc}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-xs bg-slate-950 border border-slate-800 text-[11px] text-sky-300"
                          >
                            <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                            {moduleLabelMap.get(mc) || mc}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <Link
                    to={allowRegister ? '/register' : '/login'}
                    className="w-full py-2.5 text-center rounded-xs bg-slate-800 hover:bg-sky-600 text-white text-sm font-semibold transition-colors"
                  >
                    {allowRegister ? 'Pilih Paket & Daftar' : 'Login ke Panel'}
                  </Link>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Secondary Business Line: WiFi Subscription & Customer Portal */}
      <section id="layanan-wifi" className="border-t border-slate-800/70 bg-slate-950 w-full">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 space-y-4">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xs bg-slate-900 border border-slate-700 text-slate-300 text-xs font-medium">
                <Wifi className="w-3.5 h-3.5 text-sky-400" /> Sebagian dari Lini Layanan Bisnis
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold text-white">
                Layanan Langganan WiFi &amp; Portal Pelanggan
              </h2>
              <p className="text-sm text-slate-400 leading-relaxed">
                Selain layanan manajemen ISP dan pengelolaan jaringan lokal, kami juga mendukung
                penyediaan akses internet WiFi (PPPoE &amp; Hotspot voucher) untuk rumah maupun
                usaha—lengkap dengan portal mandiri bagi pelanggan.
              </p>

              <ul className="space-y-2.5 text-xs text-slate-300 pt-1">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  Cek status koneksi PPPoE, profil paket aktif &amp; masa aktif layanan
                </li>
                <li className="flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-sky-400 shrink-0" />
                  Lihat invoice bulanan serta konfirmasi pembayaran QRIS / Transfer Bank
                </li>
                <li className="flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-amber-400 shrink-0" />
                  Pengingat tagihan &amp; konfirmasi transaksi terotomatisasi
                </li>
              </ul>

              <div className="pt-2 flex flex-wrap gap-2.5">
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xs bg-slate-800 hover:bg-sky-600 text-white text-sm font-semibold transition-colors"
                >
                  <LogIn className="w-4 h-4" /> Login Portal Pelanggan
                </Link>
                <Link
                  to="/status-check"
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xs bg-transparent hover:bg-slate-900 border border-slate-700 text-slate-300 text-sm font-medium transition-colors"
                >
                  <Ticket className="w-4 h-4 text-sky-400" /> Cek Voucher
                </Link>
              </div>
            </div>

            <div className="lg:col-span-7">
              <div className="rounded-xs bg-slate-900/60 border border-slate-800 p-5">
                <div className="flex items-center justify-between gap-2 mb-4 pb-3 border-b border-slate-800">
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      Contoh Paket Langganan WiFi Tersedia
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Bagian dari layanan akses internet lokal yang dikelola melalui platform ini.
                    </p>
                  </div>
                  <Wifi className="w-4 h-4 text-sky-400 shrink-0" />
                </div>

                {packages.length > 0 ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {packages.slice(0, 6).map((pkg) => (
                      <div
                        key={`${pkg.id}-${pkg.name}`}
                        className="rounded-xs bg-slate-950/70 border border-slate-800 hover:border-sky-600/50 transition-colors p-4 flex flex-col justify-between gap-3"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="px-2 py-0.5 rounded-xs bg-sky-950 border border-sky-800 text-sky-300 text-[11px] font-mono font-semibold truncate">
                              {pkg.name}
                            </span>
                            {pkg.router_name && (
                              <span className="text-[10px] text-slate-500 truncate">
                                {pkg.router_name}
                              </span>
                            )}
                          </div>
                          <div className="mt-2.5 text-xl font-bold text-white">
                            {formatCurrency(pkg.monthly_price)}
                            <span className="text-[11px] font-normal text-slate-400"> / bulan</span>
                          </div>
                          <div className="mt-1 text-[11px] text-slate-400">
                            Kecepatan:{' '}
                            <span className="font-mono text-slate-200">
                              {pkg.rate_limit || pkg.name}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-xs bg-slate-950/50 border border-slate-800/80 p-6 text-center text-slate-400 text-xs">
                    Daftar paket langganan WiFi lokal sedang diperbarui. Pelanggan aktif dapat login
                    ke portal untuk melihat profil layanan, tagihan, dan masa aktif.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="border-t border-slate-800/70 bg-slate-900/40 w-full">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div>
            <h2 className="text-xl sm:text-2xl font-bold text-white">
              Siap Mengelola Bisnis ISP &amp; WiFi Lokal Secara Terstruktur?
            </h2>
            <p className="text-sm text-slate-400 mt-1">
              Masuk ke panel administrasi atau portal pelanggan melalui satu halaman login terpadu.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {allowRegister && (
              <Link
                to="/register"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xs bg-sky-600 hover:bg-sky-500 text-white text-sm font-semibold transition-colors"
              >
                <UserPlus className="w-4 h-4" /> Daftar ISP Baru
              </Link>
            )}
            <Link
              to="/login"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xs bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-sm font-semibold transition-colors"
            >
              <LogIn className="w-4 h-4" /> Login Sekarang
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="mt-auto border-t border-slate-800 bg-slate-950">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-400">
          <div className="space-y-1">
            <div className="text-sm font-bold text-white">{brandName}</div>
            <div className="text-slate-500">Platform Manajemen ISP &amp; Pengelola WiFi Lokal</div>
            {data?.company?.address && (
              <div className="flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 text-slate-500" /> {data.company.address}
              </div>
            )}
            {data?.company?.phone && (
              <div className="flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-slate-500" /> {data.company.phone}
              </div>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <a href="#modul" className="hover:text-white">
              Modul &amp; Solusi
            </a>
            <a href="#layanan-wifi" className="hover:text-white">
              Layanan WiFi
            </a>
            <Link to="/status-check" className="hover:text-white">
              Cek Voucher
            </Link>
            {allowRegister && (
              <Link to="/register" className="hover:text-white">
                Daftar ISP
              </Link>
            )}
            <Link to="/login" className="text-sky-400 hover:text-sky-300 font-semibold">
              Login Panel
            </Link>
          </div>
        </div>
        <div className="border-t border-slate-900">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-4 text-center text-[11px] text-slate-500">
            &copy; {new Date().getFullYear()} PT. Unggul Mediatama Indonesia. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
};
