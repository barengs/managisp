import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  CreditCard,
  LogIn,
  MapPin,
  Phone,
  Receipt,
  Router,
  ShieldCheck,
  Ticket,
  Wifi,
  Zap,
} from 'lucide-react';
import { api, formatCurrency } from '../lib/api';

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

export const LandingPage: React.FC = () => {
  const [data, setData] = useState<LandingData | null>(null);

  useEffect(() => {
    api<LandingData>('/api/customer/landing')
      .then(setData)
      .catch(() => {});
  }, []);

  const brandName = data?.company?.name || 'SabaLink';
  const packages = data?.packages || [];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xs bg-sky-500/15 border border-sky-500/40 flex items-center justify-center text-sky-400">
              <Router className="w-5 h-5" />
            </div>
            <div>
              <div className="font-bold text-white leading-tight">{brandName}</div>
              <div className="text-[11px] text-slate-400">Layanan Internet &amp; Portal Pelanggan</div>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm text-slate-300">
            <a href="#fitur" className="hover:text-sky-400 transition-colors">
              Keunggulan
            </a>
            <a href="#paket" className="hover:text-sky-400 transition-colors">
              Paket Internet
            </a>
            <Link to="/status-check" className="hover:text-sky-400 transition-colors flex items-center gap-1">
              <Ticket className="w-3.5 h-3.5" /> Cek Voucher
            </Link>
          </nav>

          <div className="flex items-center gap-2">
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
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,rgba(2,132,199,0.18),transparent_60%)] pointer-events-none" />
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-20 sm:py-28 relative">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-500/10 border border-sky-500/30 text-sky-300 text-xs font-medium mb-5">
              <Wifi className="w-3.5 h-3.5" /> Portal Resmi Pelanggan &amp; Administrasi
            </div>
            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white leading-tight">
              Internet Stabil &amp; Kelola Tagihan Lebih Mudah di{' '}
              <span className="text-sky-400">{brandName}</span>
            </h1>
            <p className="mt-5 text-base sm:text-lg text-slate-300 leading-relaxed max-w-2xl">
              Cek profil layanan PPPoE, paket internet aktif, riwayat tagihan, hingga konfirmasi pembayaran
              secara online. Masuk menggunakan halaman login yang sama untuk pelanggan maupun administrator.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                to="/login"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xs bg-sky-600 hover:bg-sky-500 text-white font-semibold text-sm transition-colors"
              >
                Masuk ke Akun / Login <ArrowRight className="w-4 h-4" />
              </Link>
              <a
                href="#paket"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xs bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold text-sm transition-colors"
              >
                Lihat Paket Internet
              </a>
              <Link
                to="/status-check"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xs bg-transparent hover:bg-slate-900 border border-slate-800 text-slate-300 font-medium text-sm transition-colors"
              >
                <Ticket className="w-4 h-4 text-sky-400" /> Cek Masa Aktif Voucher
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="fitur" className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20 w-full">
        <div className="max-w-2xl mb-10">
          <h2 className="text-2xl sm:text-3xl font-bold text-white">Semua Layanan dalam Satu Portal</h2>
          <p className="text-slate-400 mt-2 text-sm sm:text-base">
            Login dengan akun PPPoE Anda untuk mengakses dashboard pelanggan secara langsung.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              icon: Zap,
              title: 'Status Real-time',
              desc: 'Pantau status koneksi PPPoE, paket aktif, router/area, dan masa aktif layanan.',
              color: 'text-sky-400 bg-sky-500/10 border-sky-500/30',
            },
            {
              icon: Receipt,
              title: 'Tagihan Transparan',
              desc: 'Lihat daftar invoice bulanan, diskon pra-tagihan, sisa tagihan, dan riwayat bayar.',
              color: 'text-amber-400 bg-amber-500/10 border-amber-500/30',
            },
            {
              icon: CreditCard,
              title: 'Pembayaran Praktis',
              desc: 'Bayar via Transfer Bank atau QRIS lalu kirim konfirmasi pembayaran langsung dari portal.',
              color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30',
            },
            {
              icon: ShieldCheck,
              title: 'Satu Halaman Login',
              desc: 'Akses aman untuk pelanggan PPPoE dan tim administrasi melalui halaman login terpadu.',
              color: 'text-violet-400 bg-violet-500/10 border-violet-500/30',
            },
          ].map((item) => (
            <div
              key={item.title}
              className="rounded-xs bg-slate-900/70 border border-slate-800 p-5 flex flex-col gap-3"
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

      {/* Packages */}
      <section id="paket" className="border-t border-slate-800/70 bg-slate-900/30 w-full">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-16 sm:py-20">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div>
              <h2 className="text-2xl sm:text-3xl font-bold text-white">Paket Internet</h2>
              <p className="text-slate-400 mt-2 text-sm sm:text-base">
                Pilih paket internet sesuai kebutuhan rumah maupun usaha Anda.
              </p>
            </div>
            <Link
              to="/login"
              className="text-sm font-medium text-sky-400 hover:text-sky-300 inline-flex items-center gap-1"
            >
              Sudah berlangganan? Login <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          {packages.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {packages.map((pkg) => (
                <div
                  key={`${pkg.id}-${pkg.name}`}
                  className="rounded-xs bg-slate-900 border border-slate-800 hover:border-sky-600/60 transition-colors p-6 flex flex-col justify-between gap-5"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <span className="px-2 py-0.5 rounded-xs bg-sky-950 border border-sky-800 text-sky-300 text-xs font-mono font-semibold">
                        {pkg.name}
                      </span>
                      {pkg.router_name && (
                        <span className="text-[11px] text-slate-500">{pkg.router_name}</span>
                      )}
                    </div>
                    <div className="text-3xl font-extrabold text-white">
                      {formatCurrency(pkg.monthly_price)}
                      <span className="text-xs font-normal text-slate-400"> / bulan</span>
                    </div>
                    <ul className="mt-4 space-y-2 text-xs text-slate-300">
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>
                          Kecepatan:{' '}
                          <strong className="font-mono text-white">
                            {pkg.rate_limit || pkg.name}
                          </strong>
                        </span>
                      </li>
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>Unlimited kuota &amp; koneksi stabil 24/7</span>
                      </li>
                      <li className="flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                        <span>Cek tagihan &amp; konfirmasi bayar online</span>
                      </li>
                    </ul>
                  </div>

                  <Link
                    to="/login"
                    className="w-full py-2.5 text-center rounded-xs bg-slate-800 hover:bg-sky-600 text-white text-sm font-semibold transition-colors"
                  >
                    Login Pelanggan
                  </Link>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-xs bg-slate-900 border border-slate-800 p-8 text-center text-slate-400 text-sm">
              Daftar paket internet sedang diperbarui. Silakan hubungi layanan pelanggan atau login ke
              portal untuk melihat paket aktif Anda.
            </div>
          )}
        </div>
      </section>

      {/* Footer */}
      <footer className="mt-auto border-t border-slate-800 bg-slate-950">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-400">
          <div className="space-y-1">
            <div className="text-sm font-bold text-white">{brandName}</div>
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
          <div className="flex items-center gap-4">
            <Link to="/status-check" className="hover:text-white">
              Cek Voucher
            </Link>
            <Link to="/login" className="text-sky-400 hover:text-sky-300 font-semibold">
              Login Portal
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
